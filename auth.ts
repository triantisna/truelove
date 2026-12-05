import { createHash } from 'node:crypto';

import { getCloudflareContext } from '@opennextjs/cloudflare';
import { PrismaAdapter } from '@auth/prisma-adapter';
import { compare } from 'bcryptjs';
import NextAuth, { type Session } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';

import { authConfig } from './auth.config';
import { prisma } from '@/lib/prisma';

function readEnvString(
  source: Record<string, unknown> | NodeJS.ProcessEnv | undefined,
  key: string,
): string {
  if (!source) return '';
  const value = source[key];
  return typeof value === 'string' ? value.trim() : '';
}

async function resolveAuthSecret(): Promise<string> {
  const fromProcess =
    readEnvString(process.env, 'AUTH_SECRET') ||
    readEnvString(process.env, 'NEXTAUTH_SECRET');

  if (fromProcess) {
    return fromProcess;
  }

  let cfEnv: Record<string, unknown> | undefined;
  try {
    const context = await getCloudflareContext({ async: true });
    cfEnv = context?.env as Record<string, unknown> | undefined;
  } catch {
    // Aman diabaikan saat berjalan di Node.js / Vercel
  }

  const fromCloudflare =
    readEnvString(cfEnv, 'AUTH_SECRET') ||
    readEnvString(cfEnv, 'NEXTAUTH_SECRET');

  if (fromCloudflare) {
    return fromCloudflare;
  }

  // Pengaman deterministik terakhir selama transisi env agar tidak melempar MissingSecret
  const seed =
    readEnvString(cfEnv, 'SUPABASE_SERVICE_ROLE_KEY') ||
    readEnvString(process.env, 'SUPABASE_SERVICE_ROLE_KEY') ||
    readEnvString(cfEnv, 'DATABASE_URL') ||
    readEnvString(process.env, 'DATABASE_URL');

  if (seed) {
    return createHash('sha256').update(`truelove-auth:${seed}`).digest('hex');
  }

  return '';
}

type AuthInstance = ReturnType<typeof NextAuth>;

export async function getAuthInstance(): Promise<AuthInstance> {
  const secret = await resolveAuthSecret();

  return NextAuth({
    ...authConfig,
    secret,
    trustHost: true,
    ...(prisma ? { adapter: PrismaAdapter(prisma) } : {}),
    providers: [
      Credentials({
        credentials: {
          email: { label: 'Email', type: 'email' },
          password: { label: 'Password', type: 'password' },
        },
        async authorize(credentials) {
          if (!prisma) {
            return null;
          }

          const rawEmail = credentials?.email;
          const password = credentials?.password;

          if (
            typeof rawEmail !== 'string' ||
            typeof password !== 'string' ||
            !rawEmail.trim() ||
            !password
          ) {
            return null;
          }

          const email = rawEmail.trim().toLowerCase();

          const user = await prisma.user.findFirst({
            where: {
              email: {
                equals: email,
                mode: 'insensitive',
              },
            },
          });

          if (!user || !user.password || user.role !== 'ADMIN') {
            return null;
          }

          const isValidPassword = await compare(password, user.password);

          if (!isValidPassword) {
            return null;
          }

          return {
            id: user.id,
            name: user.name ?? 'Admin',
            email: user.email ?? email,
            role: user.role,
          };
        },
      }),
    ],
  });
}

export async function auth(): Promise<Session | null> {
  const instance = await getAuthInstance();
  return instance.auth();
}

export async function signIn(
  ...args: Parameters<AuthInstance['signIn']>
): ReturnType<AuthInstance['signIn']> {
  const instance = await getAuthInstance();
  return instance.signIn(...args);
}

export async function signOut(
  ...args: Parameters<AuthInstance['signOut']>
): ReturnType<AuthInstance['signOut']> {
  const instance = await getAuthInstance();
  return instance.signOut(...args);
}
