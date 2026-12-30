"""Short-lived, owner-scoped coaching sessions for the single API process."""

import asyncio
import hashlib
import hmac
import json
import secrets
import time
from dataclasses import dataclass, field
from uuid import UUID

from fastapi import APIRouter, HTTPException

from .auth import User, fail
from .coach import LABELS, SCENES
from .db import transaction

router = APIRouter(prefix="/api/v1/coach")
digest_key = secrets.token_bytes(32)


@router.get("/focus")
def focus(uid=User):
    with transaction() as cur:
        cur.execute(
            """SELECT e.concept,e.direction FROM review_events e
            JOIN user_card_state s ON s.user_id=e.user_id AND s.concept=e.concept
            AND s.direction=e.direction AND s.revision=e.revision
            WHERE e.user_id=%s AND s.paused=0 AND e.rating<=2
            ORDER BY e.rating, e.id DESC LIMIT 1""",
            (uid,),
        )
        row = cur.fetchone()
    if not row or row["concept"] not in LABELS:
        return None
    term = row["concept"]
    scene = next((key for key, words in SCENES.items() if term in words), "hello")
    return {**row, "label": LABELS[term], "scene": scene}


@dataclass
class Run:
    digest: bytes
    events: list = field(default_factory=list)
    result: dict | None = None
    task: asyncio.Task | None = None
    expires: float = 0

    def emit(self, phase, tool=None):
        self.events.append({"id": len(self.events) + 1, "phase": phase, "tool": tool})

    def finish(self, phase, result=None):
        if self.expires:
            return
        self.result = result
        self.emit(phase)
        self.expires = time.monotonic() + 1800

    def snapshot(self, after=0):
        return {
            "events": self.events[after:],
            "phase": self.events[-1]["phase"],
            "result": self.result,
        }


runs: dict[tuple[int, UUID], Run] = {}


def expire(key, run):
    if runs.get(key) is run:
        del runs[key]


async def execute_run(key, run, body):
    from .server import sparring

    try:
        result = await sparring(body, key[0], notify=run.emit)
        run.finish("done", result)
    except asyncio.CancelledError:
        run.finish("cancelled")
    except HTTPException as exc:
        run.finish("failed", {"code": exc.detail})
    except Exception:  # noqa: BLE001 - never expose provider details from a detached task
        run.finish("failed", {"code": "AI_UPSTREAM_ERROR"})
    finally:
        asyncio.get_running_loop().call_later(1800, expire, key, run)


@router.post("/runs/{run_id}")
async def launch(run_id: UUID, body: dict, uid=User):
    if body.get("confirmed") is not True:
        fail("AI_CONFIRMATION_REQUIRED", 403)
    raw = json.dumps(body, sort_keys=True).encode()
    if len(raw) > 160000:
        fail("AI_INVALID_REQUEST")
    digest = hmac.digest(digest_key, raw, hashlib.sha256)
    key = (uid, run_id)
    if key in runs:
        if not hmac.compare_digest(digest, runs[key].digest):
            fail("RUN_CONFLICT", 409)
        return runs[key].snapshot()
    if (
        len(runs) >= 3000
        or sum(k[0] == uid and not r.expires for k, r in runs.items()) >= 2
    ):
        fail("RATE_LIMIT", 429)
    run = runs[key] = Run(digest)
    run.emit("starting")
    run.task = asyncio.create_task(execute_run(key, run, body))
    return run.snapshot()


@router.get("/runs/{run_id}")
async def status(run_id: UUID, after: int = 0, uid=User):
    run = runs.get((uid, run_id))
    if not run:
        fail("RUN_MISSING", 404)
    return run.snapshot(max(0, after))


@router.post("/runs/{run_id}/cancel")
async def cancel(run_id: UUID, uid=User):
    key = (uid, run_id)
    run = runs.get(key)
    if not run:
        fail("RUN_MISSING", 404)
    if not run.expires:
        run.finish("cancelled")
        run.task.cancel()
        asyncio.get_running_loop().call_later(1800, expire, key, run)
    return run.snapshot()
