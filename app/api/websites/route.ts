import { NextResponse } from 'next/server';
import { z } from 'zod';

import { requireAdmin } from '@/lib/admin-auth';
import { enforcePackagePermissions } from '@/lib/package-permissions';
import { createWebsite, listWebsites } from '@/lib/websites';
import { websiteInputSchema } from '@/lib/validation';

export async function GET() {
  const authResult = await requireAdmin();
  if (!authResult.ok) return authResult.response;

  try {
    const websites = await listWebsites();
    return NextResponse.json({ websites });
  } catch (error) {
    console.error('[GET /api/websites] Error:', error);
    return NextResponse.json(
      { error: 'WEBSITE_LIST_FAILED' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const authResult = await requireAdmin();
  if (!authResult.ok) return authResult.response;

  try {
    const payload = await request.json();
    const input = enforcePackagePermissions(websiteInputSchema.parse(payload));
    const website = await createWebsite(input);
    return NextResponse.json({ website }, { status: 201 });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'INVALID_WEBSITE_PAYLOAD', issues: error.issues },
        { status: 400 },
      );
    }

    const message = error instanceof Error ? error.message : 'UNKNOWN_ERROR';

    if (message === 'DATABASE_NOT_CONFIGURED') {
      return NextResponse.json({ error: message }, { status: 503 });
    }
    if (message === 'TEMPLATE_NOT_SEEDED' || message === 'PACKAGE_NOT_SEEDED') {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    if (
      (typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: unknown }).code === 'P2002') ||
      message.includes('Unique constraint')
    ) {
      return NextResponse.json(
        { error: 'SLUG_ALREADY_EXISTS' },
        { status: 409 },
      );
    }

    console.error('[POST /api/websites] Error:', error);
    return NextResponse.json(
      { error: 'WEBSITE_CREATE_FAILED' },
      { status: 500 },
    );
  }
}
