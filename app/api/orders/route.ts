import { NextResponse } from 'next/server';
import { z } from 'zod';

import { auth } from '@/auth';
import { packages } from '@/config/packages';
import { getTemplateById } from '@/config/templates';
import type { PaymentStatus } from '@/generated/prisma/enums';
import { prisma } from '@/lib/prisma';

const PREMIUM_TEMPLATE_FEE = 20_000;

const createOrderSchema = z.object({
  customerName: z.string().trim().min(1).max(120),
  customerWhatsapp: z.string().trim().min(6).max(30),
  occasion: z.string().trim().min(1).max(80),
  packageId: z.string().trim().min(1).max(80),
  templateId: z.string().trim().max(80).optional().nullable(),
  price: z.number().int().nonnegative().optional(),
  paymentStatus: z.enum(['UNPAID', 'PAID']).optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export async function POST(request: Request) {
  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const rawBody: unknown = await request.json();
    const parsed = createOrderSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'INVALID_ORDER_PAYLOAD' },
        { status: 400 },
      );
    }

    const input = parsed.data;

    const packageRecord = await prisma.package.findFirst({
      where: {
        OR: [{ id: input.packageId }, { key: input.packageId }],
        active: true,
      },
      select: {
        id: true,
        key: true,
        price: true,
      },
    });

    if (!packageRecord) {
      return NextResponse.json({ error: 'PACKAGE_NOT_FOUND' }, { status: 400 });
    }

    const staticPackage = packages.find((pkg) => pkg.id === packageRecord.key);
    const basePrice = staticPackage ? staticPackage.price : packageRecord.price;

    let resolvedTemplateId: string | null = null;
    let premiumFee = 0;

    if (input.templateId) {
      const templateRecord = await prisma.template.findFirst({
        where: {
          OR: [{ id: input.templateId }, { key: input.templateId }],
        },
        select: {
          id: true,
          key: true,
        },
      });

      if (!templateRecord) {
        return NextResponse.json(
          { error: 'TEMPLATE_NOT_FOUND' },
          { status: 400 },
        );
      }

      resolvedTemplateId = templateRecord.id;

      const templateConfig = getTemplateById(templateRecord.key);
      if (templateConfig?.tier === 'premium') {
        premiumFee = PREMIUM_TEMPLATE_FEE;
      }
    }

    const serverCalculatedPrice = basePrice + premiumFee;

    // Hanya admin terautentikasi (ManualOrderForm) yang boleh mengatur status PAID / harga manual.
    // Order publik dari landing page selalu menggunakan kalkulasi harga server & status UNPAID.
    const session = await auth();
    const isAdmin = session?.user?.role === 'ADMIN';

    const finalPrice =
      isAdmin && typeof input.price === 'number'
        ? input.price
        : serverCalculatedPrice;

    const finalPaymentStatus: PaymentStatus =
      isAdmin && input.paymentStatus ? input.paymentStatus : 'UNPAID';

    const order = await prisma.order.create({
      data: {
        customerName: input.customerName,
        customerWhatsapp: input.customerWhatsapp,
        occasion: input.occasion,
        templateId: resolvedTemplateId,
        packageId: packageRecord.id,
        price: finalPrice,
        paymentStatus: finalPaymentStatus,
        notes: input.notes ?? null,
      },
    });

    return NextResponse.json({ order }, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
    }

    console.error('[PRISMA_ORDER_ERROR]', error);
    return NextResponse.json({ error: 'ORDER_CREATE_FAILED' }, { status: 500 });
  }
}
