import { NextResponse } from 'next/server';
import { z } from 'zod';

import { Prisma } from '@/generated/prisma/client';
import { requireAdmin } from '@/lib/admin-auth';
import { prisma } from '@/lib/prisma';
import type { JsonValue } from '@/lib/validation';

const MAX_RESPONSE_BYTES = 16 * 1024; // 16 KB
const MAX_RESPONSE_KEYS = 50;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const responseValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string().max(4000),
    z.number().finite(),
    z.boolean(),
    z.null(),
    z.array(responseValueSchema).max(50),
    z.record(z.string().max(100), responseValueSchema),
  ]),
);

const responsePayloadSchema = z
  .record(z.string().min(1).max(100), responseValueSchema)
  .refine((obj) => Object.keys(obj).length <= MAX_RESPONSE_KEYS, {
    message: 'TOO_MANY_FIELDS',
  })
  .refine(
    (obj) => Object.keys(obj).every((key) => !FORBIDDEN_KEYS.has(key)),
    { message: 'INVALID_KEY' },
  );

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const { id } = await context.params;
    if (!id) {
      return NextResponse.json(
        { error: 'WEBSITE_ID_REQUIRED' },
        { status: 400 },
      );
    }

    const contentLengthHeader = req.headers.get('content-length');
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
        return NextResponse.json(
          { error: 'PAYLOAD_TOO_LARGE' },
          { status: 413 },
        );
      }
    }

    const rawText = await req.text();
    if (Buffer.byteLength(rawText, 'utf8') > MAX_RESPONSE_BYTES) {
      return NextResponse.json(
        { error: 'PAYLOAD_TOO_LARGE' },
        { status: 413 },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
    }

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: 'INVALID_RESPONSE_PAYLOAD' },
        { status: 400 },
      );
    }

    const parsed = responsePayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'INVALID_RESPONSE_PAYLOAD' },
        { status: 400 },
      );
    }

    const existing = await prisma.website.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        expiresAt: true,
        receiverResponse: true,
      },
    });

    if (!existing) {
      return NextResponse.json(
        { error: 'WEBSITE_NOT_FOUND' },
        { status: 404 },
      );
    }

    // Tolak jika masih draft / preview / live demo
    if (existing.status !== 'PUBLISHED') {
      return NextResponse.json(
        { ok: false, skipped: true, reason: 'Website belum published' },
        { status: 200 },
      );
    }

    // Tolak jika website sudah melewati masa aktif (expiresAt)
    if (existing.expiresAt && existing.expiresAt <= new Date()) {
      return NextResponse.json(
        { error: 'WEBSITE_EXPIRED' },
        { status: 410 },
      );
    }

    const currentResponse =
      existing.receiverResponse &&
      typeof existing.receiverResponse === 'object' &&
      !Array.isArray(existing.receiverResponse)
        ? (existing.receiverResponse as Record<string, JsonValue>)
        : {};

    const mergedResponse: Record<string, JsonValue> = {
      ...currentResponse,
      ...parsed.data,
      updatedAt: new Date().toISOString(),
    };

    if (
      Object.keys(mergedResponse).length > MAX_RESPONSE_KEYS ||
      Buffer.byteLength(JSON.stringify(mergedResponse), 'utf8') >
        MAX_RESPONSE_BYTES
    ) {
      return NextResponse.json(
        { error: 'PAYLOAD_TOO_LARGE' },
        { status: 413 },
      );
    }

    const updated = await prisma.website.update({
      where: { id },
      data: { receiverResponse: mergedResponse as Prisma.InputJsonValue },
      select: { id: true, receiverResponse: true },
    });

    return NextResponse.json({
      ok: true,
      receiverResponse: updated.receiverResponse,
    });
  } catch (error) {
    console.error('[POST /api/websites/[id]/response] Error:', error);
    return NextResponse.json(
      { error: 'RESPONSE_SAVE_FAILED' },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireAdmin();
  if (!authResult.ok) return authResult.response;

  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const { id } = await context.params;

    await prisma.website.update({
      where: { id },
      data: { receiverResponse: Prisma.DbNull },
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 'P2025'
    ) {
      return NextResponse.json(
        { error: 'WEBSITE_NOT_FOUND' },
        { status: 404 },
      );
    }

    console.error('[DELETE /api/websites/[id]/response] Error:', error);
    return NextResponse.json(
      { error: 'RESPONSE_RESET_FAILED' },
      { status: 500 },
    );
  }
}
