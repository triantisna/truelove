import { revalidatePath } from 'next/cache';

import type { Prisma } from '@/generated/prisma/client';
import { parseTimestampToSeconds } from '@/lib/audio-timestamp';
import { calculateWebsiteExpiry } from '@/lib/package-expiry';
import { resolveOrderTemplateSchema } from '@/lib/order-submission';
import { prisma } from '@/lib/prisma';
import { generateUniqueWebsiteSlug } from '@/lib/slug';

type NormalizedMediaRow = {
  fieldKey: string;
  url: string;
  publicId: string;
  caption?: string;
  sortOrder: number;
};

function isMediaObject(
  value: unknown,
): value is {
  publicId: string;
  secureUrl?: string;
  url?: string;
  resourceType?: string;
  caption?: string;
} {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  const hasUrl =
    (typeof obj.secureUrl === 'string' && obj.secureUrl.length > 0) ||
    (typeof obj.url === 'string' && obj.url.length > 0);
  return typeof obj.publicId === 'string' && obj.publicId.length > 0 && hasUrl;
}

function extractAudioUrl(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : '';
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (typeof obj.secureUrl === 'string' && /^https?:\/\//i.test(obj.secureUrl)) {
      return obj.secureUrl.trim();
    }
    if (typeof obj.url === 'string' && /^https?:\/\//i.test(obj.url)) {
      return obj.url.trim();
    }
  }
  return '';
}

function getStringField(
  data: Record<string, unknown>,
  key: string,
  fallback = '',
): string {
  const val = data[key];
  return typeof val === 'string' && val.trim() !== '' ? val.trim() : fallback;
}

/**
 * Menjembatani data Order (`submissionData`, `desiredSlug`, `templateId`, `packageTier`)
 * menjadi record `Website` (beserta `WebsiteMedia` dan musik) yang siap dibuka di
 * `/admin/websites/[id]/edit`, lalu menautkan `Order.websiteId`.
 */
