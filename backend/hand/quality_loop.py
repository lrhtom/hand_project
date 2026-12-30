"""Local, non-overlapping browser regression with a one-minute Git safety check."""

import json
import os
import re
import secrets
import socket
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime

import httpx

from .browser_check import REPORTS
from .db import ROOT

STOP = REPORTS / "stop"
PRIVATE = re.compile(
    r"^(data/.*|backups/.*|(.*/)?\.env(?:\..*)?|.*\.(?:pem|key|bundle|pfx|sqlite3?|dump|har))$"
)
MARKERS = (
    r"gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{60,}|sk-[A-Za-z0-9_-]{24,}",
    r"-----BEGIN ([A-Z0-9 ]+ )?PRIVATE KEY-----|AKIA[A-Z0-9]{16}",
    r"[a-zA-Z]:[\\/](Users|code|devtools|job|work)[\\/]|[[:alnum:]._-]+@(qq|gmail|163|outlook)\.com",
)


def git(*args, patterns=None):
    result = subprocess.run(
        ["git", *args],
        cwd=ROOT,
        input=patterns,
        capture_output=True,
        timeout=12,
        check=False,
    )
    if result.returncode and not (args[0] == "grep" and result.returncode == 1):
        raise RuntimeError("Git check failed")
    return result.stdout.decode("utf-8").strip("\0\n")


def audit():
    """Keep matches private. Only report filenames, never matched lines or secrets."""
    paths = git("ls-files", "-z").split("\0")
    findings = {path for path in paths if PRIVATE.search(path)}
    local = [
        line.partition("=")[2].encode()
        for line in (ROOT / ".env.hand").read_text(encoding="utf-8-sig").splitlines()
    ]
    for name in ("queue.key", "hand-backup.key"):
        path = ROOT / "data" / name
        if path.is_file():
            local.append(path.read_bytes().strip())
    literals = [
        item
        for item in local
        if len(item) >= 10 and b"\n" not in item and b"\0" not in item
    ]
    for options in [[], ["--cached"]]:
        for kind, patterns in [
            ("-E", "\n".join(MARKERS).encode()),
            ("-F", b"\n".join(literals)),
        ]:
            if patterns:
                matches = git(
                    "grep",
                    *options,
                    "-l",
                    "-z",
                    kind,
                    "-f",
                    "-",
                    "--",
                    patterns=patterns,
                )
                findings.update(filter(None, matches.split("\0")))
    authors = git("log", "-1", "--format=%ae%n%ce").splitlines()
    if any(not email.endswith("@users.noreply.github.com") for email in authors):
        findings.add("HEAD author/committer")
    return sorted(findings)


def record(report, number):
    content = json.dumps(report, ensure_ascii=False, indent=2)
    for name in (f"cycle-{number % 60:02d}.json", "latest.json"):
        temporary = REPORTS / (name + ".tmp")
        temporary.write_text(content, encoding="utf-8")
        temporary.replace(REPORTS / name)


def now():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def browser_test(account):
    with (REPORTS / "browser.log").open("wb") as log:
        result = subprocess.run(
            [sys.executable, "-m", "hand.browser_check", "--reuse"],
            input=json.dumps(account).encode(),
            env={**os.environ, "PYTHONUTF8": "1"},
            stdout=log,
            stderr=subprocess.STDOUT,
            timeout=150,
            check=False,
        )
        return result.returncode


def finish_browser(future, reports):
    try:
        code = future.result()
    except (OSError, subprocess.SubprocessError) as exc:
        code = type(exc).__name__
    for report in reports:
        report.update(browser_exit=code, finished=now())
        report["status"] = (
            "failed" if code or report["status"] == "failed" else "passed"
        )
        record(report, report["cycle"])
    reports.clear()


def run():
    os.environ["HAND_TEST_DATABASE"] = "1"
    os.environ.pop("HAND_CHECK_VIDEO", None)
    from fastapi.testclient import TestClient

    from hand_entry import app

    account = None
    number = 0
    deadline = time.monotonic()
    future = None
    pending = []
    with TestClient(app) as client, ThreadPoolExecutor(max_workers=1) as pool:
        while not STOP.exists() or future is not None:
            if future is not None and future.done():
                finish_browser(future, pending)
                future = None
                continue
            if time.monotonic() < deadline or STOP.exists():
                if future is None:
                    time.sleep(0.25)
                else:
                    wait([future], timeout=0.25)
                continue

            number += 1
            deadline += 60
            if deadline <= time.monotonic():
                deadline = time.monotonic() + 60
            report = {
                "pid": os.getpid(),
                "cycle": number,
                "started": now(),
                "status": "running",
            }
            try:
                report["git_findings"] = audit()
                if report["git_findings"]:
                    report["status"] = "failed"
                # Never submit credentials or writes to the user's running site.
                try:
                    probe = httpx.get(
                        "http://127.0.0.1:8727/api/ready", timeout=4, trust_env=False
                    )
                    report["site_ready"] = (
                        probe.is_success and probe.json().get("ok") is True
                    )
                except (httpx.HTTPError, ValueError, AttributeError):
                    report["site_ready"] = False
                if not report["site_ready"]:
                    report["status"] = "failed"
                if not client.get("/api/ready").is_success:
                    raise RuntimeError("Test schema unavailable")
                if account is None:
                    name = "qa_" + secrets.token_hex(4)
                    password = secrets.token_hex(8)
                    signup = client.post(
                        "/api/sign", json={"username": name, "password": password}
                    )
                    signup.raise_for_status()
                    account = [name, password]
                # A slow software renderer may span several ticks. Keep checking
                # Git and readiness on time and share that browser result.
                if future is None:
                    future = pool.submit(browser_test, account)
                report["browser_cycle"] = pending[0]["cycle"] if pending else number
                pending.append(report)
            except (
                OSError,
                RuntimeError,
                httpx.HTTPError,
                subprocess.SubprocessError,
            ) as exc:
                report.update(status="failed", error=type(exc).__name__, finished=now())
            record(report, number)


if __name__ == "__main__":
    REPORTS.mkdir(parents=True, exist_ok=True)
    with socket.socket() as guard:
        guard.bind(("127.0.0.1", 18730))
        run()
