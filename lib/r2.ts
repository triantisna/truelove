import { randomBytes } from 'node:crypto';
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

export const ALLOWED_R2_AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'ogg'] as const;
export type AllowedAudioExtension = (typeof ALLOWED_R2_AUDIO_EXTENSIONS)[number];

export const MAX_R2_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_AUDIO_MULTIPART_BYTES = 16 * 1024 * 1024; // 16 MB (termasuk overhead multipart)
export const AUDIO_STREAM_PATH_PREFIX = '/api/audio/stream';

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

type R2S3Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
};

type R2Config = R2S3Config & {
  publicUrl: string;
};

function readR2S3Config(): R2S3Config | null {
  const accountId = process.env['R2_ACCOUNT_ID']?.trim() ?? '';
  const accessKeyId = process.env['R2_ACCESS_KEY_ID']?.trim() ?? '';
  const secretAccessKey = process.env['R2_SECRET_ACCESS_KEY']?.trim() ?? '';
  const bucketName = process.env['R2_BUCKET_NAME']?.trim() ?? '';

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName) {
    return null;
  }

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
  };
}

function readR2Config(): R2Config | null {
  const s3Config = readR2S3Config();
  const publicUrl = (process.env['R2_PUBLIC_URL']?.trim() ?? '').replace(
    /\/+$/,
    '',
  );

  if (!s3Config || !publicUrl) {
    return null;
  }

  return {
    ...s3Config,
    publicUrl,
  };
}

function assertR2S3Config(config: R2S3Config | null): R2S3Config {
  if (
    !config ||
    !config.accountId ||
    !config.accessKeyId ||
    !config.secretAccessKey ||
    !config.bucketName
  ) {
    throw new Error(
      'Missing R2 credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME)',
    );
  }
  return config;
}

let cachedClientKey = '';
let cachedS3Client: S3Client | null = null;

function getR2Client(config: R2S3Config): S3Client {
  const validConfig = assertR2S3Config(config);
  const clientKey = `${validConfig.accountId}:${validConfig.accessKeyId}`;
  if (cachedS3Client && cachedClientKey === clientKey) {
    return cachedS3Client;
  }

  // Setel seluruh opsi konfigurasi secara statis agar @aws-sdk/client-s3 tidak pernah
  // memanggil loadSharedConfigFiles / fs.readFile di runtime Cloudflare Workers.
  cachedS3Client = new S3Client({
    region: 'auto',
    endpoint: `https://${validConfig.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: validConfig.accessKeyId,
      secretAccessKey: validConfig.secretAccessKey,
    },
    forcePathStyle: true,
    useDualstackEndpoint: false,
    useFipsEndpoint: false,
    useArnRegion: false,
    defaultsMode: 'standard',
    maxAttempts: 3,
    retryMode: 'standard',
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    disableS3ExpressSessionAuth: true,
    authSchemePreference: ['sigv4'],
    sigv4aSigningRegionSet: ['auto'],
    userAgentAppId: 'truelove',
  });
  cachedClientKey = clientKey;
  return cachedS3Client;
}

export function r2Ready(): boolean {
  return readR2Config() !== null;
}

export function r2S3Ready(): boolean {
  return readR2S3Config() !== null;
}

export function getR2PublicUrlPrefix(): string {
  return (process.env['R2_PUBLIC_URL']?.trim() ?? '').replace(/\/+$/, '');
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

/**
 * Memvalidasi object key R2 agar aman dari path traversal dan hanya mengizinkan
 * berkas audio valid di bawah prefix `audio/`.
 */
export function isSafeR2AudioKey(key: string): boolean {
  const trimmed = key.trim().replace(/^\/+/, '');
  if (!trimmed.startsWith('audio/')) return false;
  if (trimmed.length <= 'audio/'.length || trimmed.length > 320) return false;
  if (trimmed.includes('..') || trimmed.includes('\\') || trimmed.includes('\0')) {
    return false;
  }
  if (/[\r\n]/.test(trimmed)) return false;

  const segments = trimmed.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    return false;
  }

  const ext = extractAudioExtension(trimmed);
  return isAllowedAudioExtension(ext);
}

function encodeObjectKeyForPath(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/**
 * Mengekstrak object key R2 (`audio/...`) dari URL `*.r2.dev` atau URL proxy `/api/audio/stream/...`.
 */
export function extractR2AudioKeyFromUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;

  // Path relatif `/api/audio/stream/audio/...`
  if (trimmed.startsWith(`${AUDIO_STREAM_PATH_PREFIX}/`)) {
    const rawKey = trimmed
      .slice(`${AUDIO_STREAM_PATH_PREFIX}/`.length)
      .split(/[?#]/)[0];
    try {
      const decoded = rawKey
        .split('/')
        .map((seg) => decodeURIComponent(seg))
        .join('/')
        .replace(/^\/+/, '');
      return isSafeR2AudioKey(decoded) ? decoded : null;
    } catch {
      return null;
    }
  }

  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname;

    // URL absolut proxy `/api/audio/stream/audio/...`
    if (pathname.startsWith(`${AUDIO_STREAM_PATH_PREFIX}/`)) {
      const rawKey = pathname.slice(`${AUDIO_STREAM_PATH_PREFIX}/`.length);
      const decoded = rawKey
        .split('/')
        .map((seg) => decodeURIComponent(seg))
        .join('/')
        .replace(/^\/+/, '');
      return isSafeR2AudioKey(decoded) ? decoded : null;
    }

    // URL publik bawaan Cloudflare R2 (`*.r2.dev`) yang sering diblokir ISP Indonesia
    if (/\.r2\.dev$/i.test(parsed.hostname)) {
      const decoded = pathname
        .replace(/^\/+/, '')
        .split('/')
        .map((seg) => decodeURIComponent(seg))
        .join('/');
      return isSafeR2AudioKey(decoded) ? decoded : null;
    }
  } catch {
    return null;
  }

  return null;
}

export function isR2AudioUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (extractR2AudioKeyFromUrl(trimmed) !== null) {
    return true;
  }
  const prefix = getR2PublicUrlPrefix();
  if (prefix && trimmed.startsWith(`${prefix}/`)) {
    return true;
  }
  return /^https:\/\/[^/]+\.r2\.dev\//i.test(trimmed);
}

/**
 * Mengambil origin aktual dari Request (mendukung localhost, Cloudflare Workers, dan Vercel).
 */
export function getRequestOrigin(request: Request): string {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || request.headers.get('host')?.trim();
  if (host) {
    const forwardedProto = request.headers
      .get('x-forwarded-proto')
      ?.split(',')[0]
      ?.trim();
    const isLocalHost =
      host.startsWith('localhost') ||
      host.startsWith('127.0.0.1') ||
      host.startsWith('[::1]');
    const proto = forwardedProto || (isLocalHost ? 'http' : 'https');
    return `${proto}://${host}`;
  }

  try {
    return new URL(request.url).origin;
  } catch {
    return '';
  }
}

/**
 * Menerjemahkan URL `*.r2.dev` (atau URL proxy stream) menjadi URL absolut same-origin
 * `${origin}/api/audio/stream/<key>` agar terhindar dari pemblokiran ISP atas `*.r2.dev`
 * sekaligus lolos filter `/^https?:\/\//i` di seluruh 48 template.
 */
export function toPlayableAudioUrl(url: string, baseUrl?: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';

  const key = extractR2AudioKeyFromUrl(trimmed);
  if (!key) {
    return trimmed;
  }

  const streamPath = `${AUDIO_STREAM_PATH_PREFIX}/${encodeObjectKeyForPath(key)}`;

  const resolvedOrigin = (
    baseUrl?.trim() ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : '') ||
    process.env['NEXT_PUBLIC_APP_URL']?.trim() ||
    ''
  ).replace(/\/+$/, '');

  return resolvedOrigin ? `${resolvedOrigin}${streamPath}` : streamPath;
}

