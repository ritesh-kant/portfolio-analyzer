import { createHash } from 'node:crypto';
import type { BookedTrade, Contract } from '../core.ts';
import { type DayState, type LiveControl, type LiveMode, charges, dayBlock, entryBlock } from './guards.ts';
import { type LiveBroker, LiveBrokerError, type LiveOrder, type NewOrder, type OrderState, type OrderType, type Side } from './types.ts';

/**
 * Turns the paper book's trades into broker orders and keeps them protected.
 *
 * The strategy stays where it is: the paper `Book` says when a trade is on, where its stop is NOW (breakeven, trail,
 * runner, gamma and flat-time settings all end up in `stopNow` / `status`) and when it is over. This class only
 * carries that out, so a new strategy setting needs no change here. What happened at the broker is always read back
 * from the broker, never assumed.
 *
 *   entry   paper order resting → a LIMIT at its price; paper entry at the candle close → a LIMIT that crosses the
 *           spread but pays at most `maxSlipR` of the risk, cancelled after 10 s
 *   stop    an SL-M at the exchange as soon as anything is filled, so it protects even if this process dies
 *   moves   the same SL-M modified, only ever tighter
 *   exit    (target, flat time, kill, loss limit) the SAME stop order turned into a MARKET order. There is never a
 *           second closing order beside the stop: two could both fill and open a position the other way
 *
 * A request whose reply is lost is never sent again: it is looked up by its tag first. Every order is written to the
 * store before it is sent, so a restart finds it.
 */

export interface Slot {
  role: 'entry' | 'stop' | 'exit';
  tag: string;
  id: string | null;
  type: OrderType;
  qty: number;
  trigger: number | null;
  /** Last request sent for it (or last seen resting normally), ms. */
  at: number;
  /** Last modification sent, ms: the order book can show the old order for a moment after it. */
  movedAt?: number;
  state: OrderState | 'sent' | 'lost';
  filled: number;
  avg: number;
  mods: number;
  /** We asked for its cancellation (else a cancelled stop was cancelled by someone else). */
  cancelling?: boolean;
}

export type LiveState = 'active' | 'closed' | 'skipped';

export interface LiveTrade {
  /** `<mode>:<paper trade key>` */
  _id: string;
  key: string;
  mode: LiveMode;
  day: string;
  market: string;
  symbol: string;
  dir: 'long' | 'short';
  qty: number;
  tick: number;
  state: LiveState;
  /** Paper prices when it was taken. */
  paperEntry: number;
  stop: number;
  target: number;
  slots: Slot[];
  /** Set once, never unset: from then on the position is being closed. */
  exitWhy: string | null;
  /** The position was closed or changed by someone else: only take our own orders away, then stop. */
  outside?: boolean;
  entry: number | null;
  exit: number | null;
  /** ₹ before / after charges, once closed. */
  gross: number | null;
  net: number | null;
  refusals: number;
  openedAt: number;
  closedAt: number | null;
  events: { at: number; text: string }[];
}

export interface LiveQuote {
  /** When this quote arrived, ms: a quiet future still sends bid/ask changes, so it is not the last trade's time. */
  t: number;
  /** The last trade, ms. */
  traded: number;
  ltp: number;
  bid: number | null;
  ask: number | null;
}

/** One future as the trader sees it now. */
export interface LiveMarket {
  market: string;
  contract: Contract;
  cfgHash: string;
  /** The followed preset's trades: the only ones a new order may come from. */
  trades: BookedTrade[];
  /** Other presets' trades: only to go on managing one already followed, when another preset has become the first. */
  others?: BookedTrade[];
  quote: LiveQuote | null;
}

export interface LiveStore {
  control(): Promise<LiveControl>;
  halt(why: string): Promise<void>;
  /** Today's trades of this mode, and any older one still active. */
  load(mode: LiveMode, day: string): Promise<LiveTrade[]>;
  save(t: LiveTrade): Promise<void>;
  /** Take or renew the right to be the only process sending orders; false = another one holds it. */
  lease(nowMs: number): Promise<boolean>;
}

export interface ExecutorDeps {
  mode: 'shadow' | 'live';
  day: string;
  broker: LiveBroker;
  store: LiveStore;
  log: (line: string) => void;
  /** Reaches a person (Telegram). */
  alert: (text: string) => void;
}

