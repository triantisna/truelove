import { prisma } from '@/lib/prisma';
import { getTemplateById } from '@/config/templates';
import { parseTimestampToSeconds } from '@/lib/audio-timestamp';
import {
  calculateWebsiteExpiry,
  isWebsiteExpired,
} from '@/lib/package-expiry';
import { enforcePackagePermissions } from '@/lib/package-permissions';
import { toCanonicalR2AudioUrl, toPlayableAudioUrl } from '@/lib/r2';

import {
  getWebsiteBySlug as getMockWebsiteBySlug,
  mockWebsites,
} from '@/lib/mock-data';

import type { JsonValue, WebsiteInput } from '@/lib/validation';
import type { Prisma } from '@/generated/prisma/client';

import type { WebsiteRecord, WebsiteStatus } from '@/types/website';

function normalizeStatus(status: string): WebsiteStatus {
  return status.toLowerCase() as WebsiteStatus;
}

function isPublicWebsite(website: WebsiteRecord, now = new Date()): boolean {
  if (website.status !== 'published') {
    return false;
  }

  return !isWebsiteExpired(website.expiresAt, now);
}

function getStringContent(content: Record<string, any>, key: string): string {
  const value = content[key];

  return typeof value === 'string' ? value : '';
}

function isValidAudioUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith('/');
}

function rehydrateMediaIntoContent(
  rawContent: Record<string, any>,
  mediaRows: any[],
  templateKey?: string,
): Record<string, any> {
  if (!mediaRows || mediaRows.length === 0) {
    return rawContent;
  }

  const template = templateKey ? getTemplateById(templateKey) : undefined;
  const multipleKeys = new Set(
    (template?.schema.fields ?? [])
      .filter((field) => field.type === 'media' && field.multiple === true)
      .map((field) => field.key),
  );

  const grouped = new Map<
    string,
    Array<{
      url: string;
      publicId?: string;
      resourceType: string;
      caption?: string;
      sortOrder: number;
    }>
  >();

  const sortedMedia = [...mediaRows].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
  );

  for (const item of sortedMedia) {
    if (!item.fieldKey || !item.url) continue;
    const list = grouped.get(item.fieldKey) ?? [];
    list.push({
      url: item.url,
      ...(item.publicId ? { publicId: item.publicId } : {}),
      resourceType:
        typeof item.type === 'string' ? item.type.toLowerCase() : 'image',
      ...(item.caption ? { caption: item.caption } : {}),
      sortOrder: item.sortOrder ?? list.length,
    });
    grouped.set(item.fieldKey, list);
  }

  const hydrated = { ...rawContent };
  for (const [fieldKey, items] of grouped.entries()) {
    // Jangan timpa bila data legacy sudah menyimpan media langsung di content
    if (hydrated[fieldKey] !== undefined && hydrated[fieldKey] !== null) {
      continue;
    }
    const isMultiple = multipleKeys.has(fieldKey) || items.length > 1;
    hydrated[fieldKey] = isMultiple ? items : items[0];
  }

  return hydrated;
}

