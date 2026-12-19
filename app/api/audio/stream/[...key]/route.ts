import { getCloudflareContext } from '@opennextjs/cloudflare';
import { NextResponse } from 'next/server';

import {
  getAudioObjectFromR2,
  headAudioObjectFromR2,
  inferAudioContentType,
  isSafeR2AudioKey,
  r2S3Ready,
} from '@/lib/r2';

export const runtime = 'nodejs';

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

type CloudflareR2Object = {
  size: number;
  httpEtag?: string;
  etag?: string;
  httpMetadata?: {
    contentType?: string;
  };
  body?: ReadableStream<Uint8Array>;
};

type CloudflareR2Bucket = {
  head(key: string): Promise<CloudflareR2Object | null>;
  get(
    key: string,
    options?: {
      range?: { offset: number; length: number } | { suffix: number };
    },
  ): Promise<CloudflareR2Object | null>;
};

type ParsedByteRange =
  | { ok: true; start: number; end: number }
  | { ok: false };

function parseByteRange(
  rangeHeader: string,
  totalSize: number,
): ParsedByteRange {
  const trimmed = rangeHeader.trim();
  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
  if (!match) {
    return { ok: false };
  }

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) {
    return { ok: false };
  }

  if (totalSize <= 0) {
    return { ok: false };
  }

  // Suffix range: bytes=-500 (500 byte terakhir)
  if (!rawStart && rawEnd) {
    const suffixLength = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      return { ok: false };
    }
    const start = Math.max(0, totalSize - suffixLength);
    return { ok: true, start, end: totalSize - 1 };
  }

  const start = Number.parseInt(rawStart, 10);
  const end = rawEnd ? Number.parseInt(rawEnd, 10) : totalSize - 1;

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= totalSize ||
    end < start
  ) {
    return { ok: false };
  }

  return {
    ok: true,
    start,
    end: Math.min(end, totalSize - 1),
  };
}

