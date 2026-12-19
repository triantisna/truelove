import { NextResponse } from 'next/server';
import { z } from 'zod';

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
 * Jika sudah ada di R2, kembalikan URL & metadata existing tanpa perlu upload ulang.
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

    const existing = await prisma.audioAsset.findUnique({
      where: { sha256Hash: parsed.data.sha256Hash },
      select: {
        id: true,
        title: true,
        artist: true,
        publicId: true,
        secureUrl: true,
      },
    });

    if (!existing || existing.secureUrl.includes('cloudinary.com')) {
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
