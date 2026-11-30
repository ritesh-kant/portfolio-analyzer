/**
 * Minimal decoder for Upstox's market-data feed V3 (`MarketDataFeedV3.proto`), enough for one futures contract in
 * "full" mode. Field numbers were read from the descriptor in the Python SDK the tick recorder uses
 * (upstox_client/feeder/proto/MarketDataFeedV3_pb2.py), so the service needs no protobuf dependency:
 *
 *   FeedResponse   1 type (enum: 0 initial_feed, 1 live_feed, 2 market_info), 2 feeds (map<string, Feed>),
 *                  3 currentTs (int64), 4 marketInfo
 *   Feed           1 ltpc, 2 fullFeed, 3 firstLevelWithGreeks, 4 requestMode
 *   FullFeed       1 marketFF, 2 indexFF
 *   MarketFullFeed 1 ltpc, 2 marketLevel, 3 optionGreeks, 4 marketOHLC, 5 atp, 6 vtt (int64), 7 oi, …
 *   LTPC           1 ltp (double), 2 ltt (int64 ms), 3 ltq (int64), 4 cp (double)
 *   MarketLevel    1 bidAskQuote (repeated Quote: 1 bidQ int64, 2 bidP double, 3 askQ int64, 4 askP double)
 *   MarketOHLC     1 ohlc (repeated OHLC: 1 interval string, 2 open, 3 high, 4 low, 5 close doubles, 6 vol int64, 7 ts int64)
 *   MarketInfo     1 segmentStatus (map<string, enum MarketStatus>)
 */

class Reader {
  pos = 0;
  private readonly buf: Uint8Array;
  private readonly end: number;
  constructor(buf: Uint8Array, end = buf.length) {
    this.buf = buf;
    this.end = end;
  }
  done() {
    return this.pos >= this.end;
  }
  varint(): number {
    // int64 fields here (ms times, volumes) fit in a double exactly
    let result = 0;
    let mult = 1;
    for (;;) {
      if (this.pos >= this.end) throw new Error('truncated varint');
      const b = this.buf[this.pos++]!;
      result += (b & 0x7f) * mult;
      if (b < 0x80) return result;
      mult *= 128;
    }
  }
  double(): number {
    const v = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 8).getFloat64(0, true);
    this.pos += 8;
    return v;
  }
  bytes(): Reader {
    const len = this.varint();
    const r = new Reader(this.buf, this.pos + len);
    r.pos = this.pos;
    this.pos += len;
    return r;
  }
  string(): string {
    const len = this.varint();
    const s = new TextDecoder().decode(this.buf.subarray(this.pos, this.pos + len));
    this.pos += len;
    return s;
  }
  skip(wire: number) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) {
      // read the length first: `this.pos += this.varint()` reads pos BEFORE varint() moves it past the length bytes,
      // which rewound the reader on every skipped message (e.g. the empty optionGreeks Upstox sends for futures)
      const len = this.varint();
      this.pos += len;
    }
    else if (wire === 5) this.pos += 4;
    else throw new Error(`unsupported wire type ${wire}`);
  }
}

/** Walk a message's fields: `on(field, wire, reader)` must consume the value or return false to skip it. */
function fields(r: Reader, on: (field: number, wire: number) => boolean) {
  while (!r.done()) {
    const tag = r.varint();
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (!on(field, wire)) r.skip(wire);
  }
}

export interface FeedLtpc {
  ltp: number;
  ltt: number;
  ltq: number;
  cp: number;
}
export interface FeedQuote {
  bidQ: number;
  bidP: number;
  askQ: number;
  askP: number;
}
export interface FeedOhlc {
  interval: string;
  open: number;
  high: number;
  low: number;
  close: number;
  vol: number;
  ts: number;
}
export interface FeedMarket {
  ltpc: FeedLtpc | null;
  quotes: FeedQuote[];
  ohlc: FeedOhlc[];
  vtt: number | null;
  atp: number | null;
}
export interface FeedMessage {
  type: 'initial_feed' | 'live_feed' | 'market_info';
  currentTs: number;
  feeds: Record<string, FeedMarket>;
  /** Segment → status (NSE_FO → NORMAL_OPEN …), on the first message of a connection. */
  segmentStatus: Record<string, string>;
}

const TYPES = ['initial_feed', 'live_feed', 'market_info'] as const;
const STATUS = ['PRE_OPEN_START', 'PRE_OPEN_END', 'NORMAL_OPEN', 'NORMAL_CLOSE', 'CLOSING_START', 'CLOSING_END'];

function ltpc(r: Reader): FeedLtpc {
  const o: FeedLtpc = { ltp: 0, ltt: 0, ltq: 0, cp: 0 };
  fields(r, (f, w) => {
    if (f === 1 && w === 1) o.ltp = r.double();
    else if (f === 2 && w === 0) o.ltt = r.varint();
    else if (f === 3 && w === 0) o.ltq = r.varint();
    else if (f === 4 && w === 1) o.cp = r.double();
    else return false;
    return true;
  });
  return o;
}

function quote(r: Reader): FeedQuote {
  const o: FeedQuote = { bidQ: 0, bidP: 0, askQ: 0, askP: 0 };
  fields(r, (f, w) => {
    if (f === 1 && w === 0) o.bidQ = r.varint();
    else if (f === 2 && w === 1) o.bidP = r.double();
    else if (f === 3 && w === 0) o.askQ = r.varint();
    else if (f === 4 && w === 1) o.askP = r.double();
    else return false;
    return true;
  });
  return o;
}

