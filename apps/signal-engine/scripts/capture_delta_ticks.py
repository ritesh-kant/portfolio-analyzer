"""Record every Delta Exchange India trade of Bitcoin, Ether, gold and five US stock tokens in the tick recorder's
format, and the five real stocks from Yahoo beside them.

    cd apps/signal-engine
    .venv/bin/python scripts/capture_delta_ticks.py                 # until stopped (Ctrl-C, or the AR Strategy page)
    .venv/bin/python scripts/capture_delta_ticks.py --minutes 5

Public market data: no account, no key. One websocket carries (measured 2026-12-27):
  * `trades`: EVERY trade, about a second late, with the side that crossed the spread. Trades of one burst come in any
    order (measured 2026-12-29: up to 0.4 s apart, a third or more of them after a newer one), so each is held for
    a second and written in the order of the exchange's own times;
  * `heartbeat`: every 5 s. It says the connection is alive, so quiet is not a hole;
  * `ob_l1`, for the stock tokens only: the best bid/ask, about ten a second for each. Bitcoin, Ether and gold do
    without: it was most of the work, and the recorder also runs on a very small server
    (infrastructure/delta-recorder.yml, which saves the files with upload_delta_ticks.py).

One line per trade, read by the same footprint code as the other recorders (apps/web/lib/tv/tick-footprint.ts):

    t=trade time ms (fractions keep trades of one ms apart), p=price, q=size in contracts,
    v=contracts recorded since the connection opened, bp/ap=the trade's own price on the side it hit
    (a buyer took the ask: ap=p; a seller hit the bid: bp=p), so the side read back is exact; r=receive ms

`v` starts again at every connection. A reader sees it fall and treats that as a hole, so a candle in which trades
may have been missed is never used. A market with no trade for a minute gets a line with q=0 while the feed is
alive: quiet is not a hole.

Output: data/ticks/<trading day>/DELTA_<symbol>.jsonl (git-ignored). Delta never closes; the trading day is the US
futures day, 18:00 to 17:00 New York, named after the date it ends on (apps/web/lib/tv/delta-market.ts has the same).
Status for the page: data/ticks/delta_recorder.json, rewritten every few seconds.

US stocks (paper trading and backtests only): the token's own trades are few, so the real stock is recorded too.
  * DELTA_<token>.jsonl: the token's trades, as above, on a connection of their own;
  * DELTA_QUOTES_<token>.jsonl: its best bid/ask (bp, bq, ap, aq) when a price changed, at most once a second: what a paper
    order would have paid;
  * YAHOO_<ticker>.jsonl, by New York date: one line per Yahoo update, about one a second. p=last sale, q=its size
    (0 when absent), v=the day's volume, bp/ap=Yahoo's bid/ask when it sends one (it did not in September 2026: the
    side is then an estimate), h=0 before the open, 1 regular hours, 2 after the close. r - t is how late it came.
    scripts/check_yahoo_delay.py measures from it whether the price and the volume were live.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import contextlib
import fcntl
import heapq
import json
import os
import signal
import statistics
import sys
import time
from collections import deque
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, TextIO
from zoneinfo import ZoneInfo

URL = "wss://public-socket.india.delta.exchange"
YAHOO_URL = "wss://streamer.finance.yahoo.com/?version=2"
SYMBOLS = ("BTCUSD", "ETHUSD", "XAUTUSD")
STOCKS = {"ANTBUSD": "ANT", "SNDKBUSD": "SNDK", "NVDABUSD": "NVDA", "TSLABUSD": "TSLA", "MUBUSD": "MU"}
"""Delta's token -> the real stock. Chosen 2026-12-27: they follow the stock and trade in at least half of the minutes."""
YAHOO_HEARTBEAT = "BTC-USD"
"""Never written: it trades day and night, so silence means a dead connection and not a closed market."""
OUT = Path(__file__).resolve().parents[1] / "data" / "ticks"
STATUS = "delta_recorder.json"
NEW_YORK = ZoneInfo("America/New_York")