function toWebsiteRecord(row: any, baseUrl?: string): WebsiteRecord {
  const templateKey = row.template?.key ?? row.templateId;
  const hydratedContent = rehydrateMediaIntoContent(
    (row.content ?? {}) as Record<string, any>,
    row.media ?? [],
    templateKey,
  );

  const allowMusic = row.package ? row.package.allowMusic !== false : true;
  const rawContentMusic =
    getStringContent(hydratedContent, 'backgroundMusic') ||
    getStringContent(hydratedContent, 'music');

  const rawResolvedMusicUrl = allowMusic
    ? (row.music?.url ??
      (isValidAudioUrl(rawContentMusic) ? rawContentMusic.trim() : ''))
    : '';

  const resolvedMusicUrl = rawResolvedMusicUrl
    ? toPlayableAudioUrl(rawResolvedMusicUrl, baseUrl)
    : '';

  const resolvedMusicStartTime = allowMusic
    ? parseTimestampToSeconds(
        hydratedContent.musicStartTime as string | number | null | undefined,
      )
    : 0;

  const content: Record<string, any> = {
    ...hydratedContent,
    ...(resolvedMusicUrl ||
    hydratedContent.backgroundMusic !== undefined ||
    !allowMusic
      ? { backgroundMusic: resolvedMusicUrl }
      : {}),
    ...(resolvedMusicStartTime > 0
      ? { musicStartTime: resolvedMusicStartTime }
      : {}),
  };

  return {
    id: row.id,

    slug: row.slug,

    templateId: templateKey,

    packageId: row.package?.key ?? row.packageId,

    /*
     * These fields are kept as normalized
     * compatibility fields.
     *
     * Template-specific data should be read
     * from `content`.
     */
    senderName:
      getStringContent(content, 'senderName') ||
      getStringContent(content, 'sender_name'),

    receiverName:
      getStringContent(content, 'receiverName') ||
      getStringContent(content, 'receiver_name'),

    title:
      getStringContent(content, 'heroTitle') ||
      getStringContent(content, 'title'),

    message:
      getStringContent(content, 'mainMessage') ||
      getStringContent(content, 'message'),

    eventDate:
      content.eventDate?.toString?.() ??
      content.event_date?.toString?.() ??
      undefined,

    musicId: allowMusic ? (row.musicId ?? undefined) : undefined,

    music: resolvedMusicUrl
      ? {
          url: resolvedMusicUrl,
        }
      : undefined,

    musicUrl: resolvedMusicUrl,

    musicStartTime: resolvedMusicStartTime,

    theme: getStringContent(content, 'theme') || 'romantic',

    status: normalizeStatus(row.status),

    expiresAt: row.expiresAt?.toISOString?.() ?? row.expiresAt ?? undefined,

    createdAt: row.createdAt?.toISOString?.() ?? row.createdAt,

    content,

    receiverResponse:
      (row.receiverResponse as Record<string, unknown> | null) ?? null,

    media: (row.media ?? []).map((media: any) => ({
      id: media.id,
      websiteId: media.websiteId,
      type: media.type.toLowerCase(),
      url: media.url,
      publicId: media.publicId ?? undefined,
      caption: media.caption ?? undefined,
      sortOrder: media.sortOrder,
    })),
  };
}

export async function getWebsiteBySlug(
  slug: string,
  options?: { includeExpired?: boolean; baseUrl?: string },
): Promise<WebsiteRecord | null> {
  const includeExpired = options?.includeExpired === true;

  if (!prisma) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('DATABASE_NOT_CONFIGURED');
    }

    const website = await getMockWebsiteBySlug(slug);
    if (!website) return null;
    if (includeExpired) {
      return website.status === 'published' || website.status === 'expired'
        ? website
        : null;
    }
    return isPublicWebsite(website) ? website : null;
  }

  const row = await prisma.website.findFirst({
    where: includeExpired
      ? {
          slug,
          status: { in: ['PUBLISHED', 'EXPIRED'] },
        }
      : {
          slug,
          status: 'PUBLISHED',
          OR: [
            {
              expiresAt: null,
            },
            {
              expiresAt: {
                gt: new Date(),
              },
            },
          ],
        },

    include: {
      template: true,

      package: true,

      music: true,

      media: {
        orderBy: {
          sortOrder: 'asc',
        },
      },
    },
  });

  if (!row) {
    return null;
  }

  return toWebsiteRecord(row, options?.baseUrl);
}

export async function getWebsiteById(
  id: string,
  options?: { baseUrl?: string },
): Promise<WebsiteRecord | null> {
  if (!prisma) {
    throw new Error('DATABASE_NOT_CONFIGURED');
  }

  const row = await prisma.website.findUnique({
    where: {
      id,
    },

    include: {
      template: true,

      package: true,

      music: true,

      media: {
        orderBy: {
          sortOrder: 'asc',
        },
      },
    },
  });

  if (!row) {
    return null;
  }

  return toWebsiteRecord(row, options?.baseUrl);
}

