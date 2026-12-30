from datetime import UTC, datetime, time
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter
from fsrs import Card, Rating, Scheduler
from pydantic import BaseModel, Field

from .auth import User, fail, sign
from .db import catalog, transaction
from .learning import lock_user
from .operations import record

router = APIRouter(prefix="/api/v1")
scheduler = Scheduler(enable_fuzzing=False)
directions = ("recognize", "produce")


def timestamp(value):
    return value.replace(tzinfo=UTC).isoformat() if value else None


def today(cur, uid):
    words = catalog(cur, "vocabulary")
    now = datetime.now(UTC)
    cur.execute(
        "SELECT new_limit,timezone FROM hand_preferences WHERE user_id=%s", (uid,)
    )
    prefs = cur.fetchone() or {"new_limit": 5, "timezone": "Asia/Shanghai"}
    local = now.astimezone(ZoneInfo(prefs["timezone"]))
    start = (
        datetime.combine(local.date(), time.min, local.tzinfo)
        .astimezone(UTC)
        .replace(tzinfo=None)
    )
    cur.execute(
        "SELECT * FROM user_card_state WHERE user_id=%s ORDER BY due,concept,direction",
        (uid,),
    )
    states = {(r["concept"], r["direction"]): r for r in cur.fetchall()}
    cur.execute(
        "SELECT concept FROM review_events WHERE user_id=%s AND revision=1 AND reviewed_at>=%s",
        (uid, start),
    )
    new = [r["concept"] for r in cur.fetchall()]
    due = [
        key
        for key, row in states.items()
        if not row["paused"] and row["due"] <= now.replace(tzinfo=None)
    ]
    fresh = []
    for word in words:
        if word["id"] in new:
            continue
        for direction in directions:
            key = (word["id"], direction)
            if key not in states:
                fresh.append(key)
                break
    fresh.sort(key=lambda item: item[1] != "produce")
    upcoming = fresh[: max(0, prefs["new_limit"] - len(new))]
    queue = due + upcoming
    item = None
    if queue:
        key = queue[0]
        item = {
            "concept": key[0],
            "direction": key[1],
            "revision": states.get(key, {}).get("revision", 0),
            "word": next(w for w in words if w["id"] == key[0]),
        }
    return {
        "due": len(due),
        "new": len(upcoming),
        "preferences": prefs,
        "states": [
            {
                "concept": k[0],
                "direction": k[1],
                "paused": bool(row["paused"]),
                "revision": row["revision"],
                "due": timestamp(row["due"]),
            }
            for k, row in states.items()
        ],
        "next": item,
        "nextDue": next(
            (timestamp(r["due"]) for r in states.values() if not r["paused"]), None
        ),
    }


@router.get("/today")
def queue(uid=User):
    with transaction() as cur:
        return today(cur, uid)


class Target(BaseModel):
    concept: str = Field(max_length=64)
    direction: Literal["recognize", "produce"]
    revision: int = Field(ge=0)


def proof(uid, target):
    return sign(f"{uid}|{target.concept}|{target.direction}|{target.revision}")


@router.post("/reviews/reveal")
def reveal(target: Target, uid=User):
    with transaction() as cur:
        current = today(cur, uid)["next"]
        if not current or any(current[k] != v for k, v in target.model_dump().items()):
            fail("STALE_CARD", 409)
        cur.execute(
            "SELECT state FROM user_card_state WHERE user_id=%s AND concept=%s AND direction=%s",
            (uid, target.concept, target.direction),
        )
        row = cur.fetchone()
        card = Card.from_json(row["state"]) if row else Card()
        now = datetime.now(UTC)
        return {
            "proof": proof(uid, target),
            "intervals": [
                int((scheduler.review_card(card, r, now)[0].due - now).total_seconds())
                for r in Rating
            ],
        }


class Review(Target):
    rating: int = Field(ge=1, le=4, strict=True)
    requestKey: str = Field(min_length=8, max_length=80)
    proof: str


