import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { PrismaAdapter } from '@auth/prisma-adapter';
import { compare } from 'bcryptjs';

import { authConfig } from './auth.config';
import { prisma } from '@/lib/prisma';

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  get secret() {
    return process.env['AUTH_SECRET'] || process.env['NEXTAUTH_SECRET'];
  },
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