export async function listWebsites(): Promise<WebsiteRecord[]> {
  if (!prisma) {
    return mockWebsites;
  }

  const rows = await prisma.website.findMany({
    orderBy: {
      createdAt: 'desc',
    },

    include: {
      template: true,

      package: true,

      music: true,

      media: {
        orderBy: {
          sortOrder: 'asc',
        },
      },
    },
  });

  return rows.map((row) => toWebsiteRecord(row));
}

export async function websiteStats() {
  if (!prisma) {
    return {
      total: mockWebsites.length,

      published: mockWebsites.filter((site) => site.status === 'published')
        .length,

      draft: mockWebsites.filter((site) => site.status === 'draft').length,

      preview: mockWebsites.filter((site) => site.status === 'preview').length,

      mode: 'mock' as const,
    };
  }

  const [total, published, draft, preview] = await Promise.all([
    prisma.website.count(),

    prisma.website.count({
      where: {
        status: 'PUBLISHED',
      },
    }),

    prisma.website.count({
      where: {
        status: 'DRAFT',
      },
    }),

    prisma.website.count({
      where: {
        status: 'PREVIEW',
      },
    }),
  ]);

  return {
    total,
    published,
    draft,
    preview,

    mode: 'database' as const,
  };
}

function buildWebsiteContent(
  input: WebsiteInput,
  resolvedMusicUrl: string,
) {
  return {
    ...(input.content ?? {}),

    /*
     * New template schema fields
     * take priority over legacy fields.
     */
    senderName: input.content?.senderName ?? input.senderName,

    receiverName: input.content?.receiverName ?? input.receiverName,

    heroTitle: input.content?.heroTitle ?? input.title,

    mainMessage: input.content?.mainMessage ?? input.message ?? '',

    ...(input.content?.openingText !== undefined
      ? {
          openingText: input.content.openingText,
        }
      : {}),

    ...(input.content?.closingText !== undefined
      ? {
          closingText: input.content.closingText,
        }
      : {}),

    ...(input.content?.heroImage !== undefined
      ? {
          heroImage: input.content.heroImage,
        }
      : {}),

    ...(input.content?.gallery !== undefined
      ? {
          gallery: input.content.gallery,
        }
      : {}),

    ...(input.content?.closingImage !== undefined
      ? {
          closingImage: input.content.closingImage,
        }
      : {}),

    backgroundMusic: resolvedMusicUrl,

    musicStartTime: parseTimestampToSeconds(
      input.musicStartTime ??
        (input.content?.musicStartTime as string | number | null | undefined),
    ),

    ...(input.eventDate
      ? {
          eventDate: input.eventDate,
        }
      : {}),

    theme: input.content?.theme ?? input.theme ?? 'romantic',
  };
}

async function resolveMusicSelection(
  input: WebsiteInput,
  allowMusic: boolean,
): Promise<{ musicId: string | null; musicUrl: string }> {
  if (!allowMusic || !prisma) {
    return { musicId: null, musicUrl: '' };
  }

  const rawContentBg =
    typeof input.content?.backgroundMusic === 'string'
      ? input.content.backgroundMusic.trim()
      : '';

  const candidateMusicId =
    input.musicId?.trim() ||
    (rawContentBg && !isValidAudioUrl(rawContentBg) ? rawContentBg : '');

  if (candidateMusicId) {
    const musicRecord = await prisma.music.findUnique({
      where: { id: candidateMusicId },
      select: { id: true, url: true },
    });

    if (musicRecord) {
      return {
        musicId: musicRecord.id,
        musicUrl: musicRecord.url,
      };
    }
  }

  if (isValidAudioUrl(rawContentBg)) {
    return { musicId: null, musicUrl: toCanonicalR2AudioUrl(rawContentBg) };
  }

  if (isValidAudioUrl(input.musicUrl)) {
    return {
      musicId: null,
      musicUrl: toCanonicalR2AudioUrl(input.musicUrl.trim()),
    };
  }

  return { musicId: null, musicUrl: '' };
}

