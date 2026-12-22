import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LiveExecutor, held, roundTick } from '../../ar-trader/broker/executor.ts';
import { DEFAULT_LIVE, cfgHash, entryBlock } from '../../ar-trader/broker/guards.ts';
import { CEILING, DEFAULT_LIMITS, LIMIT_KEYS, cleanLimits, limitErrors, loosened, minuteOf, sameLimits } from '../../ar-trader/broker/limits.ts';
import { LIVE_MARKETS } from '../../ar-trader/symbols.ts';
import { KiteFutures, kiteState, parseInstruments } from '../../ar-trader/broker/kite.ts';
import { SimBroker } from '../../ar-trader/broker/sim.ts';
import { loginExpiry, seal, unseal } from '../../ar-trader/broker/store.ts';
import { LiveBrokerError } from '../../ar-trader/broker/types.ts';

// Real orders behind the AR auto trader (ar-trader/broker/): what happens at the broker when things go wrong.

const DAY = '2026-12-21';
const T0 = Date.parse(`${DAY}T10:00:00+05:30`);
const SYM = 'TCS26DECFUT';
const contract = { symbol: `${SYM}.NFO`, key: 'NSE_FO|1', expiry: '2026-12-29', lotSize: 225, tickSize: 0.1 };
const limits = cleanLimits({ markets: ['TCS'], maxRiskTrade: 5000, maxLossDay: 5000 });
const armed = { day: DAY, cfgHash: 'h', preset: 'p', at: T0 };

/** A little market: one future, one paper trade, a simulated broker and a clock. */
function world(over = {}) {
  const sim = new SimBroker(100);
  const saved = new Map();
  const alerts = [];
  const control = { ...DEFAULT_LIVE, mode: 'live', armed, limits, ...(over.control ?? {}) };
  const store = {
    lease: async () => over.lease?.() ?? true,
    control: async () => structuredClone(control),
    halt: async (why) => { control.halt ??= { at: 0, why }; },
    load: async () => [...saved.values()].map((t) => structuredClone(t)),
    save: async (t) => { if (over.saveFails?.()) throw new Error('mongo down'); saved.set(t._id, structuredClone(t)); },
  };
  const w = { sim, saved, alerts, control, store, now: T0, trades: [], quote: null, cfgHash: 'h', mute: false };
  w.start = async () => {
    w.x = new LiveExecutor({ mode: 'live', day: DAY, broker: sim, store, log: () => {}, alert: (t) => alerts.push(t) });
    await w.x.init();
  };
  w.step = async (ltp, secs = 1) => {
    w.now += secs * 1000;
    w.quote = { t: w.now, traded: w.now, ltp, bid: ltp - 0.1, ask: ltp + 0.1 };
    sim.quote(SYM, w.quote);
    for (const t of w.trades) if (!w.mute) t.updatedAt = w.now;
    await w.x.step(w.now, [{ market: 'TCS', contract, cfgHash: w.cfgHash, trades: w.trades, others: w.others, quote: w.quote }]);
  };
  w.steps = async (ltp, n) => { for (let i = 0; i < n; i++) await w.step(ltp); };
  w.paper = (o = {}) => {
    const t = {
      key: `TCS:${w.trades.length}:long`, day: DAY, dir: 'long', status: 'open', entryRule: 'close', limit: 2500, entry: 2500, stop: 2490,
      stopNow: 2490, target: 2522, outcome: 'open', liveFillAt: w.now, updatedAt: w.now, ...o,
    };
    w.trades.push(t);
    return t;
  };
  w.live = () => [...w.x.trades.values()].at(-1);
  w.pos = () => w.sim.pos.get(SYM) ?? 0;
  w.resting = () => [...sim.book.values()].filter((o) => o.state === 'open' || o.state === 'trigger-pending');
  return w;
}
const started = async (over) => { const w = world(over); await w.start(); await w.step(2500); return w; };
/** In a position with its stop resting. */
const inTrade = async (over, paper) => { const w = await started(over); const p = w.paper(paper); await w.steps(2500, 4); assert.equal(w.pos(), 225); return { w, p }; };
const flat = (w) => { assert.equal(w.pos(), 0, 'flat'); assert.equal(w.resting().length, 0, 'nothing left resting'); };

