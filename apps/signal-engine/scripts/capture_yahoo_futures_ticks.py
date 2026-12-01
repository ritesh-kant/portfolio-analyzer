"""Record Yahoo's live stream for CME futures (NQ) in the tick recorder's format.

    cd apps/signal-engine
    .venv/bin/python scripts/capture_yahoo_futures_ticks.py            # NQ, front month, until Ctrl-C
    .venv/bin/python scripts/capture_yahoo_futures_ticks.py --roots NQ,ES --minutes 30

The chart's footprint and the local NQ paper trader (apps/web/ar-trader/nq.ts) read these files the
same way as the Upstox recorder's (lib/tv/tick-footprint.ts): `v` (the day volume) is exact on every
line, so the volume between two lines is known exactly.

What Yahoo gives for CME futures (measured on NQZ26.CME / MNQZ26.CME, 2026-11-30):
  * ⚠ every message is EXACTLY 10 MINUTES LATE (CME's free delayed data; QQQ on the same socket is ~1 s).
    `time` is the trade's own time, so candles and footprints line up; anything built on it runs 10
    minutes behind the market.
  * an update every ~1-2 s with the last trade (price, `last_size`, sometimes absent) and the day volume;
  * NO bid/ask, so the buyer/seller side of every update comes from the tick rule (price up = buyer).

One line per update whose day volume rose or whose (time, price) changed:

    t=trade time ms, p=price, q=last size (0 when absent), v=day volume, bp/bq/ap/aq=null, r=receive ms,
    c=the contract streamed (NQZ26)

Output: data/ticks/<YYYY-MM-DD IST of receipt>/CME_FUT_<root>.jsonl (git-ignored). The key is the ROOT
(`CME_FUT|NQ`), the front month as Yahoo's `NQ=F` chart is, so the chart finds it under NQ=F. Front
month = the next quarterly contract (H/M/U/Z) whose roll date (8 days before its third-Friday expiry)
has not passed.
"""

from __future__ import annotations

import argparse
import fcntl
import json
import os
import sys
import threading
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, TextIO

IST = timezone(timedelta(hours=5, minutes=30))
OUT = Path(__file__).resolve().parents[1] / "data" / "ticks"
MONTHS = {3: "H", 6: "M", 9: "U", 12: "Z"}


def third_friday(y: int, m: int) -> date:
    d = date(y, m, 15)
    while d.weekday() != 4:
        d += timedelta(days=1)
    return d


def front_month(root: str, today: date) -> str:
    """NQ, 2026-11-30 → NQZ26 (rolls to H27 on 2026-12-10, 8 days before the 18 Dec expiry)."""
    y = today.year
    for _ in range(8):
        for m in (3, 6, 9, 12):
            if third_friday(y, m) - timedelta(days=8) > today:
                return f"{root}{MONTHS[m]}{y % 100:02d}"
        y += 1
    raise ValueError("no front month")


def key_file(root: str, now: datetime) -> Path:
    day = now.astimezone(IST).strftime("%Y-%m-%d")
    d = OUT / day
    d.mkdir(parents=True, exist_ok=True)
    return d / f"CME_FUT_{root}.jsonl"


class Recorder:
    def __init__(self, roots: list[str]) -> None:
        self.roots = roots
        self.contract: dict[str, str] = {}
        self.last: dict[str, tuple[int, float, int]] = {}
        self.files: dict[str, tuple[Path, TextIO]] = {}
        self.lines = 0
        self.last_rx = 0.0
        self.lock = threading.Lock()

    def symbols(self) -> list[str]:
        today = datetime.now(timezone.utc).date()
        self.contract = {f"{front_month(r, today)}.CME": r for r in self.roots}
        return sorted(self.contract)

    def out(self, root: str) -> TextIO:
        path = key_file(root, datetime.now(timezone.utc))
        cur = self.files.get(root)
        if cur and cur[0] == path:
            return cur[1]
        if cur:
            cur[1].close()
        fh = path.open("a", encoding="utf-8")
        self.files[root] = (path, fh)
        return fh

    def on_message(self, m: dict[str, Any]) -> None:
        sym = str(m.get("id") or "")
        root = self.contract.get(sym)
        if not root:
            return
        try:
            t = int(m["time"])
            p = float(m["price"])
            v = int(m.get("day_volume") or 0)
        except (KeyError, TypeError, ValueError):
            return
        q = int(m.get("last_size") or 0)
        prev = self.last.get(root)
        if prev and v == prev[2] and (t, p) == (prev[0], prev[1]):
            return  # the same update again
        self.last[root] = (t, p, v)
        rx = time.time()
        line = {"t": t, "p": p, "q": q, "v": v, "bp": None, "bq": None, "ap": None, "aq": None, "r": int(rx * 1000), "c": sym.split(".")[0]}
        with self.lock:
            fh = self.out(root)
            fh.write(json.dumps(line, separators=(",", ":")) + "\n")
            fh.flush()
            self.lines += 1
            self.last_rx = rx


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--roots", default="NQ", help="comma-separated CME roots (NQ, ES, MNQ)")
    ap.add_argument("--minutes", type=float, default=0, help="stop after this long (default: until Ctrl-C)")
    args = ap.parse_args()
    roots = [r.strip().upper() for r in args.roots.split(",") if r.strip()]

    OUT.mkdir(parents=True, exist_ok=True)
    lock = (OUT / ".yahoo_futures_recorder.lock").open("w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        print("another Yahoo futures recorder is already running", file=sys.stderr)
        return 1
    lock.write(str(os.getpid()))
    lock.flush()

    import yfinance as yf  # imported late: the lock check stays fast

    rec = Recorder(roots)
    end = time.time() + args.minutes * 60 if args.minutes else float("inf")
    state: dict[str, Any] = {"ws": None}

    def run() -> None:
        while time.time() < end:
            syms = rec.symbols()
            try:
                ws = yf.WebSocket(verbose=False)
                state["ws"] = ws
                ws.subscribe(syms)
                print(f"{datetime.now(IST):%H:%M:%S} streaming {', '.join(syms)}", flush=True)
                ws.listen(rec.on_message)
            except Exception as exc:  # noqa: BLE001 — any drop reconnects
                print(f"{datetime.now(IST):%H:%M:%S} stream dropped: {exc}", flush=True)
            time.sleep(3)

    threading.Thread(target=run, daemon=True).start()
    contract_day = datetime.now(timezone.utc).date()
    try:
        while time.time() < end:
            time.sleep(30)
            print(f"{datetime.now(IST):%H:%M:%S} {rec.lines} lines, last {time.time() - rec.last_rx:.0f}s ago" if rec.last_rx else "waiting for the first update", flush=True)
            # reconnect on a silent socket (CME is shut 17:00-18:00 ET and at the weekend: that is expected) or a new front month
            today = datetime.now(timezone.utc).date()
            stale = rec.last_rx and time.time() - rec.last_rx > 300
            if (stale or today != contract_day) and state["ws"] is not None:
                contract_day = today
                try:
                    state["ws"].close()
                except Exception:  # noqa: BLE001
                    pass
    except KeyboardInterrupt:
        pass
    for _, fh in rec.files.values():
        fh.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
