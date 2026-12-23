import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

/**
 * A version of the strategy's own code, for the stored replays: they stay right through a deploy that changes only pages,
 * and the deployed site finds those of a local server. It must hash exactly what readVersion() in
 * lib/tv/recorded-futures.server.ts does, at build time because a deployed function has no sources to read.
 */
function strategyVersion() {
  const hash = createHash('sha1');
  for (const dir of ['lib/tv', 'ar-trader']) {
    for (const name of readdirSync(path.join(import.meta.dirname, dir)).sort()) {
      if (!/\.(ts|tsx|mjs)$/.test(name) || /\.test\./.test(name)) continue;
      hash.update(name).update(readFileSync(path.join(import.meta.dirname, dir, name)));
    }
  }
  return hash.digest('hex');
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  env: { STRATEGY_VERSION: strategyVersion() },
  // next/image is not used; this turns the /_next/image endpoint off (it has had unauthenticated RCE and DoS bugs).
  images: { unoptimized: true },
  // The phone app is one static page (public/m/index.html) at /m; its service worker lives in /m/ but looks after /m.
  async rewrites() {
    return [{ source: '/m', destination: '/m/index.html' }];
  },
  async headers() {
    return [
      { source: '/m/sw.js', headers: [{ key: 'Service-Worker-Allowed', value: '/m' }] },
      {
        source: '/:path*',
        headers: [
          // 'self', not 'none': the multi-chart layouts load /chart?pane=N in iframes.
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
  // lib/tv/ticks.server.ts points at ../signal-engine (the Mac tick recorder, its data/ticks files and its venv), so
  // Next's file tracing copied the whole signal-engine folder into every route that imports it. On Vercel those
  // routes never read it (ticks come from Mongo there), and it pushed api/chart/backtest/recorded-futures to 431 MB,
  // over Vercel's 250 MB function limit (deploys failed from c51192e, 2026-12-18). Local runs read the files from
  // disk directly, so excluding them from the bundle changes nothing there.
  // Also the build cache: recorded-futures.server.ts's codeVersion() reads path.join(process.cwd(), dir), so tracing
  // takes in all of apps/web, including .next/cache (234 MB of webpack cache when a build cache is restored, as on
  // Vercel: 266 MB after the first fix). On Vercel codeVersion() uses STRATEGY_VERSION (above) and reads no files.
  outputFileTracingExcludes: {
    '*': ['../signal-engine/**', '.next/cache/**'],
  },
};

export default nextConfig;