test('ar-live: a paper entry becomes a capped buy, then a stop at the exchange for the same size', async () => {
  const { w } = await inTrade();
  const [entry, stop] = [...w.sim.book.values()];
  assert.deepEqual([entry.side, entry.type, entry.qty, entry.price], ['BUY', 'LIMIT', 225, 2502.5]);
  assert.equal(entry.avg, 2500.1, 'fills at the ask, not at the cap');
  assert.deepEqual([stop.side, stop.type, stop.qty, stop.trigger, stop.state], ['SELL', 'SL-M', 225, 2490, 'trigger-pending']);
});

test('ar-live: breakeven and trailing move the SAME stop, only ever tighter', async () => {
  const { w, p } = await inTrade();
  p.stopNow = 2503.04;
  await w.steps(2510, 4);
  p.stopNow = 2495; // a revised paper stop never loosens the real one
  await w.steps(2510, 4);
  assert.equal(w.resting().length, 1);
  assert.equal(w.resting()[0].trigger, 2503);
  await w.steps(2502.9, 3);
  flat(w);
  assert.equal(w.live().state, 'closed');
  assert.ok(w.live().net < w.live().gross, 'charges are taken off');
});

test('ar-live: a target, flat time or cancelled paper trade turns the stop into the exit: never two closing orders', async () => {
  const { w, p } = await inTrade();
  Object.assign(p, { status: 'closed', outcome: 'target' });
  await w.steps(2522, 4);
  flat(w);
  assert.equal(w.sim.book.size, 2, 'entry + one closing order');
  assert.equal(w.live().exitWhy, 'target');
  Object.assign(p, { status: 'open', outcome: 'open' }); // the paper exit is undone at the candle close
  await w.steps(2524, 3);
  assert.equal(w.sim.book.size, 2, 'a closed live trade is not reopened');
});

test('ar-live: short trades mirror', async () => {
  const w = await started();
  const p = w.paper({ dir: 'short', stop: 2510, stopNow: 2510, target: 2478 });
  await w.steps(2500, 4);
  assert.equal(w.pos(), -225);
  assert.deepEqual([w.resting()[0].side, w.resting()[0].trigger], ['BUY', 2510]);
  p.stopNow = 2496;
  await w.steps(2490, 3);
  assert.equal(w.resting()[0].trigger, 2496);
  await w.steps(2497, 3);
  flat(w);
  assert.ok(w.live().gross > 0);
});

test('ar-live: another preset becomes the first: the open trade is still managed, the new one opens nothing', async () => {
  const w = await started();
  const p = w.paper();
  await w.steps(2500, 4);
  assert.equal(w.pos(), 225);
  // its preset was switched off: the trade moves to `others`; the new first preset has its own trade and settings
  w.others = [p];
  w.trades = [{ ...p, key: 'TCS:9:long' }];
  w.cfgHash = 'other';
  p.stopNow = 2500;
  await w.steps(2505, 3);
  assert.equal(w.resting()[0].trigger, 2500, 'the stop follows');
  assert.equal(w.pos(), 225, 'nothing opened for the other preset');
  assert.equal(w.saved.get('live:TCS:9:long').state, 'skipped');
  Object.assign(p, { status: 'closed', outcome: 'target' });
  await w.steps(2522, 4);
  flat(w);
});

test('ar-live: a pull-back order rests at its price and is cancelled with the paper order', async () => {
  const w = await started();
  const p = w.paper({ status: 'working', entryRule: 'mid', entry: null, limit: 2495, liveFillAt: null });
  await w.steps(2500, 3);
  assert.deepEqual([w.resting()[0].type, w.resting()[0].price], ['LIMIT', 2495]);
  Object.assign(p, { status: 'cancelled', outcome: 'cancelled' });
  await w.steps(2500, 3);
  flat(w);
  assert.equal(w.saved.get(`live:${p.key}`).state, 'skipped');
});