const ENTRY_WAIT_MS = 10_000;
/** A paper fill older than this is not chased (restart, a slow step). */
const FRESH_MS = 15_000;
/** The paper limit filled and ours has not: give up after this. */
const TOUCH_WAIT_MS = 60_000;
/** A lost request not in the broker's order book after this long was never registered. */
const LOST_MS = 10_000;
/** … and is still watched for this long, in case it turns up late. */
const LATE_MS = 60_000;
const SETTLE_MS = 1500;
const RETRY_MS = 2000;
const EXIT_WAIT_MS = 5000;
/** Kite allows 25 modifications per order: a fresh stop before that. One is kept for turning it into the exit. */
const MAX_MODS = 20;
const CONTROL_MS = 2000;
const LEASE_MS = 5000;
const AUDIT_MS = 5000;
const IDLE_AUDIT_MS = 30_000;
const OUR_TAG = /^AR[0-9a-f]{16}$/;
const UNMANAGED_MS = 30_000;

const done = (s: Slot) => s.state === 'complete' || s.state === 'cancelled' || s.state === 'rejected' || s.state === 'lost';
const sum = (slots: Slot[]) => slots.reduce((a, s) => a + s.filled, 0);
const avgOf = (slots: Slot[]) => {
  const q = sum(slots);
  return q > 0 ? slots.reduce((a, s) => a + s.filled * s.avg, 0) / q : null;
};
const entries = (t: LiveTrade) => t.slots.filter((s) => s.role === 'entry');
const closers = (t: LiveTrade) => t.slots.filter((s) => s.role !== 'entry');
/** Units held now, from the broker's own fills. */
export const held = (t: LiveTrade) => sum(entries(t)) - sum(closers(t));

export const roundTick = (p: number, tick: number, how: 'near' | 'down' | 'up' = 'near') => {
  const n = p / tick;
  const k = how === 'near' ? Math.round(n) : how === 'down' ? Math.floor(n + 1e-6) : Math.ceil(n - 1e-6);
  return Number((k * tick).toFixed(4));
};

const istMinute = (ms: number) => Math.floor((ms / 60_000 + 330) % 1440);

export class LiveExecutor {
  readonly trades = new Map<string, LiveTrade>();
  control: LiveControl | null = null;
  /** Why nothing new may be opened now, for the status page. */
  block: string | null = 'starting';
  private readonly d: ExecutorDeps;
  private readonly skipped = new Set<string>();
  private readonly warned = new Set<string>();
  private readonly odd = new Map<string, number>();
  private controlAt = -Infinity;
  private leaseAt = -Infinity;
  /** null = not known yet, or the store did not answer. */
  private leased: boolean | null = null;
  private auditAt = -Infinity;
  private failingSince: number | null = null;
  private busy = false;
  private now = 0;

  constructor(d: ExecutorDeps) {
    this.d = d;
  }

  async init(): Promise<void> {
    this.trades.clear();
    for (const t of await this.d.store.load(this.d.mode, this.d.day)) {
      if (t.state === 'skipped') this.skipped.add(t.key);
      else this.trades.set(t.key, t);
    }
    const open = this.active();
    if (open.length) this.say(`restarted with ${open.length} live trade(s): ${open.map((t) => t.market).join(', ')}`);
  }

  active(): LiveTrade[] {
    return [...this.trades.values()].filter((t) => t.state === 'active');
  }

  private say(text: string) {
    this.d.log(text);
    this.d.alert(text);
  }

  private once(key: string, text: string) {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.say(text);
  }

  private note(t: LiveTrade, text: string, alert = false) {
    t.events.push({ at: this.now, text });
    const line = `${t.market} ${t.dir}: ${text}`;
    if (alert) this.say(line);
    else this.d.log(line);
  }

  private async halt(why: string) {
    if (this.control && !this.control.halt) this.control = { ...this.control, halt: { at: this.now, why } };
    this.once(`halt:${why}`, `HALTED, no new entries: ${why}`);
    await this.d.store.halt(why).catch((e) => this.d.log(`halt not saved: ${String(e)}`));
  }

