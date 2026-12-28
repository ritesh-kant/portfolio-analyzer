"""Delta's own trade history files as recorded days: every trade once, on the right day, and no hole called quiet."""

import gzip
import importlib.util
import json
import random
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
spec = importlib.util.spec_from_file_location("import_delta_history", SCRIPTS / "import_delta_history.py")
assert spec and spec.loader
imp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(imp)

DAY, BEFORE = "2026-12-11", "2026-12-10"
START, END = imp.session_ms(DAY)
HEADER = "product_symbol,price,size,timestamp,buyer_role"


def stamp(ms: float) -> str:
    return (datetime(1970, 1, 1) + timedelta(milliseconds=ms)).strftime("%Y-%m-%d %H:%M:%S.%f")


def ms_of(text: str) -> float:
    return datetime.fromisoformat(text).replace(tzinfo=UTC).timestamp() * 1000


Row = tuple[float, float, int, str]
"""Unix ms, price, size, the buyer's role."""


def files(tmp: Path, rows: list[Row], header: str = HEADER) -> tuple[Path, Path]:
    out = []
    for day in (BEFORE, DAY):
        path = tmp / f"futures-trades-daily-BTCUSD-{day}.csv.zip"
        text = [header] + [f"BTCUSD,{p:.8f},{q},{stamp(t)},{role}" for t, p, q, role in rows if stamp(t)[:10] == day]
        with zipfile.ZipFile(path, "w") as z:
            z.writestr(f"futures-trades-daily-BTCUSD-{day}.csv", "\n".join(text) + "\n")
        out.append(path)
    return out[0], out[1]


