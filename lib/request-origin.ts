import { headers } from 'next/headers';

/**
 * Mengambil origin request saat ini pada Server Component / Route Handler
 * (mendukung localhost, Cloudflare Workers, dan Vercel).
 */
export async function getServerRequestOrigin(): Promise<string | undefined> {
  try {
    const headerList = await headers();
    const forwardedHost = headerList
      .get('x-forwarded-host')
      ?.split(',')[0]
      ?.trim();
    const host = forwardedHost || headerList.get('host')?.trim();

    if (!host) {
      return undefined;
    }

    const forwardedProto = headerList
      .get('x-forwarded-proto')
      ?.split(',')[0]
      ?.trim();
    const isLocalHost =
      host.startsWith('localhost') ||
      host.startsWith('127.0.0.1') ||
      host.startsWith('[::1]');
    const proto = forwardedProto || (isLocalHost ? 'http' : 'https');

    return `${proto}://${host}`;
  } catch {
    return undefined;
  }
}
