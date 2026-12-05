import { NextResponse } from 'next/server';

import { prisma } from '@/lib/prisma';
import {
  generateUniqueWebsiteSlug,
  validateSlug,
} from '@/lib/slug';

export const runtime = 'nodejs';

/**
 * GET /api/websites/check-slug?slug=...&excludeId=...
 * Mengecek validitas, larangan reserved words, dan ketersediaan slug di tabel Website.
 */
export async function GET(request: Request) {
  try {
    if (!prisma) {
      return NextResponse.json(
        { error: 'DATABASE_NOT_CONFIGURED' },
        { status: 503 },
      );
    }

    const { searchParams } = new URL(request.url);
    const rawSlug = searchParams.get('slug') ?? '';
    const excludeId = searchParams.get('excludeId')?.trim() || undefined;

    const validation = validateSlug(rawSlug);
    if (!validation.valid) {
      return NextResponse.json({
        slug: validation.slug,
        available: false,
        reason: validation.reason,
        message: validation.message,
      });
    }

    const existing = await prisma.website.findUnique({
      where: { slug: validation.slug },
      select: { id: true },
    });

    const isTaken = Boolean(existing && existing.id !== excludeId);

    if (isTaken) {
      const suggestion = await generateUniqueWebsiteSlug(
        validation.slug,
        'hadiah-truelove',
        excludeId,
      );
      return NextResponse.json({
        slug: validation.slug,
        available: false,
        reason: 'TAKEN',
        message: `Link "/${validation.slug}" sudah dipakai. Coba "${suggestion}" atau tambahkan angka/kata lain.`,
        suggestion,
      });
    }

    return NextResponse.json({
      slug: validation.slug,
      available: true,
      message: `Link "/${validation.slug}" tersedia!`,
    });
  } catch (error) {
    console.error('[CHECK_SLUG_ERROR]', error);
    return NextResponse.json(
      { error: 'CHECK_SLUG_FAILED' },
      { status: 500 },
    );
  }
}