test('ar-live: the entry reply is lost but the order went through: found by its tag, not sent twice', async () => {
  const w = await started();
  let n = 0;
  w.sim.fault = (op) => (op === 'place' && n++ === 0 ? 'after' : undefined);
  w.paper();
  await w.steps(2500, 4);
  assert.equal(w.pos(), 225);
  assert.equal([...w.sim.book.values()].filter((o) => o.side === 'BUY').length, 1);
  assert.equal(w.resting()[0].type, 'SL-M');
});

test('ar-live: a lost reply AND a slow order book: still found, still sent once', async () => {
  const w = await started();
  let n = 0;
  w.sim.bookLagMs = 5000;
  w.sim.fault = (op) => (op === 'place' && n++ === 0 ? 'after' : undefined);
  w.paper();
  await w.steps(2500, 12);
  assert.equal(w.pos(), 225);
  assert.equal([...w.sim.book.values()].filter((o) => o.side === 'BUY').length, 1);
  assert.equal(w.live().state, 'active');
  assert.equal(w.resting()[0].type, 'SL-M');
});

test('ar-live: the entry never reached the broker: not retried, nothing left', async () => {
  const w = await started();
  w.sim.fault = (op) => { if (op === 'place') throw new LiveBrokerError('unknown', 'timeout'); };
  const p = w.paper();
  await w.steps(2500, 80);
  assert.equal(w.sim.book.size, 0);
  assert.equal(w.saved.get(`live:${p.key}`).state, 'skipped');
});

test('ar-live: a refused stop closes the position at once', async () => {
  const w = await started();
  w.sim.fault = (op, o) => { if (op === 'place' && o.type === 'SL-M') throw new LiveBrokerError('refused', 'RMS'); };
  w.paper();
  await w.steps(2500, 5);
  flat(w);
  assert.match(w.live().exitWhy, /stop order was rejected/);
});

test('ar-live: a stop move that is refused three times closes the position', async () => {
  const { w, p } = await inTrade();
  w.sim.fault = (op, o) => { if (op === 'modify' && o.type === 'SL-M') throw new LiveBrokerError('refused', 'no'); };
  p.stopNow = 2505;
  await w.steps(2510, 12);
  flat(w);
});

test('ar-live: a refused exit is cancelled first and replaced only once the cancel is confirmed', async () => {
  const { w, p } = await inTrade();
  w.sim.fault = (op) => { if (op === 'modify') throw new LiveBrokerError('refused', 'no'); };
  Object.assign(p, { status: 'closed', outcome: 'time' });
  await w.steps(2505, 6);
  flat(w);
  assert.deepEqual([...w.sim.book.values()].map((o) => o.state), ['complete', 'cancelled', 'complete']);
});

test('ar-live: the kill switch closes the position and blocks everything after it', async () => {
  const { w } = await inTrade();
  w.control.kill = { at: 1, by: 'test', why: 'operator' };
  await w.steps(2505, 6);
  flat(w);
  w.paper();
  await w.steps(2505, 4);
  assert.equal(w.pos(), 0);
  assert.match(w.x.block, /kill switch/);
});

test('ar-live: the day loss limit counts the open loss, closes the trade and stops the day', async () => {
  const { w } = await inTrade({ control: { limits: { ...limits, maxLossDay: 1000 } } });
  await w.steps(2496.5, 4);
  flat(w);
  assert.match(w.live().exitWhy, /day loss limit/);
  w.paper();
  await w.steps(2500, 3);
  assert.equal(w.pos(), 0);
});

test('ar-live: everything is closed at the hard flat time, whatever the paper trade says', async () => {
  const { w } = await inTrade();
  w.now = Date.parse(`${DAY}T15:23:00+05:30`);
  await w.steps(2505, 4);
  flat(w);
  assert.match(w.live().exitWhy, /hard flat/);
});

test('ar-live: a restart picks the position up from the store and still follows the stop', async () => {
  const { w, p } = await inTrade();
  await w.start();
  p.stopNow = 2504;
  await w.steps(2510, 3);
  assert.equal(w.resting().length, 1);
  assert.equal(w.resting()[0].trigger, 2504);
  assert.equal(w.sim.book.size, 2);
});