type MediaContentValue = {
  url: string;
  publicId: string;
  resourceType?: string;
  caption?: string;
};

type ExtractedMedia = MediaContentValue & {
  fieldKey: string;
  sortOrder: number;
};

function isMediaContentValue(value: JsonValue): value is MediaContentValue {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  return (
    typeof value.url === 'string' &&
    typeof value.publicId === 'string' &&
    value.url.length > 0 &&
    value.publicId.length > 0
  );
}

function getMediaType(resourceType?: string): 'IMAGE' | 'VIDEO' | 'AUDIO' {
  if (resourceType === 'video') {
    return 'VIDEO';
  }

  if (resourceType === 'audio') {
    return 'AUDIO';
  }

  return 'IMAGE';
}

function extractMedia(content: Record<string, JsonValue>): {
  content: Record<string, JsonValue>;
  media: ExtractedMedia[];
} {
  const contentWithoutMedia = { ...content };
  const media: ExtractedMedia[] = [];

  for (const [fieldKey, value] of Object.entries(content)) {
    const values = Array.isArray(value)
      ? value.filter(isMediaContentValue)
      : isMediaContentValue(value)
        ? [value]
        : [];

    const isMediaField =
      values.length > 0 &&
      (isMediaContentValue(value) ||
        (Array.isArray(value) && values.length === value.length));

    if (!isMediaField) {
      continue;
    }

    delete contentWithoutMedia[fieldKey];

    values.forEach((item, index) => {
      media.push({
        fieldKey,
        url: item.url,
        publicId: item.publicId,
        resourceType: item.resourceType,
        caption: item.caption,
        sortOrder: index,
      });
    });
  }

  return {
    content: contentWithoutMedia,
    media,
  };
}

export async function createWebsite(
  rawInput: WebsiteInput,
): Promise<WebsiteRecord> {
  if (!prisma) {
    throw new Error('DATABASE_NOT_CONFIGURED');
  }

  const input = enforcePackagePermissions(rawInput);

  const [template, packageRecord] = await Promise.all([
    prisma.template.findUnique({
      where: {
        key: input.templateId,
      },
    }),

    prisma.package.findUnique({
      where: {
        key: input.packageId,
      },
    }),
  ]);

  if (!template) {
    throw new Error('TEMPLATE_NOT_SEEDED');
  }

  if (!packageRecord) {
    throw new Error('PACKAGE_NOT_SEEDED');
  }

  const statusMap = {
    draft: 'DRAFT',
    preview: 'PREVIEW',
    published: 'PUBLISHED',
  } as const;

  const resolvedMusic = await resolveMusicSelection(
    input,
    packageRecord.allowMusic,
  );

  const { content: contentWithoutMedia, media } = extractMedia(
    input.content ?? {},
  );
  const content = buildWebsiteContent(
    {
      ...input,
      content: contentWithoutMedia,
    },
    resolvedMusic.musicUrl,
  );

  const resolvedExpiresAt = input.expiresAt
    ? new Date(input.expiresAt)
    : calculateWebsiteExpiry(packageRecord.key);

  const row = await prisma.website.create({
    data: {
      slug: input.slug,

      templateId: template.id,

      packageId: packageRecord.id,

      musicId: resolvedMusic.musicId,

      content: content as Prisma.InputJsonValue,

      status: statusMap[input.status],

      expiresAt: resolvedExpiresAt,

      publishedAt: input.status === 'published' ? new Date() : null,

      ...(media.length > 0
        ? {
            media: {
              create: media.map((item) => ({
                fieldKey: item.fieldKey,
                type: getMediaType(item.resourceType),
                url: item.url,
                publicId: item.publicId,
                caption: item.caption,
                sortOrder: item.sortOrder,
              })),
            },
          }
        : {}),
    },

    include: {
      template: true,

      package: true,

      music: true,

      media: {
        orderBy: {
          sortOrder: 'asc',
        },
      },
    },
  });

  return toWebsiteRecord(row);
}

