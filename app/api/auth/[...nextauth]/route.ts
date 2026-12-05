import type { NextRequest } from 'next/server';

import { getAuthInstance } from '@/auth';

export async function GET(req: NextRequest) {
  const { handlers } = await getAuthInstance();
  return handlers.GET(req);
}

export async function POST(req: NextRequest) {
  const { handlers } = await getAuthInstance();
  return handlers.POST(req);
}
