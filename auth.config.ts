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
 * Edge-compatible NextAuth config shared with middleware.ts.
 * Uses a getter for `secret` so runtime env vars are always read dynamically
 * without importing Node.js, database, or Cloudflare-specific modules.
 */
export const authConfig = {
  get secret() {
    return process.env['AUTH_SECRET'] || process.env['NEXTAUTH_SECRET'];
  },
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
