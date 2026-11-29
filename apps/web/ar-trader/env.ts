import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Local runs: fill missing environment variables from the repo's `.env` and `apps/web/.env.local` (the same files the
 * Python services and the chart read). On Fargate everything comes from the task definition / SSM, and these files
 * do not exist. Values are never printed.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
// Run by node, HERE is apps/web/ar-trader; bundled by Next it points into .next/, so fall back to the working dir.
export const WEB_DIR =
  [path.resolve(HERE, '..'), process.cwd(), path.resolve(process.cwd(), 'apps/web')].find((d) => existsSync(path.join(d, 'ar-trader'))) ??
  path.resolve(HERE, '..');
export const REPO_ROOT = path.resolve(WEB_DIR, '../..');

let loaded = false;
export function loadEnv(): void {
  if (loaded) return;
  loaded = true;
  for (const file of [path.join(WEB_DIR, '.env.local'), path.join(REPO_ROOT, '.env')]) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!m || process.env[m[1]!]) continue;
      process.env[m[1]!] = m[2]!.replace(/^["']|["']$/g, '');
    }
  }
}

/** The read-only market-data token (falls back to the daily OAuth one), as the scanner and the recorder do. */
export function marketDataToken(): string {
  loadEnv();
  return process.env.UPSTOX_ANALYTICS_TOKEN || process.env.UPSTOX_ACCESS_TOKEN || '';
}
