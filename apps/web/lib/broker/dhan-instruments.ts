/**
 * Dhan addresses a stock by numeric security id, not symbol. Its per-segment master (NSE_EQ is ~1.6 MB of CSV,
 * redirected to S3) is refreshed daily. Bonds, warrants and NCDs share a company's UNDERLYING_SYMBOL
 * (MOTHERSON has an NCD row), so only INSTRUMENT_TYPE "ES" (equity shares) is kept.
 */
const MASTER_URL = 'https://api.dhan.co/v2/instrument/NSE_EQ';
const DAY_MS = 86_400_000;

interface Master {
  at: number;
  bySymbol: Map<string, string>;
}
let master: Master | null = null;
let inflight: Promise<Master> | null = null;

/** Symbol → security id from the NSE_EQ CSV; exported for tests. The file has no quoted fields. */
export function parseMaster(csv: string): Map<string, string> {
  const lines = csv.split(/\r?\n/);
  const head = (lines[0] ?? '').split(',');
  const col = (name: string) => head.indexOf(name);
  const [id, sym, type, series] = [col('SECURITY_ID'), col('UNDERLYING_SYMBOL'), col('INSTRUMENT_TYPE'), col('SERIES')];
  if (id < 0 || sym < 0 || type < 0) throw new Error('Dhan instrument master: unexpected columns');
  const out = new Map<string, string>();
  for (const line of lines.slice(1)) {
    const f = line.split(',');
    if (f[type] !== 'ES' || !f[sym] || !f[id]) continue;
    // One row per symbol today; if a symbol ever appears in two series, the EQ row wins.
    if (!out.has(f[sym]) || f[series] === 'EQ') out.set(f[sym], f[id]);
  }
  return out;
}

async function loadMaster(): Promise<Master> {
  if (master && Date.now() - master.at <= DAY_MS) return master;
  inflight ??= (async () => {
    const res = await fetch(MASTER_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Dhan instrument master HTTP ${res.status}`);
    const fresh: Master = { at: Date.now(), bySymbol: parseMaster(await res.text()) };
    master = fresh;
    return fresh;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

export async function securityId(symbol: string): Promise<string | undefined> {
  return (await loadMaster()).bySymbol.get(symbol);
}