QUIET_MS = 60_000
"""No trade for this long: a q=0 line says the feed was alive (the reader calls 120 s without a line a hole)."""
QUIET_MARGIN_MS = 10_000
"""The q=0 line is dated this far back, so a trade still on its way (at most ~5 s) is never dated before it."""
HOLD_MS = 1_000
"""A trade is written this long after it came: by then the older ones of its burst are here too (they came at most 5 ms
after the newer one)."""
ALIVE_MS = 12_000
"""A heartbeat comes every 5 s."""
SILENT_S = 25
"""Nothing at all for this long: reconnect."""
QUOTE_MS = 1_000
"""A token's bid/ask is written at most this often..."""
SIZE_MS = 10_000
"""...and this often when only the sizes changed, which they do all the time."""
YAHOO_SILENT_S = 90
OLD_MS = 3_600_000
"""Yahoo's first message repeats the last sale, on a Monday Friday's: older than this it is not recorded."""


def trading_day(ms: float) -> str:
    """The US futures day a moment belongs to: from 18:00 New York it is the next date's."""
    return (datetime.fromtimestamp(ms / 1000, NEW_YORK) + timedelta(hours=6)).strftime("%Y-%m-%d")


def new_york_date(ms: float) -> str:
    return datetime.fromtimestamp(ms / 1000, NEW_YORK).strftime("%Y-%m-%d")


def whole(x: float) -> float | int:
    return int(x) if x == int(x) else x


class Tape:
    """One instrument's trades as lines. Pure: no clock, no files."""

    def __init__(self) -> None:
        self.volume = 0.0
        self.last_t = 0.0
        self.last_price = 0.0
        self.alive_ms = 0.0
        self.delays: deque[float] = deque(maxlen=200)
        self.held: list[tuple[int, int, float, dict[str, Any]]] = []
        """Trades not written yet, a heap: the exchange's time, a number for those of one time, arrival, message."""
        self.arrived = 0

    def hold(self, m: dict[str, Any], now_ms: float) -> None:
        """Keep a trade until the older ones that come after it are here (`due`)."""
        try:
            t = int(m["t"])
        except (KeyError, TypeError, ValueError):
            return
        self.arrived += 1
        heapq.heappush(self.held, (t, self.arrived, now_ms, m))

    def due(self, now_ms: float) -> list[dict[str, Any]]:
        """The held trades that have waited long enough, as lines, oldest first."""
        lines = []
        while self.held and now_ms - self.held[0][2] >= HOLD_MS:
            _, _, came_ms, m = heapq.heappop(self.held)
            if line := self.trade(m, came_ms):
                lines.append(line)
        return lines

    def reconnected(self) -> None:
        self.volume = 0.0
        self.alive_ms = 0.0
        self.last_price = 0.0  # no quiet line until this connection has seen a trade

    def alive(self, now_ms: float) -> None:
        self.alive_ms = now_ms

    def delay(self) -> float | None:
        """Seconds between a trade and its arrival, the median of the last 200."""
        return round(statistics.median(self.delays), 1) if self.delays else None

    def trade(self, m: dict[str, Any], now_ms: float) -> dict[str, Any] | None:
        try:
            t, p, q, role = int(m["t"]) / 1000, float(m["p"]), float(m["s"]), m["r"]
        except (KeyError, TypeError, ValueError):
            return None
        if not (p > 0 and q > 0 and role in ("t", "m")):
            return None
        self.delays.append((now_ms - t) / 1000)
        # strictly later than the line before: the reader takes two lines with one time for the same trade. `due` has put
        # them in order, so only trades of one time, or later than HOLD_MS, are moved
        t = round(max(t, self.last_t + 0.001), 3)
        self.volume += q
        self.last_t, self.last_price = t, p
        bought = role == "t"
        return {
            "t": t,
            "p": p,
            "q": whole(q),
            "v": whole(self.volume),
            "bp": None if bought else p,
            "ap": p if bought else None,
            "r": int(now_ms),
        }

    def quiet(self, now_ms: float) -> dict[str, Any] | None:
        at = now_ms - QUIET_MARGIN_MS
        if self.held or not self.last_price or at - self.last_t < QUIET_MS or now_ms - self.alive_ms > ALIVE_MS:
            return None
        self.last_t = at
        return {
            "t": round(at, 3),
            "p": self.last_price,
            "q": 0,
            "v": whole(self.volume),
            "bp": None,
            "ap": None,
            "r": int(now_ms),
        }


