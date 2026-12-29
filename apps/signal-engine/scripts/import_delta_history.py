"""Turn Delta Exchange's own trade history files into recorded days the AR Strategy page can replay.

    pnpm ticks:delta:import                      every daily and monthly file in ~/Downloads
    pnpm ticks:delta:import some/folder a.zip    folders and files of your choice

The files are downloaded by hand at https://www.delta.exchange/app/trade_history (Futures, a year, a contract): a month's
"CSV" button gives `futures-trades-monthly-XAUTUSD-2026-11.csv.zip`, the month's own page the daily
`futures-trades-daily-BTCUSD-2026-12-11.csv.zip`. Both hold every trade by UTC day, with the side that was waiting
(`buyer_role`: a buyer who is "taker" took the ask). Seen on 2026-12-27: they start in April 2024 (gold: April 2026) and are
published up to two weeks late.

Our trading day runs from 18:00 to 18:00 New York (capture_delta_ticks.py), so it needs TWO UTC days: its own date and the
day before. The first of a month needs the month before it. A day without both is left out, never written in part.

Output: data/ticks/<trading day>/DELTA_<symbol>.jsonl.gz, the recorder's own lines, compressed (about a sixth of the size).
A day that is already there is left alone, and the app prefers a recording of a day to its import.

Every day is compared with Delta's public one-minute candles first:
  * too much volume: the file holds copies of its trades (`without_copies`), which are left out;
  * the minutes' differences add up to more than 1% of the day's volume: not written;
  * a stretch without trades is marked quiet (q=0 lines, as the recorder does) only where the candles had none either.
    Where they had some, trades are missing: the volume counter starts again, which every reader takes for a hole.
"""

from __future__ import annotations

import argparse
import csv
import gzip
import io
import json
import os
import re
import sys
import tempfile
import time
import urllib.request
import zipfile
from collections import defaultdict, deque
from collections.abc import Callable, Iterable, Iterator
from concurrent.futures import ProcessPoolExecutor
from contextlib import contextmanager
from datetime import UTC, date, datetime, timedelta
from itertools import groupby
from pathlib import Path
from typing import IO, NamedTuple

from capture_delta_ticks import NEW_YORK, OUT, QUIET_MARGIN_MS, QUIET_MS, SYMBOLS, Tape

DAILY = re.compile(r"^futures-trades-daily-([A-Z0-9]{3,20})-(\d{4}-\d\d-\d\d)\.csv(?: ?\(\d+\))?\.zip$")
MONTHLY = re.compile(r"^futures-trades-monthly-([A-Z0-9]{3,20})-(\d{4}-\d\d)\.csv(?: ?\(\d+\))?\.zip$")
"""Chrome calls a second download of one file "… (1).zip"."""
COLUMNS = ["product_symbol", "price", "size", "timestamp", "buyer_role"]
CANDLES = "https://api.india.delta.exchange/v2/history/candles"
TOLERANCE = 0.01
MINUTE_MS = 60_000
CHUNK = 8 << 20


class Trade(NamedTuple):
    us: int
    """Unix microseconds."""
    price: str
    size: str
    role: str


def session_ms(day: str) -> tuple[int, int]:
    """The trading day's first moment and the next one's, unix ms."""
    d = date.fromisoformat(day)
    ends = (datetime(x.year, x.month, x.day, 18, tzinfo=NEW_YORK) for x in (d - timedelta(days=1), d))
    start, end = (int(x.timestamp() * 1000) for x in ends)
    return start, end


def day_before(day: str) -> str:
    return (date.fromisoformat(day) - timedelta(days=1)).isoformat()


@contextmanager
def open_csv(path: Path) -> Iterator[IO[bytes]]:
    """The one CSV in a zip of Delta's, or a day `cut_month` wrote."""
    if path.suffix != ".zip":
        with path.open("rb") as fh:
            yield fh
        return
    with zipfile.ZipFile(path) as z:
        names = [n for n in z.namelist() if n.endswith(".csv") and not n.startswith("__MACOSX")]
        if len(names) != 1:
            raise ValueError(f"{path.name}: expected one CSV inside, found {len(names)}")
        with z.open(names[0]) as raw:
            yield raw


