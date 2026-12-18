/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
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
  },
};

export default nextConfig;
