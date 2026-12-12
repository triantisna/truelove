import 'dotenv/config';

import { createHash } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';

import { Prisma, PrismaClient } from '../generated/prisma/client';
import {
  extractAudioExtension,
  inferAudioContentType,
  isAllowedAudioExtension,
  r2Ready,
  uploadAudioToR2,
} from '../lib/r2';

const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    'DIRECT_URL atau DATABASE_URL wajib tersedia untuk menjalankan migrasi musik ke R2.',
  );
}

if (!r2Ready()) {
  throw new Error(
    'Konfigurasi Cloudflare R2 (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, R2_PUBLIC_URL) belum lengkap.',
  );
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

type MigratedAudio = {
  url: string;
  key: string;
  sha256Hash: string;
  bytes: number;
  reused: boolean;
};

const migratedUrlCache = new Map<string, MigratedAudio>();

function isCloudinaryUrl(value: unknown): value is string {
  return typeof value === 'string' && value.toLowerCase().includes('cloudinary.com');
}

function deriveFileName(
  sourceUrl: string,
  titleHint: string | null | undefined,
  contentType: string,
): string {
  let ext = '';
  try {
    const pathname = new URL(sourceUrl).pathname;
    const rawExt = extractAudioExtension(pathname);
    if (isAllowedAudioExtension(rawExt)) {
      ext = rawExt;
    }
  } catch {
    // Abaikan jika URL gagal diparse
  }

  if (!ext) {
    const lowerMime = contentType.toLowerCase();
    if (lowerMime.includes('wav')) ext = 'wav';
    else if (lowerMime.includes('ogg')) ext = 'ogg';
    else if (
      lowerMime.includes('m4a') ||
      lowerMime.includes('mp4') ||
      lowerMime.includes('aac')
    ) {
      ext = 'm4a';
    } else {
      ext = 'mp3';
    }
  }

  const base =
    titleHint?.trim() ||
    sourceUrl.split('/').pop()?.split('?')[0]?.replace(/\.[^.]+$/, '') ||
    'audio-track';

  return `${base}.${ext}`;
}

async function migrateAudioUrlToR2(params: {
  sourceUrl: string;
  titleHint?: string | null;
  folder: 'audio/catalog' | 'audio/websites' | 'audio/custom';
}): Promise<MigratedAudio> {
  const normalizedSource = params.sourceUrl.trim();
  const cached = migratedUrlCache.get(normalizedSource);
  if (cached) {
    return { ...cached, reused: true };
  }

  const response = await fetch(normalizedSource);
  if (!response.ok) {
    throw new Error(
      `Gagal mengunduh audio (${response.status} ${response.statusText}) dari ${normalizedSource}`,
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.byteLength === 0) {
    throw new Error(`File audio kosong dari ${normalizedSource}`);
  }

  const headerContentType = response.headers.get('content-type') || '';
  const fileName = deriveFileName(
    normalizedSource,
    params.titleHint,
    headerContentType,
  );
  const contentType = inferAudioContentType(fileName, headerContentType);
  const sha256Hash = createHash('sha256').update(buffer).digest('hex');

  // Cek apakah sudah ada AudioAsset ber-hash sama yang sudah memakai R2
  const existingR2Asset = await prisma.audioAsset.findUnique({
    where: { sha256Hash },
    select: { publicId: true, secureUrl: true },
  });

  if (
    existingR2Asset &&
    existingR2Asset.secureUrl &&
    !isCloudinaryUrl(existingR2Asset.secureUrl)
  ) {
    const reusedResult: MigratedAudio = {
      url: existingR2Asset.secureUrl,
      key: existingR2Asset.publicId,
      sha256Hash,
      bytes: buffer.byteLength,
      reused: true,
    };
    migratedUrlCache.set(normalizedSource, reusedResult);
    return reusedResult;
  }

  const uploaded = await uploadAudioToR2({
    buffer,
    fileName,
    contentType,
    folder: params.folder,
  });

  const result: MigratedAudio = {
    url: uploaded.url,
    key: uploaded.key,
    sha256Hash,
    bytes: uploaded.bytes,
    reused: false,
  };

  migratedUrlCache.set(normalizedSource, result);
  return result;
}

async function main() {
  console.log('=== Migrasi Audio Cloudinary -> Cloudflare R2 ===');
  console.log(`Target R2 Public URL: ${process.env.R2_PUBLIC_URL}`);

  const summary = {
    musicFound: 0,
    musicMigrated: 0,
    audioAssetsFound: 0,
    audioAssetsMigrated: 0,
    websitesUpdated: 0,
    orderAssetsMigrated: 0,
    ordersUpdated: 0,
    websiteMediaMigrated: 0,
    r2UploadedObjects: 0,
    errors: [] as string[],
  };

  // 1. Migrasi tabel bank musik admin (`Music`)
  const cloudinaryMusics = await prisma.music.findMany({
    where: {
      url: { contains: 'cloudinary.com', mode: 'insensitive' },
    },
    orderBy: { createdAt: 'asc' },
  });

  summary.musicFound = cloudinaryMusics.length;
  console.log(`\n[1/6] Tabel Music: ditemukan ${cloudinaryMusics.length} lagu Cloudinary.`);

  for (const track of cloudinaryMusics) {
    try {
      const migrated = await migrateAudioUrlToR2({
        sourceUrl: track.url,
        titleHint: track.title,
        folder: 'audio/catalog',
      });

      if (!migrated.reused) summary.r2UploadedObjects += 1;

      await prisma.music.update({
        where: { id: track.id },
        data: {
          url: migrated.url,
          publicId: migrated.key,
        },
      });

      await prisma.audioAsset.upsert({
        where: { sha256Hash: migrated.sha256Hash },
        update: {
          title: track.title,
          publicId: migrated.key,
          secureUrl: migrated.url,
          isPublicLibrary: true,
        },
        create: {
          title: track.title,
          sha256Hash: migrated.sha256Hash,
          publicId: migrated.key,
          secureUrl: migrated.url,
          isPublicLibrary: true,
        },
      });

      summary.musicMigrated += 1;
      console.log(
        `  ✓ Music "${track.title}" -> ${migrated.url}${migrated.reused ? ' (reused)' : ''}`,
      );
    } catch (error) {
      const msg = `Music "${track.title}" (${track.id}): ${
        error instanceof Error ? error.message : String(error)
      }`;
      summary.errors.push(msg);
      console.error(`  ✗ ${msg}`);
    }
  }

  // 2. Migrasi tabel `AudioAsset` yang masih menunjuk Cloudinary
  const cloudinaryAudioAssets = await prisma.audioAsset.findMany({
    where: {
      secureUrl: { contains: 'cloudinary.com', mode: 'insensitive' },
    },
    orderBy: { createdAt: 'asc' },
  });

  summary.audioAssetsFound = cloudinaryAudioAssets.length;
  console.log(
    `\n[2/6] Tabel AudioAsset: ditemukan ${cloudinaryAudioAssets.length} record Cloudinary.`,
  );

  for (const asset of cloudinaryAudioAssets) {
    try {
      const migrated = await migrateAudioUrlToR2({
        sourceUrl: asset.secureUrl,
        titleHint: asset.title,
        folder: asset.isPublicLibrary ? 'audio/catalog' : 'audio/custom',
      });

      if (!migrated.reused) summary.r2UploadedObjects += 1;

      await prisma.audioAsset.update({
        where: { id: asset.id },
        data: {
          secureUrl: migrated.url,
          publicId: migrated.key,
        },
      });

      summary.audioAssetsMigrated += 1;
      console.log(
        `  ✓ AudioAsset "${asset.title}" -> ${migrated.url}${migrated.reused ? ' (reused)' : ''}`,
      );
    } catch (error) {
      const msg = `AudioAsset "${asset.title}" (${asset.id}): ${
        error instanceof Error ? error.message : String(error)
      }`;
      summary.errors.push(msg);
      console.error(`  ✗ ${msg}`);
    }
  }

  // 3. Migrasi kolom JSON `Website.content` (backgroundMusic / music / background_music)
  const allWebsites = await prisma.website.findMany({
    select: {
      id: true,
      slug: true,
      content: true,
    },
  });

  console.log(
    `\n[3/6] Tabel Website: memeriksa ${allWebsites.length} website untuk URL musik Cloudinary...`,
  );

  const musicContentKeys = [
    'backgroundMusic',
    'music',
    'background_music',
    'musicUrl',
  ] as const;

  for (const website of allWebsites) {
    if (
      !website.content ||
      typeof website.content !== 'object' ||
      Array.isArray(website.content)
    ) {
      continue;
    }

    const contentRecord = {
      ...(website.content as Record<string, unknown>),
    };
    let changed = false;

    for (const key of musicContentKeys) {
      const val = contentRecord[key];
      if (!isCloudinaryUrl(val)) continue;

      try {
        const migrated = await migrateAudioUrlToR2({
          sourceUrl: val,
          titleHint: `${website.slug}-${key}`,
          folder: 'audio/websites',
        });

        if (!migrated.reused) summary.r2UploadedObjects += 1;
        contentRecord[key] = migrated.url;
        changed = true;
        console.log(
          `  ✓ Website "/${website.slug}" (${key}) -> ${migrated.url}${migrated.reused ? ' (reused)' : ''}`,
        );
      } catch (error) {
        const msg = `Website "/${website.slug}" (${key}): ${
          error instanceof Error ? error.message : String(error)
        }`;
        summary.errors.push(msg);
        console.error(`  ✗ ${msg}`);
      }
    }

    if (changed) {
      await prisma.website.update({
        where: { id: website.id },
        data: {
          content: contentRecord as Prisma.InputJsonValue,
        },
      });
      summary.websitesUpdated += 1;
    }
  }

  // 4. Migrasi `OrderAsset` khusus audio/video Cloudinary
  const cloudinaryOrderAssets = await prisma.orderAsset.findMany({
    where: {
      resourceType: { in: ['audio', 'video'] },
      secureUrl: { contains: 'cloudinary.com', mode: 'insensitive' },
    },
  });

  console.log(
    `\n[4/6] Tabel OrderAsset (audio): ditemukan ${cloudinaryOrderAssets.length} record Cloudinary.`,
  );

  for (const oa of cloudinaryOrderAssets) {
    try {
      const migrated = await migrateAudioUrlToR2({
        sourceUrl: oa.secureUrl,
        titleHint: `order-${oa.orderId}-${oa.slotKey}`,
        folder: 'audio/custom',
      });

      if (!migrated.reused) summary.r2UploadedObjects += 1;

      await prisma.orderAsset.update({
        where: { id: oa.id },
        data: {
          secureUrl: migrated.url,
          publicId: migrated.key,
          resourceType: 'audio',
        },
      });

      summary.orderAssetsMigrated += 1;
      console.log(`  ✓ OrderAsset (${oa.id}) -> ${migrated.url}`);
    } catch (error) {
      const msg = `OrderAsset (${oa.id}): ${
        error instanceof Error ? error.message : String(error)
      }`;
      summary.errors.push(msg);
      console.error(`  ✗ ${msg}`);
    }
  }

  // 5. Migrasi `Order.submissionData` yang menyimpan URL audio Cloudinary
  const ordersWithSubmission = await prisma.order.findMany({
    where: {
      submissionData: { not: Prisma.DbNull },
    },
    select: {
      id: true,
      submissionData: true,
    },
  });

  console.log(
    `\n[5/6] Tabel Order.submissionData: memeriksa ${ordersWithSubmission.length} pesanan...`,
  );

  for (const order of ordersWithSubmission) {
    if (
      !order.submissionData ||
      typeof order.submissionData !== 'object' ||
      Array.isArray(order.submissionData)
    ) {
      continue;
    }

    const dataRecord = {
      ...(order.submissionData as Record<string, unknown>),
    };
    let changed = false;

    for (const key of ['backgroundMusic', 'music'] as const) {
      const val = dataRecord[key];
      if (isCloudinaryUrl(val)) {
        try {
          const migrated = await migrateAudioUrlToR2({
            sourceUrl: val,
            titleHint: `order-${order.id}`,
            folder: 'audio/custom',
          });
          if (!migrated.reused) summary.r2UploadedObjects += 1;
          dataRecord[key] = migrated.url;
          changed = true;
        } catch (error) {
          summary.errors.push(
            `Order (${order.id}) ${key}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      } else if (
        typeof val === 'object' &&
        val !== null &&
        !Array.isArray(val)
      ) {
        const audioObj = { ...(val as Record<string, unknown>) };
        const candidateUrl =
          typeof audioObj.secureUrl === 'string'
            ? audioObj.secureUrl
            : typeof audioObj.url === 'string'
              ? audioObj.url
              : '';
        if (isCloudinaryUrl(candidateUrl)) {
          try {
            const migrated = await migrateAudioUrlToR2({
              sourceUrl: candidateUrl,
              titleHint:
                typeof audioObj.title === 'string'
                  ? audioObj.title
                  : `order-${order.id}`,
              folder: 'audio/custom',
            });
            if (!migrated.reused) summary.r2UploadedObjects += 1;
            audioObj.secureUrl = migrated.url;
            audioObj.publicId = migrated.key;
            if ('url' in audioObj) audioObj.url = migrated.url;
            dataRecord[key] = audioObj;
            changed = true;
          } catch (error) {
            summary.errors.push(
              `Order (${order.id}) ${key}: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          }
        }
      }
    }

    if (changed) {
      await prisma.order.update({
        where: { id: order.id },
        data: {
          submissionData: dataRecord as Prisma.InputJsonValue,
        },
      });
      summary.ordersUpdated += 1;
      console.log(`  ✓ Order (${order.id}) submissionData diperbarui ke R2.`);
    }
  }

  // 6. Migrasi `WebsiteMedia` bertipe AUDIO jika ada
  const cloudinaryWebsiteAudio = await prisma.websiteMedia.findMany({
    where: {
      type: 'AUDIO',
      url: { contains: 'cloudinary.com', mode: 'insensitive' },
    },
  });

  console.log(
    `\n[6/6] Tabel WebsiteMedia (AUDIO): ditemukan ${cloudinaryWebsiteAudio.length} record Cloudinary.`,
  );

  for (const media of cloudinaryWebsiteAudio) {
    try {
      const migrated = await migrateAudioUrlToR2({
        sourceUrl: media.url,
        titleHint: `website-${media.websiteId}-${media.fieldKey}`,
        folder: 'audio/websites',
      });

      if (!migrated.reused) summary.r2UploadedObjects += 1;

      await prisma.websiteMedia.update({
        where: { id: media.id },
        data: {
          url: migrated.url,
          publicId: migrated.key,
        },
      });

      summary.websiteMediaMigrated += 1;
      console.log(`  ✓ WebsiteMedia (${media.id}) -> ${migrated.url}`);
    } catch (error) {
      const msg = `WebsiteMedia (${media.id}): ${
        error instanceof Error ? error.message : String(error)
      }`;
      summary.errors.push(msg);
      console.error(`  ✗ ${msg}`);
    }
  }

  // Verifikasi akhir: pastikan sisa URL Cloudinary di audio = 0
  const [remainingMusic, remainingAudioAssets, remainingOrderAudio] =
    await Promise.all([
      prisma.music.count({
        where: { url: { contains: 'cloudinary.com', mode: 'insensitive' } },
      }),
      prisma.audioAsset.count({
        where: {
          secureUrl: { contains: 'cloudinary.com', mode: 'insensitive' },
        },
      }),
      prisma.orderAsset.count({
        where: {
          resourceType: { in: ['audio', 'video'] },
          secureUrl: { contains: 'cloudinary.com', mode: 'insensitive' },
        },
      }),
    ]);

  console.log('\n=== Ringkasan Migrasi Musik ke Cloudflare R2 ===');
  console.log(`- Tabel Music dipindahkan       : ${summary.musicMigrated} / ${summary.musicFound}`);
  console.log(`- Tabel AudioAsset dipindahkan  : ${summary.audioAssetsMigrated} / ${summary.audioAssetsFound}`);
  console.log(`- Website.content diperbarui    : ${summary.websitesUpdated}`);
  console.log(`- OrderAsset (audio) dipindahkan: ${summary.orderAssetsMigrated}`);
  console.log(`- Order.submissionData diperbarui: ${summary.ordersUpdated}`);
  console.log(`- WebsiteMedia (AUDIO) dipindah : ${summary.websiteMediaMigrated}`);
  console.log(`- Total file baru diunggah ke R2: ${summary.r2UploadedObjects}`);
  console.log(
    `- Sisa URL Cloudinary (Music / AudioAsset / OrderAsset): ${remainingMusic} / ${remainingAudioAssets} / ${remainingOrderAudio}`,
  );

  if (summary.errors.length > 0) {
    console.error(`\nTerdapat ${summary.errors.length} error:`);
    for (const err of summary.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error('[MIGRATE_MUSIC_TO_R2_FATAL]', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
