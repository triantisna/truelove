import { NextResponse } from 'next/server';

import type { Prisma } from '@/generated/prisma/client';
import {
  MAX_SUBMISSION_JSON_BYTES,
  resolveOrderTemplateSchema,
  resolvePackageQuota,
  sanitizeOrderSubmissionData,
  toPublicOrderSubmissionDTO,
} from '@/lib/order-submission';
import { syncOrderToWebsite } from '@/lib/order-to-website';
import { prisma } from '@/lib/prisma';
import { getRequestOrigin } from '@/lib/r2';
import { sanitizeSlug } from '@/lib/slug';

export const runtime = 'nodejs';

const PUBLIC_ORDER_SELECT = {
  submissionToken: true,
  desiredSlug: true,
  customerName: true,
  occasion: true,
  orderStatus: true,
  paymentStatus: true,
  packageTier: true,
  maxPhotos: true,
  allowCustomAudio: true,
  submissionData: true,
  website: {
    select: {
      slug: true,
    },
  },
  template: {
    select: {
      key: true,
      name: true,
      schema: true,
    },
  },
  package: {
    select: {
      key: true,
      name: true,
      allowText: true,
      allowMusic: true,
    },
  },
  assets: {
    orderBy: { createdAt: 'asc' as const },
    select: {
      slotKey: true,
      publicId: true,
      secureUrl: true,
      resourceType: true,
      bytes: true,
    },
  },
};

/**
 * GET /api/submit/[orderToken]
 * Memuat data order berdasarkan submissionToken tanpa pernah mengekspos ID internal.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ orderToken: string }> },
) {
  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const { orderToken } = await params;
    const token = orderToken?.trim();
    if (!token || token.length < 12) {
      return NextResponse.json({ error: 'ORDER_NOT_FOUND' }, { status: 404 });
    }

    const order = await prisma.order.findUnique({
      where: { submissionToken: token },
      select: PUBLIC_ORDER_SELECT,
    });

    if (!order) {
      return NextResponse.json({ error: 'ORDER_NOT_FOUND' }, { status: 404 });
    }

    return NextResponse.json({
      order: toPublicOrderSubmissionDTO(order, getRequestOrigin(request)),
    });
  } catch (error) {
    console.error('[SUBMIT_GET_ERROR]', error);
    return NextResponse.json(
      { error: 'ORDER_FETCH_FAILED' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/submit/[orderToken]
 * Menyimpan submissionData & desiredSlug final milik pembeli, mengunci status order
 * menjadi SUBMITTED, dan otomatis membuat/menghubungkan record Website.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderToken: string }> },
) {
  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const { orderToken } = await params;
    const token = orderToken?.trim();
    if (!token || token.length < 12) {
      return NextResponse.json({ error: 'ORDER_NOT_FOUND' }, { status: 404 });
    }

    const rawText = await request.text();
    if (Buffer.byteLength(rawText, 'utf8') > MAX_SUBMISSION_JSON_BYTES) {
      return NextResponse.json(
        {
          error: 'PAYLOAD_TOO_LARGE',
          message: 'Ukuran data formulir melebihi batas maksimum.',
        },
        { status: 413 },
      );
    }

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
    }

    if (
      typeof parsedBody !== 'object' ||
      parsedBody === null ||
      Array.isArray(parsedBody)
    ) {
      return NextResponse.json(
        { error: 'INVALID_SUBMISSION_PAYLOAD' },
        { status: 400 },
      );
    }

    const bodyRecord = parsedBody as Record<string, unknown>;
    const rawSubmission =
      typeof bodyRecord.submissionData === 'object' &&
      bodyRecord.submissionData !== null &&
      !Array.isArray(bodyRecord.submissionData)
        ? (bodyRecord.submissionData as Record<string, unknown>)
        : bodyRecord;

    const rawDesiredSlug =
      typeof bodyRecord.desiredSlug === 'string'
        ? sanitizeSlug(bodyRecord.desiredSlug)
        : typeof rawSubmission.desiredSlug === 'string'
          ? sanitizeSlug(rawSubmission.desiredSlug)
          : '';

    const order = await prisma.order.findUnique({
      where: { submissionToken: token },
      select: {
        id: true,
        orderStatus: true,
        packageTier: true,
        maxPhotos: true,
        allowCustomAudio: true,
        template: {
          select: {
            key: true,
            name: true,
            schema: true,
          },
        },
        package: {
          select: {
            key: true,
            name: true,
            allowText: true,
            allowMusic: true,
          },
        },
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'ORDER_NOT_FOUND' }, { status: 404 });
    }

    if (order.orderStatus !== 'PAID_AWAITING_SUBMISSION') {
      return NextResponse.json(
        {
          error: 'ORDER_NOT_OPEN_FOR_SUBMISSION',
          message:
            order.orderStatus === 'SUBMITTED' ||
            order.orderStatus === 'COMPLETED'
              ? 'Data pesanan ini sudah pernah dikirim dan terkunci.'
              : 'Pesanan belum dikonfirmasi pembayarannya oleh admin.',
        },
        { status: 403 },
      );
    }

    const schema = resolveOrderTemplateSchema(
      order.template?.key,
      order.template?.schema,
    );
    const quota = resolvePackageQuota(
      order.package?.key ?? order.packageTier,
      order.allowCustomAudio,
    );
    const allowText =
      order.package !== undefined && order.package !== null
        ? order.package.allowText
        : quota.allowText;

    const sanitizedResult = sanitizeOrderSubmissionData({
      rawInput: rawSubmission,
      schema,
      orderId: order.id,
      maxPhotos: order.maxPhotos,
      allowText,
      allowCustomAudio: order.allowCustomAudio,
    });

    if (!sanitizedResult.ok) {
      return NextResponse.json(
        {
          error: sanitizedResult.error,
          message: sanitizedResult.message,
        },
        { status: 400 },
      );
    }

    await prisma.order.update({
      where: { id: order.id },
      data: {
        submissionData: sanitizedResult.data as Prisma.InputJsonValue,
        desiredSlug: rawDesiredSlug || null,
        orderStatus: 'SUBMITTED',
      },
    });

    // Jembatan otomatis Order -> Website (membuat/memperbarui draft Website & menautkan websiteId)
    const bridgedWebsite = await syncOrderToWebsite(order.id);

    const updatedOrder = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      select: PUBLIC_ORDER_SELECT,
    });

    return NextResponse.json({
      ok: true,
      slug: bridgedWebsite.slug,
      order: toPublicOrderSubmissionDTO(
        updatedOrder,
        getRequestOrigin(request),
      ),
    });
  } catch (error) {
    console.error('[SUBMIT_POST_ERROR]', error);
    return NextResponse.json(
      { error: 'SUBMISSION_SAVE_FAILED' },
      { status: 500 },
    );
  }
}