test('ar-live: closed by hand in Kite: our stop is taken away (it would open a short) and the day halts', async () => {
  const { w } = await inTrade();
  w.sim.pos.set(SYM, 0);
  await w.steps(2500, 20);
  assert.equal(w.resting().length, 0);
  assert.equal(w.live().state, 'closed');
  assert.ok(w.control.halt);
  await w.steps(2480, 5);
  assert.equal(w.pos(), 0);
});

test('ar-live: our stop cancelled by hand while still holding: a new one is placed', async () => {
  const { w } = await inTrade();
  await w.sim.cancel(w.resting()[0].id);
  await w.steps(2500, 3);
  assert.equal(w.pos(), 225);
  assert.equal(w.resting().length, 1);
});

test('ar-live: the broker stops answering: one alert, no new entry, managed again when it is back', async () => {
  const { w, p } = await inTrade();
  w.sim.fault = () => { throw new LiveBrokerError('unknown', '502'); };
  p.stopNow = 2505;
  await w.steps(2510, 30);
  assert.equal(w.alerts.filter((a) => /has not answered/.test(a)).length, 1);
  assert.equal(w.resting()[0].trigger, 2490, 'the stop is still at the exchange');
  w.sim.fault = null;
  await w.steps(2510, 3);
  assert.equal(w.resting()[0].trigger, 2505);
});

test('ar-live: a login that dies mid-trade halts and tells the operator', async () => {
  const { w } = await inTrade();
  w.sim.fault = () => { throw new LiveBrokerError('auth', 'token'); };
  await w.steps(2500, 5);
  assert.ok(w.control.halt);
  assert.ok(w.alerts.some((a) => /CLOSE BY HAND/.test(a)));
});

test('ar-live: a trade the strategy stopped following is closed', async () => {
  const { w } = await inTrade();
  w.mute = true;
  await w.steps(2505, 40);
  flat(w);
  assert.match(w.live().exitWhy, /stopped following/);
});

test('ar-live: a quiet future (quotes but no trades for minutes) is not mistaken for an abandoned trade', async () => {
  const { w } = await inTrade();
  const last = w.now;
  w.mute = true;
  for (let i = 0; i < 90; i++) {
    w.now += 1000;
    await w.x.step(w.now, [{ market: 'TCS', contract, cfgHash: 'h', trades: w.trades, quote: { t: w.now, traded: last, ltp: 2500, bid: 2499.9, ask: 2500.1 } }]);
  }
  assert.equal(w.pos(), 225);
  assert.equal(w.live().exitWhy, null);
});

test('ar-live: a second process without the lease sends nothing', async () => {
  const w = await started({ lease: () => false });
  w.paper();
  await w.steps(2500, 5);
  assert.equal(w.sim.book.size, 0);
});

test('ar-live: an entry that cannot be recorded first is not sent', async () => {
  let broken = false;
  const w = await started({ saveFails: () => broken });
  broken = true;
  w.paper();
  await w.steps(2500, 5);
  assert.equal(w.sim.book.size, 0);
});

test('ar-live: a bot order no trade knows is cancelled and halts the day', async () => {
  const w = await started();
  await w.sim.place({ tag: `AR${'a'.repeat(16)}`, symbol: SYM, side: 'BUY', type: 'LIMIT', qty: 225, price: 2400 });
  await w.sim.place({ tag: 'mine', symbol: SYM, side: 'BUY', type: 'LIMIT', qty: 225, price: 2400 });
  await w.steps(2500, 65);
  assert.deepEqual(w.resting().map((o) => o.tag), ['mine'], 'the operator’s own order is left alone');
  assert.ok(w.control.halt);
});

test('ar-live: more than 20 stop moves use a fresh stop order (Kite allows 25 changes), never two at once', async () => {
  const { w, p } = await inTrade();
  for (let k = 1; k <= 30; k++) {
    p.stopNow = 2490 + k * 0.3;
    await w.steps(2515, 3);
    assert.ok(w.resting().length <= 1);
  }
  await w.steps(2515, 3);
  assert.equal(w.resting()[0].trigger, 2499);
  assert.equal(w.pos(), 225);
  assert.equal(w.live().exitWhy, null);
});

