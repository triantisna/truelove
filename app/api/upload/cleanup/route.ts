import { v2 as cloudinary } from 'cloudinary';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  isPublicIdOwnedByOrder,
  isR2AudioPublicId,
  isSharedAudioPublicId,
} from '@/lib/order-submission';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

const cleanupSchema = z.object({
  submissionToken: z.string().trim().min(12).max(128),
  oldPublicId: z.string().trim().min(1).max(300),
  resourceType: z.enum(['image', 'video', 'audio']).optional(),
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
 * POST /api/upload/cleanup
 * Menghapus asset lama di Cloudinary (`cloudinary.uploader.destroy`) dan
 * menghapus record-nya di `OrderAsset` saat pembeli mengganti/menghapus file.
 */
export async function POST(request: Request) {
  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const rawBody: unknown = await request.json();
    const parsed = cleanupSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'INVALID_CLEANUP_PAYLOAD' },
        { status: 400 },
      );
    }

    const { submissionToken, oldPublicId, resourceType } = parsed.data;

    const order = await prisma.order.findUnique({
      where: { submissionToken },
      select: {
        id: true,
        orderStatus: true,
      },
    });

    if (!order || order.orderStatus !== 'PAID_AWAITING_SUBMISSION') {
      return NextResponse.json(
        { error: 'ORDER_NOT_ELIGIBLE_FOR_CLEANUP' },
        { status: 403 },
      );
    }

    const isOrderAssetOwned = isPublicIdOwnedByOrder(oldPublicId, order.id);
    const isSharedAudio = isSharedAudioPublicId(oldPublicId);
    const isR2Audio = isR2AudioPublicId(oldPublicId);

    // Cegah penghapusan lintas-order (IDOR) dengan memeriksa kepemilikan folder order / audio
    if (!isOrderAssetOwned && !isSharedAudio && !isR2Audio) {
      return NextResponse.json(
        { error: 'ASSET_OWNERSHIP_MISMATCH' },
        { status: 403 },
      );
    }

    const existingAsset = await prisma.orderAsset.findFirst({
      where: {
        orderId: order.id,
        publicId: oldPublicId,
      },
      select: {
        id: true,
        resourceType: true,
      },
    });

    // Audio di Cloudflare R2 (`audio/...`) ter-deduplikasi lintas order melalui AudioAsset.
    // Hapus hanya keterkaitannya di OrderAsset tanpa memanggil Cloudinary destroy.
    if (isR2Audio) {
      if (existingAsset) {
        await prisma.orderAsset.delete({
          where: { id: existingAsset.id },
        });
      }

      return NextResponse.json({
        ok: true,
        deletedPublicId: oldPublicId,
        storage: 'r2',
        cloudinaryResult: 'preserved_r2_audio',
      });
    }

    const creds = getCloudinaryCredentials();
    if (!creds) {
      return NextResponse.json(
        { error: 'CLOUDINARY_NOT_CONFIGURED' },
        { status: 500 },
      );
    }

    // Audio di folder bersama `truelove/audio` dapat ter-deduplikasi lintas order melalui AudioAsset.
    // Hapus hanya keterkaitannya di OrderAsset tanpa menghapus fisik Cloudinary jika sudah tercatat di AudioAsset.
    if (isSharedAudio) {
      if (existingAsset) {
        await prisma.orderAsset.delete({
          where: { id: existingAsset.id },
        });
      }

      const referencedInAudioAssets = await prisma.audioAsset.findFirst({
        where: { publicId: oldPublicId },
        select: { id: true },
      });

      if (referencedInAudioAssets) {
        return NextResponse.json({
          ok: true,
          deletedPublicId: oldPublicId,
          cloudinaryResult: 'preserved_deduplicated_audio',
        });
      }
    }

    const resolvedType = existingAsset?.resourceType ?? resourceType ?? 'image';
    const cloudinaryResourceType =
      resolvedType === 'audio' || resolvedType === 'video' ? 'video' : 'image';

    cloudinary.config({
      cloud_name: creds.cloudName,
      api_key: creds.apiKey,
      api_secret: creds.apiSecret,
    });

    const destroyResult = await cloudinary.uploader.destroy(oldPublicId, {
      resource_type: cloudinaryResourceType,
      invalidate: true,
    });

    if (existingAsset) {
      await prisma.orderAsset.delete({
        where: { id: existingAsset.id },
      });
    }

    return NextResponse.json({
      ok: true,
      deletedPublicId: oldPublicId,
      cloudinaryResult:
        typeof destroyResult?.result === 'string'
          ? destroyResult.result
          : 'ok',
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
    }

    console.error('[UPLOAD_CLEANUP_ERROR]', error);
    return NextResponse.json(
      { error: 'UPLOAD_CLEANUP_FAILED' },
      { status: 500 },
    );
  }
}
