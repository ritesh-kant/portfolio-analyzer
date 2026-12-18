import { existsSync, readFileSync } from 'node:fs';
import { appendFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { ArchiveStore } from './archive.ts';
import { CLOSE_MIN, OPEN_MIN } from './calendar.ts';
import { istDay, istMinute } from './core.ts';
import type { FeedMarket } from './proto.ts';

/**
 * Tick recording for NSE CASH stocks, inside the AR trader (2026-12-18). The trader only trades futures; these
 * stocks ride on its one feed connection so their ticks are recorded every trading day without the Mac.
 *
 *   list   ar-trader/recorded-stocks.json (a FIXED list: tick history is only continuous if a name is recorded daily)
 *   file   one JSONL per stock and day, the Mac recorder's line format (capture_ticks.py), so the chart reads either:
 *          {"t":last-trade ms,"p":price,"q":last-trade qty,"v":day volume,"bp","bq","ap","aq":best bid/ask,"r":recv ms}
 *          one line per NEW trade (a repeated last-trade time is the same trade again and is skipped)
 *   S3     s3://<AR_ARCHIVE_BUCKET>/ticks/<day>/<NSE_EQ_ISIN>.jsonl.gz, the whole day so far, rewritten every
 *          30 minutes and at the end, so a crash loses at most 30 minutes; a restart reads it back and continues
 *
 * Isolation from trading: the recorder never throws into the trader (every entry point catches and logs), it only
 * reads the feed messages the trader's feed hands it for its own keys, and its file and S3 work runs in the
 * background, never awaited by the trading loop. Off with AR_RECORD_STOCKS=0.
 */

export interface StockListEntry {
  symbol: string;
  tier: number;
  added: string;
  reason: string;
}

export interface RecordedStock {
  symbol: string;
  /** Upstox instrument key, NSE_EQ|<ISIN>. */
  key: string;
}

/** One recorded line (capture_ticks.py's format). */
export interface TickLine {
  t: number;
  p: number;
  q: number;
  v: number;
  bp: number | null;
  bq: number | null;
  ap: number | null;
  aq: number | null;
  r: number;
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const STOCK_LIST_FILE = path.join(HERE, 'recorded-stocks.json');

/** The fixed list's symbols, in file order. */
export function readStockList(file = STOCK_LIST_FILE): string[] {
  const body = JSON.parse(readFileSync(file, 'utf8')) as { stocks?: StockListEntry[] };
  return (body.stocks ?? []).map((s) => s.symbol).filter((s) => typeof s === 'string' && s.length > 0);
}

/** The file name the Mac recorder and the chart use for an instrument key. */
export const tickFileName = (key: string): string => `${key.replace('|', '_')}.jsonl`;
export const tickObjectKey = (day: string, key: string): string => `ticks/${day}/${tickFileName(key)}.gz`;

/**
 * A feed message as a recorded line, or null when it carries no trade of `day` (no price yet, or the previous
 * session's last trade, which the feed sends on connect).
 */
export function tickLine(m: FeedMarket, recvMs: number, day: string): TickLine | null {
  const l = m.ltpc;
  if (!l || !(l.ltp > 0) || !(l.ltt > 0)) return null;
  if (istDay(l.ltt / 1000) !== day) return null;
  const q = m.quotes[0];
  return {
    t: l.ltt,
    p: l.ltp,
    q: l.ltq,
    v: m.vtt ?? 0,
    bp: q ? q.bidP : null,
    bq: q ? q.bidQ : null,
    ap: q ? q.askP : null,
    aq: q ? q.askQ : null,
    r: recvMs,
  };
}

/** Per stock: what the day's recording looks like (the pilot's numbers). */
export interface StockHealth {
  symbol: string;
  ticks: number;
  /** Σ last-trade qty ÷ day-volume growth over the same lines: the share of the traded volume the feed showed us. */
  volumeSeen: number | null;
  /** Longest wait between two recorded trades during 09:15–15:30, seconds. */
  longestGapS: number;
  firstT: number | null;
  lastT: number | null;
}

interface StockState {
  stock: RecordedStock;
  file: string;
  objectKey: string;
  lastLtt: number;
  pending: string[];
  ticks: number;
  uploadedTicks: number;
  firstV: number | null;
  lastV: number | null;
  sumQ: number;
  longestGapMs: number;
  firstT: number | null;
  lastT: number | null;
}

export interface StockRecorderOptions {
  day: string;
  stocks: RecordedStock[];
  /** Local folder for the day's files (created). */
  dir: string;
  /** The archive bucket; null = local files only (lost when a Fargate task ends). */
  s3: ArchiveStore | null;
  log: (line: string) => void;
  flushEveryMs?: number;
  uploadEveryMs?: number;
}

export class StockRecorder {
  readonly day: string;
  private readonly states = new Map<string, StockState>();
  private readonly s3: ArchiveStore | null;
  private readonly log: (line: string) => void;
  private readonly dir: string;
  private readonly flushEveryMs: number;
  private readonly uploadEveryMs: number;
  private lastFlushMs = 0;
  private lastUploadMs = 0;
  private busy: Promise<void> | null = null;
  private errors = 0;

  constructor(o: StockRecorderOptions) {
    this.day = o.day;
    this.s3 = o.s3;
    this.log = o.log;
    this.dir = o.dir;
    this.flushEveryMs = o.flushEveryMs ?? 2000;
    this.uploadEveryMs = o.uploadEveryMs ?? 30 * 60_000;
    for (const stock of o.stocks) {
      this.states.set(stock.key, {
        stock,
        file: path.join(o.dir, tickFileName(stock.key)),
        objectKey: tickObjectKey(o.day, stock.key),
        lastLtt: 0,
        pending: [],
        ticks: 0,
        uploadedTicks: 0,
        firstV: null,
        lastV: null,
        sumQ: 0,
        longestGapMs: 0,
        firstT: null,
        lastT: null,
      });
    }
  }

  /** The instrument keys to add to the feed subscription. */
  get keys(): string[] {
    return [...this.states.keys()];
  }

  /**
   * Make the folder and continue what was recorded earlier today: the local file when this machine still has it
   * (a restart of the same process), else the S3 copy (a new Fargate task). Never throws.
   */
  async start(now = Date.now()): Promise<void> {
    this.lastFlushMs = now;
    this.lastUploadMs = now;
    try {
      await mkdir(this.dir, { recursive: true });
    } catch (e) {
      this.fail(`folder ${this.dir}`, e);
      return;
    }
    let resumed = 0;
    for (const s of this.states.values()) {
      try {
        let body: string | null = existsSync(s.file) ? await readFile(s.file, 'utf8') : null;
        if (body == null && this.s3) {
          const gz = await this.s3.get(s.objectKey);
          if (gz) {
            body = gunzipSync(gz).toString('utf8');
            await writeFile(s.file, body);
          }
        }
        if (body) {
          for (const line of body.split('\n')) {
            if (!line) continue;
            this.count(s, JSON.parse(line) as TickLine);
          }
          s.uploadedTicks = s.ticks;
          resumed += 1;
        }
      } catch (e) {
        this.fail(`resume ${s.stock.symbol}`, e);
      }
    }
    if (resumed) this.log(`stock ticks: continued today's recording of ${resumed} stock(s) (${this.totalTicks()} ticks so far)`);
  }

  /** A feed message for one of the recorder's keys; false when the key is not one of them. Never throws. */
  onMarket(key: string, m: FeedMarket, recvMs: number): boolean {
    const s = this.states.get(key);
    if (!s) return false;
    try {
      const line = tickLine(m, recvMs, this.day);
      if (!line || line.t === s.lastLtt) return true; // no trade today, or the same trade again
      this.count(s, line);
      s.pending.push(JSON.stringify(line));
    } catch (e) {
      this.fail(`tick ${s.stock.symbol}`, e);
    }
    return true;
  }

  /** Called from the trading loop: starts a flush or an upload in the background when one is due. Never blocks. */
  step(now = Date.now()): void {
    if (this.busy) return;
    const upload = now - this.lastUploadMs >= this.uploadEveryMs;
    if (!upload && now - this.lastFlushMs < this.flushEveryMs) return;
    this.lastFlushMs = now;
    if (upload) this.lastUploadMs = now;
    this.busy = (upload ? this.upload(false) : this.flush()).finally(() => {
      this.busy = null;
    });
  }

  /** The last flush and upload, then the day's health per stock. Never throws. */
  async finish(): Promise<StockHealth[]> {
    try {
      await this.busy;
      await this.upload(true);
    } catch (e) {
      this.fail('finish', e);
    }
    const health = this.health();
    for (const h of health) {
      const seen = h.volumeSeen == null ? '–' : `${Math.round(h.volumeSeen * 100)}%`;
      this.log(`stock ticks ${h.symbol}: ${h.ticks} ticks, volume seen ${seen}, longest gap ${h.longestGapS} s`);
    }
    if (this.errors) this.log(`stock ticks: ${this.errors} error(s) today (logged above)`);
    return health;
  }

  health(): StockHealth[] {
    return [...this.states.values()].map((s) => {
      const grew = s.firstV != null && s.lastV != null ? s.lastV - s.firstV : 0;
      return {
        symbol: s.stock.symbol,
        ticks: s.ticks,
        volumeSeen: grew > 0 ? s.sumQ / grew : null,
        longestGapS: Math.round(s.longestGapMs / 1000),
        firstT: s.firstT,
        lastT: s.lastT,
      };
    });
  }

  private totalTicks(): number {
    let n = 0;
    for (const s of this.states.values()) n += s.ticks;
    return n;
  }

  private count(s: StockState, line: TickLine): void {
    if (s.lastT != null && line.t > s.lastT) {
      const minute = istMinute(line.t / 1000);
      if (minute > OPEN_MIN && minute <= CLOSE_MIN - 15) s.longestGapMs = Math.max(s.longestGapMs, line.t - s.lastT);
    }
    if (s.firstV == null) s.firstV = line.v;
    else s.sumQ += line.q; // the first line's qty is part of the volume before it
    s.lastV = line.v;
    s.lastLtt = line.t;
    s.firstT ??= line.t;
    s.lastT = line.t;
    s.ticks += 1;
  }

  private async flush(): Promise<void> {
    for (const s of this.states.values()) {
      if (!s.pending.length) continue;
      const lines = s.pending;
      s.pending = [];
      try {
        await appendFile(s.file, `${lines.join('\n')}\n`);
      } catch (e) {
        s.pending = lines.concat(s.pending); // keep them for the next try
        this.fail(`write ${s.stock.symbol}`, e);
      }
    }
  }

  private async upload(final: boolean): Promise<void> {
    await this.flush();
    if (!this.s3) {
      if (final) this.log(`stock ticks: ${this.totalTicks()} ticks in ${this.dir} (no AR_ARCHIVE_BUCKET: not uploaded)`);
      return;
    }
    let files = 0;
    let bytes = 0;
    for (const s of this.states.values()) {
      if (s.ticks - s.pending.length === s.uploadedTicks) continue; // nothing new on disk
      try {
        if (!(await stat(s.file).catch(() => null))) continue;
        const raw = await readFile(s.file);
        // ticks that arrived during the read are still in `pending` (only flush() moves them to the file)
        const ticks = s.ticks - s.pending.length;
        const body = gzipSync(raw);
        await this.s3.put(s.objectKey, body, { ticks: String(ticks), day: this.day, symbol: s.stock.symbol });
        s.uploadedTicks = ticks;
        files += 1;
        bytes += body.length;
      } catch (e) {
        this.fail(`upload ${s.stock.symbol}`, e);
      }
    }
    if (files || final) {
      this.log(`stock ticks: ${files} file(s) uploaded (${(bytes / 1048576).toFixed(1)} MB), ${this.totalTicks()} ticks today${final ? ', final' : ''}`);
    }
  }

  private fail(what: string, e: unknown): void {
    this.errors += 1;
    if (this.errors <= 50) this.log(`stock ticks: ${what} failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * The live trader's recorder: the fixed list, resolved to instrument keys, recording to S3 when the archive bucket
 * is set. Null when switched off or nothing resolves. Never throws.
 */
export async function stockRecorderFromEnv(
  day: string,
  log: (line: string) => void,
  deps: {
    resolve: (symbol: string) => Promise<string | undefined>;
    s3: () => Promise<ArchiveStore | null>;
    list?: () => string[];
  },
): Promise<StockRecorder | null> {
  try {
    if (process.env.AR_RECORD_STOCKS === '0') {
      log('stock ticks: off (AR_RECORD_STOCKS=0)');
      return null;
    }
    const symbols = (deps.list ?? readStockList)();
    const stocks: RecordedStock[] = [];
    const missing: string[] = [];
    for (const symbol of symbols) {
      const key = await deps.resolve(symbol).catch(() => undefined);
      if (key) stocks.push({ symbol, key });
      else missing.push(symbol);
    }
    if (missing.length) log(`stock ticks: no NSE_EQ instrument for ${missing.join(', ')}: not recorded`);
    if (!stocks.length) return null;
    const s3 = await deps.s3().catch(() => null);
    const dir = path.join(process.env.AR_STOCK_TICKS_DIR || path.join(os.tmpdir(), 'ar-stock-ticks'), day);
    const rec = new StockRecorder({ day, stocks, dir, s3, log });
    await rec.start();
    log(`stock ticks: recording ${stocks.length} stocks (${stocks.map((s) => s.symbol).join(', ')})${s3 ? ' to S3' : ` to ${dir} only`}`);
    return rec;
  } catch (e) {
    log(`stock ticks: could not start: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}
