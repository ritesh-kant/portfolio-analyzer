"""The Delta recorder's lines: sides, ordering, quiet markets, reconnects, trading days."""

import asyncio
import importlib.util
import json
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "capture_delta_ticks.py"
spec = importlib.util.spec_from_file_location("capture_delta_ticks", SCRIPT)
assert spec and spec.loader
delta = importlib.util.module_from_spec(spec)
spec.loader.exec_module(delta)

T0 = 1_798_349_076_635_854  # microseconds


def trade(t: int = T0, p: str = "49218.0", s: float = 3, r: str = "t", sy: str = "BTCUSD") -> dict[str, Any]:
    return {"type": "trades", "sy": sy, "p": p, "s": s, "r": r, "t": t}


def ny(*parts: int) -> float:
    return datetime(*parts, tzinfo=ZoneInfo("America/New_York")).timestamp() * 1000  # type: ignore[arg-type, misc]


def test_side_is_the_one_that_crossed() -> None:
    tape = delta.Tape()
    buy = tape.trade(trade(), 1)
    sell = tape.trade(trade(t=T0 + 5_000, r="m"), 2)
    assert (buy["ap"], buy["bp"]) == (49218.0, None)
    assert (sell["ap"], sell["bp"]) == (None, 49218.0)
    assert (buy["v"], sell["v"]) == (3, 6)


def test_times_only_rise() -> None:
    tape = delta.Tape()
    times = [tape.trade(trade(t=T0 + d), 1)["t"] for d in (0, 0, -400_000, 900)]
    assert times == sorted(set(times))


def test_bad_messages_are_ignored() -> None:
    tape = delta.Tape()
    for bad in ({}, trade(p="x"), trade(s=0), trade(r="?")):
        assert tape.trade(bad, 1) is None
        tape.hold(bad, 1)
    assert tape.due(float("inf")) == []
    assert tape.volume == 0


def lines_of(folder: Path, name: str = "DELTA_BTCUSD") -> list[dict[str, Any]]:
    return [json.loads(row) for p in sorted(folder.rglob(f"{name}.jsonl")) for row in p.read_text().splitlines()]


def test_a_burst_that_comes_newest_first_is_written_in_its_true_order(tmp_path: Path) -> None:
    rec = delta.Recorder(["BTCUSD"], tmp_path)
    now = T0 / 1000 + 500
    for i, (ago, price, role) in enumerate([(0, "103.0", "t"), (200_000, "102.0", "m"), (400_000, "101.0", "t")]):
        rec.on_message(trade(t=T0 - ago, p=price, s=i + 1, r=role), now + i)
    rec.tick(now + 900)
    assert lines_of(tmp_path) == [], "an older one could still come"
    rec.tick(now + 1_100)
    rec.close()
    lines = lines_of(tmp_path)
    assert [k["t"] for k in lines] == [round((T0 - ago) / 1000, 3) for ago in (400_000, 200_000, 0)], "their own times"
    assert [(k["p"], k["q"], k["v"]) for k in lines] == [(101, 3, 3), (102, 2, 5), (103, 1, 6)]
    assert [k["ap"] is not None for k in lines] == [True, False, True]
    assert [k["r"] for k in lines] == [int(now + i) for i in (2, 1, 0)], "when each one came"


def test_trades_of_one_moment_keep_the_order_they_came_in() -> None:
    tape = delta.Tape()
    for size in (1, 2, 3):
        tape.hold(trade(s=size), 5)
    lines = tape.due(5 + delta.HOLD_MS)
    assert [k["q"] for k in lines] == [1, 2, 3]
    assert len({k["t"] for k in lines}) == 3


def test_a_burst_over_the_end_of_a_day_goes_to_the_right_days(tmp_path: Path) -> None:
    rec = delta.Recorder(["BTCUSD"], tmp_path)
    turn = int(ny(2026, 12, 27, 18, 0) * 1000)
    rec.on_message(trade(t=turn + 100_000, s=1), turn / 1000 + 400)
    rec.on_message(trade(t=turn - 100_000, s=2), turn / 1000 + 401)
    rec.close()
    assert [(day, [k["q"] for k in lines_of(tmp_path / day)]) for day in ("2026-12-27", "2026-12-28")] == [("2026-12-27", [2]), ("2026-12-28", [1])]


def test_a_reconnect_first_writes_what_was_held(tmp_path: Path) -> None:
    rec = delta.Recorder(["BTCUSD"], tmp_path)
    rec.on_message(trade(s=5), T0 / 1000 + 300)
    rec.reconnected(["BTCUSD"])
    rec.on_message(trade(t=T0 + 1_000_000, s=2), T0 / 1000 + 1_300)
    rec.close()
    assert [(k["q"], k["v"]) for k in lines_of(tmp_path)] == [(5, 5), (2, 2)], "the counter falls only at the new connection"


