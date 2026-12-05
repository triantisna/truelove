import { getCloudflareContext } from '@opennextjs/cloudflare';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool, type PoolConfig } from 'pg';

import { PrismaClient } from '@/generated/prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  pgPool: Pool | undefined;
};

// Cache 1 instance PrismaClient per-request di Cloudflare Workers menggunakan
// ExecutionContext unik per request agar tidak mengompilasi ulang Wasm berulang kali
// sekaligus tidak pernah memakai ulang socket TCP antar-request.
const requestPrismaCache = new WeakMap<object, PrismaClient>();

function isCloudflareWorkerRuntime(): boolean {
  return (
    typeof (globalThis as Record<string, unknown>).WebSocketPair !==
      'undefined' ||
    (typeof navigator !== 'undefined' &&
      typeof navigator.userAgent === 'string' &&
      navigator.userAgent.includes('Cloudflare-Workers'))
  );
}

type CloudflareRuntimeInfo = {
  ctx: object | null;
  hyperdriveUrl: string;
  envDatabaseUrl: string;
};

function readCloudflareRuntimeInfo(): CloudflareRuntimeInfo {
  try {
    const context = getCloudflareContext({ async: false });
    const cfEnv = context?.env as Record<string, unknown> | undefined;
    const hyperdrive = cfEnv?.HYPERDRIVE as
      | { connectionString?: unknown }
      | undefined;

    const hyperdriveUrl =
      typeof hyperdrive?.connectionString === 'string'
        ? hyperdrive.connectionString.trim()
        : '';

    const envDatabaseUrl =
      typeof cfEnv?.DATABASE_URL === 'string' ? cfEnv.DATABASE_URL.trim() : '';

    return {
      ctx: context?.ctx && typeof context.ctx === 'object' ? context.ctx : null,
      hyperdriveUrl,
      envDatabaseUrl,
    };
  } catch {
    // Aman diabaikan di luar Cloudflare Workers (Vercel / Node.js lokal)
    return {
      ctx: null,
      hyperdriveUrl: '',
      envDatabaseUrl: '',
    };
  }
}

function readProcessDatabaseUrl(): string {
  const envKey = 'DATABASE_URL';
  const raw = process.env[envKey];
  return typeof raw === 'string' ? raw.trim() : '';
}

function buildPoolConfig(
  cfInfo: CloudflareRuntimeInfo,
  isCloudflareWorker: boolean,
): PoolConfig | null {
  // 1. Prioritas tertinggi: Cloudflare Hyperdrive (hanya saat runtime Cloudflare Workers;
  // jalur lokal Worker -> Hyperdrive wajib memakai ssl: false)
  if (isCloudflareWorker && cfInfo.hyperdriveUrl) {
    let hyperdriveConn = cfInfo.hyperdriveUrl;
    try {
      const parsedHyperdrive = new URL(cfInfo.hyperdriveUrl);
      parsedHyperdrive.searchParams.delete('sslmode');
      hyperdriveConn = parsedHyperdrive.toString();
    } catch {
      hyperdriveConn = cfInfo.hyperdriveUrl
        .replace(/([?&])sslmode=[^&]*&?/i, '$1')
        .replace(/[?&]$/, '');
    }

    return {
      connectionString: hyperdriveConn,
      ssl: false,
      max: 5,
      idleTimeoutMillis: 1_000,
      connectionTimeoutMillis: 10_000,
      query_timeout: 15_000,
      allowExitOnIdle: true,
    };
  }

  // 2. Fallback: DATABASE_URL standar (Supabase Transaction Pooler / PostgreSQL)
  const rawDatabaseUrl = readProcessDatabaseUrl() || cfInfo.envDatabaseUrl;
  if (!rawDatabaseUrl) {
    return null;
  }

  const isProduction = process.env.NODE_ENV === 'production';

  try {
    const cleanUrl = new URL(rawDatabaseUrl);
    cleanUrl.searchParams.delete('sslmode');

    return {
      connectionString: cleanUrl.toString(),
      ssl: {
        rejectUnauthorized: false,
        servername: cleanUrl.hostname,
      },
      max: isCloudflareWorker || isProduction ? 1 : 5,
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 10_000,
      allowExitOnIdle: true,
    };
  } catch {
    const stripped = rawDatabaseUrl
      .replace(/([?&])sslmode=[^&]*&?/i, '$1')
      .replace(/[?&]$/, '');

    return {
      connectionString: stripped,
      ssl: {
        rejectUnauthorized: false,
      },
      max: isCloudflareWorker || isProduction ? 1 : 5,
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 10_000,
      allowExitOnIdle: true,
    };
  }
}

function createPrismaClient(
  cfInfo: CloudflareRuntimeInfo,
  isCloudflareWorker: boolean,
): PrismaClient | null {
  const poolConfig = buildPoolConfig(cfInfo, isCloudflareWorker);
  if (!poolConfig) return null;

  const pool = isCloudflareWorker
    ? new Pool(poolConfig)
    : (globalForPrisma.pgPool ?? new Pool(poolConfig));

  if (!isCloudflareWorker && process.env.NODE_ENV !== 'production') {
    globalForPrisma.pgPool = pool;
  }

  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

export function getPrisma(): PrismaClient | null {
  const isCloudflareWorker = isCloudflareWorkerRuntime();

  if (isCloudflareWorker) {
    const cfInfo = readCloudflareRuntimeInfo();
    if (cfInfo.ctx) {
      const existing = requestPrismaCache.get(cfInfo.ctx);
      if (existing) {
        return existing;
      }

      const client = createPrismaClient(cfInfo, true);
      if (client) {
        requestPrismaCache.set(cfInfo.ctx, client);
      }
      return client;
    }

    return createPrismaClient(cfInfo, true);
  }

  if (globalForPrisma.prisma) {
    return globalForPrisma.prisma;
  }

  const cfInfo = readCloudflareRuntimeInfo();
  const client = createPrismaClient(cfInfo, false);
  if (client && process.env.NODE_ENV !== 'production') {
    globalForPrisma.prisma = client;
  }
  return client;
}

function createCloudflarePerRequestProxy(): PrismaClient {
  return new Proxy({} as PrismaClient, {
    get(_target, prop) {
      if (prop === 'then') {
        return undefined;
      }

      const client = getPrisma();
      if (!client) {
        throw new Error('DATABASE_NOT_CONFIGURED');
      }

      const value = Reflect.get(client, prop, client);
      return typeof value === 'function' ? value.bind(client) : value;
    },
  });
}

function initPrismaExport(): PrismaClient | null {
  if (isCloudflareWorkerRuntime()) {
    return createCloudflarePerRequestProxy();
  }

  return getPrisma();
}

export const prisma: PrismaClient | null = initPrismaExport();

export function databaseReady(): boolean {
  const cfInfo = readCloudflareRuntimeInfo();
  return Boolean(
    (cfInfo.hyperdriveUrl || readProcessDatabaseUrl() || cfInfo.envDatabaseUrl) &&
      prisma,
  );
}
