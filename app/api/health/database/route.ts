import { NextResponse } from 'next/server';

import { requireAdmin } from '@/lib/admin-auth';
import { databaseDiagnostics } from '@/lib/db-health';

export const dynamic = 'force-dynamic';

export async function GET() {
  const authResult = await requireAdmin();
  if (!authResult.ok) return authResult.response;

  const diagnostics = await databaseDiagnostics();
  return NextResponse.json(diagnostics, {
    status: diagnostics.configured && !diagnostics.connected ? 503 : 200,
  });
}
