import { NextResponse } from 'next/server';
import { z } from 'zod';

import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { getRequestOrigin, toPlayableAudioUrl } from '@/lib/r2';

export const runtime = 'nodejs';

const checkHashSchema = z.object({
  sha256Hash: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-f0-9]{64}$/),
  submissionToken: z.string().trim().min(12).max(128).optional(),
});

/**
 * POST /api/audio/check-hash
 * Memeriksa apakah file audio dengan SHA-256 hash identik sudah tersimpan di AudioAsset (R2).
 * - Admin (`role === 'ADMIN'`): boleh cek seluruh pustaka & audio kustom tanpa submissionToken.
 * - Pembeli dengan `submissionToken` valid (`PAID_AWAITING_SUBMISSION` & `allowCustomAudio`):
 *   boleh cek seluruh AudioAsset (termasuk deduplikasi audio kustom).
 * - Pemanggil publik tanpa token valid: dibatasi hanya pada `isPublicLibrary: true`.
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
    const parsed = checkHashSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'INVALID_SHA256_HASH' },
        { status: 400 },
      );
    }

    let isAdmin = false;
    try {
      const session = await auth();
      isAdmin = session?.user?.role === 'ADMIN';
    } catch {
      // Aman diabaikan untuk request publik tanpa sesi
    }

    let canCheckPrivateAssets = isAdmin;

    if (!canCheckPrivateAssets && parsed.data.submissionToken) {
      const order = await prisma.order.findUnique({
        where: { submissionToken: parsed.data.submissionToken },
        select: {
          orderStatus: true,
          allowCustomAudio: true,
        },
      });

      canCheckPrivateAssets = Boolean(
        order &&
          order.orderStatus === 'PAID_AWAITING_SUBMISSION' &&
          order.allowCustomAudio,
      );
    }

    const existing = await prisma.audioAsset.findUnique({
      where: { sha256Hash: parsed.data.sha256Hash },
      select: {
        id: true,
        title: true,
        artist: true,
        publicId: true,
        secureUrl: true,
        isPublicLibrary: true,
      },
    });

    if (
      !existing ||
      existing.secureUrl.includes('cloudinary.com') ||
      (!canCheckPrivateAssets && !existing.isPublicLibrary)
    ) {
      return NextResponse.json({ exists: false });
    }

    const origin = getRequestOrigin(request);
    return NextResponse.json({
      exists: true,
      id: existing.id,
      title: existing.title,
      artist: existing.artist,
      publicId: existing.publicId,
      secureUrl: toPlayableAudioUrl(existing.secureUrl, origin),
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
    }

    console.error('[AUDIO_CHECK_HASH_ERROR]', error);
    return NextResponse.json(
      { error: 'AUDIO_HASH_CHECK_FAILED' },
      { status: 500 },
    );
  }
}
