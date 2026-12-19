import { randomBytes } from 'node:crypto';

import { packages } from '@/config/packages';
import { getTemplateById } from '@/config/templates';
import { parseTimestampToSeconds } from '@/lib/audio-timestamp';
import { CORE_TEXT_FIELD_KEYS } from '@/lib/package-permissions';
import {
  isR2AudioUrl,
  toCanonicalR2AudioUrl,
  toPlayableAudioUrl,
} from '@/lib/r2';
import type { TemplateField, TemplateSchema } from '@/types/template';

export const ALLOWED_IMAGE_FORMATS = [
  'jpg',
  'jpeg',
  'png',
  'webp',
  'heic',
] as const;

export const ALLOWED_AUDIO_FORMATS = ['mp3', 'wav', 'm4a', 'ogg'] as const;

export const ALLOWED_IMAGE_FORMATS_CSV = ALLOWED_IMAGE_FORMATS.join(',');
export const ALLOWED_AUDIO_FORMATS_CSV = ALLOWED_AUDIO_FORMATS.join(',');

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/vnd.wave',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/ogg',
  'application/ogg',
  'video/mp4',
]);

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_SUBMISSION_JSON_BYTES = 64 * 1024; // 64 KB
export const UPLOAD_REPLACEMENT_TOLERANCE = 5;

export const IMAGE_INCOMING_TRANSFORMATION = 'q_auto:best,f_auto';

export type UploadSlotType = 'image' | 'audio';

export type SubmittedMediaItem = {
  publicId: string;
  secureUrl: string;
  resourceType: string;
  bytes?: number;
  caption?: string;
};

export type PublicOrderAsset = {
  slotKey: string;
  publicId: string;
  secureUrl: string;
  resourceType: string;
  bytes: number;
};

export type SubmittedAudioItem = {
  source: 'library' | 'custom';
  title?: string;
  artist?: string | null;
  publicId?: string;
  secureUrl: string;
  sha256Hash?: string;
  resourceType?: string;
  bytes?: number;
};

export type PublicOrderSubmissionDTO = {
  submissionToken: string;
  desiredSlug: string | null;
  websiteSlug: string | null;
  customerName: string;
  occasion: string;
  orderStatus: string;
  paymentStatus: string;
  packageTier: string;
  packageName: string;
  allowText: boolean;
  allowCustomAudio: boolean;
  maxPhotos: number;
  templateKey: string | null;
  templateName: string | null;
  schema: TemplateSchema;
  submissionData: Record<string, unknown> | null;
  assets: PublicOrderAsset[];
};

const FALLBACK_SUBMISSION_SCHEMA: TemplateSchema = {
  fields: [
    {
      key: 'senderName',
      label: 'Nama Pengirim',
      type: 'text',
      required: true,
      placeholder: 'Nama kamu',
    },
    {
      key: 'receiverName',
      label: 'Nama Penerima',
      type: 'text',
      required: true,
      placeholder: 'Nama pasangan / penerima',
    },
    {
      key: 'heroTitle',
      label: 'Judul Utama',
      type: 'text',
      required: false,
      placeholder: 'Judul spesial untuk halaman hadiah',
    },
    {
      key: 'eventDate',
      label: 'Tanggal Spesial',
      type: 'date',
      required: false,
    },
    {
      key: 'mainMessage',
      label: 'Pesan Utama',
      type: 'textarea',
      required: false,
      placeholder: 'Tulis pesan tulus yang ingin ditampilkan...',
    },
    {
      key: 'heroPhoto',
      label: 'Foto Kenangan',
      type: 'media',
      multiple: true,
      required: false,
      description: 'Unggah foto kenangan sesuai kuota paket.',
    },
    {
      key: 'backgroundMusic',
      label: 'Musik Latar',
      type: 'music',
      required: false,
    },
  ],
};

export function generateSubmissionToken(): string {
  return randomBytes(12).toString('hex');
}

export const SHARED_AUDIO_FOLDER = 'truelove/audio';
export const R2_AUDIO_PREFIX = 'audio/';

export function getOrderAssetFolder(orderId: string): string {
  return `truelove/orders/${orderId}`;
}

export function isR2AudioPublicId(publicId: string): boolean {
  if (!publicId.startsWith(R2_AUDIO_PREFIX)) return false;
  if (publicId.includes('..')) return false;
  return publicId.length > R2_AUDIO_PREFIX.length;
}

