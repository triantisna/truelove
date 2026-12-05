import { v2 as cloudinary } from 'cloudinary';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  ALLOWED_AUDIO_FORMATS_CSV,
  ALLOWED_IMAGE_FORMATS_CSV,
  IMAGE_INCOMING_TRANSFORMATION,
  SHARED_AUDIO_FOLDER,
  getOrderAssetFolder,
  getOrderUploadQuotaLimit,
  isPublicIdOwnedByOrder,
  isSharedAudioPublicId,
  validateUploadFileMeta,
} from '@/lib/order-submission';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

const signRequestSchema = z.object({
  submissionToken: z.string().trim().min(12).max(128),
  slotType: z.enum(['image', 'audio']),
  slotKey: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/),
  fileName: z.string().trim().max(260).optional(),
  mimeType: z.string().trim().max(120).optional(),
  fileSize: z.number().int().nonnegative().optional(),
});

const registerAssetSchema = z.object({
  submissionToken: z.string().trim().min(12).max(128),
  slotKey: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9_-]+$/),
  publicId: z.string().trim().min(1).max(300),
  secureUrl: z.string().trim().url().max(600),
  resourceType: z.enum(['image', 'video', 'audio']),
  bytes: z.number().int().nonnegative().max(25 * 1024 * 1024),
  sha256Hash: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  title: z.string().trim().max(180).optional(),
  artist: z.string().trim().max(120).optional(),
});

function getCloudinaryCredentials() {
  const cloudName =
    process.env.CLOUDINARY_CLOUD_NAME ||
    process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    return null;
  }

  return { cloudName, apiKey, apiSecret };
}

/**
 * POST /api/upload/sign
 * Menghasilkan Cloudinary signed upload parameters berdurasi singkat
 * yang terikat ke folder order, format whitelist, dan incoming re-encode
 * tanpa resize untuk mencegah malware & spam upload.
 */
export async function POST(request: Request) {
  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const creds = getCloudinaryCredentials();
    if (!creds) {
      return NextResponse.json(
        { error: 'CLOUDINARY_NOT_CONFIGURED' },
        { status: 500 },
      );
    }

    const rawBody: unknown = await request.json();
    const parsed = signRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'INVALID_SIGN_PAYLOAD' },
        { status: 400 },
      );
    }

    const { submissionToken, slotType, slotKey, fileName, mimeType, fileSize } =
      parsed.data;

    // 1. Validasi token & status order harus PAID_AWAITING_SUBMISSION
    const order = await prisma.order.findUnique({
      where: { submissionToken },
      select: {
        id: true,
        orderStatus: true,
        maxPhotos: true,
        allowCustomAudio: true,
      },
    });

    if (!order || order.orderStatus !== 'PAID_AWAITING_SUBMISSION') {
      return NextResponse.json(
        {
          error: 'ORDER_NOT_ELIGIBLE_FOR_UPLOAD',
          message:
            'Pesanan tidak ditemukan atau belum berstatus siap unggah data.',
        },
        { status: 403 },
      );
    }

    // 2. Cek izin paket untuk custom audio
    if (slotType === 'audio' && !order.allowCustomAudio) {
      return NextResponse.json(
        {
          error: 'CUSTOM_AUDIO_NOT_ALLOWED',
          message: 'Paket pesanan ini tidak mencakup unggah audio kustom.',
        },
        { status: 403 },
      );
    }

    // 3. Validasi ketat format file & blokir SVG / script
    const fileValidation = validateUploadFileMeta({
      slotType,
      fileName,
      mimeType,
      fileSize,
    });

    if (!fileValidation.ok) {
      return NextResponse.json(
        {
          error: fileValidation.code,
          message: fileValidation.message,
        },
        { status: 400 },
      );
    }

    // 4. Hitung jumlah record OrderAsset untuk mencegah spam kuota (maxPhotos + 5)
    const currentAssetCount = await prisma.orderAsset.count({
      where: { orderId: order.id },
    });
    const quotaLimit = getOrderUploadQuotaLimit(order.maxPhotos);

    if (currentAssetCount >= quotaLimit) {
      return NextResponse.json(
        {
          error: 'UPLOAD_QUOTA_EXCEEDED',
          message:
            'Batas kuota unggah untuk pesanan ini telah tercapai. Hapus atau ganti file lama terlebih dahulu.',
          current: currentAssetCount,
          limit: quotaLimit,
        },
        { status: 429 },
      );
    }

    // 5. Bangun signature Cloudinary berdurasi singkat
    cloudinary.config({
      cloud_name: creds.cloudName,
      api_key: creds.apiKey,
      api_secret: creds.apiSecret,
    });

    const timestamp = Math.floor(Date.now() / 1000);
    const folder =
      slotType === 'audio'
        ? SHARED_AUDIO_FOLDER
        : getOrderAssetFolder(order.id);
    const allowedFormats =
      slotType === 'image'
        ? ALLOWED_IMAGE_FORMATS_CSV
        : ALLOWED_AUDIO_FORMATS_CSV;

    // Untuk image: re-encode bersih menggunakan quality: auto:best & fetch_format: auto
    // TANPA width/height agar resolusi asli maksimal tetap terjaga.
    const paramsToSign: Record<string, string | number> =
      slotType === 'image'
        ? {
            allowed_formats: allowedFormats,
            folder,
            timestamp,
            transformation: IMAGE_INCOMING_TRANSFORMATION,
          }
        : {
            allowed_formats: allowedFormats,
            folder,
            timestamp,
          };

    const signature = cloudinary.utils.api_sign_request(
      paramsToSign,
      creds.apiSecret,
    );

    const cloudinaryResourceType = slotType === 'audio' ? 'video' : 'image';

    return NextResponse.json({
      signature,
      timestamp,
      folder,
      apiKey: creds.apiKey,
      cloudName: creds.cloudName,
      slotKey,
      resourceType: cloudinaryResourceType,
      allowedFormats,
      transformation:
        slotType === 'image' ? IMAGE_INCOMING_TRANSFORMATION : undefined,
      quota: {
        current: currentAssetCount,
        limit: quotaLimit,
        maxPhotos: order.maxPhotos,
      },
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
    }

    console.error('[UPLOAD_SIGN_ERROR]', error);
    return NextResponse.json(
      { error: 'UPLOAD_SIGN_FAILED' },
      { status: 500 },
    );
  }
}

