'use client';

import Link from 'next/link';
import { useRef } from 'react';
import { usePathname } from 'next/navigation';

export const APP_NAV_LINKS = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/tax', label: 'Tax' },
  { href: '/signals', label: 'Signals' },
  { href: '/trading', label: 'Trading' },
  { href: '/board', label: 'Board' },
  { href: '/momentum', label: 'Momentum' },
  { href: '/ar', label: 'AR Strategy' },
  { href: '/ar-auto', label: 'AR auto' },
  { href: '/chart', label: 'Chart' },
  { href: '/screener', label: 'Screener' },
  { href: '/options', label: 'Options' },
] as const;

export function NavLinks() {
  const pathname = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  const links = APP_NAV_LINKS.map(({ href, label }) => {
    const active = pathname === href || pathname.startsWith(`${href}/`);
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? 'page' : undefined}
        onClick={() => {
          if (menu.current?.open) {
            menu.current.open = false;
            trigger.current?.focus();
          }
        }}
        className={`flex min-h-11 items-center rounded-md px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${active ? 'bg-accent text-white' : 'hover:bg-black/5'}`}
      >
        {label}
      </Link>
    );
  });

  return (
    <>
      <nav aria-label="Main" className="hidden items-center gap-1 xl:flex">
        {links}
      </nav>
      <details
        ref={menu}
        className="relative xl:hidden"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && event.currentTarget.open) {
            event.preventDefault();
            event.currentTarget.open = false;
            trigger.current?.focus();
          }
        }}
      >
        <summary ref={trigger} className="min-h-11 cursor-pointer rounded-md border border-black/25 px-3 py-2.5 text-sm font-semibold hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">Menu</summary>
        <nav aria-label="Main" className="absolute right-0 top-full mt-2 max-h-[calc(100dvh-5rem)] w-48 overflow-auto rounded-lg border border-black/20 bg-panel p-2 shadow-card">
          {links}
        </nav>
      </details>
    </>
  );
}
