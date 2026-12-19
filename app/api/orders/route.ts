import { NextResponse } from 'next/server';
import { z } from 'zod';

import { auth } from '@/auth';
import { packages } from '@/config/packages';
import { getTemplateById } from '@/config/templates';
import type { OrderStatus, PaymentStatus } from '@/generated/prisma/enums';
import {
  generateSubmissionToken,
  resolvePackageQuota,
} from '@/lib/order-submission';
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

function getSanitizedAdminWhatsapp(): string {
  const pubKey = 'NEXT_PUBLIC_WHATSAPP_NUMBER';
  const serverKey = 'WHATSAPP_NUMBER';
  const raw = process.env[pubKey] || process.env[serverKey] || '';
  return raw.replace(/\D/g, '');
}

export async function POST(request: Request) {
  try {
    if (!prisma) {
      console.error('[ORDER_CREATE_ERROR] DATABASE_NOT_CONFIGURED');
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const rawBody: unknown = await request.json();
    const parsed = createOrderSchema.safeParse(rawBody);

    if (!parsed.success) {
      console.error('[ORDER_CREATE_ERROR] INVALID_ORDER_PAYLOAD', {
        issues: parsed.error.issues,
      });
      return NextResponse.json(
        { error: 'INVALID_ORDER_PAYLOAD', issues: parsed.error.issues },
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
        allowMusic: true,
      },
    });

    if (!packageRecord) {
      console.error('[ORDER_CREATE_ERROR] PACKAGE_NOT_FOUND', {
        packageId: input.packageId,
      });
      return NextResponse.json({ error: 'PACKAGE_NOT_FOUND' }, { status: 400 });
    }

    const staticPackage = packages.find((pkg) => pkg.id === packageRecord.key);
    const basePrice = staticPackage ? staticPackage.price : packageRecord.price;

    let resolvedTemplateId: string | null = null;
    let premiumFee = 0;
    let unseededTemplateNote = '';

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

      if (templateRecord) {
        resolvedTemplateId = templateRecord.id;
        const templateConfig = getTemplateById(templateRecord.key);
        if (templateConfig?.tier === 'premium') {
          premiumFee = PREMIUM_TEMPLATE_FEE;
        }
      } else {
        // Fallback aman jika template sudah ada di config statis namun belum di-seed ke DB
        const staticTemplate = getTemplateById(input.templateId);
        if (!staticTemplate) {
          console.error('[ORDER_CREATE_ERROR] TEMPLATE_NOT_FOUND', {
            templateId: input.templateId,
          });
          return NextResponse.json(
            { error: 'TEMPLATE_NOT_FOUND' },
            { status: 400 },
          );
        }

        if (staticTemplate.tier === 'premium') {
          premiumFee = PREMIUM_TEMPLATE_FEE;
        }
        unseededTemplateNote = `[Template: ${staticTemplate.id} - ${staticTemplate.name}]`;
        console.warn('[ORDER_CREATE_WARN] Template not seeded in DB yet', {
          templateId: staticTemplate.id,
        });
      }
    }

    const serverCalculatedPrice = basePrice + premiumFee;

    // Hanya panggil auth() saat payload meminta override admin (ManualOrderForm).
    // Order publik dari landing page tetap ringan & selalu memakai kalkulasi harga server + status UNPAID.
    let isAdmin = false;
    if (input.price !== undefined || input.paymentStatus !== undefined) {
      try {
        const session = await auth();
        isAdmin = session?.user?.role === 'ADMIN';
      } catch (authError) {
        console.warn(
          '[ORDER_CREATE_AUTH_WARN]',
          authError instanceof Error ? authError.message : authError,
        );
      }
    }

    const finalPrice =
      isAdmin && typeof input.price === 'number'
        ? input.price
        : serverCalculatedPrice;

    const finalPaymentStatus: PaymentStatus =
      isAdmin && input.paymentStatus ? input.paymentStatus : 'UNPAID';

    const finalOrderStatus: OrderStatus =
      finalPaymentStatus === 'PAID'
        ? 'PAID_AWAITING_SUBMISSION'
        : 'PENDING_PAYMENT';

    const quota = resolvePackageQuota(
      packageRecord.key,
      packageRecord.allowMusic,
    );

    const combinedNotes = [input.notes?.trim(), unseededTemplateNote]
      .filter(Boolean)
      .join('\n');

    const order = await prisma.order.create({
      data: {
        submissionToken: generateSubmissionToken(),
        customerName: input.customerName,
        customerWhatsapp: input.customerWhatsapp,
        occasion: input.occasion,
        templateId: resolvedTemplateId,
        packageId: packageRecord.id,
        packageTier: quota.packageTier,
        maxPhotos: quota.maxPhotos,
        allowCustomAudio: quota.allowCustomAudio,
        price: finalPrice,
        paymentStatus: finalPaymentStatus,
        orderStatus: finalOrderStatus,
        notes: combinedNotes || null,
      },
    });

    const whatsappNumber = getSanitizedAdminWhatsapp();

    if (isAdmin) {
      return NextResponse.json(
        {
          ok: true,
          order,
          whatsappNumber,
        },
        { status: 201 },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        whatsappNumber,
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
    }

    console.error(
      '[PRISMA_ORDER_ERROR]',
      error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack }
        : error,
    );
    return NextResponse.json(
      { error: 'ORDER_CREATE_FAILED' },
      { status: 500 },
    );
  }
}