test('ar-live guards: each limit refuses, and the default allows no future at all', () => {
  const c = { ...DEFAULT_LIVE, mode: 'live', armed, limits };
  const day = { trades: 0, open: 0, net: 0, lossesRow: 0 };
  const ask = { day: DAY, minute: 600, market: 'TCS', dir: 'long', entry: 2500, stop: 2490, target: 2522, qty: 225, cfgHash: 'h', quoteAge: 1, far: 2500.1, ltp: 2500 };
  assert.equal(entryBlock(c, day, ask), null);
  const no = (cc, dd, aa, re) => assert.match(entryBlock({ ...c, ...cc }, { ...day, ...dd }, { ...ask, ...aa }) ?? 'ALLOWED', re);
  no({ mode: 'off' }, {}, {}, /off/);
  no({ armed: null }, {}, {}, /not armed/);
  no({ armed: { ...armed, day: '2026-12-20' } }, {}, {}, /not armed/);
  no({ halt: { at: 1, why: 'x' } }, {}, {}, /halted/);
  no({}, {}, { cfgHash: 'other' }, /settings changed/);
  no({ limits: cleanLimits({}) }, {}, {}, /not on the live list/);
  no({}, { open: 1 }, {}, /already open/);
  no({}, { trades: 3 }, {}, /trades today/);
  no({}, { lossesRow: 3 }, {}, /in a row/);
  no({}, { net: -5000 }, {}, /day loss/);
  no({}, {}, { minute: 885 }, /too late/);
  no({}, {}, { quoteAge: 11 }, /s old/);
  no({}, {}, { quoteAge: null }, /missing/);
  no({}, {}, { stop: 2470 }, /risk ₹/);
  no({}, {}, { stop: 2501 }, /losing side/);
  no({}, {}, { ltp: 2489 }, /past the stop/);
  no({}, {}, { far: 2503 }, /ran away/);
});

test('ar-live guards: malformed limits fall back, large ones are capped; the settings fingerprint ignores key order', () => {
  const l = cleanLimits({ lots: 500, maxLossDay: 'x', maxTradesDay: -1, maxOpen: 1.5, hardFlat: 1000, markets: ['TCS', 'TCS', 7, '../x'] });
  assert.deepEqual([l.lots, l.maxLossDay, l.maxTradesDay, l.maxOpen, l.hardFlat, l.markets], [5, 5000, 3, 1, 924, ['TCS']]);
  assert.equal(cfgHash({ a: 1, b: 2 }), cfgHash({ b: 2, a: 1 }));
  assert.notEqual(cfgHash({ a: 1 }), cfgHash({ a: 2 }));
  assert.equal(roundTick(2503.04, 0.1), 2503);
});

test('ar-live guardrails: the defaults the operator accepted', () => {
  assert.deepEqual(DEFAULT_LIMITS, { markets: [], lots: 1, maxOpen: 1, maxTradesDay: 3, maxLossDay: 5000, maxLossesRow: 3, maxRiskTrade: 2500, maxSlipR: 0.25, lastEntry: 885, hardFlat: 923, staleQuote: 10 });
  assert.deepEqual(limitErrors(DEFAULT_LIMITS, LIVE_MARKETS), {});
  assert.deepEqual(cleanLimits(undefined), DEFAULT_LIMITS);
  assert.notEqual(cleanLimits(undefined).markets, DEFAULT_LIMITS.markets, 'a caller cannot change the defaults');
});

test('ar-live guardrails: a typed value is refused, never replaced in silence', () => {
  const err = (o) => limitErrors({ ...DEFAULT_LIMITS, ...o }, LIVE_MARKETS);
  for (const k of LIMIT_KEYS) {
    for (const v of [0, -1, NaN, Infinity, '5', null, undefined, CEILING[k] + 1]) assert.ok(err({ [k]: v })[k], `${k} = ${v}`);
  }
  for (const k of ['lots', 'maxOpen', 'maxTradesDay', 'maxLossesRow']) assert.match(err({ [k]: 1.5 })[k], /whole/);
  assert.match(err({ hardFlat: 885 }).hardFlat, /after the last entry/);
  assert.match(err({ lastEntry: 555 }).lastEntry, /after 09:15/);
  assert.match(err({ maxRiskTrade: 6000 }).maxRiskTrade, /daily loss/);
  assert.match(err({ markets: ['TCS', 'WIPRO'] }).markets, /WIPRO/);
  assert.ok(err({ markets: 'TCS' }).markets);
  assert.deepEqual(err({ markets: ['TCS'], lots: 2 }), {});
  assert.deepEqual([minuteOf('14:45'), minuteOf('9:05'), minuteOf('24:00'), minuteOf('')], [885, 545, NaN, NaN]);
});

