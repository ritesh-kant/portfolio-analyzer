import { type LiveBroker, LiveBrokerError, type LiveOrder, type LivePosition, type NewOrder, type OrderChange } from './types.ts';

/**
 * A broker that fills from quotes: shadow mode (live quotes, no real orders), replays of recorded sessions, tests.
 *   MARKET           fills at the far side of the quote (buy at the ask, sell at the bid)
 *   LIMIT            fills at the ask / bid when it crosses it; resting, only when a trade prints THROUGH it
 *   SL-M             triggers on a trade at or past its trigger, then fills at the far side
 * An order acts on the first quote AFTER it was sent (`latencyMs`), never on the one that caused it. No queue, no
 * depth: one lot in liquid futures only.
 */

export interface Quote {
  /** Trade time, ms. */
  t: number;
  ltp: number;
  bid: number | null;
  ask: number | null;
}

type SimOrder = LiveOrder & { liveAt: number; sentAt: number; mods: number };

export class SimBroker implements LiveBroker {
  readonly name = 'simulated';
  readonly book = new Map<string, SimOrder>();
  private readonly pos = new Map<string, number>();
  private n = 0;
  now = 0;
  latencyMs: number;
  /** A new order shows in `orders()` only this long after it was sent (a slow order book). */
  bookLagMs = 0;
  available = 10_000_000;
  marginRate = 0.12;
  /** Tests: called before each request; may throw a LiveBrokerError. `after` throws once the request was applied. */
  fault: ((op: 'place' | 'modify' | 'cancel' | 'orders' | 'positions', o?: NewOrder | OrderChange) => 'after' | void) | null = null;
  private readonly last = new Map<string, Quote>();
  requests = 0;

  constructor(latencyMs = 300) {
    this.latencyMs = latencyMs;
  }

  private guard(op: Parameters<NonNullable<SimBroker['fault']>>[0], o?: NewOrder | OrderChange) {
    this.requests += 1;
    return this.fault?.(op, o) === 'after';
  }

  quote(symbol: string, q: Quote) {
    this.now = Math.max(this.now, q.t);
    this.last.set(symbol, q);
    for (const o of this.book.values()) if (o.symbol === symbol && q.t >= o.liveAt) this.match(o, q);
  }

  private match(o: SimOrder, q: Quote) {
    if (o.state !== 'open' && o.state !== 'trigger-pending') return;
    const buy = o.side === 'BUY';
    const far = buy ? (q.ask ?? q.ltp) : (q.bid ?? q.ltp);
    if (o.type === 'SL-M') {
      if (!(buy ? q.ltp >= o.trigger : q.ltp <= o.trigger)) return;
      this.fill(o, buy ? Math.max(far, q.ltp) : Math.min(far, q.ltp));
    } else if (o.type === 'MARKET') this.fill(o, far);
    else if (buy ? far <= o.price : far >= o.price) this.fill(o, far);
    else if (buy ? q.ltp < o.price : q.ltp > o.price) this.fill(o, o.price);
  }

  private fill(o: SimOrder, price: number) {
    o.state = 'complete';
    o.filled = o.qty;
    o.avg = price;
    o.message = 'COMPLETE';
    this.pos.set(o.symbol, (this.pos.get(o.symbol) ?? 0) + (o.side === 'BUY' ? o.qty : -o.qty));
  }

  async orders(): Promise<LiveOrder[]> {
    this.guard('orders');
    return [...this.book.values()].filter((o) => this.now - o.sentAt >= this.bookLagMs).map(({ liveAt: _l, sentAt: _s, mods: _m, ...o }) => ({ ...o }));
  }

  async positions(): Promise<LivePosition[]> {
    this.guard('positions');
    return [...this.pos].filter(([, q]) => q !== 0).map(([symbol, qty]) => ({ symbol, qty }));
  }

  private checkTrigger(symbol: string, side: 'BUY' | 'SELL', trigger: number | undefined) {
    const ltp = this.last.get(symbol)?.ltp;
    if (ltp != null && trigger != null && (side === 'SELL' ? trigger >= ltp : trigger <= ltp))
      throw new LiveBrokerError('refused', `trigger ${trigger} is already past the last price ${ltp}`);
  }

  async place(o: NewOrder): Promise<string> {
    const after = this.guard('place', o);
    if (o.type === 'SL-M') this.checkTrigger(o.symbol, o.side, o.trigger);
    const id = `S${++this.n}`;
    this.book.set(id, {
      id, tag: o.tag, symbol: o.symbol, side: o.side, type: o.type, state: o.type === 'SL-M' ? 'trigger-pending' : 'open',
      qty: o.qty, filled: 0, avg: 0, price: o.price ?? 0, trigger: o.trigger ?? 0, message: '', liveAt: this.now + this.latencyMs, sentAt: this.now, mods: 0,
    });
    if (after) throw new LiveBrokerError('unknown', 'reply lost');
    return id;
  }

  async modify(id: string, c: OrderChange): Promise<void> {
    const after = this.guard('modify', c);
    const o = this.book.get(id);
    if (!o || (o.state !== 'open' && o.state !== 'trigger-pending')) throw new LiveBrokerError('refused', 'order cannot be modified: not open');
    if (o.mods >= 25) throw new LiveBrokerError('refused', 'Maximum allowed order modifications exceeded');
    o.mods += 1;
    if (c.type === 'SL-M') this.checkTrigger(o.symbol, o.side, c.trigger);
    Object.assign(o, { type: c.type, qty: c.qty, price: c.price ?? 0, trigger: c.trigger ?? 0, state: c.type === 'SL-M' ? 'trigger-pending' : 'open', liveAt: this.now + this.latencyMs });
    if (after) throw new LiveBrokerError('unknown', 'reply lost');
  }

  async cancel(id: string): Promise<void> {
    const after = this.guard('cancel');
    const o = this.book.get(id);
    if (!o || (o.state !== 'open' && o.state !== 'trigger-pending')) throw new LiveBrokerError('refused', 'order cannot be cancelled: not open');
    o.state = 'cancelled';
    o.message = 'CANCELLED';
    if (after) throw new LiveBrokerError('unknown', 'reply lost');
  }

  async margin(o: NewOrder) {
    const p = o.price ?? this.last.get(o.symbol)?.ltp ?? 0;
    return { required: p * o.qty * this.marginRate, available: this.available };
  }
}
