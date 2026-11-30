import type { BookChange, BookEvent, BookedTrade } from './core.ts';

/**
 * Telegram alerts for the AR auto paper trader (live mode only), on the same bot and chat as the momentum scanner
 * (SSM `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`). One message per event that matters: a new order, a fill, a stop moved
 * to breakeven, an exit, a cancelled order. Trailing-stop moves and candle-close revisions are left out (one per candle).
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

/** Which book events get a message. */
export function alertable(e: BookEvent): boolean {
  if (e.kind === 'order' || e.kind === 'fill' || e.kind === 'exit' || e.kind === 'cancel' || e.kind === 'vanished') return true;
  return e.kind === 'stop' && /breakeven/.test(e.text);
}

function head(t: BookedTrade, icon: string, verb: string) {
  return `${icon} <b>AR ${verb} ${t.dir.toUpperCase()} ${esc(t.market)}</b> · ${t.lots} lot${t.lots === 1 ? '' : 's'} (${t.qty})`;
}

/** The message body for one event, or null when it is not alerted. `account` other than 'live' is shown. */
export function alertText(t: BookedTrade, e: BookEvent, account = t.account): string | null {
  if (!alertable(e)) return null;
  const risk = Math.abs((t.entry ?? t.limit) - t.stop);
  const rr = risk > 0 ? Math.abs(t.target - (t.entry ?? t.limit)) / risk : 0;
  const plan = `Stop ${px(t.stop)} · Target ${px(t.target)} (${rr.toFixed(1)}R)`;
  const lines: string[] = [];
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
  } else if (e.kind === 'exit') {
    const icon = (t.pnl ?? 0) > 0 ? '💰' : (t.pnl ?? 0) < 0 ? '🔻' : '⚪';
    lines.push(
      head(t, icon, 'EXIT'),
      `${esc(t.outcome ?? '')} @ <b>${px(t.exit)}</b> · entry ${px(t.entry)}`,
      `${t.points == null ? '—' : `${t.points >= 0 ? '+' : ''}${t.points.toFixed(2)}`} pts · ${t.r == null ? '—' : `${t.r >= 0 ? '+' : ''}${t.r.toFixed(2)}R`} · <b>${inr(t.pnl)}</b> gross`,
    );
  } else if (e.kind === 'cancel') {
    lines.push(head(t, '✖️', 'CANCELLED'), `Order @ ${px(t.limit)}: ${esc(t.cancelReason ?? e.text)}`);
  } else {
    lines.push(head(t, '❔', 'GONE'), esc(e.text));
  }
  lines.push(`<i>${ist(e.at)} IST · paper${account === 'live' ? '' : ` · ${esc(account)}`}</i>`);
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

/**
 * A notifier for the trader's book changes. Messages go out one at a time in order; a failure is logged (without the
 * token) and never thrown, so Telegram can never hold up or stop the trader.
 */
export function telegramNotifier(cfg: TelegramCfg, log: (line: string) => void, fetcher: typeof fetch = fetch, retryMs = 3000) {
  let chain: Promise<void> = Promise.resolve();
  // never let the token reach a log line, even inside an error message
  const redact = (v: unknown) => String(v).split(cfg.token).join('<token>');
  const send = async (text: string, attempt = 1): Promise<void> => {
    try {
      const res = await fetcher(`https://api.telegram.org/bot${cfg.token}/sendMessage`, {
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
      }
    } catch (e) {
      // a network error (fetch's TypeError, a timeout): one retry after 3 s, then give up on this message
      const err = e as { name?: string; message?: string; cause?: { code?: string; message?: string } };
      const cause = err.cause ? ` (${err.cause.code ?? err.cause.message ?? ''})` : '';
      log(`telegram: ${err.name ?? 'error'} ${redact(err.message ?? '')}${redact(cause)}${attempt === 1 ? '; retrying' : ''}`);
      if (attempt === 1) {
        await new Promise((r) => setTimeout(r, retryMs));
        return send(text, 2);
      }
    }
  };
  const notify = (c: BookChange) => {
    for (const e of c.events) {
      const text = alertText(c.trade, e);
      if (text) chain = chain.then(() => send(text));
    }
    return chain;
  };
  /** A plain message (already HTML-escaped), e.g. the start-of-day line. */
  const say = (text: string) => (chain = chain.then(() => send(text)));
  return Object.assign(notify, { say });
}
