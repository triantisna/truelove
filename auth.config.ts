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
 * Membaca secret Auth.js secara dinamis di waktu runtime memakai bracket notation
 * agar bundler tidak meng-inline nilai menjadi `undefined` saat `next build`.
 */
export function getRuntimeAuthSecret(): string | undefined {
  const authSecretKey = 'AUTH_SECRET';
  const nextAuthSecretKey = 'NEXTAUTH_SECRET';

  const secret =
    process.env[authSecretKey]?.trim() ||
    process.env[nextAuthSecretKey]?.trim();

  return secret || undefined;
}

/**
 * Edge-compatible NextAuth config shared with middleware.ts.
 * Free of Node.js / database / Cloudflare-specific imports so middleware stays lightweight.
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
