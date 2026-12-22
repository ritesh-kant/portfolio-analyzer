import NextAuth, { type NextAuthResult } from 'next-auth';
import { authConfig } from './auth.config';
import { authDisabled, isCrossSiteWrite } from './lib/auth/access';
import type { NextMiddleware, NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

const nextAuth: NextAuthResult = NextAuth(authConfig);

const authMiddleware = nextAuth.auth as NextMiddleware;

export default function middleware(req: NextRequest) {
  // Before the DISABLE_AUTH shortcut: with auth off, any website open in the same browser could otherwise post to
  // localhost (switch the AR trader on, start a recorder).
  if (req.nextUrl.pathname.startsWith('/api/') && isCrossSiteWrite(req.method, req.headers)) {
    return NextResponse.json({ error: 'Cross-origin request refused' }, { status: 403 });
  }
  if (authDisabled()) return NextResponse.next();
  return authMiddleware(req, {} as Parameters<NextMiddleware>[1]);
}

// Everything is private except Next's static files, the login page itself and the sign-in endpoints. Each exception
// is an exact path or a whole folder, so a future /login-history or /api/authors is not public by accident.
// /m and /m/ are the phone app's page and icons (public/m): they hold no data, and must open from the phone's own copy
// before anyone is signed in. Its numbers come from /api/phone/, which is private like every other API, except
// /api/phone/watch: a scheduled job calls it, it answers the same to everyone, and alerts at most once a day.
export const config = {
  matcher: ['/((?!_next/static/|favicon\\.ico$|login$|m$|m/|api/auth/|api/phone/watch$).*)'],
};