@router.post("/reviews")
def review(body: Review, uid=User):
    if body.proof != proof(uid, body):
        fail("REVEAL_REQUIRED", 403)
    with transaction() as cur:
        lock_user(cur, uid)
        cur.execute(
            "SELECT * FROM review_events WHERE user_id=%s AND request_key=%s",
            (uid, body.requestKey),
        )
        previous = cur.fetchone()
        rev = body.revision + 1
        if previous:
            if (
                previous["concept"],
                previous["direction"],
                previous["revision"],
                previous["rating"],
            ) != (body.concept, body.direction, rev, body.rating):
                fail("REVIEW_CONFLICT", 409)
            return {
                "id": previous["id"],
                "revision": rev,
                "due": timestamp(previous["due"]),
            }
        key = (uid, body.concept, body.direction)
        cur.execute(
            "SELECT * FROM user_card_state WHERE user_id=%s AND concept=%s AND direction=%s FOR UPDATE",
            key,
        )
        row = cur.fetchone()
        if (row["revision"] if row else 0) != body.revision:
            fail("STALE_CARD", 409)
        current = today(cur, uid)["next"]
        if not current or (current["concept"], current["direction"]) != key[1:]:
            fail("STALE_CARD", 409)
        now = datetime.now(UTC)
        card = Card.from_json(row["state"]) if row else Card()
        updated, _ = scheduler.review_card(card, Rating(body.rating), now)
        due = updated.due.replace(tzinfo=None)
        state = updated.to_json()
        cur.execute(
            """INSERT INTO user_card_state(user_id,concept,direction,revision,due,state) VALUES(%s,%s,%s,%s,%s,%s)
  ON DUPLICATE KEY UPDATE revision=%s,due=%s,state=%s""",
            (*key, rev, due, state, rev, due, state),
        )
        cur.execute(
            "INSERT INTO review_events(user_id,concept,direction,revision,due,state,request_key,rating,reviewed_at) VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (
                *key,
                rev,
                due,
                state,
                body.requestKey,
                body.rating,
                now.replace(tzinfo=None),
            ),
        )
        event_id = cur.lastrowid
        record(cur, uid, "review", event_id)
        return {"id": event_id, "revision": rev, "due": timestamp(due)}


@router.get("/reviews")
def history(uid=User):
    with transaction() as cur:
        cur.execute(
            "SELECT id,concept,direction,revision,rating,reviewed_at,due FROM review_events WHERE user_id=%s ORDER BY id DESC",
            (uid,),
        )
        return [
            {
                "id": r["id"],
                "concept": r["concept"],
                "direction": r["direction"],
                "rating": r["rating"],
                "revision": r["revision"],
                "reviewedAt": timestamp(r["reviewed_at"]),
                "due": timestamp(r["due"]),
            }
            for r in cur.fetchall()
        ]


class Preferences(BaseModel):
    new_limit: int = Field(ge=0, le=20, strict=True)
    timezone: str = Field(min_length=1, max_length=64)


@router.put("/preferences")
def preferences(body: Preferences, uid=User):
    try:
        ZoneInfo(body.timezone)
    except (ZoneInfoNotFoundError, ValueError):
        fail("INVALID_TIMEZONE")
    with transaction() as cur:
        lock_user(cur, uid)
        cur.execute(
            """INSERT INTO hand_preferences(user_id,new_limit,timezone)
        VALUES(%s,%s,%s) ON DUPLICATE KEY UPDATE new_limit=%s,timezone=%s""",
            (uid, body.new_limit, body.timezone, body.new_limit, body.timezone),
        )
    return {"success": True}


class Pause(Target):
    paused: bool = Field(strict=True)


@router.put("/reviews/paused")
def pause(body: Pause, uid=User):
    with transaction() as cur:
        lock_user(cur, uid)
        cur.execute(
            "SELECT revision FROM user_card_state WHERE user_id=%s AND concept=%s AND direction=%s",
            (uid, body.concept, body.direction),
        )
        row = cur.fetchone()
        if not row or row["revision"] != body.revision:
            fail("STALE_CARD", 409)
        cur.execute(
            "UPDATE user_card_state SET paused=%s WHERE user_id=%s AND concept=%s AND direction=%s",
            (body.paused, uid, body.concept, body.direction),
        )
    return {"success": True}