function ohlc(r: Reader): FeedOhlc {
  const o: FeedOhlc = { interval: '', open: 0, high: 0, low: 0, close: 0, vol: 0, ts: 0 };
  fields(r, (f, w) => {
    if (f === 1 && w === 2) o.interval = r.string();
    else if (f === 2 && w === 1) o.open = r.double();
    else if (f === 3 && w === 1) o.high = r.double();
    else if (f === 4 && w === 1) o.low = r.double();
    else if (f === 5 && w === 1) o.close = r.double();
    else if (f === 6 && w === 0) o.vol = r.varint();
    else if (f === 7 && w === 0) o.ts = r.varint();
    else return false;
    return true;
  });
  return o;
}

function marketFF(r: Reader): FeedMarket {
  const o: FeedMarket = { ltpc: null, quotes: [], ohlc: [], vtt: null, atp: null };
  fields(r, (f, w) => {
    if (f === 1 && w === 2) o.ltpc = ltpc(r.bytes());
    else if (f === 2 && w === 2) {
      const lvl = r.bytes();
      fields(lvl, (g, gw) => {
        if (g === 1 && gw === 2) o.quotes.push(quote(lvl.bytes()));
        else return false;
        return true;
      });
    } else if (f === 4 && w === 2) {
      const m = r.bytes();
      fields(m, (g, gw) => {
        if (g === 1 && gw === 2) o.ohlc.push(ohlc(m.bytes()));
        else return false;
        return true;
      });
    } else if (f === 5 && w === 1) o.atp = r.double();
    else if (f === 6 && w === 0) o.vtt = r.varint();
    else return false;
    return true;
  });
  return o;
}

function feed(r: Reader): FeedMarket {
  let out: FeedMarket = { ltpc: null, quotes: [], ohlc: [], vtt: null, atp: null };
  fields(r, (f, w) => {
    if (f === 1 && w === 2) out.ltpc = ltpc(r.bytes());
    else if (f === 2 && w === 2) {
      const full = r.bytes();
      fields(full, (g, gw) => {
        if (g === 1 && gw === 2) out = marketFF(full.bytes());
        else return false;
        return true;
      });
    } else return false;
    return true;
  });
  return out;
}

export function decodeFeed(buf: Uint8Array): FeedMessage {
  const r = new Reader(buf);
  const msg: FeedMessage = { type: 'live_feed', currentTs: 0, feeds: {}, segmentStatus: {} };
  fields(r, (f, w) => {
    if (f === 1 && w === 0) msg.type = TYPES[r.varint()] ?? 'live_feed';
    else if (f === 2 && w === 2) {
      const entry = r.bytes();
      let key = '';
      let value: FeedMarket | null = null;
      fields(entry, (g, gw) => {
        if (g === 1 && gw === 2) key = entry.string();
        else if (g === 2 && gw === 2) value = feed(entry.bytes());
        else return false;
        return true;
      });
      if (key && value) msg.feeds[key] = value;
    } else if (f === 3 && w === 0) msg.currentTs = r.varint();
    else if (f === 4 && w === 2) {
      const info = r.bytes();
      fields(info, (g, gw) => {
        if (g !== 1 || gw !== 2) return false;
        const e = info.bytes();
        let key = '';
        let status = 0;
        fields(e, (h, hw) => {
          if (h === 1 && hw === 2) key = e.string();
          else if (h === 2 && hw === 0) status = e.varint();
          else return false;
          return true;
        });
        if (key) msg.segmentStatus[key] = STATUS[status] ?? String(status);
        return true;
      });
    } else return false;
    return true;
  });
  return msg;
}

// ── encoder, for tests and the replay feed only ──

function varintBytes(n: number): number[] {
  const out: number[] = [];
  let v = n;
  while (v >= 128) {
    out.push((v % 128) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return out;
}
const tag = (field: number, wire: number) => varintBytes(field * 8 + wire);
const dbl = (field: number, v: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, v, true);
  return [...tag(field, 1), ...b];
};
const vint = (field: number, v: number) => [...tag(field, 0), ...varintBytes(v)];
const sub = (field: number, body: number[]) => [...tag(field, 2), ...varintBytes(body.length), ...body];
const str = (field: number, s: string) => sub(field, [...new TextEncoder().encode(s)]);

/** Encode one instrument's full-mode update (the shape `decodeFeed` reads). */
export function encodeFeed(key: string, m: FeedMarket, currentTs = 0): Uint8Array {
  const ff: number[] = [];
  if (m.ltpc) ff.push(...sub(1, [...dbl(1, m.ltpc.ltp), ...vint(2, m.ltpc.ltt), ...vint(3, m.ltpc.ltq), ...dbl(4, m.ltpc.cp)]));
  if (m.quotes.length) {
    const lvl: number[] = [];
    for (const q of m.quotes) lvl.push(...sub(1, [...vint(1, q.bidQ), ...dbl(2, q.bidP), ...vint(3, q.askQ), ...dbl(4, q.askP)]));
    ff.push(...sub(2, lvl));
  }
  if (m.ohlc.length) {
    const mo: number[] = [];
    for (const o of m.ohlc)
      mo.push(...sub(1, [...str(1, o.interval), ...dbl(2, o.open), ...dbl(3, o.high), ...dbl(4, o.low), ...dbl(5, o.close), ...vint(6, o.vol), ...vint(7, o.ts)]));
    ff.push(...sub(4, mo));
  }
  if (m.atp != null) ff.push(...dbl(5, m.atp));
  if (m.vtt != null) ff.push(...vint(6, m.vtt));
  const feedMsg = sub(2, sub(1, ff));
  const entry = sub(2, [...str(1, key), ...sub(2, feedMsg)]);
  return new Uint8Array([...vint(1, 1), ...entry, ...vint(3, currentTs)]);
}