class Quotes:
    """One token's best bid/ask as lines: when a price changed (sizes alone: now and then)."""

    def __init__(self) -> None:
        self.last: tuple[float, ...] = ()
        self.last_ms = 0.0

    def line(self, m: dict[str, Any], now_ms: float) -> dict[str, Any] | None:
        try:
            quote = (float(m["bp"]), float(m["bs"]), float(m["ap"]), float(m["as"]))
            t = int(m["ts"]) / 1000
        except (KeyError, TypeError, ValueError):
            return None
        wait = SIZE_MS if self.last and quote[::2] == self.last[::2] else QUOTE_MS
        if quote == self.last or now_ms - self.last_ms < wait:
            return None
        self.last, self.last_ms = quote, now_ms
        bp, bq, ap, aq = quote
        return {"t": round(t, 3), "bp": bp, "bq": whole(bq), "ap": ap, "aq": whole(aq), "r": int(now_ms)}


class StockTape:
    """One real stock's Yahoo updates as lines, and how late its trades come."""

    def __init__(self) -> None:
        self.last: tuple[int, float, int] | None = None
        self.delays: deque[float] = deque(maxlen=200)

    def update(self, m: dict[str, Any], now_ms: float) -> dict[str, Any] | None:
        try:
            t, p, v = int(m["time"]), float(m["price"]), int(m.get("day_volume") or 0)
            q, hours = int(m.get("last_size") or 0), int(m.get("market_hours") or 0)
            bid, ask = (float(m.get(k) or 0) or None for k in ("bid", "ask"))
        except (KeyError, TypeError, ValueError):
            return None
        if p <= 0 or now_ms - t > OLD_MS or (t, p, v) == self.last:
            return None
        # only a new sale says how late the feed is: a volume update repeats the time of the sale before it
        if hours == 1 and (self.last is None or (t, p) != self.last[:2]):
            self.delays.append((now_ms - t) / 1000)
        self.last = (t, p, v)
        return {"t": t, "p": p, "q": q, "v": v, "bp": bid, "ap": ask, "h": hours, "r": int(now_ms)}

    def delay(self) -> float | None:
        return round(statistics.median(self.delays), 1) if self.delays else None


def count_trades(name: str, text: str) -> int:
    """Delta's q=0 lines are no trades; on Yahoo q=0 only means it did not say the size."""
    return sum(1 for row in text.splitlines() if row and (name.startswith("YAHOO_") or '"q":0,' not in row))