export function isSharedAudioPublicId(publicId: string): boolean {
  const prefix = `${SHARED_AUDIO_FOLDER}/`;
  if (!publicId.startsWith(prefix)) return false;
  if (publicId.includes('..')) return false;
  return publicId.length > prefix.length;
}

export function isPublicIdOwnedByOrder(
  publicId: string,
  orderId: string,
): boolean {
  const prefix = `${getOrderAssetFolder(orderId)}/`;
  if (!publicId.startsWith(prefix)) return false;
  if (publicId.includes('..')) return false;
  return publicId.length > prefix.length;
}

export function getOrderUploadQuotaLimit(maxPhotos: number): number {
  const safeMax = Number.isFinite(maxPhotos) && maxPhotos > 0 ? maxPhotos : 5;
  return safeMax + UPLOAD_REPLACEMENT_TOLERANCE;
}

export function resolvePackageQuota(
  packageKey: string | null | undefined,
  allowMusicFallback = false,
): {
  packageTier: string;
  maxPhotos: number;
  allowCustomAudio: boolean;
  allowText: boolean;
} {
  const normalizedKey = (packageKey ?? 'template-basic').trim().toLowerCase();
  const staticPkg = packages.find((pkg) => pkg.id === normalizedKey);

  const allowText = staticPkg ? staticPkg.allowText : false;
  const allowCustomAudio = staticPkg
    ? staticPkg.allowMusic
    : allowMusicFallback;

  let maxPhotos = 5;
  switch (normalizedKey) {
    case 'template-basic':
      maxPhotos = 5;
      break;
    case 'template-text':
      maxPhotos = 8;
      break;
    case 'template-music':
      maxPhotos = 5;
      break;
    case 'paket-murah':
      maxPhotos = 10;
      break;
    case 'paket-effort':
      maxPhotos = 20;
      break;
    default:
      maxPhotos = 5;
      break;
  }

  return {
    packageTier: normalizedKey || 'template-basic',
    maxPhotos,
    allowCustomAudio,
    allowText,
  };
}

function extractExtension(fileName: string): string {
  const clean = fileName.trim().toLowerCase();
  const lastDot = clean.lastIndexOf('.');
  if (lastDot < 0 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot + 1);
}

export function validateUploadFileMeta(input: {
  slotType: UploadSlotType;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
}): { ok: true } | { ok: false; code: string; message: string } {
  const { slotType, fileName, mimeType, fileSize } = input;
  const lowerName = (fileName ?? '').trim().toLowerCase();
  const lowerMime = (mimeType ?? '').trim().toLowerCase();

  // Hard block SVG and dangerous active-content formats regardless of slotType
  if (
    lowerName.endsWith('.svg') ||
    lowerName.endsWith('.svgz') ||
    lowerMime.includes('svg') ||
    lowerMime.includes('html') ||
    lowerMime.includes('javascript')
  ) {
    return {
      ok: false,
      code: 'SVG_AND_SCRIPT_BLOCKED',
      message: 'Format SVG atau berkas skrip tidak diizinkan demi keamanan.',
    };
  }

  if (slotType === 'image') {
    if (lowerName) {
      const ext = extractExtension(lowerName);
      if (
        !ext ||
        !(ALLOWED_IMAGE_FORMATS as readonly string[]).includes(ext)
      ) {
        return {
          ok: false,
          code: 'UNSUPPORTED_IMAGE_FORMAT',
          message: `Format foto tidak didukung. Gunakan: ${ALLOWED_IMAGE_FORMATS.join(', ').toUpperCase()}.`,
        };
      }
    }

    if (lowerMime && !ALLOWED_IMAGE_MIMES.has(lowerMime)) {
      return {
        ok: false,
        code: 'UNSUPPORTED_IMAGE_MIME',
        message: 'Tipe file gambar tidak valid atau tidak diizinkan.',
      };
    }

    if (typeof fileSize === 'number' && fileSize > MAX_IMAGE_BYTES) {
      return {
        ok: false,
        code: 'IMAGE_TOO_LARGE',
        message: 'Ukuran foto maksimal 15 MB per file.',
      };
    }

    return { ok: true };
  }

  // Audio validation
  if (lowerName) {
    const ext = extractExtension(lowerName);
    if (!ext || !(ALLOWED_AUDIO_FORMATS as readonly string[]).includes(ext)) {
      return {
        ok: false,
        code: 'UNSUPPORTED_AUDIO_FORMAT',
        message: 'Format audio tidak didukung. Gunakan MP3, WAV, M4A, atau OGG.',
      };
    }
  }

  if (lowerMime && !ALLOWED_AUDIO_MIMES.has(lowerMime)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_AUDIO_MIME',
      message: 'Tipe file audio tidak valid. Gunakan MP3, WAV, M4A, atau OGG.',
    };
  }

  if (typeof fileSize === 'number' && fileSize > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      code: 'AUDIO_TOO_LARGE',
      message: 'Ukuran file audio maksimal 15 MB.',
    };
  }

  return { ok: true };
}

