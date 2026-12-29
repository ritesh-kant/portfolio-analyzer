"""How late a recorded Yahoo day was: prices by their own time, volume by the shift that fits the candles."""

import importlib.util
import random
from pathlib import Path
from typing import Any

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "check_yahoo_delay.py"
spec = importlib.util.spec_from_file_location("check_yahoo_delay", SCRIPT)
assert spec and spec.loader
check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check)

START = 1_798_468_200


def day(price_late_s: float, volume_late_min: int) -> tuple[list[dict[str, Any]], dict[int, float]]:
    rng = random.Random(7)
    candles = {START + i * 60: float(rng.randint(1_000, 90_000)) for i in range(120)}
    lines, total = [], 5_000.0
    for i in range(120):
        for part in range(4):
            r = START + i * 60 + part * 15 + 5
            total += candles.get(START + (i - volume_late_min) * 60, 0) / 4
            lines.append({"t": (r - price_late_s) * 1000, "p": 100 + i + part / 4, "q": 0, "v": total, "h": 1, "r": r * 1000})
    return lines, candles


def test_a_live_day() -> None:
    lines, candles = day(2, 0)
    assert check.price_delays(lines)[240] == 2
    assert check.volume_shift(check.arrived_volume(lines), candles)[0] == 0


def test_live_prices_with_late_volume_are_caught() -> None:
    lines, candles = day(2, 15)
    shift, fit = check.volume_shift(check.arrived_volume(lines), candles)
    assert shift == 15 and fit > 0.99
    assert "volume 15 min late" in check.report("NVDA", lines, candles)


def test_too_little_to_say() -> None:
    lines, candles = day(2, 0)
    assert "too few minutes" in check.report("NVDA", lines[:20], candles)
    assert "nothing recorded" in check.report("NVDA", [], candles)
