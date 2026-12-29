'use client';

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { DELTA_INR, deltaBySymbol } from '../../lib/tv/delta-market';
import type { BrokerOrder, BrokerPosition, OrderKind, Product, Side } from '../../lib/broker/types';

const GREEN = '#089981';
const RED = '#f23645';
const RED_BG = '#3a1d22';
const input =
  'h-7 w-full rounded border border-[#363a45] bg-[#131722] px-2 text-[13px] text-[#d1d4dc] outline-none focus:border-[#2962ff] disabled:opacity-40';
/** Order book poll while the broker's push feed is down; with the feed up, pushes trigger refreshes and this is a safety net. */
const POLL_MS = 3000;
const POLL_LIVE_MS = 15_000;

interface BrokerInfo {
  id: string;
  name: string;
  configured: boolean;
  connected: boolean;
  /** Leveraged futures (Delta): contracts, and a stop loss with every order. */
  futures?: boolean;
  /** A practice account: its orders are not real, so they do not need the live switch. */
  demo?: boolean;
}
interface Overview {
  live: boolean;
  maxQty: number;
  maxNotional: number;
  brokers: BrokerInfo[];
}
interface Snapshot {
  user: string;
  orders: BrokerOrder[];
  positions: BrokerPosition[];
  /** Rupees in the account, where the broker reports it. */
  balance?: number;
}

const money = (n: number | null | undefined) =>
  Number.isFinite(n) ? (n as number).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';