export async function syncOrderToWebsite(orderId: string): Promise<{
  websiteId: string;
  slug: string;
}> {
  if (!prisma) {
    throw new Error('DATABASE_NOT_CONFIGURED');
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      template: true,
      package: true,
      website: {
        select: {
          id: true,
          slug: true,
          expiresAt: true,
        },
      },
      assets: {
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  if (!order) {
    throw new Error('ORDER_NOT_FOUND');
  }

  // 1. Resolusi Template
  let templateRecord = order.template;
  if (!templateRecord) {
    const occasionSlug = order.occasion
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    templateRecord =
      (await prisma.template.findFirst({
        where: { category: occasionSlug, status: 'ACTIVE' },
        orderBy: { sortOrder: 'asc' },
      })) ??
      (await prisma.template.findUnique({ where: { key: 'love-letter-01' } })) ??
      (await prisma.template.findFirst({
        where: { status: 'ACTIVE' },
        orderBy: { sortOrder: 'asc' },
      }));
  }

  if (!templateRecord) {
    throw new Error('TEMPLATE_NOT_SEEDED');
  }

  // 2. Resolusi Package
  const packageRecord =
    order.package ??
    (await prisma.package.findUnique({ where: { key: order.packageTier } })) ??
    (await prisma.package.findUnique({ where: { key: 'template-basic' } })) ??
    (await prisma.package.findFirst({
      where: { active: true },
      orderBy: { sortOrder: 'asc' },
    }));

  if (!packageRecord) {
    throw new Error('PACKAGE_NOT_SEEDED');
  }

  const submissionData =
    order.submissionData &&
    typeof order.submissionData === 'object' &&
    !Array.isArray(order.submissionData)
      ? (order.submissionData as Record<string, unknown>)
      : {};

  const schema = resolveOrderTemplateSchema(
    templateRecord.key,
    templateRecord.schema,
  );

  // 3. Petakan konten teks, tanggal, foto (WebsiteMedia), dan musik
  const websiteContent: Record<string, unknown> = {};
  const websiteMediaRows: NormalizedMediaRow[] = [];
  let resolvedAudioUrl = '';
  let musicRequestText = getStringField(
    submissionData,
    'musicRequestText',
    getStringField(submissionData, 'audioRequestNote', ''),
  );

  const mediaFieldKeys = new Set(
    schema.fields.filter((f) => f.type === 'media').map((f) => f.key),
  );
  const musicFieldKeys = new Set(
    schema.fields
      .filter((f) => f.type === 'music' || f.key === 'backgroundMusic')
      .map((f) => f.key),
  );

  for (const [key, rawVal] of Object.entries(submissionData)) {
    if (rawVal === undefined || rawVal === null) continue;

    if (musicFieldKeys.has(key) || key === 'backgroundMusic' || key === 'selectedAudio') {
      const url = extractAudioUrl(rawVal);
      if (url) {
        resolvedAudioUrl = url;
      } else if (typeof rawVal === 'string' && rawVal.trim()) {
        if (!musicRequestText) {
          musicRequestText = rawVal.trim();
        }
      }
      continue;
    }

    if (mediaFieldKeys.has(key)) {
      const items = Array.isArray(rawVal)
        ? rawVal.filter(isMediaObject)
        : isMediaObject(rawVal)
          ? [rawVal]
          : [];
      items.forEach((item, index) => {
        const url = (item.secureUrl ?? item.url ?? '').trim();
        if (!url) return;
        websiteMediaRows.push({
          fieldKey: key,
          url,
          publicId: item.publicId,
          caption:
            typeof item.caption === 'string' && item.caption.trim()
              ? item.caption.trim()
              : undefined,
          sortOrder: index,
        });
      });
      continue;
    }

    if (typeof rawVal === 'string') {
      websiteContent[key] = rawVal;
    }
  }

  // Fallback jika media hanya tercatat di OrderAsset namun belum masuk submissionData
  if (websiteMediaRows.length === 0 && order.assets.length > 0) {
    order.assets
      .filter((asset) => asset.resourceType === 'image')
      .forEach((asset, index) => {
        websiteMediaRows.push({
          fieldKey: asset.slotKey,
          url: asset.secureUrl,
          publicId: asset.publicId,
          sortOrder: index,
        });
      });
  }

  if (!resolvedAudioUrl) {
    const uploadedAudioAsset = order.assets.find(
      (asset) => asset.resourceType === 'audio' || asset.resourceType === 'video',
    );
    if (uploadedAudioAsset) {
      resolvedAudioUrl = uploadedAudioAsset.secureUrl;
    }
  }

  // Pastikan field inti yang dibaca EditWebsiteForm & WebsiteRenderer selalu terisi rapi
  const senderName = getStringField(
    websiteContent,
    'senderName',
    order.customerName || 'Pengirim',
  );
  const receiverName = getStringField(
    websiteContent,
    'receiverName',
    'Kamu',
  );
  const heroTitle = getStringField(
    websiteContent,
    'heroTitle',
    templateRecord.name,
  );
  const mainMessage = getStringField(websiteContent, 'mainMessage', '');

  websiteContent.senderName = senderName;
  websiteContent.receiverName = receiverName;
  websiteContent.heroTitle = heroTitle;
  websiteContent.mainMessage = mainMessage;
  websiteContent.theme = 'romantic';
  websiteContent.packageTier = order.packageTier;

  // Cocokkan URL musik dengan tabel Music (jika berasal dari pustaka Music)
  let resolvedMusicId: string | null = null;
  if (resolvedAudioUrl) {
    const matchedMusic = await prisma.music.findFirst({
      where: { url: resolvedAudioUrl },
      select: { id: true },
    });
    if (matchedMusic) {
      resolvedMusicId = matchedMusic.id;
    }
    websiteContent.backgroundMusic = resolvedAudioUrl;
  } else {
    websiteContent.backgroundMusic = '';
  }

  // Teruskan catatan request lagu & waktu mulai musik pembeli ke konten Website
  if (musicRequestText) {
    websiteContent.musicRequestText = musicRequestText;
  }

  const musicStartTime = parseTimestampToSeconds(
    submissionData.musicStartTime as string | number | null | undefined,
  );
  websiteContent.musicStartTime = musicStartTime;

  // 4. Sanitasi & pastikan slug unik
  const fallbackSeed =
    receiverName && receiverName !== 'Kamu'
      ? `${senderName}-${receiverName}`
      : order.customerName || 'hadiah-truelove';

  const finalSlug = await generateUniqueWebsiteSlug(
    order.desiredSlug || order.website?.slug,
    fallbackSeed,
    order.websiteId ?? undefined,
  );

  // 5. Create atau Update record Website
  let websiteId: string;
  let websiteSlug: string;

  if (order.websiteId && order.website) {
    const updated = await prisma.website.update({
      where: { id: order.websiteId },
      data: {
        slug: finalSlug,
        templateId: templateRecord.id,
        packageId: packageRecord.id,
        musicId: resolvedMusicId,
        content: websiteContent as Prisma.InputJsonValue,
        ...(order.website.expiresAt
          ? {}
          : { expiresAt: calculateWebsiteExpiry(packageRecord.key) }),
        media: {
          deleteMany: {},
          ...(websiteMediaRows.length > 0
            ? {
                create: websiteMediaRows.map((item) => ({
                  fieldKey: item.fieldKey,
                  type: 'IMAGE',
                  url: item.url,
                  publicId: item.publicId,
                  caption: item.caption,
                  sortOrder: item.sortOrder,
                })),
              }
            : {}),
        },
      },
      select: {
        id: true,
        slug: true,
      },
    });
    websiteId = updated.id;
    websiteSlug = updated.slug;
  } else {
    const created = await prisma.website.create({
      data: {
        slug: finalSlug,
        templateId: templateRecord.id,
        packageId: packageRecord.id,
        musicId: resolvedMusicId,
        content: websiteContent as Prisma.InputJsonValue,
        status: 'DRAFT',
        expiresAt: calculateWebsiteExpiry(packageRecord.key),
        ...(websiteMediaRows.length > 0
          ? {
              media: {
                create: websiteMediaRows.map((item) => ({
                  fieldKey: item.fieldKey,
                  type: 'IMAGE',
                  url: item.url,
                  publicId: item.publicId,
                  caption: item.caption,
                  sortOrder: item.sortOrder,
                })),
              },
            }
          : {}),
      },
      select: {
        id: true,
        slug: true,
      },
    });
    websiteId = created.id;
    websiteSlug = created.slug;
  }

  // 6. Tautkan websiteId & desiredSlug ke Order
  await prisma.order.update({
    where: { id: order.id },
    data: {
      websiteId,
      desiredSlug: websiteSlug,
    },
  });

  revalidatePath('/admin/orders');
  revalidatePath('/admin/websites');
  revalidatePath(`/admin/websites/${websiteId}/edit`);

  return { websiteId, slug: websiteSlug };
}
