import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { requireAdmin } from '@/lib/admin-auth';
import { extendWebsiteExpiry } from '@/lib/package-expiry';
import { prisma } from '@/lib/prisma';

const extendSchema = z.object({
  days: z.number().int().min(1).max(3650),
});

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

/**
 * POST /api/websites/[id]/extend
 * Memperpanjang masa aktif (`expiresAt`) website oleh admin (+60, +180, atau +365 hari).
 */
export async function POST(request: Request, context: RouteContext) {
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
    const rawBody: unknown = await request.json();
    const parsed = extendSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'INVALID_EXTEND_PAYLOAD' },
        { status: 400 },
      );
    }

    const existing = await prisma.website.findUnique({
      where: { id },
      select: {
        id: true,
        slug: true,
        status: true,
        expiresAt: true,
      },
    });

    if (!existing) {
      return NextResponse.json({ error: 'WEBSITE_NOT_FOUND' }, { status: 404 });
    }

    const nextExpiresAt = extendWebsiteExpiry(
      existing.expiresAt,
      parsed.data.days,
    );

    const updated = await prisma.website.update({
      where: { id },
      data: {
        expiresAt: nextExpiresAt,
        ...(existing.status === 'EXPIRED' ? { status: 'PUBLISHED' } : {}),
      },
      select: {
        id: true,
        slug: true,
        status: true,
        expiresAt: true,
      },
    });

    try {
      revalidatePath(`/${updated.slug}`);
      revalidatePath('/admin/websites');
      revalidatePath(`/admin/websites/${id}/edit`);
    } catch (revalErr) {
      console.warn('[EXTEND_WEBSITE_REVALIDATE_WARN]', revalErr);
    }

    return NextResponse.json({
      ok: true,
      expiresAt: updated.expiresAt?.toISOString() ?? null,
      status: updated.status.toLowerCase(),
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
    }

    console.error('[EXTEND_WEBSITE_ERROR]', error);
    return NextResponse.json(
      { error: 'WEBSITE_EXTEND_FAILED' },
      { status: 500 },
    );
  }
}
