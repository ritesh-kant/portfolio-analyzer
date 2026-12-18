/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // lib/tv/ticks.server.ts points at ../signal-engine (the Mac tick recorder, its data/ticks files and its venv), so
    // Next's file tracing copied the whole signal-engine folder into every route that imports it. On Vercel those
    // routes never read it (ticks come from Mongo there), and it pushed api/chart/backtest/recorded-futures to 431 MB,
    // over Vercel's 250 MB function limit (deploys failed from c51192e, 2026-12-18). Local runs read the files from
    // disk directly, so excluding them from the bundle changes nothing there.
    outputFileTracingExcludes: {
      '*': ['../signal-engine/**'],
    },
  },
};

export default nextConfig;
