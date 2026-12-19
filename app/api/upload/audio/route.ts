import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';

import { getOrderUploadQuotaLimit } from '@/lib/order-submission';
import { prisma } from '@/lib/prisma';
import {
  getRequestOrigin,
  isMultipartBodyTooLarge,
  r2Ready,
  toPlayableAudioUrl,
  uploadAudioToR2,
  validateAudioFileInput,
  verifyAudioMagicBytes,
} from '@/lib/r2';

export const runtime = 'nodejs';

/**
 * POST /api/upload/audio
 * Endpoint upload audio kustom dari form self-service (/submit/[orderToken]) ke Cloudflare R2.
 * Menerapkan validasi token order, izin paket (allowCustomAudio), whitelist format
 * (.mp3/.wav/.m4a/.ogg), batas ukuran 15 MB, kontrol kuota OrderAsset, serta deduplikasi SHA-256.
 */
export async function POST(request: Request) {
  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    if (!r2Ready()) {
      return NextResponse.json(
        {
          error: 'R2_NOT_CONFIGURED',
          message: 'Penyimpanan audio Cloudflare R2 belum terkonfigurasi.',
        },
        { status: 500 },
      );
    }

    if (isMultipartBodyTooLarge(request)) {
      return NextResponse.json(
        {
          error: 'PAYLOAD_TOO_LARGE',
          message: 'Ukuran unggahan melebihi batas maksimal 16 MB.',
        },
        { status: 413 },
      );
    }

    const formData = await request.formData();
    const rawToken = formData.get('submissionToken');
    const rawSlotKey = formData.get('slotKey');
    const rawTitle = formData.get('title');
    const file = formData.get('file');

    const submissionToken =
      typeof rawToken === 'string' ? rawToken.trim() : '';
    const slotKey =
      typeof rawSlotKey === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(rawSlotKey.trim())
        ? rawSlotKey.trim()
        : 'backgroundMusic';

    if (submissionToken.length < 12 || submissionToken.length > 128) {
      return NextResponse.json(
        { error: 'INVALID_SUBMISSION_TOKEN', message: 'Token pesanan tidak valid.' },
        { status: 400 },
      );
    }

    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json(
        { error: 'AUDIO_FILE_REQUIRED', message: 'Pilih file audio terlebih dahulu.' },
        { status: 400 },
      );
    }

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
    if (!order.allowCustomAudio) {
      return NextResponse.json(
        {
          error: 'CUSTOM_AUDIO_NOT_ALLOWED',
          message: 'Paket pesanan ini tidak mencakup unggah audio kustom.',
        },
        { status: 403 },
      );
    }

    // 3. Validasi format audio (.mp3/.wav/.m4a/.ogg) & batas ukuran 15 MB
    const validation = validateAudioFileInput({
      fileName: file.name,
      mimeType: file.type,
      fileSize: file.size,
    });

    if (!validation.ok) {
      return NextResponse.json(
        { error: validation.code, message: validation.message },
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

    // 5. Verifikasi magic bytes audio sebelum memproses/mengunggah ke R2
    const buffer = Buffer.from(await file.arrayBuffer());
    const magicCheck = verifyAudioMagicBytes(buffer, validation.extension);
    if (!magicCheck.ok) {
      return NextResponse.json(
        { error: magicCheck.code, message: magicCheck.message },
        { status: 400 },
      );
    }

    // 6. Hitung SHA-256 & cek deduplikasi AudioAsset (hanya reuse jika bukan URL Cloudinary lama)
    const sha256Hash = createHash('sha256').update(buffer).digest('hex');

    const baseTitle =
      (typeof rawTitle === 'string' && rawTitle.trim()) ||
      file.name.replace(/\.[^.]+$/, '').trim() ||
      'Custom Audio';

    const existingAudio = await prisma.audioAsset.findUnique({
      where: { sha256Hash },
      select: {
        id: true,
        title: true,
        artist: true,
        publicId: true,
        secureUrl: true,
      },
    });

    const canReuseExisting =
      existingAudio !== null &&
      existingAudio.secureUrl.trim() !== '' &&
      !existingAudio.secureUrl.includes('cloudinary.com');

    let finalUrl: string;
    let finalKey: string;
    let finalTitle = baseTitle;
    let finalArtist: string | null = null;
    let deduplicated = false;

    if (canReuseExisting) {
      finalUrl = existingAudio.secureUrl;
      finalKey = existingAudio.publicId;
      finalTitle = existingAudio.title || baseTitle;
      finalArtist = existingAudio.artist ?? null;
      deduplicated = true;
    } else {
      const uploaded = await uploadAudioToR2({
        buffer,
        fileName: file.name,
        contentType: validation.contentType,
        folder: 'audio/custom',
      });
      finalUrl = uploaded.url;
      finalKey = uploaded.key;

      await prisma.audioAsset.upsert({
        where: { sha256Hash },
        update: {
          publicId: finalKey,
          secureUrl: finalUrl,
        },
        create: {
          title: baseTitle.slice(0, 180),
          artist: null,
          sha256Hash,
          publicId: finalKey,
          secureUrl: finalUrl,
          isPublicLibrary: false,
        },
      });
    }

    // 6. Catat ke OrderAsset (aman meski publicId sudah dipakai order lain: cek dulu sebelum upsert)
    const existingOrderAsset = await prisma.orderAsset.findUnique({
      where: { publicId: finalKey },
      select: { id: true, orderId: true },
    });

    if (!existingOrderAsset) {
      await prisma.orderAsset.create({
        data: {
          orderId: order.id,
          slotKey,
          publicId: finalKey,
          secureUrl: finalUrl,
          resourceType: 'audio',
          bytes: buffer.byteLength,
        },
      });
    } else if (existingOrderAsset.orderId === order.id) {
      await prisma.orderAsset.update({
        where: { id: existingOrderAsset.id },
        data: {
          slotKey,
          secureUrl: finalUrl,
          resourceType: 'audio',
          bytes: buffer.byteLength,
        },
      });
    }

    const origin = getRequestOrigin(request);
    return NextResponse.json(
      {
        deduplicated,
        audio: {
          source: 'custom' as const,
          title: finalTitle,
          artist: finalArtist,
          publicId: finalKey,
          secureUrl: toPlayableAudioUrl(finalUrl, origin),
          sha256Hash,
          resourceType: 'audio',
          bytes: buffer.byteLength,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('[UPLOAD_AUDIO_R2_ERROR]', error);
    return NextResponse.json(
      {
        error: 'UPLOAD_AUDIO_FAILED',
        message: 'Gagal mengunggah file audio ke Cloudflare R2.',
      },
      { status: 500 },
    );
  }
}
