import { NextResponse } from 'next/server';

import type { OrderStatus, PaymentStatus } from '@/generated/prisma/enums';
import { requireAdmin } from '@/lib/admin-auth';
import { syncOrderToWebsite } from '@/lib/order-to-website';
import { prisma } from '@/lib/prisma';

type OrderStatusUpdate = {
  paymentStatus?: PaymentStatus;
  orderStatus?: OrderStatus;
};

function isPaymentStatus(value: unknown): value is PaymentStatus {
  return (
    value === 'UNPAID' ||
    value === 'PARTIAL' ||
    value === 'PAID' ||
    value === 'REFUNDED'
  );
}

function isOrderStatus(value: unknown): value is OrderStatus {
  return (
    value === 'NEW' ||
    value === 'PENDING_PAYMENT' ||
    value === 'WAITING_PAYMENT' ||
    value === 'PAID' ||
    value === 'PAID_AWAITING_SUBMISSION' ||
    value === 'SUBMITTED' ||
    value === 'PROCESSING' ||
    value === 'REVISION' ||
    value === 'COMPLETED' ||
    value === 'CANCELLED'
  );
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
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

    const { id } = await params;
    const payload: unknown = await request.json();
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      return NextResponse.json(
        { error: 'INVALID_ORDER_PAYLOAD' },
        { status: 400 },
      );
    }

    const input = payload as Record<string, unknown>;
    const data: OrderStatusUpdate = {};

    if (input.paymentStatus !== undefined) {
      if (!isPaymentStatus(input.paymentStatus)) {
        return NextResponse.json(
          { error: 'INVALID_PAYMENT_STATUS' },
          { status: 400 },
        );
      }
      data.paymentStatus = input.paymentStatus;
    }

    if (input.orderStatus !== undefined) {
      if (!isOrderStatus(input.orderStatus)) {
        return NextResponse.json(
          { error: 'INVALID_ORDER_STATUS' },
          { status: 400 },
        );
      }
      data.orderStatus = input.orderStatus;
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json(
        { error: 'NO_UPDATE_FIELDS' },
        { status: 400 },
      );
    }

    let order = await prisma.order.update({
      where: { id },
      data,
    });

    // Jika admin menandai COMPLETED (atau SUBMITTED) namun Website belum terbuat,
    // picu jembatan Order -> Website secara otomatis agar websiteId terisi.
    if (
      (order.orderStatus === 'COMPLETED' ||
        order.orderStatus === 'SUBMITTED') &&
      !order.websiteId
    ) {
      await syncOrderToWebsite(order.id);
      order = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    }

    return NextResponse.json(order);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
    }

    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 'P2025'
    ) {
      return NextResponse.json({ error: 'ORDER_NOT_FOUND' }, { status: 404 });
    }

    console.error('[PRISMA_ORDER_UPDATE_ERROR]', error);
    return NextResponse.json(
      { error: 'ORDER_UPDATE_FAILED' },
      { status: 500 },
    );
  }
}
