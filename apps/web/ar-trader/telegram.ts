import http from 'node:http';
import https from 'node:https';
import { tradeMoney } from '../lib/tv/ar-money.ts';
import type { BookChange, BookEvent, BookedTrade } from './core.ts';

/**
 * Telegram alerts for the AR auto paper trader (live mode only), on the same bot and chat as the momentum scanner
 * (SSM `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`).
 *
 * Results, not activity (2026-12-17): one message when a trade closes (won or lost, net of charges, R, how it ended),
 * one summary when the session is over, and a one-line start message. Orders, fills, breakeven moves, cancelled
 * orders and "gone" notes are left out; `TELEGRAM_AR_VERBOSE=1` brings the order/fill/stop/cancel messages back.
 *
 * HTML parse mode: every value is escaped (a symbol like M&M makes Telegram reject the whole message). The token is
 * never logged: errors report only Telegram's status and description.
 */

const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const px = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(2));
const inr = (v: number | null | undefined) =>
  v == null ? '—' : `${v < 0 ? '-' : v > 0 ? '+' : ''}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}`;
const ist = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' });
/** Unix seconds (a booked trade's entry / exit time) as IST HH:MM. */
const hhmm = (s: number | null | undefined) => (s == null ? '—' : new Date((s + 19_800) * 1000).toISOString().slice(11, 16));
const signed = (v: number | null | undefined, digits = 2) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`);

/** How a trade ended, in words. */
const ENDED: Record<string, string> = {
  target: 'target hit',
  stop: 'stopped out',
  trail: 'trailing stop',
  breakeven: 'breakeven stop',
  after: 'stopped after the target',
  time: 'closed at the flat time',
};

/** Which book events get a message: a closed trade; with `verbose`, also orders, fills, breakeven moves and cancels. */
export function alertable(e: BookEvent, verbose = false): boolean {
  if (e.kind === 'exit') return true;
  if (!verbose) return false;
  if (e.kind === 'order' || e.kind === 'fill' || e.kind === 'cancel') return true;
  return e.kind === 'stop' && /breakeven/.test(e.text);
}

function head(t: BookedTrade, icon: string, verb: string) {
  return `${icon} <b>AR ${verb} ${t.dir.toUpperCase()} ${esc(t.market)}</b> · ${t.lots} lot${t.lots === 1 ? '' : 's'} (${t.qty})`;
}

/** The message body for one event, or null when it is not alerted. `account` other than 'live' is shown. */
export function alertText(t: BookedTrade, e: BookEvent, account = t.account, verbose = false): string | null {
  if (!alertable(e, verbose)) return null;
  const risk = Math.abs((t.entry ?? t.limit) - t.stop);
  const rr = risk > 0 ? Math.abs(t.target - (t.entry ?? t.limit)) / risk : 0;
  const plan = `Stop ${px(t.stop)} · Target ${px(t.target)} (${rr.toFixed(1)}R)`;
  const lines: string[] = [];
  const preset = t.preset ? [`Preset: ${esc(t.preset)}`] : [];
  const tail = `<i>${ist(e.at)} IST · paper${account === 'live' ? '' : ` · ${esc(account)}`}</i>`;
  if (e.kind === 'exit') {
    const m = tradeMoney(t);
    const net = m ? m.net : t.pnl;
    const won = (net ?? 0) > 0;
    const how = ENDED[t.outcome ?? ''] ?? esc(t.outcome ?? 'closed');
    lines.push(
      `${won ? '✅' : '❌'} <b>${won ? 'WON' : 'LOST'} ${inr(net)}</b> · ${t.dir.toUpperCase()} ${esc(t.market)}${m ? ' · after charges' : ' · gross'}`,
      `${how} · ${signed(t.r)}R · ${signed(t.points)} pts · ${hhmm(t.entryTime)} → ${hhmm(t.exitTime)}`,
      `Entry ${px(t.entry)}${t.add ? ` and ${px(t.add.price)}` : ''} → exit ${px(t.exit)} · ${t.add ? '2 × ' : ''}${t.lots} lot${t.lots === 1 ? '' : 's'} (${t.add ? '2 × ' : ''}${t.qty})`,
    );
    if (m) lines.push(`Gross ${inr(m.gross)} · charges ₹${Math.round(m.charges.total).toLocaleString('en-IN')}`);
    lines.push(...preset, tail);
    return lines.join('\n');
  }
  if (e.kind === 'order') {
    const atClose = t.entryRule === 'close';
    lines.push(head(t, '📝', 'ORDER'), `${atClose ? 'Entry at the close' : 'Limit'} <b>${px(e.price ?? t.limit)}</b> · ${esc(t.entryRule)} entry`, plan);
    if (t.gamma) {
      const g = t.gamma;
      lines.push(`Gamma: ${esc(g.regime)}${g.fresh ? '' : ' (stale)'}${g.level ? ` · target at ${esc(g.level)}` : ''}${g.at ? ` · taken at ${esc(g.at)}` : ''}`);
    }
    if (t.warnings.length) lines.push(`⚠️ ${esc(t.warnings.join('; '))}`);
  } else if (e.kind === 'fill') {
    lines.push(head(t, t.dir === 'long' ? '🟢' : '🔴', 'FILLED'), `Entry <b>${px(t.entry)}</b>`, plan);
  } else if (e.kind === 'stop') {
    lines.push(head(t, '🛡️', 'STOP'), `Stop moved to <b>${px(e.price)}</b> (breakeven) · entry ${px(t.entry)}`);
  } else {
    lines.push(head(t, '✖️', 'CANCELLED'), `Order @ ${px(t.limit)}: ${esc(t.cancelReason ?? e.text)}`);
  }
  lines.push(...preset, tail);
  return lines.join('\n');
}

/** The one message at the end of the session: how many trades won and lost, the net, and each trade in a line. */
export function daySummary(trades: BookedTrade[], day: string, account = 'live'): string {
  const date = new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  const where = account === 'live' ? '' : ` · ${esc(account)}`;
  const done = trades
    .filter((t) => t.status === 'closed')
    .sort((a, b) => (a.entryTime ?? 0) - (b.entryTime ?? 0))
    .map((t) => ({ t, m: tradeMoney(t) }))
    .filter((x): x is { t: BookedTrade; m: NonNullable<ReturnType<typeof tradeMoney>> } => x.m != null);
  const open = trades.filter((t) => t.status === 'open').length;
  if (!done.length) return `📊 <b>AR day · ${date}</b> · paper${where}\nNo closed trades today${open ? ` (${open} still open)` : ''}.`;
  const won = done.filter((x) => x.m.net > 0).length;
  const net = done.reduce((s, x) => s + x.m.net, 0);
  const gross = done.reduce((s, x) => s + x.m.gross, 0);
  const lines = [
    `📊 <b>AR day · ${date}</b> · paper${where}`,
    `${done.length} trade${done.length === 1 ? '' : 's'} · ✅ ${won} won · ❌ ${done.length - won} lost`,
    `Net <b>${inr(net)}</b> after charges (gross ${inr(gross)})`,
  ];
  for (const { t, m } of done.slice(0, 15)) lines.push(`${m.net > 0 ? '✅' : '❌'} ${esc(t.market)} ${t.dir} ${inr(m.net)} · ${ENDED[t.outcome ?? ''] ?? esc(t.outcome ?? 'closed')}`);
  if (done.length > 15) lines.push(`… and ${done.length - 15} more`);
  if (open) lines.push(`${open} still open`);
  const presets = [...new Set(done.map((x) => x.t.preset).filter((p): p is string => !!p))];
  if (presets.length === 1) lines.push(`Preset: ${esc(presets[0]!)}`);
  else for (const p of presets) lines.push(`${esc(p)}: ${inr(done.filter((x) => x.t.preset === p).reduce((s, x) => s + x.m.net, 0))}`);
  return lines.join('\n');
}

export interface TelegramCfg {
  token: string;
  chatId: string;
}

export function telegramFromEnv(env: NodeJS.ProcessEnv = process.env): TelegramCfg | null {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = env.TELEGRAM_CHAT_ID?.trim();
  return token && chatId ? { token, chatId } : null;
}

/** What the notifier needs of a request and its answer; the tests pass their own. */
type Post = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/**
 * How long one address may take to connect. Node's own limit is 250 ms, and a connection to Telegram from India takes
 * about 200 ms: a small delay went over it, the next address is IPv6, which the task's network does not have, and the
 * message was lost ("fetch failed (ETIMEDOUT)", 2026-12-21 to 12-28). `fetch` has no setting for it, `https` does.
 */
const CONNECT_MS = 5_000;

export const telegramPost = (...[url, init, more = {}]: [...Parameters<Post>, https.RequestOptions?]): ReturnType<Post> =>
  new Promise((resolve, reject) => {
    const { body, ...rest } = init;
    const req = (url.startsWith('http:') ? http : https).request(
      url,
      {
        ...rest,
        headers: { ...rest.headers, 'Content-Length': Buffer.byteLength(body) },
        agent: false,
        autoSelectFamily: true,
        autoSelectFamilyAttemptTimeout: CONNECT_MS,
        ...more,
      } as https.RequestOptions,
      (res) => {
        const parts: Buffer[] = [];
        res.on('data', (d: Buffer) => parts.push(d));
        res.on('error', reject);
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          resolve({ ok: status >= 200 && status < 300, status, json: async () => JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown });
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });

/** Waits before each new try of a message that did not get through. */
const RETRY_MS = [3_000, 10_000, 30_000];

/**
 * A notifier for the trader's book changes. Messages go out one at a time in order; a failure is logged (without the
 * token) and never thrown, so Telegram can never hold up or stop the trader.
 */
export function telegramNotifier(cfg: TelegramCfg, log: (line: string) => void, post: Post = telegramPost, retryMs: readonly number[] = RETRY_MS) {
  let chain: Promise<void> = Promise.resolve();
  // never let the token reach a log line, even inside an error message
  const redact = (v: unknown) => String(v).split(cfg.token).join('<token>');
  const send = async (text: string, tried = 0): Promise<void> => {
    try {
      const res = await post(`https://api.telegram.org/bot${cfg.token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: cfg.chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        let why = '';
        try {
          why = ((await res.json()) as { description?: string }).description ?? '';
        } catch {
          /* no body */
        }
        log(`telegram: HTTP ${res.status}${why ? ` ${redact(why)}` : ''}`);
      } else if (tried) {
        log(`telegram: sent on try ${tried + 1}`);
      }
    } catch (e) {
      // a network error or a timeout: try again after each wait, then give up on this message
      const err = e as { name?: string; message?: string; code?: string; cause?: { code?: string; message?: string } };
      const cause = err.cause?.code ?? err.cause?.message ?? err.code;
      const wait = retryMs[tried];
      log(
        `telegram: ${[err.name ?? 'error', redact(err.message ?? '')].filter(Boolean).join(' ')}${cause ? ` (${redact(cause)})` : ''}` +
          (wait == null ? `; message lost after ${tried + 1} tries` : '; retrying'),
      );
      if (wait != null) {
        await new Promise((r) => setTimeout(r, wait));
        return send(text, tried + 1);
      }
    }
  };
  const verbose = process.env.TELEGRAM_AR_VERBOSE === '1';
  const notify = (c: BookChange) => {
    for (const e of c.events) {
      const text = alertText(c.trade, e, undefined, verbose);
      if (text) chain = chain.then(() => send(text));
    }
    return chain;
  };
  /** A plain message (already HTML-escaped), e.g. the start-of-day line. */
  const say = (text: string) => (chain = chain.then(() => send(text)));
  return Object.assign(notify, { say });
}
