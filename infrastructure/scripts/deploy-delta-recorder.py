#!/usr/bin/env python3
"""Deploy or update the Delta recorder's server (infrastructure/delta-recorder.yml). Run it from the repository, with the
AWS command line signed in to the account:

    pnpm ticks:delta:deploy            the stack, then the programs on the server
    pnpm ticks:delta:deploy --status   only look: is it running, and what are its last messages

It signs in with a short-lived key from AWS (nothing is stored here), opens the server's SSH port for this computer only
while it works, and closes it again. The first run creates the server's own AWS key, which may only write Delta's files;
it goes straight to the server and is never shown. An update interrupts the recording for two or three seconds.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "apps/signal-engine/scripts"
PB2 = ROOT / "apps/signal-engine/.venv/lib"
REGION, STAGE = "ap-south-1", "prod"
STACK = NAME = f"delta-recorder-{STAGE}"
PUBLIC = {"fromPort": 22, "toPort": 22, "protocol": "tcp"}


def aws(*args: str, quiet: bool = False) -> Any:
    done = subprocess.run(["aws", *args, "--region", REGION, "--output", "json"], capture_output=True, text=True, env={**os.environ, "AWS_PAGER": ""})
    if done.returncode:
        raise SystemExit(f"aws {args[0]} {args[1]}: {done.stderr.strip()}")
    return json.loads(done.stdout) if done.stdout.strip() and not quiet else None


def output(stack: str, key: str) -> str:
    outputs = aws("cloudformation", "describe-stacks", "--stack-name", stack)["Stacks"][0]["Outputs"]
    return str(next(o["OutputValue"] for o in outputs if o["OutputKey"] == key))


def allow(*cidrs: str) -> None:
    port = {**PUBLIC, "cidrListAliases": ["lightsail-connect"], **({"cidrs": list(cidrs)} if cidrs else {})}
    aws("lightsail", "put-instance-public-ports", "--instance-name", NAME, "--port-infos", json.dumps([port]), quiet=True)


class Server:
    def __init__(self, folder: Path) -> None:
        access = aws("lightsail", "get-instance-access-details", "--instance-name", NAME, "--protocol", "ssh")["accessDetails"]
        for name, text in (("key", access["privateKey"]), ("key-cert.pub", access["certKey"])):
            path = folder / name
            path.touch(mode=0o600)
            path.write_text(text.rstrip() + "\n")
        hosts = [f"{access['ipAddress']} {k['algorithm']} {k['publicKey']}" for k in access.get("hostKeys", [])]
        (folder / "hosts").write_text("\n".join(hosts) + "\n")
        self.to = f"{access['username']}@{access['ipAddress']}"
        self.options = ["-i", str(folder / "key"), "-o", f"UserKnownHostsFile={folder / 'hosts'}", "-o", "StrictHostKeyChecking=yes",
                        "-o", "ConnectTimeout=10", "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes", "-o", "LogLevel=ERROR"]

    def run(self, command: str, stdin: bytes | None = None, check: bool = True) -> int:
        done = subprocess.run(["ssh", *self.options, self.to, command], input=stdin)
        if check and done.returncode:
            raise SystemExit(f"on the server: `{command[:60]}` failed")
        return done.returncode

    def copy(self, files: list[Path], to: str) -> None:
        subprocess.run(["scp", "-q", *self.options, *map(str, files), f"{self.to}:{to}"], check=True)


def connect(folder: Path) -> Server:
    """A new server has no host keys to compare with for its first minute."""
    for _ in range(30):
        state = aws("lightsail", "get-instance-state", "--instance-name", NAME)["state"]["name"]
        if state == "running":
            server = Server(folder)
            if (folder / "hosts").read_text().strip() and server.run("true", check=False) == 0:
                return server
        time.sleep(8)
    raise SystemExit("the server does not answer")


def give_key(server: Server, bucket: str) -> None:
    """The uploader's own AWS key: created once, straight to the server."""
    if server.run("sudo test -s /etc/delta-recorder.env", check=False) == 0:
        return
    user = output(STACK, "UploaderName")
    for old in aws("iam", "list-access-keys", "--user-name", user)["AccessKeyMetadata"]:  # of a server that is gone
        aws("iam", "delete-access-key", "--user-name", user, "--access-key-id", old["AccessKeyId"], quiet=True)
    key = aws("iam", "create-access-key", "--user-name", user)["AccessKey"]
    env = f"AR_ARCHIVE_BUCKET={bucket}\nAWS_ACCESS_KEY_ID={key['AccessKeyId']}\nAWS_SECRET_ACCESS_KEY={key['SecretAccessKey']}\n"
    server.run("sudo sh -c 'umask 077; cat > /etc/delta-recorder.env'", env.encode())
    print("gave the server its own AWS key")


STATUS = (
    "systemctl is-active delta-recorder.service delta-upload.timer; uptime; free -m | sed -n 1,3p; df -h / | tail -1; "
    "sudo journalctl -u delta-recorder -u delta-upload -n 25 --no-pager -o cat"
)


def main() -> int:
    ap = argparse.ArgumentParser(description="Deploy or update the Delta recorder's server")
    ap.add_argument("--status", action="store_true", help="only look")
    ap.add_argument("--run", help="run one command on the server instead, e.g. to look at a file")
    args = ap.parse_args()
    bucket = output(f"ar-trader-{STAGE}", "ArchiveBucketName")
    look = args.status or args.run
    if not look:
        subprocess.run(
            ["aws", "cloudformation", "deploy", "--region", REGION, "--stack-name", STACK, "--template-file", str(ROOT / "infrastructure/delta-recorder.yml"),
             "--capabilities", "CAPABILITY_NAMED_IAM", "--no-fail-on-empty-changeset", "--parameter-overrides", f"Stage={STAGE}", f"ArchiveBucket={bucket}"],
            check=True,
        )
    me = urllib.request.urlopen("https://checkip.amazonaws.com", timeout=10).read().decode().strip()
    with tempfile.TemporaryDirectory() as tmp:
        allow(f"{me}/32")
        try:
            server = connect(Path(tmp))
            if look:
                return server.run(args.run or STATUS, check=False)
            pb2 = next(PB2.glob("python*/site-packages/yfinance/pricing_pb2.py"))
            files = [*(p for p in (ROOT / "infrastructure/delta-recorder").iterdir() if p.name != "README.md"), SCRIPTS / "capture_delta_ticks.py", SCRIPTS / "upload_delta_ticks.py", pb2]
            server.run("rm -rf setup && mkdir setup")
            server.copy(files, "setup/")
            server.run("sudo bash setup/setup.sh && rm -rf setup")
            give_key(server, bucket)
            server.run("sudo systemctl start delta-upload.timer && sleep 8 && sudo systemctl start delta-upload.service")
            server.run(STATUS, check=False)
        finally:
            allow()
    print("deployed; the SSH port is closed again")
    return 0


if __name__ == "__main__":
    sys.exit(main())