class Recorder:
    def __init__(self, symbols: list[str], out: Path) -> None:
        self.out = out
        self.tapes = {s: Tape() for s in symbols}
        self.quotes = {s: Quotes() for s in symbols if s in STOCKS}
        self.stocks = {STOCKS[s]: StockTape() for s in symbols if s in STOCKS}
        self.files: dict[str, tuple[str, TextIO]] = {}
        self.trades: dict[str, int] = {}
        self.last_trade: dict[str, float] = {}
        self.up: set[str] = set()
        """The feeds that are connected: "delta", "tokens", "yahoo"."""
        self.started = time.time()
        now = self.started * 1000
        # today's trades from before a restart count at once, not from the next trade on
        for name, day in [(f"DELTA_{s}", trading_day(now)) for s in self.tapes] + [(f"YAHOO_{s}", new_york_date(now)) for s in self.stocks]:
            path = self.path(name, day)
            if path.exists():
                self.trades[name] = count_trades(name, path.read_text(encoding="utf-8"))

    def feed_of(self, symbol: str) -> str:
        return "tokens" if symbol in STOCKS else "delta"

    def path(self, name: str, day: str) -> Path:
        return self.out / day / f"{name}.jsonl"

    def write(self, name: str, day: str, line: dict[str, Any]) -> None:
        current = self.files.get(name)
        if not current or current[0] != day:
            if current:
                current[1].close()
            current = (day, self.open(name, day))
            self.files[name] = current
        current[1].write(json.dumps(line, separators=(",", ":")) + "\n")

    def trade(self, name: str, day: str, line: dict[str, Any]) -> None:
        self.write(name, day, line)
        self.trades[name] += 1
        self.last_trade[name] = line["r"]

    def open(self, name: str, day: str) -> TextIO:
        path = self.path(name, day)
        path.parent.mkdir(parents=True, exist_ok=True)
        text = path.read_text(encoding="utf-8") if path.exists() else ""
        self.trades[name] = count_trades(name, text)
        fh = path.open("a", encoding="utf-8")
        if text and not text.endswith("\n"):  # the last run was cut off in the middle of a line
            fh.write("\n")
        return fh

    def on_message(self, m: dict[str, Any], now_ms: float) -> None:
        symbol = str(m.get("sy"))
        tape = self.tapes.get(symbol)
        if tape is None:
            return
        if m.get("type") == "ob_l1":
            quote = self.quotes[symbol].line(m, now_ms) if symbol in self.quotes else None
            if quote:
                self.write(f"DELTA_QUOTES_{symbol}", trading_day(quote["t"]), quote)
        elif m.get("type") == "trades":
            tape.hold(m, now_ms)
            self.write_due(symbol, now_ms)

    def write_due(self, symbol: str, now_ms: float) -> None:
        for line in self.tapes[symbol].due(now_ms):
            self.trade(f"DELTA_{symbol}", trading_day(line["t"]), line)

    def reconnected(self, symbols: list[str]) -> None:
        """A new connection: what the last one still held belongs before it."""
        for symbol in symbols:
            self.write_due(symbol, float("inf"))
            self.tapes[symbol].reconnected()

    def on_heartbeat(self, symbols: list[str], now_ms: float) -> None:
        for symbol in symbols:
            self.tapes[symbol].alive(now_ms)

    def on_yahoo(self, m: dict[str, Any], now_ms: float) -> None:
        symbol = str(m.get("id"))
        line = self.stocks[symbol].update(m, now_ms) if symbol in self.stocks else None
        if line:
            self.trade(f"YAHOO_{symbol}", new_york_date(line["t"]), line)

    def tick(self, now_ms: float) -> None:
        """Every second: trades held long enough, quiet lines, and what is buffered to disk."""
        for symbol, tape in self.tapes.items():
            self.write_due(symbol, now_ms)
            line = tape.quiet(now_ms) if self.feed_of(symbol) in self.up else None
            if line:
                self.write(f"DELTA_{symbol}", trading_day(line["t"]), line)
        for _, fh in self.files.values():
            fh.flush()

    def state(self, name: str) -> dict[str, Any]:
        return {
            "day": self.files[name][0] if name in self.files else None,
            "trades": self.trades.get(name, 0),
            "lastTrade": self.last_trade.get(name),
        }

    def save_status(self, running: bool = True) -> None:
        body = {
            "pid": os.getpid() if running else None,
            "startedAt": int(self.started * 1000),
            "at": int(time.time() * 1000),
            "connected": "delta" in self.up,
            "tokensConnected": "tokens" in self.up,
            "yahooConnected": "yahoo" in self.up,
            "markets": {s: {**self.state(f"DELTA_{s}"), "delay": tape.delay()} for s, tape in self.tapes.items()},
            "stocks": {s: {**self.state(f"YAHOO_{s}"), "delay": tape.delay()} for s, tape in self.stocks.items()},
        }
        tmp = self.out / f".{STATUS}.tmp"
        tmp.write_text(json.dumps(body), encoding="utf-8")
        tmp.replace(self.out / STATUS)

    def close(self) -> None:
        for symbol in self.tapes:
            self.write_due(symbol, float("inf"))
        for _, fh in self.files.values():
            fh.close()


def log(text: str) -> None:
    print(f"{datetime.now():%Y-%m-%d %H:%M:%S} {text}", flush=True)


async def forever(rec: Recorder, feed: str, once: Callable[[], Awaitable[None]]) -> None:
    """Keep one feed connected. Delta allows 150 connections in 5 minutes: the wait doubles to a minute."""
    wait = 1.0
    while True:
        began = time.time()
        try:
            await once()
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 — any drop reconnects
            wait = 1.0 if time.time() - began > 60 else wait
            log(f"{feed}: connection lost ({type(exc).__name__}: {exc}); again in {wait:.0f} s")
        finally:
            rec.up.discard(feed)
        await asyncio.sleep(wait)
        wait = min(60.0, wait * 2)