function isTemplateField(value: unknown): value is TemplateField {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.key === 'string' &&
    typeof candidate.label === 'string' &&
    typeof candidate.type === 'string' &&
    ['text', 'textarea', 'date', 'media', 'music'].includes(candidate.type)
  );
}

export function resolveOrderTemplateSchema(
  templateKey?: string | null,
  dbSchema?: unknown,
): TemplateSchema {
  if (templateKey) {
    const staticTemplate = getTemplateById(templateKey);
    if (staticTemplate?.schema?.fields?.length) {
      return staticTemplate.schema;
    }
  }

  if (
    typeof dbSchema === 'object' &&
    dbSchema !== null &&
    'fields' in dbSchema &&
    Array.isArray((dbSchema as { fields?: unknown }).fields)
  ) {
    const validFields = (dbSchema as { fields: unknown[] }).fields.filter(
      isTemplateField,
    );
    if (validFields.length > 0) {
      return { fields: validFields };
    }
  }

  return FALLBACK_SUBMISSION_SCHEMA;
}

export function isSubmissionFieldEditable(
  field: TemplateField,
  options: { allowText: boolean; allowCustomAudio: boolean },
): boolean {
  // Dropdown pustaka lagu bawaan tersedia untuk semua paket;
  // izin `allowCustomAudio` mengontrol tab upload file sendiri (.mp3/.m4a).
  if (field.type === 'music' || field.key === 'backgroundMusic') {
    return true;
  }

  if (field.type === 'media' || field.type === 'date') {
    return true;
  }

  if (CORE_TEXT_FIELD_KEYS.has(field.key)) {
    return true;
  }

  if (field.type === 'text' || field.type === 'textarea') {
    return options.allowText;
  }

  return true;
}

function normalizeAudioSelection(
  value: unknown,
  orderId: string,
  allowCustomAudio: boolean,
): SubmittedAudioItem | string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim().slice(0, 500);
    return trimmed || null;
  }

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  const secureUrl =
    typeof record.secureUrl === 'string'
      ? record.secureUrl.trim()
      : typeof record.url === 'string'
        ? record.url.trim()
        : '';

  if (!secureUrl || (!/^https?:\/\//i.test(secureUrl) && !secureUrl.startsWith('/api/audio/stream/'))) {
    return null;
  }

  const publicId =
    typeof record.publicId === 'string' ? record.publicId.trim() : '';
  const source: 'library' | 'custom' =
    record.source === 'custom' ? 'custom' : 'library';

  if (source === 'custom') {
    if (!allowCustomAudio) return null;
    if (
      publicId &&
      !isR2AudioPublicId(publicId) &&
      !isSharedAudioPublicId(publicId) &&
      !isPublicIdOwnedByOrder(publicId, orderId)
    ) {
      return null;
    }
    if (
      !isR2AudioUrl(secureUrl) &&
      !/^https:\/\/res\.cloudinary\.com\//i.test(secureUrl)
    ) {
      return null;
    }
  }

  const canonicalSecureUrl = toCanonicalR2AudioUrl(secureUrl);

  const title =
    typeof record.title === 'string'
      ? record.title.trim().slice(0, 180)
      : undefined;
  const artist =
    typeof record.artist === 'string'
      ? record.artist.trim().slice(0, 120)
      : null;
  const sha256Hash =
    typeof record.sha256Hash === 'string' &&
    /^[a-f0-9]{64}$/i.test(record.sha256Hash.trim())
      ? record.sha256Hash.trim().toLowerCase()
      : undefined;
  const bytes =
    typeof record.bytes === 'number' && Number.isFinite(record.bytes)
      ? Math.max(0, Math.round(record.bytes))
      : undefined;

  return {
    source,
    secureUrl: canonicalSecureUrl,
    ...(publicId ? { publicId } : {}),
    ...(title ? { title } : {}),
    ...(artist ? { artist } : {}),
    ...(sha256Hash ? { sha256Hash } : {}),
    resourceType: 'audio',
    ...(bytes !== undefined ? { bytes } : {}),
  };
}