test('ar-live guardrails: every limit knows which way is looser', () => {
  for (const k of LIMIT_KEYS) {
    const less = { ...DEFAULT_LIMITS, [k]: DEFAULT_LIMITS[k] / 2 };
    assert.deepEqual(loosened(less, DEFAULT_LIMITS), [k]);
    assert.deepEqual(loosened(DEFAULT_LIMITS, less), []);
    assert.equal(sameLimits(DEFAULT_LIMITS, less), false);
  }
  const [a, b] = [{ ...DEFAULT_LIMITS, markets: ['TCS', 'INFY'] }, { ...DEFAULT_LIMITS, markets: ['TCS'] }];
  assert.deepEqual([loosened(b, a), loosened(a, b), sameLimits(a, b)], [['markets'], [], false]);
  assert.ok(sameLimits(a, { ...a, markets: ['INFY', 'TCS'] }), 'the order of the futures does not matter');
});

test('ar-live guardrails: a limit changed during the day is in force within seconds, in an open trade too', async () => {
  const { w } = await inTrade();
  await w.steps(2498, 6);
  assert.equal(w.pos(), 225, 'about −₹700 is inside ₹5,000');
  w.control.limits = { ...limits, maxLossDay: 500 };
  await w.steps(2498, 8);
  flat(w);
  assert.match(w.live().exitWhy, /day loss limit/);
});

test('ar-live guardrails: a looser limit takes the arming away, but the open trade keeps its stop and still trails', async () => {
  const { w, p } = await inTrade();
  Object.assign(w.control, { limits: { ...limits, maxOpen: 3 }, armed: null });
  p.stopNow = 2495;
  await w.steps(2505, 8);
  assert.equal(w.pos(), 225);
  assert.deepEqual(w.resting().map((o) => o.trigger), [2495]);
  w.paper();
  await w.steps(2505, 4);
  assert.equal(w.pos(), 225, 'nothing new before arming again');
  assert.match(w.x.block, /not armed/);
});

test('ar-live guardrails: the size of a real order is the lots of the guardrails', async () => {
  const w = await started({ control: { limits: { ...limits, lots: 2, maxRiskTrade: 15000, maxLossDay: 15000 } } });
  w.paper();
  await w.steps(2500, 4);
  assert.equal(w.pos(), 450);
  assert.deepEqual(w.resting().map((o) => o.qty), [450]);
});

const reply = (status, body) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

test('ar-live kite: orders go out as NFO intraday with market protection; the tag is ours', async () => {
  const sent = [];
  const k = new KiteFutures({ apiKey: 'k', accessToken: 't' }, async (url, init) => { sent.push([init.method, url, Object.fromEntries(new URLSearchParams(init.body))]); return new Response('{"status":"success","data":{"order_id":"9"}}'); });
  assert.equal(await k.place({ tag: 'ARx', symbol: SYM, side: 'SELL', type: 'SL-M', qty: 225, trigger: 2490 }), '9');
  await k.modify('9', { type: 'MARKET', qty: 225 });
  assert.deepEqual(sent[0][2], { exchange: 'NFO', tradingsymbol: SYM, transaction_type: 'SELL', quantity: '225', product: 'MIS', validity: 'DAY', tag: 'ARx', order_type: 'SL-M', trigger_price: '2490', market_protection: '-1' });
  assert.deepEqual([sent[1][0], sent[1][2].order_type, sent[1][2].market_protection], ['PUT', 'MARKET', '-1']);
});