function resolveObjectKey(segments: string[] | undefined): string | null {
  if (!Array.isArray(segments) || segments.length === 0) {
    return null;
  }

  try {
    const decoded = segments
      .map((seg) => decodeURIComponent(seg))
      .join('/')
      .replace(/^\/+/, '');
    return isSafeR2AudioKey(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

async function getCloudflareR2Bucket(): Promise<CloudflareR2Bucket | null> {
  try {
    const ctx = await getCloudflareContext({ async: true });
    const envObj = ctx?.env as Record<string, unknown> | undefined;
    const candidate = envObj?.['R2_BUCKET'];
    if (
      candidate &&
      typeof candidate === 'object' &&
      'get' in candidate &&
      'head' in candidate &&
      typeof (candidate as CloudflareR2Bucket).get === 'function' &&
      typeof (candidate as CloudflareR2Bucket).head === 'function'
    ) {
      return candidate as CloudflareR2Bucket;
    }
  } catch {
    // Di luar Cloudflare Workers (localhost / Vercel) -> gunakan fallback S3 SDK
  }

  return null;
}

function buildBaseAudioHeaders(params: {
  contentType: string;
  contentLength?: number;
  contentRange?: string;
  etag?: string;
}): Headers {
  const headers = new Headers();
  headers.set('Content-Type', params.contentType || 'audio/mpeg');
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', IMMUTABLE_CACHE_CONTROL);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');

  if (typeof params.contentLength === 'number' && params.contentLength >= 0) {
    headers.set('Content-Length', String(params.contentLength));
  }
  if (params.contentRange) {
    headers.set('Content-Range', params.contentRange);
  }
  if (params.etag) {
    headers.set('ETag', params.etag);
  }

  return headers;
}

function isEmptyOrMalformedRange(rangeHeader: string): boolean {
  const trimmed = rangeHeader.trim().toLowerCase();
  if (trimmed === 'bytes=-') {
    return true;
  }
  return !/^bytes=(?:\d+-\d*|-\d+)$/i.test(trimmed);
}

export async function HEAD(
  request: Request,
  context: { params: Promise<{ key: string[] }> },
) {
  try {
    const { key: segments } = await context.params;
    const objectKey = resolveObjectKey(segments);
    if (!objectKey) {
      return NextResponse.json({ error: 'INVALID_AUDIO_KEY' }, { status: 400 });
    }

    const rangeHeader = request.headers.get('range');
    if (rangeHeader && isEmptyOrMalformedRange(rangeHeader)) {
      return new Response(null, { status: 416 });
    }

    const r2Bucket = await getCloudflareR2Bucket();

    let contentType = inferAudioContentType(objectKey);
    let totalSize = 0;
    let etag: string | undefined;

    if (r2Bucket) {
      const headObj = await r2Bucket.head(objectKey);
      if (!headObj) {
        return new Response(null, { status: 404 });
      }
      contentType = headObj.httpMetadata?.contentType || contentType;
      totalSize = headObj.size;
      etag = headObj.httpEtag || headObj.etag;
    } else {
      if (!r2S3Ready()) {
        return NextResponse.json(
          { error: 'R2_NOT_CONFIGURED' },
          { status: 503 },
        );
      }
      const headObj = await headAudioObjectFromR2(objectKey);
      if (!headObj) {
        return new Response(null, { status: 404 });
      }
      contentType = headObj.contentType || contentType;
      totalSize = headObj.contentLength;
      etag = headObj.etag;
    }

    if (rangeHeader) {
      const parsed = parseByteRange(rangeHeader, totalSize);
      if (!parsed.ok) {
        return new Response(null, {
          status: 416,
          headers: { 'Content-Range': `bytes */${totalSize}` },
        });
      }

      const headers = buildBaseAudioHeaders({
        contentType,
        contentLength: parsed.end - parsed.start + 1,
        contentRange: `bytes ${parsed.start}-${parsed.end}/${totalSize}`,
        etag,
      });
      return new Response(null, { status: 206, headers });
    }

    const headers = buildBaseAudioHeaders({
      contentType,
      contentLength: totalSize,
      etag,
    });
    return new Response(null, { status: 200, headers });
  } catch (error) {
    console.error('[AUDIO_STREAM_HEAD_ERROR]', error);
    return new Response(null, { status: 500 });
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ key: string[] }> },
) {
  try {
    const { key: segments } = await context.params;
    const objectKey = resolveObjectKey(segments);
    if (!objectKey) {
      return NextResponse.json({ error: 'INVALID_AUDIO_KEY' }, { status: 400 });
    }

    const rangeHeader = request.headers.get('range');
    if (rangeHeader && isEmptyOrMalformedRange(rangeHeader)) {
      return new Response(null, { status: 416 });
    }

    const r2Bucket = await getCloudflareR2Bucket();

    // 1. Prioritas: Cloudflare R2 native binding (nol overhead signing di Workers)
    if (r2Bucket) {
      const headObj = await r2Bucket.head(objectKey);
      if (!headObj) {
        return NextResponse.json({ error: 'AUDIO_NOT_FOUND' }, { status: 404 });
      }

      const totalSize = headObj.size;
      const contentType =
        headObj.httpMetadata?.contentType || inferAudioContentType(objectKey);
      const etag = headObj.httpEtag || headObj.etag;

      if (rangeHeader) {
        const parsed = parseByteRange(rangeHeader, totalSize);
        if (!parsed.ok) {
          return new Response(null, {
            status: 416,
            headers: { 'Content-Range': `bytes */${totalSize}` },
          });
        }

        const chunkLength = parsed.end - parsed.start + 1;
        const partialObj = await r2Bucket.get(objectKey, {
          range: { offset: parsed.start, length: chunkLength },
        });

        if (!partialObj?.body) {
          return NextResponse.json(
            { error: 'AUDIO_NOT_FOUND' },
            { status: 404 },
          );
        }

        const headers = buildBaseAudioHeaders({
          contentType: partialObj.httpMetadata?.contentType || contentType,
          contentLength: chunkLength,
          contentRange: `bytes ${parsed.start}-${parsed.end}/${totalSize}`,
          etag: partialObj.httpEtag || etag,
        });

        return new Response(partialObj.body, { status: 206, headers });
      }

      const fullObj = await r2Bucket.get(objectKey);
      if (!fullObj?.body) {
        return NextResponse.json({ error: 'AUDIO_NOT_FOUND' }, { status: 404 });
      }

      const headers = buildBaseAudioHeaders({
        contentType: fullObj.httpMetadata?.contentType || contentType,
        contentLength: totalSize,
        etag: fullObj.httpEtag || etag,
      });

      return new Response(fullObj.body, { status: 200, headers });
    }

    // 2. Fallback: Cloudflare R2 S3 API (`GetObjectCommand` di lib/r2.ts)
    if (!r2S3Ready()) {
      return NextResponse.json(
        { error: 'R2_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const result = await getAudioObjectFromR2({
      key: objectKey,
      range: rangeHeader,
    });

    if (result.status === 404) {
      return NextResponse.json({ error: 'AUDIO_NOT_FOUND' }, { status: 404 });
    }

    if (result.status === 416) {
      return new Response(null, {
        status: 416,
        headers: result.contentRange
          ? { 'Content-Range': result.contentRange }
          : undefined,
      });
    }

    const headers = buildBaseAudioHeaders({
      contentType: result.contentType,
      contentLength: result.contentLength,
      contentRange: result.contentRange,
      etag: result.etag,
    });

    const responseBody: BodyInit =
      result.body instanceof Uint8Array
        ? Buffer.from(result.body)
        : result.body;

    return new Response(responseBody, {
      status: result.status,
      headers,
    });
  } catch (error) {
    console.error('[AUDIO_STREAM_GET_ERROR]', error);
    return NextResponse.json(
      { error: 'AUDIO_STREAM_FAILED' },
      { status: 500 },
    );
  }
}