def cut_month(path: Path, days: set[str], out: Path) -> dict[str, Path]:
    """The wanted days of a month's file, each as a CSV of its own in `out`. A month is one CSV of up to a gigabyte or more
    that can only be read from its start, so it is read once here, and `read_trades` then checks every row of a day."""

    def day_of(row: bytes) -> str:
        cells = row.split(b",")
        if len(cells) != len(COLUMNS):
            raise ValueError(f"{path.name}: unexpected row {row[:80]!r}")
        return cells[3][:10].decode()

    found: dict[str, Path] = {}
    with open_csv(path) as raw:
        header = raw.readline()
        fh: IO[bytes] | None = None
        today = ""

        def write(day: str, rows: bytes) -> None:
            nonlocal fh, today
            if day != today:
                if day < today:
                    raise ValueError(f"{path.name}: trades are not in order, {day} after {today}")
                if fh:
                    fh.close()
                fh, today = None, day
                if day in days:
                    found[day] = out / f"{path.name}.{day}.csv"
                    fh = found[day].open("wb")
                    fh.write(header)
            if fh:
                fh.write(rows)

        try:
            rest = b""
            while chunk := raw.read(CHUNK):
                rows, newline, rest = (rest + chunk).rpartition(b"\n")
                if not newline:
                    continue
                rows += newline
                day = day_of(rows[: rows.index(b"\n")])
                if rows.count(f",{day} ".encode()) == rows.count(b"\n"):
                    write(day, rows)  # all of one day, as nearly every chunk is
                else:
                    for row in rows.splitlines(keepends=True):
                        write(day_of(row), row)
            if rest:
                write(day_of(rest), rest)
        finally:
            if fh:
                fh.close()
    return found


def read_trades(path: Path, symbol: str, day: str) -> Iterator[Trade]:
    """One file's trades, oldest first. Anything unexpected in it is an error, not a guess."""
    midnight = int(datetime.fromisoformat(day).replace(tzinfo=UTC).timestamp()) * 1_000_000
    with open_csv(path) as raw:
        rows = csv.reader(io.TextIOWrapper(raw, encoding="utf-8", newline=""))
        header = next(rows, [])
        if header != COLUMNS:
            raise ValueError(f"{path.name}: unknown columns {header}")
        last = 0
        for name, price, size, stamp, role in rows:
            clock, _, fraction = stamp[11:].partition(".")
            if name != symbol or stamp[:10] != day or role not in ("taker", "maker"):
                raise ValueError(f"{path.name}: unexpected row {name}, {stamp}, {role}")
            seconds = int(clock[:2]) * 3600 + int(clock[3:5]) * 60 + int(clock[6:8])
            us = midnight + seconds * 1_000_000 + int(fraction.ljust(6, "0")[:6])
            if us < last:
                raise ValueError(f"{path.name}: trades are not in order at {stamp}")
            last = us
            yield Trade(us, price, size, role)


def candle_volumes(symbol: str, start_ms: int, end_ms: int) -> dict[int, float]:
    """Contracts traded by minute (its start, unix ms), from Delta's public candles."""
    url = f"{CANDLES}?resolution=1m&symbol={symbol}&start={start_ms // 1000}&end={end_ms // 1000 - 1}"
    request = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "Mozilla/5.0"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=30) as r:
                rows = json.load(r).get("result") or []
            return {int(b["time"]) * 1000: float(b.get("volume") or 0) for b in rows}
        except OSError:
            if attempt == 3:
                raise
            time.sleep(2**attempt)
    raise AssertionError


class Session(NamedTuple):
    lines: list[str]
    trades: int
    holes: int