async def delta(rec: Recorder, feed: str, symbols: list[str]) -> None:
    import websockets

    names = ("trades", "ob_l1") if feed == "tokens" else ("trades",)
    channels = [{"name": name, "symbols": symbols} for name in names]
    async with websockets.connect(URL, open_timeout=15, ping_interval=20, ping_timeout=20) as ws:
        await ws.send(json.dumps({"type": "subscribe", "payload": {"channels": channels}}))
        await ws.send('{"type":"enable_heartbeat"}')
        rec.reconnected(symbols)
        rec.up.add(feed)
        log(f"connected: {', '.join(symbols)}")
        while True:
            raw = await asyncio.wait_for(ws.recv(), SILENT_S)
            m = json.loads(raw)
            if m.get("type") == "error" or any(c.get("error") for c in m.get("channels") or []):
                raise RuntimeError(f"subscription refused: {str(raw)[:200]}")
            if m.get("type") == "heartbeat":
                rec.on_heartbeat(symbols, time.time() * 1000)
            else:
                rec.on_message(m, time.time() * 1000)


def yahoo_message(raw: str | bytes) -> dict[str, Any]:
    from google.protobuf.json_format import MessageToDict  # type: ignore[import-untyped]

    try:  # the server has only this file of yfinance
        from pricing_pb2 import PricingData  # type: ignore[import-not-found]
    except ImportError:
        from yfinance.pricing_pb2 import PricingData  # type: ignore[import-untyped]

    data = PricingData()
    data.ParseFromString(base64.b64decode(json.loads(raw).get("message", "")))
    return dict(MessageToDict(data, preserving_proto_field_name=True))


async def yahoo(rec: Recorder) -> None:
    """Yahoo's own page stream (unofficial). The subscription is sent again every 15 s, as its pages do."""
    import websockets

    subscribe = json.dumps({"subscribe": [YAHOO_HEARTBEAT, *rec.stocks]})
    async with websockets.connect(YAHOO_URL, open_timeout=15, ping_interval=20, ping_timeout=20) as ws:
        await ws.send(subscribe)
        rec.up.add("yahoo")
        log(f"connected to Yahoo: {', '.join(rec.stocks)}")
        sent = heard = time.time()
        while True:
            with contextlib.suppress(asyncio.TimeoutError):
                raw = await asyncio.wait_for(ws.recv(), 5)
                heard = time.time()
                rec.on_yahoo(yahoo_message(raw), heard * 1000)
            if time.time() - heard > YAHOO_SILENT_S:
                raise RuntimeError("nothing received")
            if time.time() - sent > 15:
                await ws.send(subscribe)
                sent = time.time()


async def run(rec: Recorder, minutes: float) -> None:
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop.set)
    feeds: dict[str, list[str]] = {}
    for symbol in rec.tapes:
        feeds.setdefault(rec.feed_of(symbol), []).append(symbol)
    # the stocks have connections of their own: whatever happens to them, Bitcoin, Ether and gold go on
    tasks = [asyncio.create_task(forever(rec, f, lambda f=f, s=s: delta(rec, f, s))) for f, s in feeds.items()]  # type: ignore[misc]
    if rec.stocks:
        tasks.append(asyncio.create_task(forever(rec, "yahoo", lambda: yahoo(rec))))
    end = time.time() + minutes * 60 if minutes else float("inf")
    n = 0
    while not stop.is_set() and time.time() < end:
        with contextlib.suppress(asyncio.TimeoutError):
            await asyncio.wait_for(stop.wait(), 1.0)
        rec.tick(time.time() * 1000)
        if n % 3 == 0:
            rec.save_status()
        if n and n % 1800 == 0:
            log(" · ".join(f"{name} {count}" for name, count in rec.trades.items() if "QUOTES" not in name))
        n += 1
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


def main() -> int:
    ap = argparse.ArgumentParser(description="Record Delta Exchange trades and the real US stocks")
    ap.add_argument("--symbols", default=",".join((*SYMBOLS, *STOCKS)))
    ap.add_argument("--minutes", type=float, default=0, help="stop after this long (default: until stopped)")
    ap.add_argument("--out", type=Path, default=OUT, help="tick folder")
    args = ap.parse_args()
    symbols = [s.strip().upper() for s in args.symbols.split(",") if s.strip()]
    args.out.mkdir(parents=True, exist_ok=True)
    lock = (args.out / ".delta_recorder.lock").open("a")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        print("another Delta recorder is already running", file=sys.stderr)
        return 1
    rec = Recorder(symbols, args.out)
    try:
        asyncio.run(run(rec, args.minutes))
    finally:
        rec.close()
        rec.save_status(running=False)
        log("stopped")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