def test_quiet_market_gets_a_line_only_while_the_feed_is_alive() -> None:
    tape = delta.Tape()
    t = tape.trade(trade(), 1)["t"]
    tape.alive(t + 39_000)
    assert tape.quiet(t + 40_000) is None, "too soon"
    late = t + 80_000
    assert tape.quiet(late) is None, "no recent heartbeat: the feed may be dead"
    tape.alive(late - 1_000)
    line = tape.quiet(late)
    assert line["q"] == 0 and line["v"] == 3
    assert t < line["t"] <= late - delta.QUIET_MARGIN_MS
    assert tape.quiet(late + 1_000) is None


def test_reconnect_restarts_the_volume() -> None:
    tape = delta.Tape()
    tape.trade(trade(s=500), 1)
    tape.reconnected()
    tape.alive(9e12)
    assert tape.quiet(9e12) is None, "nothing seen on this connection yet"
    assert tape.trade(trade(t=T0 + 1_000_000, s=2), 2)["v"] == 2


def test_trading_day_turns_at_18_new_york() -> None:
    assert delta.trading_day(ny(2026, 12, 27, 17, 59)) == "2026-12-27"
    assert delta.trading_day(ny(2026, 12, 27, 18, 0)) == "2026-12-28"
    assert delta.trading_day(ny(2026, 7, 1, 18, 0)) == "2026-07-02"
    assert delta.trading_day(ny(2026, 11, 1, 18, 0)) == "2026-11-02", "the day the clocks change"


def test_files_by_day_and_count_survives_a_restart(tmp_path: Path) -> None:
    rec = delta.Recorder(["BTCUSD"], tmp_path)
    before, after = ny(2026, 12, 27, 17, 59), ny(2026, 12, 27, 18, 1)
    rec.on_message(trade(t=int(before * 1000)), before)
    rec.on_message(trade(t=int(after * 1000)), after)
    rec.on_message(trade(t=int(after * 1000), sy="DOGEUSD"), after)
    rec.close()
    one, two = (tmp_path / d / "DELTA_BTCUSD.jsonl" for d in ("2026-12-27", "2026-12-28"))
    assert [len(f.read_text().splitlines()) for f in (one, two)] == [1, 1]
    two.write_text(two.read_text() + '{"t":17')  # cut off in the middle of a line
    again = delta.Recorder(["BTCUSD"], tmp_path)
    again.on_message(trade(t=int(after * 1000) + 9), after + 1)
    again.close()
    assert json.loads(two.read_text().splitlines()[-1])["p"] == 49218.0
    assert again.last_trade["DELTA_BTCUSD"] == int(after + 1)


def test_todays_count_shows_right_after_a_restart(tmp_path: Path) -> None:
    now = datetime.now().timestamp() * 1000
    folder = tmp_path / delta.trading_day(now)
    folder.mkdir()
    (folder / "DELTA_ETHUSD.jsonl").write_text('{"t":1,"q":2,"v":2}\n{"t":2,"q":0,"v":2}\n{"t":3,"q":1,"v":3}\n')
    rec = delta.Recorder(["BTCUSD", "ETHUSD"], tmp_path)
    rec.save_status()
    markets = json.loads((tmp_path / delta.STATUS).read_text())["markets"]
    assert (markets["ETHUSD"]["trades"], markets["BTCUSD"]["trades"]) == (2, 0)


def yahoo(t: float, p: float = 141.6, v: int = 1000, **more: Any) -> dict[str, Any]:
    return {"id": "NVDA", "time": str(int(t)), "price": p, "day_volume": str(v), "market_hours": 1, **more}


def test_token_quotes_are_written_when_they_change_and_once_a_second() -> None:
    quotes = delta.Quotes()
    m = {"type": "ob_l1", "sy": "NVDABUSD", "bp": "141.80", "bs": "6833", "ap": "141.85", "as": "3661", "ts": T0}
    assert quotes.line(m, 5_000) == {"t": T0 / 1000, "bp": 141.8, "bq": 6833, "ap": 141.85, "aq": 3661, "r": 5000}
    assert quotes.line(m, 9_000) is None, "unchanged"
    moved = {**m, "bp": "141.75"}
    assert quotes.line({**m, "ap": "141.90"}, 9_100)["ap"] == 141.9
    assert quotes.line(moved, 9_500) is None, "too soon"
    assert quotes.line(moved, 10_200)["bp"] == 141.75, "the change is not lost"
    assert quotes.line({**moved, "bs": "1"}, 15_000) is None, "only a size"
    assert quotes.line({**moved, "bs": "1"}, 20_200)["bq"] == 1
    assert quotes.line({**m, "bp": None}, 40_000) is None