function normalizeMediaItem(
  value: unknown,
  orderId: string,
): SubmittedMediaItem | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  const publicId =
    typeof record.publicId === 'string' ? record.publicId.trim() : '';
  const secureUrl =
    typeof record.secureUrl === 'string'
      ? record.secureUrl.trim()
      : typeof record.url === 'string'
        ? record.url.trim()
        : '';

  if (!publicId || !secureUrl) return null;
  if (!isPublicIdOwnedByOrder(publicId, orderId)) return null;
  if (!/^https:\/\/res\.cloudinary\.com\//i.test(secureUrl)) return null;

  const resourceType =
    typeof record.resourceType === 'string' ? record.resourceType : 'image';
  const bytes =
    typeof record.bytes === 'number' && Number.isFinite(record.bytes)
      ? Math.max(0, Math.round(record.bytes))
      : undefined;
  const caption =
    typeof record.caption === 'string'
      ? record.caption.trim().slice(0, 240)
      : undefined;

  return {
    publicId,
    secureUrl,
    resourceType,
    ...(bytes !== undefined ? { bytes } : {}),
    ...(caption ? { caption } : {}),
  };
}

export function sanitizeOrderSubmissionData(params: {
  rawInput: Record<string, unknown>;
  schema: TemplateSchema;
  orderId: string;
  maxPhotos: number;
  allowText: boolean;
  allowCustomAudio: boolean;
}):
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string; message: string } {
  const { rawInput, schema, orderId, maxPhotos, allowText, allowCustomAudio } =
    params;

  const sanitized: Record<string, unknown> = {};
  let totalPhotos = 0;

  let musicRequestText =
    typeof rawInput.musicRequestText === 'string'
      ? rawInput.musicRequestText.trim().slice(0, 500)
      : '';

  for (const field of schema.fields) {
    const editable = isSubmissionFieldEditable(field, {
      allowText,
      allowCustomAudio,
    });
    if (!editable) continue;

    const rawVal = rawInput[field.key];

    if (
      field.type === 'text' ||
      field.type === 'textarea' ||
      field.type === 'date'
    ) {
      const strVal = typeof rawVal === 'string' ? rawVal.trim() : '';
      if (field.required && !strVal) {
        return {
          ok: false,
          error: 'MISSING_REQUIRED_FIELD',
          message: `Kolom "${field.label}" wajib diisi.`,
        };
      }
      if (strVal) {
        const maxLen = field.type === 'textarea' ? 5000 : 300;
        sanitized[field.key] = strVal.slice(0, maxLen);
      }
      continue;
    }

    if (field.type === 'media') {
      if (field.multiple) {
        const list = Array.isArray(rawVal) ? rawVal : rawVal ? [rawVal] : [];
        const validItems: SubmittedMediaItem[] = [];
        for (const item of list) {
          const normalized = normalizeMediaItem(item, orderId);
          if (normalized) {
            validItems.push(normalized);
          }
        }
        totalPhotos += validItems.length;
        if (field.required && validItems.length === 0) {
          return {
            ok: false,
            error: 'MISSING_REQUIRED_MEDIA',
            message: `Slot "${field.label}" membutuhkan minimal 1 foto.`,
          };
        }
        if (validItems.length > 0) {
          sanitized[field.key] = validItems;
        }
      } else {
        const normalized = normalizeMediaItem(rawVal, orderId);
        if (normalized) {
          totalPhotos += 1;
          sanitized[field.key] = normalized;
        } else if (field.required) {
          return {
            ok: false,
            error: 'MISSING_REQUIRED_MEDIA',
            message: `Foto "${field.label}" wajib diunggah.`,
          };
        }
      }
      continue;
    }

    if (field.type === 'music') {
      const normalizedAudio = normalizeAudioSelection(
        rawVal,
        orderId,
        allowCustomAudio,
      );
      if (normalizedAudio) {
        if (
          typeof normalizedAudio === 'string' &&
          !/^https?:\/\//i.test(normalizedAudio) &&
          !musicRequestText
        ) {
          musicRequestText = normalizedAudio.slice(0, 500);
        }
        sanitized[field.key] = normalizedAudio;
      } else if (field.required && !musicRequestText) {
        return {
          ok: false,
          error: 'MISSING_REQUIRED_MUSIC',
          message: `Bagian "${field.label}" wajib diisi: pilih lagu dari pustaka, unggah file audio, atau isi request lagu untuk admin.`,
        };
      }
    }
  }

  // Izinkan pemilihan audio meski schema template tidak mendeklarasikan field `music`
  if (
    sanitized.backgroundMusic === undefined &&
    rawInput.backgroundMusic !== undefined
  ) {
    const normalizedAudio = normalizeAudioSelection(
      rawInput.backgroundMusic,
      orderId,
      allowCustomAudio,
    );
    if (normalizedAudio) {
      sanitized.backgroundMusic = normalizedAudio;
    }
  }

  if (musicRequestText) {
    sanitized.musicRequestText = musicRequestText;
  }

  const parsedMusicStartTime = parseTimestampToSeconds(
    rawInput.musicStartTime as string | number | null | undefined,
  );
  if (parsedMusicStartTime > 0) {
    sanitized.musicStartTime = parsedMusicStartTime;
  }

  if (totalPhotos > maxPhotos) {
    return {
      ok: false,
      error: 'PHOTO_QUOTA_EXCEEDED',
      message: `Jumlah foto melebihi batas kuota paket Anda (maksimal ${maxPhotos} foto).`,
    };
  }

  if (
    typeof rawInput.additionalNotes === 'string' &&
    rawInput.additionalNotes.trim()
  ) {
    sanitized.additionalNotes = rawInput.additionalNotes.trim().slice(0, 1500);
  }

  return { ok: true, data: sanitized };
}

