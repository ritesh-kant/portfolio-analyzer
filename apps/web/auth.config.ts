import type { NextAuthConfig } from 'next-auth';
import Google from 'next-auth/providers/google';
import { isAllowedEmail, maySignIn } from './lib/auth/access';

export const authConfig: NextAuthConfig = {
  providers: [Google],
  pages: {
    signIn: '/login',
    // A refused account goes back to the login page, which says why.
    error: '/login',
  },
  session: { strategy: 'jwt', maxAge: 7 * 24 * 60 * 60 },
  callbacks: {
    // Runs in the middleware on every request. The list is checked again here, not only at sign-in: a session cookie
    // lives for days, and taking an address off ALLOWED_EMAILS must end its access.
    authorized({ auth, request }) {
      if (isAllowedEmail(auth?.user?.email)) return true;
      // API callers get a plain 401; pages are redirected to the login page.
      return request.nextUrl.pathname.startsWith('/api/')
        ? Response.json({ error: 'Unauthorized' }, { status: 401 })
        : false;
    },
    signIn({ account, profile }) {
      return maySignIn(account?.provider, profile);
    },
    jwt({ token, user }) {
      if (user?.email) token['email'] = user.email;
      if (user?.name) token['name'] = user.name;
      return token;
    },
    session({ session, token }) {
      session.user.email = token['email'] as string;
      return session;
    },
  },
};
