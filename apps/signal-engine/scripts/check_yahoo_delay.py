"""Was Yahoo live on a recorded day, both its prices and its volume?

    cd apps/signal-engine
    .venv/bin/python scripts/check_yahoo_delay.py                    # today (New York)
    .venv/bin/python scripts/check_yahoo_delay.py --day 2026-12-28

Reads the YAHOO_<ticker>.jsonl files of capture_delta_ticks.py.
  * Price: when a sale came, less when it happened.
  * Volume carries no time of its own. So: the volume that ARRIVED in each minute, against Yahoo's finished 1-minute
    candles moved by 0 to 20 minutes. The shift that fits best is how late the volume was.
A footprint needs both to be 0-1 minutes. Yahoo keeps 1-minute candles for about 30 days.
"""

from __future__ import annotations

import argparse
import json
import statistics
from collections import defaultdict
from collections.abc import Iterable
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

TICKS = Path(__file__).resolve().parents[1] / "data" / "ticks"
NEW_YORK = ZoneInfo("America/New_York")
MAX_SHIFT = 20


def arrived_volume(lines: Iterable[dict[str, Any]]) -> dict[int, float]:
    """Minute (unix, by receipt) -> shares that arrived in it."""
    out: dict[int, float] = defaultdict(float)
    last: float | None = None
    for x in lines:
        if last is not None and x["v"] > last:
            out[int(x["r"] // 60_000) * 60] += x["v"] - last
        last = max(last or 0, x["v"])
    return dict(out)


def price_delays(lines: Iterable[dict[str, Any]]) -> list[float]:
    out: list[float] = []
    last: tuple[float, float] | None = None
    for x in lines:
        if (x["t"], x["p"]) != last:
            out.append((x["r"] - x["t"]) / 1000)
        last = (x["t"], x["p"])
    return sorted(out)


def volume_shift(arrived: dict[int, float], candles: dict[int, float]) -> tuple[int, float] | None:
    """Minutes the arrived volume runs behind the candles, and how well it fits there (correlation)."""
    best: tuple[int, float] | None = None
    for shift in range(MAX_SHIFT + 1):
        pairs = [(v, candles[m - shift * 60]) for m, v in arrived.items() if m - shift * 60 in candles]
        if len(pairs) < 20 or len({b for _, b in pairs}) < 2 or len({a for a, _ in pairs}) < 2:
            continue
        fit = statistics.correlation([a for a, _ in pairs], [b for _, b in pairs])
        if best is None or fit > best[1]:
            best = (shift, fit)
    return best


def candles_of(ticker: str, day: str) -> dict[int, float]:
    import yfinance as yf

    end = (datetime.fromisoformat(day) + timedelta(days=1)).strftime("%Y-%m-%d")
    bars = yf.Ticker(ticker).history(start=day, end=end, interval="1m", prepost=False)
    return {int(t.timestamp()): float(v) for t, v in bars["Volume"].items() if v > 0}


def report(ticker: str, lines: list[dict[str, Any]], candles: dict[int, float]) -> str:
    delays = price_delays(lines)
    if not delays:
        return f"{ticker:<6} nothing recorded in regular hours"
    p50, p99 = delays[len(delays) // 2], delays[int(len(delays) * 0.99)]
    fit = volume_shift(arrived_volume(lines), candles)
    volume = f"volume {fit[0]} min late (fit {fit[1]:.2f})" if fit else "volume: too few minutes to compare"
    return f"{ticker:<6} {len(lines):>6} updates · price {p50:.1f} s late, 99% within {p99:.1f} s · {volume}"


def main() -> int:
    ap = argparse.ArgumentParser(description="How late Yahoo was on a recorded day")
    ap.add_argument("--day", default=datetime.now(NEW_YORK).strftime("%Y-%m-%d"))
    ap.add_argument("--ticks", type=Path, default=TICKS)
    args = ap.parse_args()
    files = sorted((args.ticks / args.day).glob("YAHOO_*.jsonl"))
    if not files:
        print(f"No Yahoo stocks recorded on {args.day}.")
        return 1
    for path in files:
        ticker = path.stem.removeprefix("YAHOO_")
        lines = [x for row in path.read_text(encoding="utf-8").splitlines() if row.endswith("}") for x in [json.loads(row)] if x["h"] == 1]
        print(report(ticker, lines, candles_of(ticker, args.day)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