export function toPublicOrderSubmissionDTO(
  order: {
    submissionToken: string;
    desiredSlug?: string | null;
    customerName: string;
    occasion: string;
    orderStatus: string;
    paymentStatus: string;
    packageTier: string;
    maxPhotos: number;
    allowCustomAudio: boolean;
    submissionData: unknown;
    website?: {
      slug: string;
    } | null;
    template?: {
      key: string;
      name: string;
      schema: unknown;
    } | null;
    package?: {
      key: string;
      name: string;
      allowText: boolean;
      allowMusic: boolean;
    } | null;
    assets?: Array<{
      slotKey: string;
      publicId: string;
      secureUrl: string;
      resourceType: string;
      bytes: number;
    }>;
  },
  baseUrl?: string,
): PublicOrderSubmissionDTO {
  const quota = resolvePackageQuota(
    order.package?.key ?? order.packageTier,
    order.allowCustomAudio,
  );
  const allowText =
    order.package !== undefined && order.package !== null
      ? order.package.allowText
      : quota.allowText;

  const schema = resolveOrderTemplateSchema(
    order.template?.key,
    order.template?.schema,
  );

  const rawSubmissionData =
    order.submissionData &&
    typeof order.submissionData === 'object' &&
    !Array.isArray(order.submissionData)
      ? ({ ...(order.submissionData as Record<string, unknown>) })
      : null;

  if (rawSubmissionData) {
    for (const musicKey of ['backgroundMusic', 'music'] as const) {
      const val = rawSubmissionData[musicKey];
      if (typeof val === 'string' && isR2AudioUrl(val)) {
        rawSubmissionData[musicKey] = toPlayableAudioUrl(val, baseUrl);
      } else if (
        typeof val === 'object' &&
        val !== null &&
        !Array.isArray(val)
      ) {
        const audioRec = { ...(val as Record<string, unknown>) };
        if (
          typeof audioRec.secureUrl === 'string' &&
          isR2AudioUrl(audioRec.secureUrl)
        ) {
          audioRec.secureUrl = toPlayableAudioUrl(audioRec.secureUrl, baseUrl);
          rawSubmissionData[musicKey] = audioRec;
        }
      }
    }
  }

  return {
    submissionToken: order.submissionToken,
    desiredSlug: order.desiredSlug ?? null,
    websiteSlug: order.website?.slug ?? null,
    customerName: order.customerName,
    occasion: order.occasion,
    orderStatus: order.orderStatus,
    paymentStatus: order.paymentStatus,
    packageTier: order.package?.key ?? order.packageTier,
    packageName: order.package?.name ?? order.packageTier,
    allowText,
    allowCustomAudio: order.allowCustomAudio,
    maxPhotos: order.maxPhotos,
    templateKey: order.template?.key ?? null,
    templateName: order.template?.name ?? null,
    schema,
    submissionData: rawSubmissionData,
    assets: (order.assets ?? []).map((asset) => ({
      slotKey: asset.slotKey,
      publicId: asset.publicId,
      secureUrl:
        asset.resourceType === 'audio' || asset.resourceType === 'video'
          ? toPlayableAudioUrl(asset.secureUrl, baseUrl)
          : asset.secureUrl,
      resourceType: asset.resourceType,
      bytes: asset.bytes,
    })),
  };
}
