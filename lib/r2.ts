import { randomBytes } from 'node:crypto';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

export const ALLOWED_R2_AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'ogg'] as const;
export type AllowedAudioExtension = (typeof ALLOWED_R2_AUDIO_EXTENSIONS)[number];

export const MAX_R2_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB

const AUDIO_EXTENSION_TO_CONTENT_TYPE: Record<AllowedAudioExtension, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
};

const ALLOWED_AUDIO_MIME_TYPES = new Set([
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

type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicUrl: string;
};

function readR2Config(): R2Config | null {
  const accountId = process.env['R2_ACCOUNT_ID']?.trim() ?? '';
  const accessKeyId = process.env['R2_ACCESS_KEY_ID']?.trim() ?? '';
  const secretAccessKey = process.env['R2_SECRET_ACCESS_KEY']?.trim() ?? '';
  const bucketName = process.env['R2_BUCKET_NAME']?.trim() ?? '';
  const publicUrl = (process.env['R2_PUBLIC_URL']?.trim() ?? '').replace(
    /\/+$/,
    '',
  );

  if (
    !accountId ||
    !accessKeyId ||
    !secretAccessKey ||
    !bucketName ||
    !publicUrl
  ) {
    return null;
  }

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicUrl,
  };
}

let cachedClientKey = '';
let cachedS3Client: S3Client | null = null;

function getR2Client(config: R2Config): S3Client {
  const clientKey = `${config.accountId}:${config.accessKeyId}`;
  if (cachedS3Client && cachedClientKey === clientKey) {
    return cachedS3Client;
  }

  cachedS3Client = new S3Client({
    region: 'auto',
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
  cachedClientKey = clientKey;
  return cachedS3Client;
}

export function r2Ready(): boolean {
  return readR2Config() !== null;
}

export function getR2PublicUrlPrefix(): string {
  return (process.env['R2_PUBLIC_URL']?.trim() ?? '').replace(/\/+$/, '');
}

export function isR2AudioUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  const prefix = getR2PublicUrlPrefix();
  if (prefix && trimmed.startsWith(`${prefix}/`)) {
    return true;
  }
  return /^https:\/\/[^/]+\.r2\.dev\//i.test(trimmed);
}

export function extractAudioExtension(fileName: string): string {
  const clean = fileName.trim().toLowerCase().split('?')[0] ?? '';
  const lastDot = clean.lastIndexOf('.');
  if (lastDot < 0 || lastDot === clean.length - 1) return '';
  return clean.slice(lastDot + 1);
}

export function isAllowedAudioExtension(
  ext: string,
): ext is AllowedAudioExtension {
  return (ALLOWED_R2_AUDIO_EXTENSIONS as readonly string[]).includes(ext);
}

export function inferAudioContentType(
  fileName: string,
  mimeType?: string | null,
): string {
  const normalizedMime = (mimeType ?? '').trim().toLowerCase().split(';')[0];
  if (normalizedMime && ALLOWED_AUDIO_MIME_TYPES.has(normalizedMime)) {
    if (normalizedMime === 'video/mp4') return 'audio/mp4';
    if (normalizedMime === 'audio/mp3') return 'audio/mpeg';
    return normalizedMime;
  }

  const ext = extractAudioExtension(fileName);
  if (isAllowedAudioExtension(ext)) {
    return AUDIO_EXTENSION_TO_CONTENT_TYPE[ext];
  }

  return 'audio/mpeg';
}

export function validateAudioFileInput(input: {
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
}): { ok: true; contentType: string; extension: AllowedAudioExtension } | {
  ok: false;
  code: string;
  message: string;
} {
  const fileName = (input.fileName ?? '').trim();
  const lowerName = fileName.toLowerCase();
  const lowerMime = (input.mimeType ?? '').trim().toLowerCase().split(';')[0];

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

  const ext = extractAudioExtension(lowerName);
  if (!ext || !isAllowedAudioExtension(ext)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_AUDIO_FORMAT',
      message:
        'Format audio tidak didukung. Gunakan file .mp3, .wav, .m4a, atau .ogg.',
    };
  }

  if (
    lowerMime &&
    lowerMime !== 'application/octet-stream' &&
    !ALLOWED_AUDIO_MIME_TYPES.has(lowerMime)
  ) {
    return {
      ok: false,
      code: 'UNSUPPORTED_AUDIO_MIME',
      message:
        'Tipe MIME audio tidak valid. Gunakan file .mp3, .wav, .m4a, atau .ogg.',
    };
  }

  if (typeof input.fileSize === 'number') {
    if (input.fileSize <= 0) {
      return {
        ok: false,
        code: 'EMPTY_AUDIO_FILE',
        message: 'File audio kosong.',
      };
    }

    if (input.fileSize > MAX_R2_AUDIO_BYTES) {
      return {
        ok: false,
        code: 'AUDIO_TOO_LARGE',
        message: 'Ukuran file audio maksimal 15 MB.',
      };
    }
  }

  return {
    ok: true,
    extension: ext,
    contentType: inferAudioContentType(fileName, lowerMime),
  };
}

function sanitizeAudioFileName(
  fileName: string,
  contentType?: string,
): string {
  const cleanName = fileName.trim().split('/').pop() ?? 'audio';
  const rawExt = extractAudioExtension(cleanName);

  let ext: AllowedAudioExtension = 'mp3';
  if (isAllowedAudioExtension(rawExt)) {
    ext = rawExt;
  } else if (contentType) {
    const normalized = contentType.toLowerCase();
    if (normalized.includes('wav')) ext = 'wav';
    else if (normalized.includes('ogg')) ext = 'ogg';
    else if (
      normalized.includes('m4a') ||
      normalized.includes('mp4') ||
      normalized.includes('aac')
    ) {
      ext = 'm4a';
    }
  }

  const baseName = cleanName
    .replace(/\.[^.]+$/, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

  return `${baseName || 'track'}.${ext}`;
}

function sanitizeFolder(folder: string): string {
  const cleaned = folder
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9/_-]+/g, '-');
  return cleaned || 'audio';
}

export type UploadAudioToR2Params = {
  buffer: Buffer | Uint8Array;
  fileName: string;
  contentType?: string;
  folder?: string;
};

export type UploadAudioToR2Result = {
  url: string;
  key: string;
  contentType: string;
  bytes: number;
};

export async function uploadAudioToR2({
  buffer,
  fileName,
  contentType,
  folder = 'audio',
}: UploadAudioToR2Params): Promise<UploadAudioToR2Result> {
  const config = readR2Config();
  if (!config) {
    throw new Error('R2_NOT_CONFIGURED');
  }

  const resolvedContentType = inferAudioContentType(fileName, contentType);
  const safeFileName = sanitizeAudioFileName(fileName, resolvedContentType);
  const safeFolder = sanitizeFolder(folder);
  const uniquePrefix = `${Date.now()}-${randomBytes(4).toString('hex')}`;
  const key = `${safeFolder}/${uniquePrefix}-${safeFileName}`.replace(
    /^\/+/,
    '',
  );

  const client = getR2Client(config);

  await client.send(
    new PutObjectCommand({
      Bucket: config.bucketName,
      Key: key,
      Body: buffer,
      ContentType: resolvedContentType,
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );

  const url = `${config.publicUrl}/${key}`;

  return {
    url,
    key,
    contentType: resolvedContentType,
    bytes: buffer.byteLength,
  };
}