export async function updateWebsiteWithMeta(
  id: string,
  rawInput: WebsiteInput,
): Promise<{ website: WebsiteRecord; previousSlug: string | null }> {
  if (!prisma) {
    throw new Error('DATABASE_NOT_CONFIGURED');
  }

  const input = enforcePackagePermissions(rawInput);

  const [existing, template, packageRecord] = await Promise.all([
    prisma.website.findUnique({
      where: { id },
      select: {
        id: true,
        slug: true,
        publishedAt: true,
        expiresAt: true,
      },
    }),
    prisma.template.findUnique({
      where: { key: input.templateId },
      select: { id: true },
    }),
    prisma.package.findUnique({
      where: { key: input.packageId },
      select: { id: true, key: true, allowMusic: true },
    }),
  ]);

  if (!existing) {
    throw new Error('WEBSITE_NOT_FOUND');
  }

  if (!template) {
    throw new Error('TEMPLATE_NOT_SEEDED');
  }

  if (!packageRecord) {
    throw new Error('PACKAGE_NOT_SEEDED');
  }

  const statusMap = {
    draft: 'DRAFT',
    preview: 'PREVIEW',
    published: 'PUBLISHED',
  } as const;

  const resolvedMusic = await resolveMusicSelection(
    input,
    packageRecord.allowMusic,
  );

  const { content: contentWithoutMedia, media } = extractMedia(
    input.content ?? {},
  );

  // Lalu gabungkan sisa contentnya
  const content = buildWebsiteContent(
    {
      ...input,
      content: contentWithoutMedia,
    },
    resolvedMusic.musicUrl,
  );

  const shouldPublish = input.status === 'published';
  const resolvedExpiresAt =
    input.expiresAt !== undefined
      ? input.expiresAt
        ? new Date(input.expiresAt)
        : null
      : shouldPublish && !existing.expiresAt
        ? calculateWebsiteExpiry(packageRecord.key)
        : existing.expiresAt;

  // Eksekusi update dalam satu operasi Prisma atomic
  const row = await prisma.website.update({
    where: { id },
    data: {
      slug: input.slug,
      templateId: template.id,
      packageId: packageRecord.id,
      musicId: resolvedMusic.musicId,
      content: content as Prisma.InputJsonValue,
      status: statusMap[input.status],
      expiresAt: resolvedExpiresAt,
      publishedAt: shouldPublish ? (existing.publishedAt ?? new Date()) : null,

      // Simpan media terbaru saat edit
      media: {
        deleteMany: {},
        ...(media.length > 0
          ? {
              create: media.map((item) => ({
                fieldKey: item.fieldKey,
                type: getMediaType(item.resourceType),
                url: item.url,
                publicId: item.publicId,
                caption: item.caption,
                sortOrder: item.sortOrder,
              })),
            }
          : {}),
      },
    },

    include: {
      template: true,
      package: true,
      music: true,
      media: {
        orderBy: {
          sortOrder: 'asc',
        },
      },
    },
  });

  return {
    website: toWebsiteRecord(row),
    previousSlug: existing.slug,
  };
}

export async function updateWebsite(
  id: string,
  rawInput: WebsiteInput,
): Promise<WebsiteRecord> {
  const { website } = await updateWebsiteWithMeta(id, rawInput);
  return website;
}

export async function deleteWebsite(id: string) {
  if (!prisma) {
    throw new Error('DATABASE_NOT_CONFIGURED');
  }

  // Berkat onDelete: Cascade di schema.prisma,
  // menghapus Website otomatis menghapus baris di tabel WebsiteMedia dan Order.
  const deleted = await prisma.website.delete({
    where: { id },
  });
  return deleted;
}