  dayState(markets: Map<string, LiveMarket>): DayState {
    const all = [...this.trades.values()].filter((t) => t.day === this.d.day);
    const closed = all.filter((t) => t.state === 'closed' && t.net != null).sort((a, b) => a.closedAt! - b.closedAt!);
    let net = closed.reduce((a, t) => a + t.net!, 0);
    for (const t of all) {
      const q = held(t);
      const entry = avgOf(entries(t));
      const ltp = markets.get(t.market)?.quote?.ltp;
      if (t.state !== 'active' || q <= 0 || entry == null || ltp == null) continue;
      net += (t.dir === 'long' ? ltp - entry : entry - ltp) * q - charges(t.dir, entry, ltp, q);
    }
    let lossesRow = 0;
    for (const t of [...closed].reverse()) {
      if (t.net! >= 0) break;
      lossesRow += 1;
    }
    const active = all.filter((t) => t.state === 'active');
    return { trades: closed.length + active.length, open: active.length, net, lossesRow };
  }

  /** Called every ~0.5 s. Never throws. */
  async step(nowMs: number, list: LiveMarket[]): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.now = nowMs;
    try {
      await this.run(nowMs, new Map(list.map((m) => [m.market, m])));
    } catch (e) {
      this.once(`step:${String(e)}`, `live executor error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.busy = false;
    }
  }

  private async run(now: number, markets: Map<string, LiveMarket>) {
    if (now - this.controlAt >= CONTROL_MS) {
      try {
        this.control = await this.d.store.control();
        this.controlAt = now;
      } catch (e) {
        this.d.log(`live control read failed: ${String(e)}`);
        // the switch cannot be read, so it cannot be trusted to say "go"
        if (now - this.controlAt > 30_000) this.block = 'the live switch cannot be read';
      }
    }
    if (now - this.leaseAt >= LEASE_MS) {
      const ok = await this.d.store.lease(now).catch(() => null);
      this.leaseAt = now;
      if (ok === false && this.leased !== false) this.once('lease', 'another process holds the live-order lease: this one sends nothing');
      if (ok && this.leased === false) await this.init(); // taken over: what the other one did is in the store
      this.leased = ok;
    }
    const c = this.control;
    if (!c) return;
    if (this.leased === false) {
      this.block = 'another process holds the live-order lease';
      return;
    }
    const active = this.active();
    let orders: LiveOrder[] | null = null;
    const audit = now - this.auditAt >= (active.length ? AUDIT_MS : IDLE_AUDIT_MS);
    if (active.length || audit) {
      orders = await this.read(now);
      if (!orders) {
        this.block = 'the broker is not answering';
        return; // nothing can be decided without the order book; the stops rest at the exchange
      }
    }
    if (orders) {
      const day = this.dayState(markets);
      const all = c.kill
        ? `kill switch (${c.kill.why})`
        : istMinute(now) >= c.limits.hardFlat
          ? 'hard flat time'
          : day.net <= -c.limits.maxLossDay
            ? `day loss limit (₹${Math.round(day.net)})`
            : null;
      await Promise.all(active.map((t) => this.manage(t, orders!, markets.get(t.market) ?? null, all)));
      if (audit) {
        this.auditAt = now;
        await this.audit(orders);
      }
    }
    await this.open(now, markets, c);
  }

  /** The broker's order book; null while it does not answer. */
  private async read(now: number): Promise<LiveOrder[] | null> {
    try {
      const o = await this.d.broker.orders();
      if (this.failingSince != null && this.warned.delete('down')) this.say('the broker answers again');
      this.failingSince = null;
      return o;
    } catch (e) {
      this.failingSince ??= now;
      const why = e instanceof Error ? e.message : String(e);
      if (e instanceof LiveBrokerError && e.kind === 'auth') {
        this.once('auth', `CLOSE BY HAND IN KITE IF NEEDED: the Zerodha login is no longer valid (${why}). Stops already placed stay at the exchange`);
        await this.halt('the Zerodha login is not valid');
      } else if (now - this.failingSince > 15_000)
        this.once('down', `the broker has not answered for 15 s (${why}): stops stay at the exchange, but moves, targets and exits are not being sent`);
      return null;
    }
  }

  // ── one trade ────────────────────────────────────────────────────────────

  private sync(t: LiveTrade, orders: LiveOrder[]) {
    for (const s of t.slots) {
      if (done(s) && s.state !== 'lost') continue;
      const o = orders.find((x) => (s.id ? x.id === s.id : x.tag === s.tag));
      if (!o) {
        if (!s.id && s.state === 'sent' && this.now - s.at > LOST_MS) {
          s.state = 'lost';
          this.note(t, `${s.role} order was never registered at the broker`);
        }
        continue;
      }
      if (s.state === 'lost') this.note(t, `${s.role} order turned up late at the broker`, true);
      const was = { state: s.state, filled: s.filled };
      Object.assign(s, { id: o.id, state: o.state, filled: o.filled, avg: o.avg, type: o.type, qty: o.qty, trigger: o.type === 'SL-M' ? o.trigger : s.trigger });
      if (s.filled > was.filled) this.note(t, `${s.role} filled ${s.filled}/${s.qty} @ ${s.avg}`, true);
      else if (s.state === 'rejected' && was.state !== 'rejected') this.note(t, `${s.role} order REJECTED: ${o.message}`, true);
    }
  }

  private async manage(t: LiveTrade, orders: LiveOrder[], m: LiveMarket | null, all: string | null) {
    const before = JSON.stringify(t);
    this.sync(t, orders);
    const paper = (m?.trades.find((x) => x.key === t.key) ?? m?.others?.find((x) => x.key === t.key)) ?? null;
    const q = m?.quote ?? null;
    const long = t.dir === 'long';
    if (!t.exitWhy) {
      const why =
        all ??
        (paper?.status === 'closed' ? (paper.outcome ?? 'closed') : null) ??
        (paper?.status === 'cancelled' ? 'order cancelled' : null) ??
        (paper?.status === 'open' && q && q.traded - paper.updatedAt > UNMANAGED_MS ? 'the strategy stopped following this trade' : null);
      if (why) {
        t.exitWhy = why;
        this.note(t, `closing: ${why}`);
      }
    }
    const entry = entries(t).find((s) => !done(s)) ?? null;
    if (entry) await this.manageEntry(t, entry, paper);
    const n = held(t);
    const cover = closers(t).find((s) => !done(s)) ?? null;
    if (t.outside) {
      if (cover) await this.cancel(t, cover);
      else if (!entries(t).some((s) => !done(s))) this.finishOutside(t);
    } else if (n < 0) {
      await this.halt(`${t.symbol}: more was closed than opened, a position the other way may be open. Check Kite now`);
      if (cover) await this.cancel(t, cover);
    } else if (n === 0) {
      if (cover) await this.cancel(t, cover);
      else if (!t.slots.some((s) => !done(s) || (s.state === 'lost' && this.now - s.at < LATE_MS))) this.finish(t);
    } else {
      const want = paper && !t.exitWhy ? paper.stopNow : t.stop;
      const refused = closers(t).some((s) => s.role === 'stop' && s.state === 'rejected');
      if (!t.exitWhy && refused) t.exitWhy = 'the stop order was rejected';
      if (!t.exitWhy && !cover && q && (long ? q.ltp <= want : q.ltp >= want)) t.exitWhy = 'price is past the stop';
      if (t.exitWhy) await this.exit(t, cover, n);
      else await this.protect(t, cover, n, want, q);
    }
    if (JSON.stringify(t) !== before) await this.save(t);
  }

  private async manageEntry(t: LiveTrade, s: Slot, paper: BookedTrade | null) {
    const resting = paper?.status === 'working';
    const wait = paper?.entryRule === 'close' ? ENTRY_WAIT_MS : TOUCH_WAIT_MS;
    const since = paper?.entryRule === 'close' ? t.openedAt : (paper?.liveFillAt ?? this.now);
    if (t.exitWhy || (!resting && this.now - since > wait)) await this.cancel(t, s);
  }

  private async cancel(t: LiveTrade, s: Slot) {
    if (!s.id || (s.cancelling && this.now - s.at < RETRY_MS)) return;
    s.cancelling = true;
    s.at = this.now;
    try {
      await this.d.broker.cancel(s.id);
      this.note(t, `${s.role} order cancel sent`);
    } catch (e) {
      this.note(t, `${s.role} cancel: ${e instanceof Error ? e.message : String(e)}`); // filled meanwhile, or retried
    }
  }

  /** Keep one stop at the exchange, for everything held, at the paper stop or tighter. */
  private async protect(t: LiveTrade, cover: Slot | null, n: number, want: number, q: LiveQuote | null) {
    const long = t.dir === 'long';
    const px = roundTick(want, t.tick);
    if (!cover) {
      const last = closers(t).at(-1);
      if (last?.state === 'cancelled' && !last.cancelling && !(await this.stillHeld(t, n))) return;
      await this.send(t, 'stop', { type: 'SL-M', qty: n, trigger: px });
      return;
    }
    if (cover.cancelling || !cover.id) return; // being replaced, or its reply was lost: known at the next read
    if (cover.state === 'open') {
      // triggered but not filled: price ran through the protection band
      if (this.now - cover.at > EXIT_WAIT_MS) t.exitWhy = 'the stop triggered but did not fill';
      return;
    }
    if (cover.state !== 'trigger-pending' || this.now - (cover.movedAt ?? 0) < SETTLE_MS) return;
    const tighter = cover.trigger == null || (long ? px > cover.trigger + 1e-9 : px < cover.trigger - 1e-9);
    if (!tighter && cover.qty === n) {
      cover.at = this.now;
      return;
    }
    const to = tighter ? px : cover.trigger!;
    if (q && (long ? q.ltp <= to : q.ltp >= to)) {
      t.exitWhy = 'price is past the new stop';
      return;
    }
    if (cover.mods >= MAX_MODS) {
      await this.cancel(t, cover);
      return;
    }
    cover.mods += 1;
    cover.movedAt = this.now;
    try {
      await this.d.broker.modify(cover.id, { type: 'SL-M', qty: n, trigger: to });
      this.note(t, `stop ${cover.trigger} → ${to}`);
      Object.assign(cover, { trigger: to, qty: n, state: 'pending', at: this.now });
      t.refusals = 0;
    } catch (e) {
      const refused = e instanceof LiveBrokerError && e.kind === 'refused';
      this.note(t, `stop move to ${to} ${refused ? 'refused' : 'not confirmed'}: ${e instanceof Error ? e.message : String(e)}`);
      if (refused && ++t.refusals >= 3) t.exitWhy = 'the stop could not be moved';
    }
  }

  private async exit(t: LiveTrade, cover: Slot | null, n: number) {
    if (!cover) {
      const last = closers(t).at(-1);
      if (last?.role === 'exit' && last.state !== 'complete' && this.now - last.at < RETRY_MS) return;
      // a stop someone else cancelled usually means they closed the position by hand
      if (last?.state === 'cancelled' && !last.cancelling && !(await this.stillHeld(t, n))) return;
      if (closers(t).filter((s) => s.role === 'exit').length >= 3) this.once(`stuck:${t.key}`, `CLOSE ${t.symbol} BY HAND IN KITE: three exit orders failed (still trying)`);
      await this.send(t, 'exit', { type: 'MARKET', qty: n });
      return;
    }
    if (!cover.id) return;
    if (cover.type === 'MARKET' || cover.cancelling) {
      if (this.now - cover.at > EXIT_WAIT_MS) {
        if (cover.type === 'MARKET') this.once(`slow:${t.key}:${cover.tag}`, `${t.symbol}: the exit order has not filled in ${EXIT_WAIT_MS / 1000} s, replacing it`);
        await this.cancel(t, cover);
      }
      return;
    }
    if (cover.state === 'pending' || this.now - (cover.movedAt ?? 0) < SETTLE_MS) return;
    cover.movedAt = this.now;
    try {
      await this.d.broker.modify(cover.id, { type: 'MARKET', qty: n });
      this.note(t, 'stop order turned into a market exit');
      Object.assign(cover, { type: 'MARKET', state: 'pending', at: this.now });
    } catch (e) {
      const refused = e instanceof LiveBrokerError && e.kind === 'refused';
      this.note(t, `market exit ${refused ? 'refused' : 'not confirmed'}: ${e instanceof Error ? e.message : String(e)}`);
      // cancel it, and send a new market order only once the broker shows it cancelled
      if (refused) await this.cancel(t, cover);
    }
  }

  /** Does the account still hold this trade? If not, it was closed outside: stop managing it. */
  private async stillHeld(t: LiveTrade, n: number): Promise<boolean> {
    let net: number;
    try {
      net = (await this.d.broker.positions()).find((p) => p.symbol === t.symbol)?.qty ?? 0;
    } catch {
      return false; // unknown: no new order now, asked again at the next step
    }
    if ((t.dir === 'long' ? net : -net) >= n) return true;
    await this.markOutside(t, net);
    return false;
  }

  private async markOutside(t: LiveTrade, net: number) {
    if (t.outside) return;
    t.outside = true;
    t.exitWhy ??= 'closed outside the bot';
    this.note(t, `changed outside the bot (the account holds ${net}): taking our orders away`, true);
    await this.halt(`${t.symbol} was changed outside the bot`);
  }

  private finishOutside(t: LiveTrade) {
    t.state = 'closed';
    t.closedAt = this.now;
    t.entry = avgOf(entries(t));
    this.note(t, 'no longer managed; its result is not known here, see Kite', true);
  }

  private async send(t: LiveTrade, role: Slot['role'], o: Pick<NewOrder, 'type' | 'qty' | 'price' | 'trigger'>) {
    const side: Side = (role === 'entry') === (t.dir === 'long') ? 'BUY' : 'SELL';
    const tag = `AR${createHash('sha256').update(`${t._id}:${role}:${t.slots.length}`).digest('hex').slice(0, 16)}`;
    const s: Slot = { role, tag, id: null, type: o.type, qty: o.qty, trigger: o.trigger ?? null, at: this.now, state: 'sent', filled: 0, avg: 0, mods: 0 };
    t.slots.push(s);
    const saved = await this.save(t);
    // an entry nobody could find again after a crash is not sent; a stop or an exit always is
    if (role === 'entry' && !saved) {
      s.state = 'lost';
      return;
    }
    try {
      s.id = await this.d.broker.place({ tag, symbol: t.symbol, side, ...o });
      this.note(t, `${role}: ${side} ${o.qty} ${o.type}${o.price != null ? ` @ ${o.price}` : ''}${o.trigger != null ? ` trigger ${o.trigger}` : ''}`);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      if (e instanceof LiveBrokerError && e.kind !== 'unknown') {
        s.state = 'rejected';
        this.note(t, `${role} order refused: ${why}`, true);
      } else this.note(t, `${role} order: reply lost (${why}), looking it up`, true);
    }
  }

  private finish(t: LiveTrade) {
    t.state = 'closed';
    t.closedAt = this.now;
    t.entry = avgOf(entries(t));
    t.exit = avgOf(closers(t));
    const q = sum(entries(t));
    if (!q || t.entry == null || t.exit == null) {
      t.state = 'skipped';
      this.trades.delete(t.key);
      this.skipped.add(t.key);
      this.note(t, 'never filled', true);
      return;
    }
    if (!t.exitWhy) t.exitWhy = 'stop';
    t.gross = (t.dir === 'long' ? t.exit - t.entry : t.entry - t.exit) * q;
    t.net = t.gross - charges(t.dir, t.entry, t.exit, q);
    this.note(t, `CLOSED (${t.exitWhy}) ${t.entry.toFixed(2)} → ${t.exit.toFixed(2)}: ₹${Math.round(t.net)} after charges`, true);
  }

  private async save(t: LiveTrade): Promise<boolean> {
    try {
      await this.d.store.save(t);
      return true;
    } catch (e) {
      this.d.log(`live trade save failed: ${String(e)}`);
      return false;
    }
  }

  // ── the account against our own record ───────────────────────────────────

  private async audit(orders: LiveOrder[]) {
    // one of our own orders that no trade here knows (a crash between saving and sending): never leave it resting
    const known = new Set([...this.trades.values()].flatMap((t) => t.slots.map((s) => s.tag)));
    for (const o of orders) {
      if (!o.tag || !OUR_TAG.test(o.tag) || known.has(o.tag) || !['open', 'trigger-pending'].includes(o.state)) continue;
      await this.halt(`an unknown bot order is resting (${o.symbol} ${o.side} ${o.qty}): cancelling it`);
      await this.d.broker.cancel(o.id).catch((e) => this.d.log(`orphan cancel: ${String(e)}`));
    }
    let pos: Map<string, number>;
    try {
      pos = new Map((await this.d.broker.positions()).map((p) => [p.symbol, p.qty]));
    } catch {
      return;
    }
    const today = [...this.trades.values()].filter((t) => t.day === this.d.day || t.state === 'active');
    for (const symbol of new Set(today.map((t) => t.symbol))) {
      const mine = today.filter((t) => t.symbol === symbol && t.state === 'active');
      const quiet = mine.every((t) => t.slots.every((s) => done(s) || (s.role !== 'entry' && s.state === 'trigger-pending')));
      const ours = mine.reduce((a, t) => a + held(t) * (t.dir === 'long' ? 1 : -1), 0);
      const theirs = pos.get(symbol) ?? 0;
      const seen = quiet && theirs !== ours ? (this.odd.get(symbol) ?? 0) + 1 : 0;
      this.odd.set(symbol, seen);
      if (seen < 2) continue;
      // closed by hand: our resting stop would now OPEN a position the other way
      if (theirs === 0) for (const t of mine) await this.markOutside(t, theirs);
      else await this.halt(`${symbol}: the account holds ${theirs}, the bot expects ${ours}. Check Kite`);
    }
  }

  // ── new entries ──────────────────────────────────────────────────────────

  private async open(now: number, markets: Map<string, LiveMarket>, c: LiveControl) {
    const state = this.dayState(markets);
    this.block =
      dayBlock(c, this.d.day, state) ??
      (c.mode !== this.d.mode ? `this process runs in ${this.d.mode} mode` : null) ??
      (now - this.controlAt > 30_000 ? 'the live switch cannot be read' : null) ??
      (!this.leased ? 'the live-order lease could not be confirmed' : null);
    for (const m of markets.values()) {
      for (const p of m.trades) {
        if (p.day !== this.d.day || this.trades.has(p.key) || this.skipped.has(p.key)) continue;
        const fresh = p.status === 'working' || (p.status === 'open' && p.liveFillAt != null && now - p.liveFillAt <= FRESH_MS);
        if (!fresh) continue;
        const crossing = p.status === 'open';
        const long = p.dir === 'long';
        const q = m.quote;
        const far = crossing && q ? (long ? (q.ask ?? q.ltp) : (q.bid ?? q.ltp)) : null;
        const entry = p.entry ?? p.limit;
        const qty = c.limits.lots * m.contract.lotSize;
        const symbol = m.contract.symbol.replace(/\.NFO$/, '');
        const why =
          this.block ??
          // one position per trade here: a second lot at the target is paper only
          (p.settings?.afterTarget === 'add' ? 'its preset adds a second lot at the target, which real orders do not do' : null) ??
          entryBlock(c, this.dayState(markets), {
            day: this.d.day, minute: istMinute(now), market: m.market, dir: p.dir, entry, stop: p.stopNow, target: p.target,
            qty, cfgHash: m.cfgHash, quoteAge: q ? (now - q.t) / 1000 : null, far, ltp: q?.ltp ?? null,
          });
        const t: LiveTrade = {
          _id: `${this.d.mode}:${p.key}`, key: p.key, mode: this.d.mode, day: this.d.day, market: m.market, symbol, dir: p.dir, qty,
          tick: m.contract.tickSize, state: 'active', paperEntry: entry, stop: p.stopNow, target: p.target, slots: [], exitWhy: null,
          entry: null, exit: null, gross: null, net: null, refusals: 0, openedAt: now, closedAt: null, events: [],
        };
        const cap = crossing ? (long ? entry + c.limits.maxSlipR * (entry - p.stopNow) : entry - c.limits.maxSlipR * (p.stopNow - entry)) : entry;
        const order = { type: 'LIMIT' as const, qty, price: roundTick(cap, t.tick, long ? 'down' : 'up') };
        const no = why ?? (await this.marginBlock({ tag: 'margin', symbol, side: long ? 'BUY' : 'SELL', ...order }));
        if (no) {
          this.skipped.add(p.key);
          t.state = 'skipped';
          this.note(t, `not sent: ${no}`, this.d.mode === 'live' && c.mode === 'live');
          await this.save(t);
          continue;
        }
        this.trades.set(p.key, t);
        await this.send(t, 'entry', order);
        await this.save(t);
      }
    }
  }

  private async marginBlock(o: NewOrder): Promise<string | null> {
    try {
      const { required, available } = await this.d.broker.margin(o);
      return required > available * 0.9 ? `margin ₹${Math.round(required)} needed, ₹${Math.round(available)} free (10% is kept back)` : null;
    } catch (e) {
      return `the margin could not be checked: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
}