/**
 * PUT /api/upload/sign
 * Mencatat asset yang baru berhasil diunggah ke Cloudinary ke tabel OrderAsset
 * agar kontrol kuota dan cleanup per order selalu akurat.
 */
export async function PUT(request: Request) {
  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const rawBody: unknown = await request.json();
    const parsed = registerAssetSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'INVALID_ASSET_PAYLOAD' },
        { status: 400 },
      );
    }

    const {
      submissionToken,
      slotKey,
      publicId,
      secureUrl,
      resourceType,
      bytes,
      sha256Hash,
      title,
      artist,
    } = parsed.data;

    const order = await prisma.order.findUnique({
      where: { submissionToken },
      select: {
        id: true,
        orderStatus: true,
        maxPhotos: true,
        allowCustomAudio: true,
      },
    });

    if (!order || order.orderStatus !== 'PAID_AWAITING_SUBMISSION') {
      return NextResponse.json(
        { error: 'ORDER_NOT_ELIGIBLE_FOR_UPLOAD' },
        { status: 403 },
      );
    }

    const isAudioUpload = resourceType === 'audio' || resourceType === 'video';
    if (isAudioUpload && !order.allowCustomAudio) {
      return NextResponse.json(
        { error: 'CUSTOM_AUDIO_NOT_ALLOWED' },
        { status: 403 },
      );
    }

    const ownershipValid = isAudioUpload
      ? isSharedAudioPublicId(publicId) ||
        isPublicIdOwnedByOrder(publicId, order.id)
      : isPublicIdOwnedByOrder(publicId, order.id);

    if (!ownershipValid) {
      return NextResponse.json(
        { error: 'ASSET_OWNERSHIP_MISMATCH' },
        { status: 403 },
      );
    }

    if (!/^https:\/\/res\.cloudinary\.com\//i.test(secureUrl)) {
      return NextResponse.json(
        { error: 'INVALID_CLOUDINARY_URL' },
        { status: 400 },
      );
    }

    const currentAssetCount = await prisma.orderAsset.count({
      where: { orderId: order.id },
    });
    const quotaLimit = getOrderUploadQuotaLimit(order.maxPhotos);

    if (currentAssetCount >= quotaLimit) {
      return NextResponse.json(
        { error: 'UPLOAD_QUOTA_EXCEEDED' },
        { status: 429 },
      );
    }

    let audioAssetRecord: {
      id: string;
      title: string;
      secureUrl: string;
      publicId: string;
    } | null = null;

    if (isAudioUpload && sha256Hash) {
      audioAssetRecord = await prisma.audioAsset.upsert({
        where: { sha256Hash },
        update: {},
        create: {
          title: title || 'Custom Audio',
          artist: artist || null,
          sha256Hash,
          publicId,
          secureUrl,
          isPublicLibrary: false,
        },
        select: {
          id: true,
          title: true,
          secureUrl: true,
          publicId: true,
        },
      });
    }

    const asset = await prisma.orderAsset.upsert({
      where: { publicId },
      update: {
        slotKey,
        secureUrl,
        resourceType,
        bytes,
      },
      create: {
        orderId: order.id,
        slotKey,
        publicId,
        secureUrl,
        resourceType,
        bytes,
      },
      select: {
        slotKey: true,
        publicId: true,
        secureUrl: true,
        resourceType: true,
        bytes: true,
      },
    });

    return NextResponse.json(
      { asset, audioAsset: audioAssetRecord },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
    }

    console.error('[UPLOAD_REGISTER_ASSET_ERROR]', error);
    return NextResponse.json(
      { error: 'ASSET_REGISTER_FAILED' },
      { status: 500 },
    );
  }
}