def test_stock_updates_and_how_late_they_come() -> None:
    tape = delta.StockTape()
    t = ny(2026, 12, 28, 10, 0)
    first = tape.update(yahoo(t, last_size="100"), t + 1_500)
    assert (first["t"], first["q"], first["v"], first["h"], first["bp"]) == (int(t), 100, 1000, 1, None)
    assert tape.update(yahoo(t), t + 2_000) is None, "the same update again"
    # volume only, with the old sale's time: written, but it says nothing about the delay
    assert tape.update(yahoo(t, v=1200), t + 40_000)["v"] == 1200
    assert tape.delay() == 1.5
    tape.update(yahoo(t + 60_000, market_hours=2), t + 960_000)
    assert tape.delay() == 1.5, "only regular hours count"
    late = delta.StockTape()
    late.update(yahoo(t), t + 900_000)
    assert late.delay() == 900, "a feed 15 minutes late is recorded, and says so"


def test_the_last_sale_of_another_day_is_not_recorded(tmp_path: Path) -> None:
    rec = delta.Recorder(["NVDABUSD"], tmp_path)
    friday, monday = ny(2026, 12, 25, 16, 0), ny(2026, 12, 28, 9, 30)
    rec.on_yahoo(yahoo(friday), monday)
    rec.on_yahoo({"id": "BTC-USD", "time": str(int(monday)), "price": 1}, monday)
    assert list(tmp_path.iterdir()) == []
    rec.on_yahoo(yahoo(monday), monday + 1_000)
    rec.on_yahoo(yahoo(monday, v=1500), monday + 3_000)  # no last_size: still an update after a restart
    rec.close()
    path = tmp_path / "2026-12-28" / "YAHOO_NVDA.jsonl"
    assert len(path.read_text().splitlines()) == 2
    assert delta.count_trades("YAHOO_NVDA", path.read_text()) == 2


def test_status_tells_the_stocks_apart(tmp_path: Path) -> None:
    rec = delta.Recorder(["BTCUSD", "NVDABUSD"], tmp_path)
    rec.up.add("delta")
    now = datetime.now().timestamp() * 1000
    rec.on_message(trade(t=int(now * 1000), sy="NVDABUSD"), now)
    rec.on_yahoo(yahoo(now), now + 2_000)
    rec.tick(now + 2_000)
    rec.save_status()
    body = json.loads((tmp_path / delta.STATUS).read_text())
    assert (body["connected"], body["tokensConnected"], body["yahooConnected"]) == (True, False, False)
    assert body["markets"]["NVDABUSD"]["trades"] == 1
    assert (body["stocks"]["NVDA"]["trades"], body["stocks"]["NVDA"]["delay"]) == (1, 2.0)


def test_one_refused_feed_leaves_the_others_alone(tmp_path: Path) -> None:
    rec = delta.Recorder(["BTCUSD", "NVDABUSD"], tmp_path)

    async def refused() -> None:
        rec.up.add("tokens")
        raise RuntimeError("subscription refused")

    async def fine() -> None:
        rec.up.add("delta")
        await asyncio.sleep(10)

    async def main() -> set[str]:
        tasks = [asyncio.create_task(delta.forever(rec, f, once)) for f, once in (("delta", fine), ("tokens", refused))]
        await asyncio.sleep(0.05)
        up = set(rec.up)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        return up

    assert asyncio.run(main()) == {"delta"}
    assert not rec.up


def test_a_heartbeat_keeps_every_quiet_market_of_its_feed_alive(tmp_path: Path) -> None:
    rec = delta.Recorder(["BTCUSD", "XAUTUSD", "NVDABUSD"], tmp_path)
    rec.up.add("delta")
    t = T0 / 1000
    for sy in ("BTCUSD", "XAUTUSD", "NVDABUSD"):
        rec.on_message(trade(sy=sy), t + 1_200)
    rec.on_heartbeat(["BTCUSD", "XAUTUSD"], t + 79_000)
    rec.tick(t + 80_000)
    rec.close()
    files = {p.stem: [json.loads(row)["q"] for row in p.read_text().splitlines()] for p in tmp_path.rglob("DELTA_*.jsonl")}
    assert files == {"DELTA_BTCUSD": [3, 0], "DELTA_XAUTUSD": [3, 0], "DELTA_NVDABUSD": [3]}
    assert rec.tapes["BTCUSD"].delay() == 1.2