/**
 * Mengembalikan URL proxy `/api/audio/stream/audio/...` ke bentuk kanonik `${R2_PUBLIC_URL}/audio/...`
 * sebelum disimpan ke database agar DB tidak menyimpan origin sementara (seperti `http://localhost:3000`).
 */
export function toCanonicalR2AudioUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';

  const key = extractR2AudioKeyFromUrl(trimmed);
  if (!key) {
    return trimmed;
  }

  const prefix = getR2PublicUrlPrefix();
  if (prefix) {
    return `${prefix}/${key}`;
  }

  return trimmed;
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
}):
  | { ok: true; contentType: string; extension: AllowedAudioExtension }
  | {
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

/**
 * Mengecek header Content-Length sebelum membaca body multipart (mencegah OOM di Workers).
 */
export function isMultipartBodyTooLarge(
  request: Request,
  maxBytes = MAX_AUDIO_MULTIPART_BYTES,
): boolean {
  const rawLength = request.headers.get('content-length');
  if (!rawLength) return false;
  const parsed = Number(rawLength);
  return Number.isFinite(parsed) && parsed > maxBytes;
}

/**
 * Memverifikasi magic bytes biner audio agar file non-audio (HTML/SVG/JS/biner lain)
 * yang mengganti ekstensi atau MIME header tetap ditolak di sisi server.
 */
export function verifyAudioMagicBytes(
  buffer: Buffer | Uint8Array,
  expectedExtension?: AllowedAudioExtension,
):
  | { ok: true; detectedFormat: AllowedAudioExtension }
  | { ok: false; code: string; message: string } {
  if (!buffer || buffer.byteLength < 12) {
    return {
      ok: false,
      code: 'INVALID_AUDIO_SIGNATURE',
      message: 'File terlalu kecil atau bukan berkas audio yang valid.',
    };
  }

  const b = buffer;

  // MP3: header ID3 ("ID3") atau MPEG frame sync (0xFF 0xE0..0xFF)
  const isMp3 =
    (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) ||
    (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);

  // WAV: "RIFF" (0..3) + "WAVE" (8..11)
  const isWav =
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x41 &&
    b[10] === 0x56 &&
    b[11] === 0x45;

  // M4A / MP4 ISO BMFF: "ftyp" pada offset 4..7
  const isM4a =
    b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;

  // OGG: "OggS" (0..3)
  const isOgg =
    b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53;

  let detectedFormat: AllowedAudioExtension | null = null;
  if (isMp3) detectedFormat = 'mp3';
  else if (isWav) detectedFormat = 'wav';
  else if (isM4a) detectedFormat = 'm4a';
  else if (isOgg) detectedFormat = 'ogg';

  if (!detectedFormat) {
    return {
      ok: false,
      code: 'INVALID_AUDIO_SIGNATURE',
      message:
        'Isi file tidak cocok dengan format audio valid (.mp3, .wav, .m4a, atau .ogg).',
    };
  }

  if (expectedExtension && detectedFormat !== expectedExtension) {
    return {
      ok: false,
      code: 'AUDIO_SIGNATURE_MISMATCH',
      message: `Isi file terdeteksi sebagai .${detectedFormat}, tidak sesuai dengan ekstensi .${expectedExtension}.`,
    };
  }

  return { ok: true, detectedFormat };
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
  const s3Config = assertR2S3Config(readR2S3Config());
  const publicUrl = getR2PublicUrlPrefix();
  if (!publicUrl) {
    throw new Error('Missing R2_PUBLIC_URL');
  }

  const resolvedContentType = inferAudioContentType(fileName, contentType);
  const safeFileName = sanitizeAudioFileName(fileName, resolvedContentType);
  const safeFolder = sanitizeFolder(folder);
  const uniquePrefix = `${Date.now()}-${randomBytes(4).toString('hex')}`;
  const key = `${safeFolder}/${uniquePrefix}-${safeFileName}`.replace(
    /^\/+/,
    '',
  );

  const client = getR2Client(s3Config);

  await client.send(
    new PutObjectCommand({
      Bucket: s3Config.bucketName,
      Key: key,
      Body: buffer,
      ContentType: resolvedContentType,
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );

  const url = `${publicUrl}/${key}`;

  return {
    url,
    key,
    contentType: resolvedContentType,
    bytes: buffer.byteLength,
  };
}

export type R2AudioHeadResult = {
  contentType: string;
  contentLength: number;
  etag?: string;
};

export async function headAudioObjectFromR2(
  key: string,
): Promise<R2AudioHeadResult | null> {
  const config = assertR2S3Config(readR2S3Config());
  const client = getR2Client(config);

  try {
    const res = await client.send(
      new HeadObjectCommand({
        Bucket: config.bucketName,
        Key: key,
      }),
    );

    return {
      contentType: res.ContentType || inferAudioContentType(key),
      contentLength: typeof res.ContentLength === 'number' ? res.ContentLength : 0,
      etag: res.ETag,
    };
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } })
      ?.$metadata?.httpStatusCode;
    const name = (err as { name?: string })?.name;
    if (status === 404 || name === 'NotFound' || name === 'NoSuchKey') {
      return null;
    }
    throw err;
  }
}

