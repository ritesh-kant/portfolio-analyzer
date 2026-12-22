/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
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
  // Vercel: 266 MB after the first fix). On Vercel codeVersion() uses the commit SHA and reads no files.
  outputFileTracingExcludes: {
    '*': ['../signal-engine/**', '.next/cache/**'],
  },
};

export default nextConfig;
