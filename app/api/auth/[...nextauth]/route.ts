import { getCloudflareContext } from '@opennextjs/cloudflare';
import type { NextRequest } from 'next/server';

import { handlers } from '@/auth';

async function ensureAuthSecretFromCloudflare(): Promise<void> {
  const authSecretKey = 'AUTH_SECRET';
  const nextAuthSecretKey = 'NEXTAUTH_SECRET';

  if (process.env[authSecretKey]) {
    return;
  }

  if (process.env[nextAuthSecretKey]) {
    process.env[authSecretKey] = process.env[nextAuthSecretKey];
    return;
  }

  try {
    const context = await getCloudflareContext({ async: true });
    const cfEnv = context?.env as Record<string, unknown> | undefined;
    const cfSecret =
      (typeof cfEnv?.[authSecretKey] === 'string' &&
        cfEnv[authSecretKey].trim()) ||
      (typeof cfEnv?.[nextAuthSecretKey] === 'string' &&
        cfEnv[nextAuthSecretKey].trim()) ||
      '';

    if (cfSecret) {
      process.env[authSecretKey] = cfSecret;
    }
  } catch {
    // Aman diabaikan di luar Cloudflare Workers (Vercel / Node.js lokal)
  }
}

export async function GET(req: NextRequest) {
  await ensureAuthSecretFromCloudflare();
  return handlers.GET(req);
}

export async function POST(req: NextRequest) {
  await ensureAuthSecretFromCloudflare();
  return handlers.POST(req);
}
