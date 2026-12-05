import NextAuth from 'next-auth';
import { NextResponse } from 'next/server';

import { authConfig, getRuntimeAuthSecret } from './auth.config';

const { auth } = NextAuth((_req) => ({
  ...authConfig,
  secret: getRuntimeAuthSecret(),
  trustHost: true,
}));

export default auth((req) => {
  const { pathname } = req.nextUrl;
  const isAdminRoute = pathname.startsWith('/admin');
  const isLoginPage = pathname === '/admin/login';
  const isAdmin = req.auth?.user?.role === 'ADMIN';

  if (isAdminRoute && !isLoginPage && !isAdmin) {
    const loginUrl = new URL('/admin/login', req.nextUrl);
    loginUrl.searchParams.set('callbackUrl', pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (isLoginPage && isAdmin) {
    return NextResponse.redirect(new URL('/admin', req.nextUrl));
  }

  return NextResponse.next();
});

export const config = {
  matcher: ['/admin/:path*'],
};
