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