export type R2AudioStreamResult =
  | {
      status: 200 | 206;
      body: ReadableStream<Uint8Array> | Uint8Array;
      contentType: string;
      contentLength?: number;
      contentRange?: string;
      etag?: string;
    }
  | {
      status: 404;
    }
  | {
      status: 416;
      contentRange?: string;
    };

export async function getAudioObjectFromR2(params: {
  key: string;
  range?: string | null;
}): Promise<R2AudioStreamResult> {
  const config = assertR2S3Config(readR2S3Config());
  const client = getR2Client(config);

  try {
    const res = await client.send(
      new GetObjectCommand({
        Bucket: config.bucketName,
        Key: params.key,
        ...(params.range ? { Range: params.range } : {}),
      }),
    );

    if (!res.Body) {
      return { status: 404 };
    }

    const body =
      typeof res.Body.transformToWebStream === 'function'
        ? (res.Body.transformToWebStream() as ReadableStream<Uint8Array>)
        : await res.Body.transformToByteArray();

    return {
      status: res.ContentRange ? 206 : 200,
      body,
      contentType: res.ContentType || inferAudioContentType(params.key),
      contentLength:
        typeof res.ContentLength === 'number' ? res.ContentLength : undefined,
      contentRange: res.ContentRange,
      etag: res.ETag,
    };
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } })
      ?.$metadata?.httpStatusCode;
    const name = (err as { name?: string })?.name;

    if (status === 404 || name === 'NotFound' || name === 'NoSuchKey') {
      return { status: 404 };
    }
    if (status === 416 || name === 'InvalidRange') {
      const head = await headAudioObjectFromR2(params.key).catch(() => null);
      return {
        status: 416,
        contentRange:
          head && head.contentLength > 0
            ? `bytes */${head.contentLength}`
            : undefined,
      };
    }

    throw err;
  }
}
