"""Saving the Delta recorder's files to S3: nothing lost, nothing twice, nothing deleted before it is safe."""

import gzip
import importlib.util
import json
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "upload_delta_ticks.py"
spec = importlib.util.spec_from_file_location("upload_delta_ticks", SCRIPT)
assert spec and spec.loader
up = importlib.util.module_from_spec(spec)
spec.loader.exec_module(up)

DAY = "2026-12-28"
MIN = 60_000


def ny(*parts: int) -> float:
    return datetime(*parts, tzinfo=ZoneInfo("America/New_York")).timestamp() * 1000  # type: ignore[arg-type, misc]


NOW = ny(2026, 12, 28, 10, 0)


class FakeS3:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.puts: list[str] = []
        self.fail = ""

    def put_object(self, *, Key: str, Body: bytes, **_: Any) -> None:  # noqa: N803
        if self.fail and self.fail in Key:
            raise OSError("no network")
        self.puts.append(Key)
        self.objects[Key] = Body

    def delete_object(self, *, Key: str, **_: Any) -> None:  # noqa: N803
        del self.objects[Key]

    def text(self, prefix: str) -> str:
        return "".join(gzip.decompress(self.objects[k]).decode() for k in sorted(self.objects) if k.startswith(prefix))


def add(out: Path, name: str, *arrivals: int, tail: str = "") -> Path:
    path = out / DAY / f"{name}.jsonl"
    path.parent.mkdir(exist_ok=True)
    with path.open("a") as fh:
        fh.write("".join(json.dumps({"q": 1, "r": r}) + "\n" for r in arrivals) + tail)
    return path


def run(s3: FakeS3, out: Path, now: float = NOW, keep: int = 0) -> int:
    return int(up.Uploader(s3, "b", out).run(now, keep))


def test_parts_carry_on_where_the_last_run_stopped(tmp_path: Path) -> None:
    s3 = FakeS3()
    path = add(tmp_path, "DELTA_BTCUSD", 1001, 1002, tail='{"q":1,')
    assert run(s3, tmp_path) == 0
    add(tmp_path, "DELTA_BTCUSD", tail='"r":1003}\n')
    add(tmp_path, "DELTA_BTCUSD", 1004)
    run(s3, tmp_path, NOW + 5 * MIN)
    run(s3, tmp_path, NOW + 10 * MIN)
    assert sorted(k for k in s3.objects if "live" in k) == [f"ticks/delta-live/{DAY}/DELTA_BTCUSD/{r}.jsonl.gz" for r in (1001, 1003)]
    assert s3.text("ticks/delta-live/") == path.read_text()


def test_a_big_backlog_goes_in_pieces(tmp_path: Path, monkeypatch: Any) -> None:
    monkeypatch.setattr(up, "PART_BYTES", 50)
    s3 = FakeS3()
    path = add(tmp_path, "DELTA_BTCUSD", *range(1000, 1020))
    run(s3, tmp_path)
    assert len(s3.puts) > 5
    assert s3.text("ticks/delta-live/") == path.read_text()


def test_the_others_are_sent_once_an_hour(tmp_path: Path) -> None:
    s3 = FakeS3()
    for minute in range(0, 70, 5):
        add(tmp_path, "YAHOO_NVDA", 1000 + minute)
        run(s3, tmp_path, NOW + minute * MIN)
    assert sum("YAHOO" in k for k in s3.puts) == 2


def test_a_failed_upload_is_caught_up(tmp_path: Path) -> None:
    s3 = FakeS3()
    s3.fail = "BTCUSD"
    btc = add(tmp_path, "DELTA_BTCUSD", 1001)
    add(tmp_path, "DELTA_ETHUSD", 1001)
    assert run(s3, tmp_path) == 1
    assert "no network" in json.loads(s3.objects["ticks/delta-status.json"])["errors"][0]
    assert any("ETHUSD" in k for k in s3.objects), "the others still go"
    s3.fail = ""
    add(tmp_path, "DELTA_BTCUSD", 1002)
    assert run(s3, tmp_path, NOW + 5 * MIN) == 0
    assert s3.text(f"ticks/delta-live/{DAY}/DELTA_BTCUSD/") == btc.read_text()


def test_a_finished_day_becomes_one_file(tmp_path: Path) -> None:
    s3 = FakeS3()
    path = add(tmp_path, "DELTA_BTCUSD", 1001)
    run(s3, tmp_path)
    add(tmp_path, "DELTA_BTCUSD", 1002)
    over = ny(2026, 12, 28, 18, 11)
    s3.fail = "ticks/delta/"
    run(s3, tmp_path, over)
    assert any("live" in k for k in s3.objects), "the parts stay until the whole day is there"
    s3.fail = ""
    run(s3, tmp_path, over + 5 * MIN)
    run(s3, tmp_path, over + 10 * MIN)
    assert sorted(s3.objects) == ["ticks/delta-status.json", f"ticks/delta/{DAY}/DELTA_BTCUSD.jsonl.gz"]
    assert s3.text("ticks/delta/") == path.read_text()
    assert s3.puts.count(f"ticks/delta/{DAY}/DELTA_BTCUSD.jsonl.gz") == 1


def test_when_a_day_is_over() -> None:
    assert not up.day_over("DELTA_BTCUSD", DAY, ny(2026, 12, 28, 18, 9))
    assert up.day_over("DELTA_BTCUSD", DAY, ny(2026, 12, 28, 18, 11))
    assert not up.day_over("YAHOO_NVDA", DAY, ny(2026, 12, 28, 18, 11)), "stocks: midnight"
    assert up.day_over("YAHOO_NVDA", DAY, ny(2026, 12, 29, 0, 11))


def test_only_saved_days_are_deleted(tmp_path: Path) -> None:
    s3 = FakeS3()
    btc, eth = add(tmp_path, "DELTA_BTCUSD", 1001), add(tmp_path, "DELTA_ETHUSD", 1001)
    s3.fail = "ETHUSD"
    run(s3, tmp_path, ny(2027, 1, 4, 12, 0), keep=7)
    assert btc.exists(), "seven days are not over"
    run(s3, tmp_path, ny(2027, 1, 5, 12, 0), keep=7)
    assert not btc.exists() and eth.exists(), "Ether never reached S3"
    s3.fail = ""
    run(s3, tmp_path, ny(2027, 1, 6, 12, 0), keep=7)
    assert not (tmp_path / DAY).exists()
    assert f"ticks/delta/{DAY}/DELTA_ETHUSD.jsonl.gz" in s3.objects


def test_the_status_goes_even_before_the_first_trade(tmp_path: Path) -> None:
    s3 = FakeS3()
    run(s3, tmp_path)
    assert json.loads(s3.objects["ticks/delta-status.json"])["savedAt"] == int(NOW)
    (tmp_path / "delta_recorder.json").write_text('{"connected":true,"at":5}')
    run(s3, tmp_path)
    body = json.loads(s3.objects["ticks/delta-status.json"])
    assert (body["connected"], body["at"], body["errors"]) == (True, 5, [])
