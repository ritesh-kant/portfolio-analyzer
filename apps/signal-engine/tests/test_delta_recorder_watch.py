"""The check that alerts when the recording server stops (inline in infrastructure/delta-recorder.yml)."""

import textwrap
from pathlib import Path
from typing import Any

TEMPLATE = (Path(__file__).resolve().parents[3] / "infrastructure" / "delta-recorder.yml").read_text(encoding="utf-8")
CODE = textwrap.dedent(TEMPLATE.split("ZipFile: |\n")[1].split("\n  SchedulerRole:")[0])
watch: dict[str, Any] = {}
exec(compile(CODE, "watch", "exec"), watch)  # noqa: S102

NOW = 1_800_000_000_000
MIN = 60_000
FINE = {
    "savedAt": NOW - 3 * MIN,
    "at": NOW - 3 * MIN - 2_000,
    "startedAt": NOW - 900 * MIN,
    "connected": True,
    "tokensConnected": True,
    "yahooConnected": True,
    "markets": {"BTCUSD": {"lastTrade": NOW - 3 * MIN - 900, "delay": 0.4}},
    "errors": [],
    "diskFree": 0.7,
}


def test_the_code_fits_in_the_template() -> None:
    assert len(CODE.encode()) <= 4096


def test_what_counts_as_a_problem() -> None:
    def found(**change: Any) -> str:
        return watch["problem"]({**FINE, **change}, NOW) or ""

    assert found() == ""
    assert "Nothing has come" in found(savedAt=NOW - 13 * MIN)
    assert "Nothing has come" in watch["problem"]({}, NOW), "never reported at all"
    assert "has stopped" in found(at=NOW - 6 * MIN)
    assert "connect to Delta" in found(connected=False)
    assert "No Bitcoin" in found(markets={"BTCUSD": {"lastTrade": NOW - 20 * MIN}})
    assert "No Bitcoin" in found(markets={"BTCUSD": {"lastTrade": None}})
    assert found(markets={"BTCUSD": {"lastTrade": None}}, startedAt=NOW - 4 * MIN) == "", "it has only just started"
    assert "late" in found(markets={"BTCUSD": {"lastTrade": NOW - 3 * MIN, "delay": 45}})
    assert "saved" in found(errors=["x"])
    assert "disk" in found(diskFree=0.05)
    assert "tokens" in found(tokensConnected=False)
    assert "Yahoo" in found(yahooConnected=False)


def test_said_once_and_again_when_it_is_over() -> None:
    state: dict[str, Any] = {}
    said = []
    for minute, found in enumerate(["a", None, "a", "a", "a", "a", "b", None, None]):
        state, text = watch["step"](state, found, NOW + minute * 5 * MIN)
        said.append(text)
    assert [bool(t) for t in said] == [False, False, False, True, False, False, True, True, False]
    assert "again" in said[7]


def test_reminds_after_a_day() -> None:
    state, _ = watch["step"]({"seen": 5, "told": NOW, "text": "a"}, "a", NOW + 25 * 60 * MIN)
    assert state["told"] == NOW + 25 * 60 * MIN