test('ar-live kite: a refusal, a lost reply and a dead login are told apart', async () => {
  const kind = async (f) => new KiteFutures({ apiKey: 'k', accessToken: 't' }, f).orders().then(() => 'ok', (e) => e.kind);
  assert.equal(await kind(reply(400, { status: 'error', message: 'm', error_type: 'InputException' })), 'refused');
  assert.equal(await kind(reply(403, { status: 'error', message: 'm', error_type: 'TokenException' })), 'auth');
  assert.equal(await kind(reply(403, { status: 'error', message: 'IP not allowed', error_type: 'PermissionException' })), 'refused');
  assert.equal(await kind(reply(502, { status: 'error', message: 'm', error_type: 'NetworkException' })), 'unknown');
  assert.equal(await kind(reply(504, '<html>')), 'unknown');
  assert.equal(await kind(async () => { throw new TypeError('fetch failed'); }), 'unknown');
});

test('ar-live kite: order states and the instrument list', () => {
  assert.deepEqual(['COMPLETE', 'REJECTED', 'CANCELLED', 'CANCELLED AMO', 'TRIGGER PENDING', 'OPEN', 'MODIFY PENDING'].map(kiteState), ['complete', 'rejected', 'cancelled', 'cancelled', 'trigger-pending', 'open', 'pending']);
  const csv = 'instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange\n1,1,TCS26DECFUT,"TCS",0,2026-12-29,0,0.1,225,FUT,NFO-FUT,NFO\n2,2,TCS26DEC2500CE,"TCS",0,2026-12-29,2500,0.05,225,CE,NFO-OPT,NFO';
  assert.deepEqual([...parseInstruments(csv).values()], [{ symbol: SYM, lotSize: 225, tickSize: 0.1, expiry: '2026-12-29' }]);
});

test('ar-live store: the login is sealed and ends at 06:00 IST', () => {
  const s = seal('secret-token', 'key');
  assert.ok(!s.includes('secret'));
  assert.equal(unseal(s, 'key'), 'secret-token');
  assert.throws(() => unseal(s, 'wrong'));
  assert.equal(loginExpiry(Date.parse('2026-12-22T09:00:00+05:30')), Date.parse('2026-12-22T06:00:00+05:30'));
  assert.equal(loginExpiry(Date.parse('2026-12-22T05:59:00+05:30')), Date.parse('2026-12-21T06:00:00+05:30'));
});

test('ar-live: random failures never leave a position without a stop for long, or two closing orders', async () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let run = 0; run < 150; run++) {
    const w = await started({ control: { limits: { ...limits, maxLossDay: 50000 } } });
    w.sim.bookLagMs = run % 3 === 0 ? 3000 : 0;
    w.sim.fault = () => {
      const r = rnd();
      if (r < 0.1) return 'after';
      if (r < 0.2) throw new LiveBrokerError('unknown', 'timeout');
      if (r < 0.25) throw new LiveBrokerError('refused', 'no');
    };
    const p = w.paper(rnd() < 0.5 ? {} : { dir: 'short', stop: 2510, stopNow: 2510, target: 2478 });
    const long = p.dir === 'long';
    let px = 2500;
    let naked = 0;
    for (let i = 0; i < 120; i++) {
      px += (rnd() - 0.5) * 3;
      if (i % 20 === 19) p.stopNow = long ? Math.max(p.stopNow, px - 6) : Math.min(p.stopNow, px + 6);
      if (i === 90) Object.assign(p, { status: 'closed', outcome: 'target' });
      await w.step(px);
      const closing = w.resting().filter((o) => o.side === (long ? 'SELL' : 'BUY'));
      assert.ok(closing.length <= 1, `run ${run}: two closing orders`);
      assert.ok(long ? w.pos() >= 0 : w.pos() <= 0, `run ${run}: reversed`);
      naked = w.pos() !== 0 && !closing.length ? naked + 1 : 0;
      assert.ok(naked <= 25, `run ${run}: no closing order for ${naked} s`);
    }
    w.sim.fault = null;
    await w.steps(px, 80);
    flat(w);
    for (const t of w.x.trades.values()) assert.equal(held(t), 0);
  }
});
