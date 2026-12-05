import { getCloudflareContext } from '@opennextjs/cloudflare';
import type { DefaultSession, NextAuthConfig } from 'next-auth';

declare module 'next-auth' {
  interface User {
    role?: string;
  }

  interface Session {
    user: {
      role?: string;
    } & DefaultSession['user'];
  }
}

declare module '@auth/core/jwt' {
  interface JWT {
    role?: string;
  }
}

/**
 * Resolve Auth.js secret lazily at request time so both Vercel/Node.js
 * (`process.env`) and Cloudflare Workers (`getCloudflareContext`) work seamlessly.
 */
export function resolveAuthSecret(): string | undefined {
  const fromProcessEnv =
    process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();

  if (fromProcessEnv) {
    return fromProcessEnv;
  }

  try {
    const context = getCloudflareContext({ async: false });
    const cfEnv = context?.env as Record<string, unknown> | undefined;
    const fromCloudflare =
      (typeof cfEnv?.AUTH_SECRET === 'string' && cfEnv.AUTH_SECRET.trim()) ||
      (typeof cfEnv?.NEXTAUTH_SECRET === 'string' &&
        cfEnv.NEXTAUTH_SECRET.trim()) ||
      '';

    if (fromCloudflare) {
      return fromCloudflare;
    }
  } catch {
    // Normal di luar Cloudflare Workers (Vercel / Node.js lokal)
  }

  return undefined;
}

/**
 * Edge-compatible NextAuth config shared with middleware.ts.
 * Database-backed Credentials provider is registered in auth.ts (Node.js runtime).
 */
export const authConfig = {
  trustHost: true,
  pages: {
    signIn: '/admin/login',
  },
  session: {
    strategy: 'jwt',
  },
  providers: [],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.role = user.role;
      }

      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.role =
          typeof token.role === 'string' ? token.role : undefined;
      }

      return session;
    },
  },
} satisfies NextAuthConfig;
