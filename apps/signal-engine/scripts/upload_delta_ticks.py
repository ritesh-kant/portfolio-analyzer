"""Save the Delta recorder's files to S3 while they grow. Runs on the recording server every five minutes
(infrastructure/delta-recorder.yml); a program of its own, so nothing that goes wrong with S3 can stop the recording.

    python scripts/upload_delta_ticks.py --out /var/lib/delta-ticks --bucket <bucket> [--keep-days 7]

  ticks/delta-live/<day>/<name>/<r>.jsonl.gz   the lines added since the last run, <r> = when the first one arrived (ms)
  ticks/delta/<day>/<name>.jsonl.gz            the whole day, once it is over; its live parts are then deleted
  ticks/delta-status.json                      the recorder's status and when it was sent: the web page shows it, and
                                               a check outside this server alerts when it stops coming

<name> is DELTA_BTCUSD and so on (capture_delta_ticks.py). S3 checks every upload against its checksum. What was sent
is remembered in <out>/.uploaded.json: a failed run is simply caught up by the next. With --keep-days a day is
deleted here that long after the whole of it is in S3; without it nothing here ever is.

Credentials: the usual AWS environment variables. They need PutObject under ticks/delta, and DeleteObject for live parts.
"""

from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import json
import os
import shutil
import sys
import tempfile
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

LIVE, DONE, STATUS_KEY = "ticks/delta-live", "ticks/delta", "ticks/delta-status.json"
STATE, STATUS = ".uploaded.json", "delta_recorder.json"
OFTEN = ("DELTA_BTCUSD", "DELTA_ETHUSD", "DELTA_XAUTUSD")
"""Sent at every run; the others, for backtests only, once an hour (each request costs money)."""
HOUR_MS = 3_600_000
PART_BYTES = 16 * 1024 * 1024
"""At most this much text at once: the server has 512 MB of memory."""
NEW_YORK = ZoneInfo("America/New_York")


def day_over(name: str, day: str, now_ms: float) -> bool:
    """Nothing is written to a day's file any more: ten minutes after its last moment (capture_delta_ticks.py)."""
    now = datetime.fromtimestamp(now_ms / 1000, NEW_YORK) - timedelta(minutes=10)
    if not name.startswith("YAHOO_"):
        now += timedelta(hours=6)
    return now.strftime("%Y-%m-%d") > day


def first_arrival(lines: bytes) -> int | None:
    for row in lines.splitlines():
        try:
            return int(json.loads(row)["r"])
        except (ValueError, KeyError, TypeError):
            continue  # a line cut off by a power cut
    return None