const tone = (n: number | null | undefined) => ((n ?? 0) > 0 ? GREEN : (n ?? 0) < 0 ? RED : '#b2b5be');
const clientId = () => `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** One box of the ticket with its name above it: a filled box must still say whether it is the price or the stop. */
const Field = ({ name, children }: { name: string; children: ReactNode }) => (
  <label className="block">
    <span className="mb-0.5 block text-[11px] text-[#787b86]">{name}</span>
    {children}
  </label>
);

/**
 * Real-money ticket for the broker you pick. Unlike the paper panel it keeps no account of its own: orders and
 * positions are whatever the broker reports, polled while the panel is open.
 */
export function BrokerPanel({
  selected,
  symbol,
  lastPrice,
  onClose,
}: {
  /** Broker the Trade dialog picked; overrides the remembered one. */
  selected?: string | null;
  symbol: string;
  lastPrice: number | null;
  onClose: () => void;
}) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [brokerId, setBrokerId] = useState<string>('');
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [side, setSide] = useState<Side>('buy');
  const [kind, setKind] = useState<OrderKind>('limit');
  const [product, setProduct] = useState<Product>('intraday');
  const [qty, setQty] = useState('1');
  const [price, setPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [busy, setBusy] = useState(false);
  const [feed, setFeed] = useState<'live' | 'down' | null>(null);
  const [editing, setEditing] = useState<{ id: string; kind: OrderKind; qty: string; price: string } | null>(null);
  const pending = useRef(false);
  /** A refresh asked for while one is in flight runs right after it, instead of being dropped until the next poll. */
  const again = useRef(false);

  const broker = overview?.brokers.find((b) => b.id === brokerId);
  const futures = broker?.futures ?? false;
  const contract = futures ? deltaBySymbol(symbol) : undefined;
  /** This broker trades the symbol on the chart. */
  const tradable = futures ? contract != null : symbol.endsWith('.NS');
  const ticker = contract?.symbol ?? symbol.replace(/\.NS$/, '');
  /** Rupees one unit is worth per unit of price: a share 1, a contract its size at Delta's fixed rate. */
  const inrPerPoint = contract ? contract.contractSize * DELTA_INR : 1;

  useEffect(() => {
    let alive = true;
    fetch('/api/broker', { cache: 'no-store' })
      .then(async (r) => {
        const body = (await r.json()) as Overview & { error?: string };
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        if (!alive) return;
        setOverview(body);
        let saved = '';
        try {
          saved = localStorage.getItem('tv:broker') ?? '';
        } catch {
          /* storage blocked: fall back to the first broker */
        }
        const wanted = selected && body.brokers.some((b) => b.id === selected) ? selected : saved;
        setBrokerId(body.brokers.some((b) => b.id === wanted) ? wanted : (body.brokers[0]?.id ?? ''));
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (selected) setBrokerId(selected);
  }, [selected]);

  const refresh = useCallback(async (): Promise<void> => {
    if (!brokerId) return;
    if (pending.current) {
      again.current = true;
      return;
    }
    pending.current = true;
    again.current = false;
    try {
      const r = await fetch(`/api/broker/${brokerId}/snapshot`, { cache: 'no-store' });
      const body = (await r.json()) as Snapshot & { error?: string };
      if (r.status === 401) {
        setSnap(null);
        setOverview((o) => o && { ...o, brokers: o.brokers.map((b) => (b.id === brokerId ? { ...b, connected: false } : b)) });
        return;
      }
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      setSnap(body);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      pending.current = false;
      if (again.current) void refresh();
    }
  }, [brokerId]);

  useEffect(() => {
    setSnap(null);
    if (!broker?.connected) return;
    void refresh();
    const t = setInterval(() => void refresh(), feed === 'live' ? POLL_LIVE_MS : POLL_MS);
    return () => clearInterval(t);
  }, [broker?.connected, brokerId, refresh, feed]);

  // The broker pushes every order change (fill, partial fill, modify, cancel, reject); re-read the book the moment
  // one arrives instead of waiting up to a poll interval.
  useEffect(() => {
    setFeed(null);
    if (!broker?.connected || typeof EventSource === 'undefined') return;
    const es = new EventSource(`/api/broker/${brokerId}/stream`);
    es.addEventListener('order', () => void refresh());
    es.addEventListener('feed', (ev) => {
      const { state } = JSON.parse((ev as MessageEvent<string>).data) as { state: 'live' | 'down' };
      setFeed(state);
      if (state === 'live') void refresh();
    });
    es.onerror = () => setFeed('down');
    return () => es.close();
  }, [broker?.connected, brokerId, refresh]);

  /** After our own action: refresh now, and again shortly in case the push feed is down (TRANSIT → PENDING). */
  const settle = () => {
    void refresh();
    if (feed !== 'live') for (const ms of [500, 1500]) setTimeout(() => void refresh(), ms);
  };

  const pick = (id: string) => {
    setBrokerId(id);
    try {
      localStorage.setItem('tv:broker', id);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    // Delta's ticket has no stop entry; its stop is the loss limit below
    if (futures) setKind((k) => (k === 'stop' ? 'limit' : k));
  }, [futures]);

  const needsPrice = kind === 'limit' || kind === 'stop';
  const n = Number(qty);
  const p = Number(price);
  const ref = needsPrice ? p : (lastPrice ?? 0);
  const sl = Number(stopLoss);
  const stopOk = !futures || (sl > 0 && ref > 0 && (side === 'buy' ? sl < ref : sl > ref));
  const valid = tradable && Number.isInteger(n) && n > 0 && (!needsPrice || p > 0) && ref > 0 && stopOk;
  const real = broker?.demo ? 'DEMO ORDER (no real money)' : 'LIVE ORDER with real money';

  const place = async () => {
    if (!valid || !broker) return;
    const what = `${side.toUpperCase()} ${n} ${ticker} ${kind}${needsPrice ? ` @ ${p}` : ''} (${futures ? `stop loss ${sl}, worth ₹${money(ref * n * inrPerPoint)}` : product}) on ${broker.name}`;
    if (!window.confirm(`${real}:\n\n${what}\n\nSend it?`)) return;
    setBusy(true);
    setNotice(null);
    const t0 = performance.now();
    try {
      const r = await fetch(`/api/broker/${brokerId}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: clientId(),
          symbol: ticker,
          side,
          kind,
          qty: n,
          product,
          ...(kind === 'limit' ? { price: p } : {}),
          ...(kind === 'stop' ? { trigger: p } : {}),
          ...(futures ? { stopLoss: sl } : {}),
          ...(lastPrice != null ? { refPrice: lastPrice } : {}),
        }),
      });
      const body = (await r.json()) as { orderId?: string; error?: string };
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      setNotice(`Order ${body.orderId} accepted in ${Math.round(performance.now() - t0)} ms`);
      settle();
    } catch (e) {
      setNotice(`Refused: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  /** Sell a long or buy back a short, whole, at the price on offer. The broker can only shrink the position with it. */
  const closePosition = async (x: BrokerPosition) => {
    if (!broker) return;
    const n = Math.abs(x.qty);
    if (!window.confirm(`${real}:\n\nClose ${x.symbol}: ${x.qty > 0 ? 'SELL' : 'BUY'} ${n} contracts at the market price on ${broker.name}\n\nSend it?`)) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/broker/${brokerId}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: clientId(), symbol: x.symbol, side: x.qty > 0 ? 'sell' : 'buy', kind: 'market', qty: n, product: x.product, closeOnly: true }),
      });
      const body = (await r.json()) as { orderId?: string; error?: string };
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      setNotice(`Closing order ${body.orderId} accepted`);
      settle();
    } catch (e) {
      setNotice(`Close failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: string) => {
    setBusy(true);
    try {
      const r = await fetch(`/api/broker/${brokerId}/orders?orderId=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!r.ok) throw new Error(((await r.json()) as { error?: string }).error ?? `HTTP ${r.status}`);
      setNotice(`Cancel sent for ${id}`);
      settle();
    } catch (e) {
      setNotice(`Cancel failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (o: BrokerOrder) =>
    setEditing({ id: o.id, kind: o.kind, qty: String(o.qty), price: o.kind === 'market' ? '' : String(o.price || '') });

  const saveEdit = async () => {
    if (!editing || !broker) return;
    const q = Number(editing.qty);
    const px = Number(editing.price);
    const what = `${editing.id}: ${q} ${editing.kind}${editing.kind === 'market' ? '' : ` @ ${px}`} on ${broker.name}`;
    if (!window.confirm(`${broker.demo ? 'MODIFY DEMO ORDER' : 'MODIFY LIVE ORDER'}\n\n${what}\n\nSend it?`)) return;
    setBusy(true);
    const t0 = performance.now();
    try {
      const r = await fetch(`/api/broker/${brokerId}/orders`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: editing.id,
          kind: editing.kind,
          qty: q,
          ...(editing.kind === 'limit' ? { price: px } : {}),
          ...(editing.kind === 'stop' ? { trigger: px } : {}),
          ...(lastPrice != null ? { refPrice: lastPrice } : {}),
        }),
      });
      if (!r.ok) throw new Error(((await r.json()) as { error?: string }).error ?? `HTTP ${r.status}`);
      setNotice(`Modify for ${editing.id} accepted in ${Math.round(performance.now() - t0)} ms`);
      setEditing(null);
      settle();
    } catch (e) {
      setNotice(`Modify failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const demo = broker?.demo ?? false;
  const live = (overview?.live ?? false) || demo;

  return (
    <div className="relative flex w-[340px] shrink-0 flex-col tv-scroll overflow-y-auto border-l border-[#2a2e39] bg-[#131722] text-[12px] text-[#b2b5be]">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[#2a2e39] px-3">
        <span className="text-[14px] font-medium text-white">Broker</span>
        <span
          className="rounded px-1.5 py-0.5 text-[11px] font-semibold"
          style={{ background: live && !demo ? RED_BG : '#2a2e39', color: live && !demo ? RED : '#787b86' }}
          title={demo ? 'A practice account: no real money' : live ? 'Orders sent from this panel are real' : 'Server has live orders switched off'}
        >
          {demo ? 'DEMO' : live ? 'LIVE' : 'READ-ONLY'}
        </span>
        <button type="button" onClick={onClose} className="text-[#787b86] hover:text-white" aria-label="Close broker panel">
          ✕
        </button>
      </div>

      <div className="space-y-2 border-b border-[#2a2e39] px-3 py-2.5">
        <div className="flex gap-2">
          <select className={input} value={brokerId} onChange={(e) => pick(e.target.value)} aria-label="Broker">
            {overview?.brokers.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {broker && !broker.connected ? (
            broker.configured ? (
              <a
                href={`/api/broker/${broker.id}/login`}
                className="flex h-7 shrink-0 items-center rounded bg-[#2962ff] px-3 text-white hover:bg-[#1e53e5]"
              >
                Connect
              </a>
            ) : null
          ) : null}
        </div>
        {broker && !broker.configured ? (
          <div className="text-[#ffb74d]">
            {broker.name} API key and secret are not set on the server (see .env.example).
          </div>
        ) : null}
        {broker?.connected && snap ? (
          <div className="flex justify-between">
            <span>{snap.balance != null ? `${snap.user} · ₹${money(snap.balance)}` : `Connected as ${snap.user}`}</span>
            <span
              style={{ color: feed === 'live' ? GREEN : '#787b86' }}
              title={feed === 'live' ? 'The broker pushes order changes; the book refreshes the moment one arrives' : `Push feed unavailable: polling every ${POLL_MS / 1000} s`}
            >
              {feed === 'live' ? '● live updates' : `polling ${POLL_MS / 1000} s`}
            </span>
          </div>
        ) : null}
        {broker?.configured && !broker.connected ? (
          <div>Not connected today. Tokens expire every morning; Connect signs in again.</div>
        ) : null}
        {!live ? (
          <div className="text-[#ffb74d]">
            Orders are off. Set BROKER_LIVE_ORDERS=true on the server and restart to send real orders. Caps:{' '}
            {overview ? `${overview.maxQty} ${futures ? 'contracts' : 'shares'}, ₹${money(overview.maxNotional)} per order` : ''}.
          </div>
        ) : null}
        {error ? <div style={{ color: RED }}>{error}</div> : null}
      </div>

      {broker?.connected ? (
        <>
          <div className="space-y-2 border-b border-[#2a2e39] px-3 py-2.5">
            <div className="flex items-center justify-between text-[#d1d4dc]">
              <span className="font-medium">{tradable ? ticker : symbol}</span>
              <span>{lastPrice != null ? money(lastPrice) : '—'}</span>
            </div>
            {!tradable ? (
              <div className="text-[#ffb74d]">
                {futures ? 'Delta trades Bitcoin, Ether and gold here: search for BTCUSD, ETHUSD or XAUTUSD.' : 'This broker trades NSE symbols only (…NS).'}
              </div>
            ) : null}
            <div className="grid grid-cols-2 overflow-hidden rounded-md border border-[#2a2e39]">
              {(['buy', 'sell'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSide(s)}
                  className="py-1.5 font-semibold uppercase"
                  style={side === s ? { background: s === 'buy' ? GREEN : RED, color: '#fff' } : undefined}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field name="Type">
                <select className={input} value={kind} onChange={(e) => setKind(e.target.value as OrderKind)} aria-label="Order type">
                  <option value="limit">Limit</option>
                  <option value="market">Market</option>
                  {futures ? null : <option value="stop">Stop (SL-M)</option>}
                </select>
              </Field>
              {futures ? (
                <Field name="Stop loss">
                  <input className={input} inputMode="decimal" value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} aria-label="Stop loss" placeholder="Required" />
                </Field>
              ) : (
                <Field name="Product">
                  <select className={input} value={product} onChange={(e) => setProduct(e.target.value as Product)} aria-label="Product">
                    <option value="intraday">Intraday</option>
                    <option value="delivery">Delivery</option>
                  </select>
                </Field>
              )}
              <Field name={futures ? 'Contracts' : 'Quantity'}>
                <input className={input} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} aria-label={futures ? 'Contracts' : 'Quantity'} />
              </Field>
              <Field name={kind === 'stop' ? 'Trigger price' : 'Price'}>
                <input
                  className={input}
                  inputMode="decimal"
                  value={needsPrice ? price : ''}
                  disabled={!needsPrice}
                  onChange={(e) => setPrice(e.target.value)}
                  aria-label={kind === 'stop' ? 'Trigger price' : 'Limit price'}
                  placeholder={needsPrice ? 'Required' : 'Market'}
                />
              </Field>
            </div>
            {contract ? (
              <div className="text-[#787b86]">
                1 contract = {contract.contractSize} {contract.name === 'Gold' ? 'oz of gold' : contract.name}
                {lastPrice != null ? `, about ₹${money(lastPrice * inrPerPoint)}` : ''}. Delta holds the stop loss.
              </div>
            ) : null}
            {futures && sl > 0 && ref > 0 && !stopOk ? (
              <div className="text-[#ffb74d]">The stop loss goes {side === 'buy' ? 'below' : 'above'} the price.</div>
            ) : null}
            <button
              type="button"
              disabled={!valid || !live || busy}
              onClick={() => void place()}
              className="h-8 w-full rounded font-semibold text-white disabled:opacity-40"
              style={{ background: side === 'buy' ? GREEN : RED }}
            >
              {valid ? `${side === 'buy' ? 'Buy' : 'Sell'} ${n} ${ticker}${ref ? ` · ≈ ₹${money(ref * n * inrPerPoint)}` : ''}` : 'Fill in the order'}
            </button>
            {notice ? <div className="text-[#d1d4dc]">{notice}</div> : null}
          </div>

          <div className="border-b border-[#2a2e39] px-3 py-2">
            <div className="mb-1 font-medium text-[#787b86]">Positions</div>
            {snap?.positions.length ? (
              snap.positions.map((x) => (
                <div key={`${x.symbol}-${x.product}`} className="flex justify-between gap-2 py-0.5">
                  <span className="text-[#d1d4dc]">
                    {x.symbol} {futures ? null : <span className="text-[#787b86]">{x.product === 'delivery' ? 'CNC' : 'MIS'}</span>}
                  </span>
                  <span>
                    {x.qty} @ {money(x.avg)} <span style={{ color: tone(x.pnl) }}>{futures ? '₹' : ''}{money(x.pnl)}</span>
                    {futures ? (
                      <button type="button" disabled={busy || !live} onClick={() => void closePosition(x)} className="ml-2 text-[#2962ff] hover:underline disabled:opacity-40">
                        Close
                      </button>
                    ) : null}
                  </span>
                </div>
              ))
            ) : (
              <div className="text-[#787b86]">None open</div>
            )}
          </div>

          <div className="px-3 py-2">
            <div className="mb-1 font-medium text-[#787b86]">Orders today</div>
            {snap?.orders.length ? (
              snap.orders.map((o) => (
                <div key={o.id} className="border-b border-[#1e222d] py-1">
                  <div className="flex justify-between text-[#d1d4dc]">
                    <span style={{ color: o.side === 'buy' ? GREEN : RED }}>
                      {o.side.toUpperCase()} {o.qty} {o.symbol}
                    </span>
                    <span>{o.kind === 'market' ? 'MKT' : money(o.price)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span style={{ color: o.status === 'rejected' ? RED : undefined }}>
                      {o.rawStatus}
                      {o.filledQty ? ` · ${o.filledQty}/${o.qty}` : ''}
                    </span>
                    {o.status === 'open' ? (
                      <span className="flex gap-3">
                        <button type="button" disabled={busy || !live} onClick={() => startEdit(o)} className="text-[#2962ff] hover:underline disabled:opacity-40">
                          Edit
                        </button>
                        <button type="button" disabled={busy} onClick={() => void cancel(o.id)} className="text-[#2962ff] hover:underline disabled:opacity-40">
                          Cancel
                        </button>
                      </span>
                    ) : null}
                  </div>
                  {editing?.id === o.id ? (
                    <div className="mt-1 grid grid-cols-3 gap-1.5">
                      <select
                        className={input}
                        value={editing.kind}
                        disabled={futures}
                        onChange={(e) => setEditing({ ...editing, kind: e.target.value as OrderKind })}
                        aria-label="New order type"
                      >
                        <option value="limit">Limit</option>
                        <option value="market">Market</option>
                        <option value="stop">SL-M</option>
                      </select>
                      <input
                        className={input}
                        inputMode="numeric"
                        value={editing.qty}
                        onChange={(e) => setEditing({ ...editing, qty: e.target.value })}
                        aria-label="New quantity"
                      />
                      <input
                        className={input}
                        inputMode="decimal"
                        value={editing.price}
                        disabled={editing.kind === 'market'}
                        onChange={(e) => setEditing({ ...editing, price: e.target.value })}
                        aria-label={editing.kind === 'stop' ? 'New trigger price' : 'New limit price'}
                        placeholder={editing.kind === 'stop' ? 'Trigger' : editing.kind === 'limit' ? 'Price' : 'Market'}
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void saveEdit()}
                        className="col-span-2 h-7 rounded bg-[#2962ff] text-white disabled:opacity-40"
                      >
                        Save change
                      </button>
                      <button type="button" onClick={() => setEditing(null)} className="h-7 rounded border border-[#363a45]">
                        Back
                      </button>
                    </div>
                  ) : null}
                  {o.message ? <div className="text-[11px] text-[#787b86]">{o.message}</div> : null}
                </div>
              ))
            ) : (
              <div className="text-[#787b86]">No orders</div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
