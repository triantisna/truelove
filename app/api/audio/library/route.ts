import { NextResponse } from 'next/server';

import { prisma } from '@/lib/prisma';
import { getRequestOrigin, toPlayableAudioUrl } from '@/lib/r2';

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
export async function GET(request: Request) {
  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const origin = getRequestOrigin(request);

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
      if (!item.secureUrl) continue;
      const playableUrl = toPlayableAudioUrl(item.secureUrl, origin);
      if (seenUrls.has(playableUrl)) continue;
      seenUrls.add(playableUrl);
      tracks.push({
        id: item.id,
        title: item.title,
        artist: item.artist,
        secureUrl: playableUrl,
        publicId: item.publicId,
        source: 'audio_asset',
      });
    }

    for (const item of legacyMusic) {
      if (!item.url) continue;
      const playableUrl = toPlayableAudioUrl(item.url, origin);
      if (seenUrls.has(playableUrl)) continue;
      seenUrls.add(playableUrl);
      tracks.push({
        id: item.id,
        title: item.title,
        artist: null,
        secureUrl: playableUrl,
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