class Uploader:
    def __init__(self, s3: Any, bucket: str, out: Path) -> None:
        self.s3, self.bucket, self.out = s3, bucket, out
        try:
            self.state: dict[str, dict[str, Any]] = json.loads((out / STATE).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self.state = {}
        self.errors: list[str] = []

    def save(self) -> None:
        tmp = self.out / f"{STATE}.tmp"
        tmp.write_text(json.dumps(self.state), encoding="utf-8")
        tmp.replace(self.out / STATE)

    def put(self, key: str, body: bytes, kind: str = "application/gzip") -> None:
        md5 = base64.b64encode(hashlib.md5(body, usedforsecurity=False).digest()).decode()
        self.s3.put_object(Bucket=self.bucket, Key=key, Body=body, ContentType=kind, ContentMD5=md5)

    def files(self) -> list[Path]:
        return sorted(p for p in self.out.glob("????-??-??/*.jsonl") if p.is_file())

    def parts(self, path: Path, now_ms: float) -> None:
        """The complete lines added since the last run."""
        day, name = path.parent.name, path.stem
        st = self.state.setdefault(f"{day}/{name}", {"bytes": 0, "at": 0, "parts": []})
        if name not in OFTEN and now_ms - st["at"] < HOUR_MS:
            return
        with path.open("rb") as fh:
            fh.seek(st["bytes"])
            while lines := fh.read(PART_BYTES):
                lines = lines[: lines.rfind(b"\n") + 1]
                if not lines:
                    break
                first = first_arrival(lines)
                if first is not None:
                    key = f"{LIVE}/{day}/{name}/{first}.jsonl.gz"
                    self.put(key, gzip.compress(lines, 6))
                    if key not in st["parts"]:
                        st["parts"].append(key)
                st["bytes"] += len(lines)
                st["at"] = int(now_ms)
                self.save()
                fh.seek(st["bytes"])

    def whole(self, path: Path) -> None:
        """The finished day as one file. Its parts go only when that file is safely there."""
        day, name = path.parent.name, path.stem
        st = self.state.setdefault(f"{day}/{name}", {"bytes": 0, "at": 0, "parts": []})
        size = path.stat().st_size
        if st.get("whole") != size:
            with tempfile.TemporaryFile() as tmp:
                with path.open("rb") as src, gzip.GzipFile(fileobj=tmp, mode="wb", compresslevel=6) as gz:
                    shutil.copyfileobj(src, gz, 1024 * 1024)
                tmp.seek(0)
                self.put(f"{DONE}/{day}/{name}.jsonl.gz", tmp.read())
            st["whole"] = st["bytes"] = size
            self.save()
        while st["parts"]:
            self.s3.delete_object(Bucket=self.bucket, Key=st["parts"][-1])
            st["parts"].pop()
            self.save()

    def forget(self, now_ms: float, keep_days: int) -> None:
        """Delete days that are whole in S3 and older than `keep_days`."""
        before = (datetime.fromtimestamp(now_ms / 1000, NEW_YORK) - timedelta(days=keep_days)).strftime("%Y-%m-%d")
        for path in self.files():
            key = f"{path.parent.name}/{path.stem}"
            st = self.state.get(key, {})
            if path.parent.name < before and st.get("whole") == path.stat().st_size and not st["parts"]:
                path.unlink()
                del self.state[key]
                self.save()
                if not any(path.parent.iterdir()):
                    path.parent.rmdir()

    def status(self, now_ms: float) -> None:
        try:
            body = json.loads((self.out / STATUS).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            body = {}
        disk = shutil.disk_usage(self.out)
        body |= {"savedAt": int(now_ms), "diskFree": round(disk.free / disk.total, 3), "errors": self.errors[:3]}
        self.put(STATUS_KEY, json.dumps(body).encode(), "application/json")

    def run(self, now_ms: float, keep_days: int = 0) -> int:
        for path in self.files():
            try:
                if day_over(path.stem, path.parent.name, now_ms):
                    self.whole(path)
                else:
                    self.parts(path, now_ms)
            except Exception as exc:  # noqa: BLE001 — one file must not hold up the others
                self.errors.append(f"{path.parent.name}/{path.stem}: {type(exc).__name__}: {exc}"[:200])
        if keep_days:
            self.forget(now_ms, keep_days)
        self.status(now_ms)
        for error in self.errors:
            print(error, file=sys.stderr)
        return 1 if self.errors else 0


def main() -> int:
    import boto3
    from botocore.config import Config  # type: ignore[import-untyped]

    ap = argparse.ArgumentParser(description="Save the Delta recorder's files to S3")
    ap.add_argument("--out", type=Path, required=True, help="the recorder's tick folder")
    ap.add_argument("--bucket", default=os.environ.get("AR_ARCHIVE_BUCKET"))
    ap.add_argument("--region", default="ap-south-1")
    ap.add_argument("--keep-days", type=int, default=0, help="delete saved days here after this long (default: never)")
    args = ap.parse_args()
    if not args.bucket:
        ap.error("--bucket or AR_ARCHIVE_BUCKET is needed")
    config = Config(connect_timeout=10, read_timeout=30, retries={"max_attempts": 3})
    s3 = boto3.client("s3", region_name=args.region, config=config)
    return Uploader(s3, args.bucket, args.out).run(time.time() * 1000, args.keep_days)


if __name__ == "__main__":
    raise SystemExit(main())
