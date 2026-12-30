"""Test the local runner without touching the user's Git index or browser."""

import json
from concurrent.futures import Future

from . import quality_loop as loop


def test_slow_browser_preserves_each_ticks_checks(tmp_path, monkeypatch):
    monkeypatch.setattr(loop, "REPORTS", tmp_path)
    pending = [{"cycle": 1, "status": "failed"}, {"cycle": 2, "status": "running"}]
    done = Future()
    done.set_result(0)
    loop.finish_browser(done, pending)
    assert not pending
    assert json.loads((tmp_path / "cycle-01.json").read_text())["status"] == "failed"
    latest = json.loads((tmp_path / "latest.json").read_text())
    assert latest["cycle"] == 2 and latest["status"] == "passed"


def test_browser_failure_marks_every_waiting_tick(tmp_path, monkeypatch):
    monkeypatch.setattr(loop, "REPORTS", tmp_path)
    done = Future()
    done.set_result(1)
    pending = [{"cycle": index, "status": "running"} for index in (2, 3)]
    loop.finish_browser(done, pending)
    for name in ("cycle-02.json", "cycle-03.json", "latest.json"):
        report = json.loads((tmp_path / name).read_text())
        assert report["status"] == "failed" and report["browser_exit"] == 1


def test_private_file_detection_keeps_course_data():
    for path in (".env.hand", "nested/.env", "data/settings", "temp/personal.bundle"):
        assert loop.PRIVATE.search(path)
    assert not loop.PRIVATE.search("frontend/web/src/views/module_hand/data/words.js")
