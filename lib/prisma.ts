import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  pgPool: Pool | undefined;
};

function isCloudflareWorkerRuntime(): boolean {
  return (
    typeof (globalThis as Record<string, unknown>).WebSocketPair !==
      'undefined' ||
    (typeof navigator !== 'undefined' &&
      typeof navigator.userAgent === 'string' &&
      navigator.userAgent.includes('Cloudflare-Workers'))
  );
}

function readDatabaseUrl(): string {
  const envKey = 'DATABASE_URL';
  const raw = process.env[envKey];
  return typeof raw === 'string' ? raw.trim() : '';
}

function stripSslModeParam(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.delete('sslmode');
    return parsed.toString();
  } catch {
    return rawUrl
      .replace(/([?&])sslmode=[^&]*&?/i, '$1')
      .replace(/[?&]$/, '');
  }
}

function createPrismaClient(): PrismaClient | null {
  const rawConnectionString = readDatabaseUrl();
  if (!rawConnectionString) return null;

  const isCloudflareWorker = isCloudflareWorkerRuntime();
  const isProduction = process.env.NODE_ENV === 'production';
  const connectionString = stripSslModeParam(rawConnectionString);

  // Pada Cloudflare Workers, JANGAN pernah menggunakan ulang pg.Pool / socket TCP lintas request.
  const pool = isCloudflareWorker
    ? new Pool({
        connectionString,
        ssl: { rejectUnauthorized: false },
        max: 1,
        idleTimeoutMillis: 100,
        connectionTimeoutMillis: 10_000,
        allowExitOnIdle: true,
      })
    : (globalForPrisma.pgPool ??
      new Pool({
        connectionString,
        ssl: { rejectUnauthorized: false },
        max: isProduction ? 1 : 5,
        idleTimeoutMillis: 10_000,
        connectionTimeoutMillis: 10_000,
        allowExitOnIdle: true,
      }));

  if (!isCloudflareWorker && !isProduction) {
    globalForPrisma.pgPool = pool;
  }

  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

function createCloudflarePerRequestProxy(): PrismaClient {
  return new Proxy({} as PrismaClient, {
    get(_target, prop) {
      if (prop === 'then') {
        return undefined;
      }

      const client = createPrismaClient();
      if (!client) {
        throw new Error('DATABASE_NOT_CONFIGURED');
      }

      const value = Reflect.get(client, prop, client);
      return typeof value === 'function' ? value.bind(client) : value;
    },
  });
}

function initPrisma(): PrismaClient | null {
  if (isCloudflareWorkerRuntime()) {
    return createCloudflarePerRequestProxy();
  }

  const client = globalForPrisma.prisma ?? createPrismaClient();
  if (process.env.NODE_ENV !== 'production' && client) {
    globalForPrisma.prisma = client;
  }
  return client;
}

export const prisma: PrismaClient | null = initPrisma();

export function databaseReady(): boolean {
  return Boolean(readDatabaseUrl() && prisma);
}