def session_lines(trades: Iterable[Trade], start: int, end: int, volumes: dict[int, float]) -> Session:
    """The recorder's lines for the trades from `start` to `end` (ms). `trades` may begin earlier: its last price then opens the day."""
    tape = Tape()
    lines: list[str] = []
    count = holes = 0
    before = 0.0

    def quiet(t: float) -> None:
        now = t + QUIET_MARGIN_MS  # when the recorder would have written it
        tape.alive(now)
        lines.append(json.dumps(tape.quiet(now), separators=(",", ":")))

    def through(until: float) -> None:
        """What the time since the last line was: quiet, or a hole."""
        nonlocal holes
        since = tape.last_t or start
        if until - since <= QUIET_MS:
            return
        first = int(-(-since // MINUTE_MS)) * MINUTE_MS
        if any(volumes.get(m, 0) > 0 for m in range(first, int(until) - MINUTE_MS + 1, MINUTE_MS)):
            holes += 1
            tape.volume = 0.0
        elif tape.last_price:
            while tape.last_t + QUIET_MS + 1 < until:
                quiet(tape.last_t + QUIET_MS + 1)

    for trade in trades:
        ms = trade.us / 1000
        if ms < start:
            before = float(trade.price)
            continue
        if ms >= end:
            break
        if not lines and before:
            # the price the day opens on, so its first candle is covered from its first moment
            tape.last_price = before
            quiet(start)
        through(ms)
        line = tape.trade({"t": trade.us, "p": trade.price, "s": trade.size, "r": "t" if trade.role == "taker" else "m"}, ms)
        if line is None:
            raise ValueError(f"a trade without a price or size at {ms}")
        lines.append(json.dumps(line, separators=(",", ":")))
        count += 1
    if count:
        through(end)
    return Session(lines, count, holes)


def minute_of(trade: Trade) -> int:
    return trade.us // 1000 // MINUTE_MS * MINUTE_MS


def size_of(trade: Trade) -> int:
    return int(float(trade.size))  # "550", but also "550.0"


def without_copies(trades: list[Trade], volumes: dict[int, float]) -> list[Trade]:
    """The trades without the copies some of Delta's files hold.

    Gold's file of November 2026 has nearly every trade twice until the 25th: about 30 ms later once more, at the same
    price, 99.9% of the size (rounded down, so a trade of 1 has none), and always with a "maker" buyer, whatever the first
    was. Left in, a day has twice its volume and buyers seem to be a quarter of it. Copies that ran late come as one row of
    their joint size. Delta's candles count the first ones only, so they say how much each minute has too much: nothing is
    taken out beyond that, and a file without copies loses nothing.
    """
    excess: dict[int, float] = defaultdict(float)
    for t in trades:
        excess[minute_of(t)] += size_of(t)
    for m in excess:
        excess[m] -= volumes.get(m, excess[m])
    copies: set[int] = set()
    copied: set[int] = set()

    def pairs(within_ms: int) -> None:
        waiting: dict[tuple[str, int], deque[int]] = defaultdict(deque)
        for i, t in enumerate(trades):
            if i in copies:
                continue
            m, size = minute_of(t), size_of(t)
            if t.role == "maker" and size <= excess[m]:
                first = waiting[t.price, size]
                while first and t.us - trades[first[0]].us > within_ms * 1000:
                    first.popleft()
                if first:
                    copied.add(first.popleft())
                    copies.add(i)
                    excess[m] -= size
                    continue
            if i not in copied and (copy := size * 999 // 1000):
                waiting[t.price, copy].append(i)

    pairs(1000)
    # joint ones: a row that is most of what its minute still has too much
    large = [i for i, t in enumerate(trades) if t.role == "maker" and i not in copies and size_of(t) >= 1000]
    for i in sorted(large, key=lambda i: -size_of(trades[i])):
        m, size = minute_of(trades[i]), size_of(trades[i])
        if excess[m] * 0.25 <= size <= excess[m] * 1.01:
            copies.add(i)
            excess[m] -= size
    pairs(60_000)
    pairs(86_400_000)
    return [t for i, t in enumerate(trades) if i not in copies]


def difference(trades: list[Trade], volumes: dict[int, float]) -> float:
    """How far the trades are from Delta's candles: every minute's difference, as a part of the day's volume."""
    off: dict[int, float] = defaultdict(float, volumes)
    for t in trades:
        off[minute_of(t)] -= size_of(t)
    return sum(map(abs, off.values())) / sum(volumes.values())


def import_session(symbol: str, day: str, files: tuple[Path, Path], out: Path, candles: Callable[[str, int, int], dict[int, float]] = candle_volumes) -> str:
    """One trading day from its two files. Says what it did; raises when it wrote nothing."""
    start, end = session_ms(day)
    volumes = candles(symbol, start, end)
    traded = sum(volumes.values())
    if not traded:
        raise ValueError("Delta has no candles to check it against")
    earlier: Trade | None = None
    trades: list[Trade] = []
    for file, file_day in zip(files, (day_before(day), day), strict=True):
        for t in read_trades(file, symbol, file_day):
            if t.us < start * 1000:
                earlier = t
            elif t.us < end * 1000:
                trades.append(t)
    said = ""
    if sum(map(size_of, trades)) > traded * (1 + TOLERANCE):
        cleaned = without_copies(trades, volumes)
        said = f", {len(trades) - len(cleaned):,} copies left out"
        trades = cleaned
    off = difference(trades, volumes)
    if off > TOLERANCE:
        held = sum(map(size_of, trades)) / traded
        raise ValueError(f"not saved: {off:.1%} away from Delta's candles, with {held:.1%} of their volume{said}")
    s = session_lines(([earlier] if earlier else []) + trades, start, end, volumes)
    path = target(out, symbol, day)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        with gzip.open(tmp, "wt", encoding="utf-8", compresslevel=6) as fh:
            fh.writelines(f"{line}\n" for line in s.lines)
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)
    holes = f", {s.holes} hole{'s' if s.holes > 1 else ''}" if s.holes else ""
    return f"{s.trades:,} trades, {off:.2%} away from the candles{said}{holes}, {path.stat().st_size / 1e6:.1f} MB"


def target(out: Path, symbol: str, day: str) -> Path:
    return out / day / f"DELTA_{symbol}.jsonl.gz"


class Found(NamedTuple):
    days: dict[tuple[str, str], Path]
    """By contract and UTC day."""
    months: dict[tuple[str, str], Path]
    """By contract and month, 2026-11."""


def find_files(paths: list[Path]) -> Found:
    """Delta's files by what they hold; other files in a folder are ignored."""
    found = Found({}, {})
    for path in paths:
        for f in sorted(path.iterdir()) if path.is_dir() else [path]:
            if m := DAILY.match(f.name):
                found.days.setdefault((m[1], m[2]), f)
            elif m := MONTHLY.match(f.name):
                found.months.setdefault((m[1], m[2]), f)
            elif f == path:
                raise SystemExit(f"{f}: not one of Delta's futures files")
    return found


def days_of(month: str) -> list[str]:
    first = date.fromisoformat(f"{month}-01")
    return [d.isoformat() for d in (first + timedelta(days=i) for i in range(31)) if d.month == first.month]


def main() -> int:
    ap = argparse.ArgumentParser(description="Import Delta Exchange's daily trade history files as recorded days")
    ap.add_argument("paths", nargs="*", type=Path, default=[Path.home() / "Downloads"], help="zip files or folders (default: ~/Downloads)")
    ap.add_argument("--out", type=Path, default=OUT, help="tick folder")
    ap.add_argument("--workers", type=int, default=min(4, os.cpu_count() or 1), help="days worked on at once")
    args = ap.parse_args()
    found = find_files(args.paths)
    # a month's own days are known only once it is read: until then it stands for all of them
    listed = set(found.days) | {(symbol, day) for symbol, month in found.months for day in days_of(month)}
    if not listed:
        print("No Delta files found. Download them at https://www.delta.exchange/app/trade_history")
        return 1
    if others := sorted({symbol for symbol, _ in listed} - set(SYMBOLS)):
        print(f"{', '.join(others)}: left out, the AR Strategy page has only {', '.join(SYMBOLS)}")
    jobs: list[tuple[str, str]] = []
    for symbol, day in sorted(k for k in listed if k[0] in SYMBOLS):
        label = f"{symbol} {day}"
        if target(args.out, symbol, day).with_suffix("").exists():
            print(f"{label}: already recorded on this Mac")
        elif target(args.out, symbol, day).exists():
            print(f"{label}: already imported")
        elif (symbol, day_before(day)) not in listed:
            print(f"{label}: left out, that trading day also needs the file of {day_before(day)}")
        else:
            jobs.append((symbol, day))
    done = failed = 0
    with tempfile.TemporaryDirectory(prefix="delta-history-") as tmp, ProcessPoolExecutor(max(1, args.workers)) as pool:
        cut: dict[tuple[str, str], Path] = {}
        # a month at a time: its days take a gigabyte or more of disk until they are imported
        for (symbol, month), group in groupby(jobs, key=lambda job: (job[0], job[1][:7])):
            days = [day for _, day in group]
            need = {(symbol, d) for day in days for d in (day_before(day), day)} - set(found.days) - set(cut)
            try:
                for m in sorted({day[:7] for _, day in need}):
                    wanted = {day for _, day in need if day[:7] == m}
                    cut |= {(symbol, d): f for d, f in cut_month(found.months[symbol, m], wanted, Path(tmp)).items()}
            except Exception as exc:  # noqa: BLE001 — one bad file must not hold up the others
                failed += len(days)
                print(f"{symbol} {month}: FAILED, {exc}", file=sys.stderr, flush=True)
                continue
            files = cut | found.days
            ready = [day for day in days if (symbol, day) in files and (symbol, day_before(day)) in files]
            if absent := sorted(set(days) - set(ready)):
                print(f"{symbol} {', '.join(absent)}: left out, the month's file has no trades of that day or the one before")
            running = [(day, pool.submit(import_session, symbol, day, (files[symbol, day_before(day)], files[symbol, day]), args.out)) for day in ready]
            for day, result in running:
                try:
                    print(f"{symbol} {day}: {result.result()}", flush=True)
                    done += 1
                except Exception as exc:  # noqa: BLE001
                    failed += 1
                    print(f"{symbol} {day}: FAILED, {exc}", file=sys.stderr, flush=True)
            # the month's last day is also the start of the next month's first trading day
            for key in [k for k in cut if k != (symbol, days_of(month)[-1])]:
                cut.pop(key).unlink()
    print(f"{done} imported, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
