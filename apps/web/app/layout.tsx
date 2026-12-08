import type { Metadata } from 'next';
import { NavLinks } from '../components/nav-links';
import { auth, signOut } from '../auth';

import './globals.css';

export const metadata: Metadata = {
  title: 'Portfolio Analyzer',
  description: 'Portfolio analytics for Indian investors',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();

  return (
    <html lang="en">
      <body>
        <div className="min-h-screen bg-grain">
          <a
            href="#main-content"
            className="sr-only z-50 rounded-md bg-panel p-3 font-semibold focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            Skip to content
          </a>
          <header className="sticky top-0 z-20 border-b border-black/10 bg-panel">
            <div className="mx-auto flex min-h-16 max-w-[1600px] items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
              <p className="font-display text-lg font-semibold leading-tight tracking-tight">Portfolio Analyzer</p>
              <div className="flex shrink-0 items-center gap-2">
                <NavLinks />
                {session?.user && (
                  <form
                    action={async () => {
                      'use server';
                      await signOut({ redirectTo: '/login' });
                    }}
                  >
                    <button
                      type="submit"
                      className="min-h-11 rounded-md border border-black/25 px-3 text-sm font-semibold hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      title={session.user.email ?? undefined}
                    >
                      Sign out
                    </button>
                  </form>
                )}
              </div>
            </div>
          </header>
          <main id="main-content" tabIndex={-1} className="mx-auto max-w-[1600px] scroll-mt-20 px-4 py-5 sm:px-6 lg:px-8">{children}</main>
        </div>
      </body>
    </html>
  );
}