def candles(rows: list[Row], extra: dict[float, float] | None = None) -> Any:
    def get(_symbol: str, start: int, end: int) -> dict[int, float]:
        found: dict[int, float] = {}
        for t, _, q, _ in rows:
            if start <= t < end:
                found[int(t // 60_000) * 60_000] = found.get(int(t // 60_000) * 60_000, 0) + q
        for t, q in (extra or {}).items():
            found[int(t // 60_000) * 60_000] = q
        return found

    return get


def run(tmp: Path, rows: list[Row], extra: dict[float, float] | None = None) -> tuple[str, list[dict[str, Any]]]:
    said = imp.import_session("BTCUSD", DAY, files(tmp, rows), tmp / "ticks", candles(rows, extra))
    with gzip.open(tmp / "ticks" / DAY / "DELTA_BTCUSD.jsonl.gz", "rt") as fh:
        return said, [json.loads(line) for line in fh]


def every_minute(start: float, end: float, price: float = 100.0) -> list[Row]:
    return [(start + i * 30_000 + 1.5, price, 2, "taker" if i % 2 else "maker") for i in range(int((end - start) // 30_000))]


def test_the_trading_day_is_the_recorders_in_winter_summer_and_when_the_clocks_change() -> None:
    from capture_delta_ticks import trading_day

    for day, hours in (("2026-12-11", 24), ("2026-07-07", 24), ("2026-03-08", 23), ("2026-11-01", 25)):
        start, end = imp.session_ms(day)
        assert (end - start) / 3_600_000 == hours
        assert [trading_day(t) for t in (start - 1, start, end - 1)] == [imp.day_before(day), day, day]
    assert stamp(START)[:16] == "2026-12-10 23:00"


def test_only_the_days_own_trades_with_the_side_that_crossed(tmp_path: Path) -> None:
    rows = every_minute(START - 600_000, END + 600_000)
    said, lines = run(tmp_path, rows)
    trades = [x for x in lines if x["q"]]
    mine = [r for r in rows if START <= r[0] < END]
    assert [x["t"] for x in trades] == [r[0] for r in mine]
    assert lines[-1]["v"] == sum(r[2] for r in mine)
    # a waiting buyer ("maker") means a seller crossed the spread: he hit the bid
    assert [(x["bp"], x["ap"]) for x in trades[:2]] == [(100.0, None), (None, 100.0)]
    assert said.startswith("2,880 trades, 0.00% away")


def test_the_day_opens_on_the_last_price_before_it(tmp_path: Path) -> None:
    rows = [(START - 5000, 99.0, 1, "maker"), *every_minute(START + 2000, END)]
    _, lines = run(tmp_path, rows)
    assert (lines[0]["t"], lines[0]["p"], lines[0]["q"], lines[0]["v"]) == (START, 99.0, 0, 0)


def test_quiet_minutes_are_marked_and_missing_ones_stay_a_hole(tmp_path: Path) -> None:
    pause = START + 3_600_000
    rows = [*every_minute(START, pause), *every_minute(pause + 300_000, END)]
    said, lines = run(tmp_path, rows)
    quiet = [x for x in lines if x["q"] == 0 and x["t"] > START]
    assert len(quiet) == 5 and "hole" not in said
    assert max(b["t"] - a["t"] for a, b in zip(lines, lines[1:], strict=False)) < 120_000
    assert all(b["v"] >= a["v"] for a, b in zip(lines, lines[1:], strict=False))
    # Delta's candles saw trades then: the file misses them, and the counter falls so that every reader knows
    said, lines = run(tmp_path, rows, {pause + 120_000: 3})
    assert "1 hole," in said and not [x for x in lines if x["q"] == 0 and x["t"] > START]
    assert sum(b["v"] < a["v"] for a, b in zip(lines, lines[1:], strict=False)) == 1


def test_a_file_that_is_not_the_whole_day_is_not_saved(tmp_path: Path) -> None:
    rows = every_minute(START, END)
    for extra in ({START + 60_000: 1000.0}, ):
        with pytest.raises(ValueError, match="not saved"):
            run(tmp_path, rows, extra)
    with pytest.raises(ValueError, match="no candles"):
        imp.import_session("BTCUSD", DAY, files(tmp_path, rows), tmp_path / "ticks", lambda *_: {})
    assert not (tmp_path / "ticks").exists()


def test_anything_unexpected_in_a_file_is_an_error(tmp_path: Path) -> None:
    rows = every_minute(START, END)
    with pytest.raises(ValueError, match="unknown columns"):
        imp.import_session("BTCUSD", DAY, files(tmp_path, rows, HEADER.replace("size", "qty")), tmp_path / "ticks", candles(rows))
    with pytest.raises(ValueError, match="not in order"):
        run(tmp_path, [rows[1], rows[0], *rows[2:]])
    with pytest.raises(ValueError, match="unexpected row"):
        run(tmp_path, [(*rows[0][:3], "buyer"), *rows[1:]])


def test_whole_seconds_have_no_fraction(tmp_path: Path) -> None:
    path = tmp_path / "x.csv.zip"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("x.csv", f"{HEADER}\nBTCUSD,1.0,1,{DAY} 00:00:05,taker\nBTCUSD,1.0,1,{DAY} 00:00:05.25,taker\n")
    assert [t.us / 1000 - ms_of(DAY) for t in imp.read_trades(path, "BTCUSD", DAY)] == [5000, 5250]


def test_files_are_found_by_name_and_need_the_day_before(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    rows = every_minute(START, END)
    a, b = files(tmp_path, rows)
    b.rename(tmp_path / f"futures-trades-daily-BTCUSD-{DAY}.csv (1).zip")
    (tmp_path / f"futures-trades-daily-SOLUSD-{DAY}.csv.zip").write_bytes(b"")
    (tmp_path / "holiday.zip").write_bytes(b"")
    assert sorted(imp.find_files([tmp_path]).days) == [("BTCUSD", BEFORE), ("BTCUSD", DAY), ("SOLUSD", DAY)]
    with pytest.raises(SystemExit):
        imp.find_files([tmp_path / "holiday.zip"])
    out = tmp_path / "ticks"
    (out / DAY).mkdir(parents=True)
    (out / DAY / "DELTA_BTCUSD.jsonl").write_text("")
    monkeypatch.setattr(sys, "argv", ["x", str(tmp_path), "--out", str(out)])
    assert imp.main() == 0
    said = capsys.readouterr().out
    assert f"{BEFORE}: left out, that trading day also needs the file of 2026-12-09" in said
    assert "SOLUSD: left out" in said and "BTCUSD 2026-12-11: already recorded" in said


def month_file(tmp: Path, month: str, rows: list[Row]) -> Path:
    path = tmp / f"futures-trades-monthly-BTCUSD-{month}.csv.zip"
    text = [HEADER] + [f"BTCUSD,{p:.8f},{q},{stamp(t)},{role}" for t, p, q, role in rows if stamp(t)[:7] == month]
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(f"BTCUSD_{month}.csv", "\n".join(text) + "\n")
    return path


@pytest.fixture
def run_main(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> Any:
    """`main` on a folder, in this process and with candles made from `rows`. Gives its exit code, words and output folder."""
    real = imp.import_session

    def go(folder: Path, rows: list[Row], out: str = "ticks") -> tuple[int, str, Path]:
        monkeypatch.setattr(imp, "ProcessPoolExecutor", ThreadPoolExecutor)
        monkeypatch.setattr(imp, "import_session", lambda s, d, f, o: real(s, d, f, o, candles(rows)))
        monkeypatch.setattr(sys, "argv", ["x", str(folder), "--out", str(tmp_path / out)])
        code = imp.main()
        said = capsys.readouterr()
        return code, said.out + said.err, tmp_path / out

    return go


def imported(out: Path) -> dict[str, list[str]]:
    return {f.parent.name: gzip.decompress(f.read_bytes()).decode().splitlines() for f in sorted(out.glob("*/*.gz"))}


@pytest.mark.parametrize("chunk", [150, 100_000, 8 << 20])
def test_a_month_gives_what_its_daily_files_give(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, run_main: Any, chunk: int) -> None:
    monkeypatch.setattr(imp, "CHUNK", chunk)
    rows = every_minute(ms_of("2026-12-10"), ms_of("2026-12-13"))
    for name in ("days", "month"):
        (tmp_path / name).mkdir()
    for day in ("2026-12-10", "2026-12-11", "2026-12-12"):
        with zipfile.ZipFile(tmp_path / "days" / f"futures-trades-daily-BTCUSD-{day}.csv.zip", "w") as z:
            text = [f"BTCUSD,{p:.8f},{q},{stamp(t)},{role}" for t, p, q, role in rows if stamp(t)[:10] == day]
            z.writestr("x.csv", "\n".join([HEADER, *text]) + "\n")
    month_file(tmp_path / "month", "2026-12", rows)
    code, said, from_month = run_main(tmp_path / "month", rows, "a")
    assert code == 0 and "2 imported, 0 failed" in said
    assert "2026-12-09, 2026-12-10, 2026-12-13" in said, "days the file does not hold are named"
    assert run_main(tmp_path / "days", rows, "b")[0] == 0
    assert list(imported(from_month)) == ["2026-12-11", "2026-12-12"]
    assert imported(from_month) == imported(tmp_path / "b")


def test_the_first_of_a_month_starts_in_the_month_before(tmp_path: Path, run_main: Any) -> None:
    rows = every_minute(ms_of("2026-11-29"), ms_of("2026-12-03"))
    folder = tmp_path / "in"
    folder.mkdir()
    month_file(folder, "2026-12", rows)
    code, said, out = run_main(folder, rows)
    assert "2026-12-01: left out, that trading day also needs the file of 2026-11-30" in said
    assert list(imported(out)) == ["2026-12-02"]
    # the month before arrives later: only what is missing is read and written
    month_file(folder, "2026-11", rows)
    before = (out / "2026-12-02" / "DELTA_BTCUSD.jsonl.gz").stat().st_mtime_ns
    code, said, out = run_main(folder, rows)
    assert code == 0 and "2 imported, 0 failed" in said and "2026-12-02: already imported" in said
    assert list(imported(out)) == ["2026-11-30", "2026-12-01", "2026-12-02"]
    assert (out / "2026-12-02" / "DELTA_BTCUSD.jsonl.gz").stat().st_mtime_ns == before


def test_a_months_file_with_trades_out_of_order_is_refused(tmp_path: Path, run_main: Any) -> None:
    rows = every_minute(ms_of("2026-12-10"), ms_of("2026-12-12"))
    month_file(tmp_path, "2026-12", rows[3000:] + rows[:3000])
    code, said, out = run_main(tmp_path, rows)
    assert code == 1 and "not in order" in said and not out.exists()


def doubled(rows: list[Row], late: tuple[float, float] = (0, 0)) -> list[Row]:
    """Delta's copies: 30 ms later, 99.9% of the size, always "maker"; those of `late` as one row per price, 2 s after it."""
    out = list(rows)
    joint: dict[float, int] = {}
    for t, p, q, _ in rows:
        if late[0] <= t < late[1]:
            joint[p] = joint.get(p, 0) + q
        elif q * 999 // 1000:
            out.append((t + 30, p, q * 999 // 1000, "maker"))
    out += [(late[1] + 2000 + i, p, q * 999 // 1000, "maker") for i, (p, q) in enumerate(joint.items())]
    return sorted(out)


def busy(seed: int) -> list[Row]:
    rnd = random.Random(seed)
    t, rows = START + 5.0, []
    while t < END:
        rows.append((t, 100 + rnd.randint(-3, 3) / 10, rnd.choice([1, 2, 99, 100, 100, 1318, 5000]), rnd.choice(["taker", "maker"])))
        t += rnd.expovariate(1 / 5000) + 0.01
    return rows


def import_rows(tmp: Path, held: list[Row], real: list[Row]) -> tuple[str, list[dict[str, Any]]]:
    said = imp.import_session("BTCUSD", DAY, files(tmp, held), tmp / "ticks", candles(real))
    return said, [json.loads(x) for x in imported(tmp / "ticks")[DAY]]


def test_copies_are_left_out_and_the_real_trades_kept(tmp_path: Path) -> None:
    rows = busy(1)
    said, lines = import_rows(tmp_path, doubled(rows), rows)
    assert "copies left out" in said and "0.0" in said.split("away")[0]
    volume = sum(r[2] for r in rows)
    assert lines[-1]["v"] == pytest.approx(volume, rel=0.001)
    bought = sum(r[2] for r in rows if r[3] == "taker")
    assert sum(x["q"] for x in lines if x["ap"] is not None) == bought, "a copy never takes a buy with it"


def test_copies_that_came_late_as_one_row_are_left_out(tmp_path: Path) -> None:
    rows = busy(2)
    late = (START + 7_200_000, START + 7_250_000)
    _, lines = import_rows(tmp_path, doubled(rows, late), rows)
    assert sum(x["q"] for x in lines) == pytest.approx(sum(r[2] for r in rows), rel=0.002)
    assert max(x["q"] for x in lines) == 5000


def test_copies_for_part_of_a_day_leave_the_rest_alone(tmp_path: Path) -> None:
    rows = busy(3)
    noon = START + 43_200_000
    held = sorted(doubled([r for r in rows if r[0] < noon]) + [r for r in rows if r[0] >= noon])
    _, lines = import_rows(tmp_path, held, rows)
    after = [(x["t"], x["q"]) for x in lines if x["q"] and x["t"] >= noon + 60_000]
    assert after == [(pytest.approx(r[0], abs=0.002), r[2]) for r in rows if r[0] >= noon + 60_000]


def test_too_much_volume_that_is_not_copies_is_refused(tmp_path: Path) -> None:
    rows = busy(4)
    more = sorted(rows + [(t + 7, p + 5, q, "taker") for t, p, q, _ in rows[::10]])
    with pytest.raises(ValueError, match="not saved"):
        import_rows(tmp_path, more, rows)
