import { NextResponse } from 'next/server';

import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export type PublicAudioLibraryTrack = {
  id: string;
  title: string;
  artist: string | null;
  secureUrl: string;
  publicId: string;
  source: 'audio_asset' | 'music';
};

/**
 * GET /api/audio/library
 * Mengambil daftar lagu publik (isPublicLibrary: true) dari tabel AudioAsset,
 * sekaligus menggabungkan koleksi Music admin yang belum masuk AudioAsset agar selalu sinkron.
 */
export async function GET() {
  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const [audioAssets, legacyMusic] = await Promise.all([
      prisma.audioAsset.findMany({
        where: { isPublicLibrary: true },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          title: true,
          artist: true,
          secureUrl: true,
          publicId: true,
        },
      }),
      prisma.music.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          title: true,
          url: true,
          publicId: true,
        },
      }),
    ]);

    const seenUrls = new Set<string>();
    const tracks: PublicAudioLibraryTrack[] = [];

    for (const item of audioAssets) {
      if (!item.secureUrl || seenUrls.has(item.secureUrl)) continue;
      seenUrls.add(item.secureUrl);
      tracks.push({
        id: item.id,
        title: item.title,
        artist: item.artist,
        secureUrl: item.secureUrl,
        publicId: item.publicId,
        source: 'audio_asset',
      });
    }

    for (const item of legacyMusic) {
      if (!item.url || seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      tracks.push({
        id: item.id,
        title: item.title,
        artist: null,
        secureUrl: item.url,
        publicId: item.publicId ?? '',
        source: 'music',
      });
    }

    return NextResponse.json({ tracks });
  } catch (error) {
    console.error('[AUDIO_LIBRARY_ERROR]', error);
    return NextResponse.json(
      { error: 'AUDIO_LIBRARY_FETCH_FAILED' },
      { status: 500 },
    );
  }
}
