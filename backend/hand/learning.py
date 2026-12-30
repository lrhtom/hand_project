import hashlib
import json
import random
import secrets
from datetime import datetime, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter

from .auth import User, fail, now
from .db import catalog, transaction
from .operations import cached_highlights, record

router = APIRouter(prefix="/api/learning")
limits = {
    "daily": 5,
    "exam": 15,
    "marathon": 30,
    "practice": 10,
    "endless": 30,
    "speed": 30,
    "bot": 10,
}
randomizer = random.SystemRandom()
DUEL_DURATION = 24 * 60 * 60 * 1000


def period(mode):
    day = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    if mode == "daily":
        return str(day)
    if mode == "exam":
        return str(day - timedelta(days=day.weekday()))
    return None


@router.get("/highlights")
def highlights():
    day = now() // 86400000

    def load_public_words():
        with transaction() as cur:
            words = catalog(cur, "vocabulary")
            facts = catalog(cur, "facts")
        return {"word": words[day % len(words)], "fact": facts[day % len(facts)]}

    return cached_highlights(day, load_public_words)


@router.get("/catalog")
def lessons(uid=User):
    with transaction() as cur:
        cur.execute("SELECT lesson_key FROM learning_progress WHERE user_id=%s", (uid,))
        completed = [r["lesson_key"] for r in cur.fetchall()]
        return {
            "topics": catalog(cur, "topics"),
            "vocabulary": catalog(cur, "vocabulary"),
            "completed": completed,
        }


def lock_user(cur, uid):
    cur.execute("SELECT id FROM all_users WHERE id=%s FOR UPDATE", (uid,))
    if not cur.fetchone():
        fail("INVALID_SESSION", 401)


@router.post("/lessons/{lesson}/complete")
def complete(lesson: str, uid=User):
    with transaction() as cur:
        lock_user(cur, uid)
        if lesson not in [item["id"] for item in catalog(cur, "topics")]:
            fail("LESSON_MISSING", 404)
        cur.execute(
            "SELECT 1 FROM learning_progress WHERE user_id=%s AND lesson_key=%s",
            (uid, lesson),
        )
        if cur.fetchone():
            return {"completed": True, "points": 0, "currencyAdded": 0}
        cur.execute(
            "INSERT INTO learning_progress(user_id,lesson_key) VALUES(%s,%s)",
            (uid, lesson),
        )
        cur.execute(
            "UPDATE all_users SET learning_score=learning_score+2,currency=currency+5 WHERE id=%s",
            (uid,),
        )
        record(cur, uid, "lesson", lesson)
        return {"completed": True, "points": 2, "currencyAdded": 5}


def build_deck(cur, mode, topic=None):
    pool = [q for q in catalog(cur, "questions") if not topic or q["topic"] == topic]
    key = period(mode)
    if key:
        pool.sort(
            key=lambda q: hashlib.sha256((key + ":" + q["id"]).encode()).hexdigest()
        )
    else:
        randomizer.shuffle(pool)
    if not pool:
        fail("RUN_MISSING")
    return pool[: limits.get(mode, 10)]


def add_run(cur, uid, mode, deck, topic=None, challenge=None):
    rid = str(uuid4())
    stamp = now()
    deadline = stamp + 60000 if mode == "speed" else None
    if challenge:
        cur.execute(
            "SELECT created_at FROM learning_challenges WHERE code=%s", (challenge,)
        )
        deadline = cur.fetchone()["created_at"] + DUEL_DURATION
    lives = {"marathon": 3, "endless": 1}.get(mode)
    cur.execute(
        """INSERT INTO learning_runs(id,user_id,mode,round_key,topic,challenge_code,deck,lives,started_at,deadline)
 VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
        (
            rid,
            uid,
            mode,
            period(mode),
            topic,
            challenge,
            json.dumps(deck),
            lives,
            stamp,
            deadline,
        ),
    )
    return rid


def load(cur, rid, uid):
    cur.execute(
        "SELECT * FROM learning_runs WHERE id=%s AND user_id=%s FOR UPDATE", (rid, uid)
    )
    run = cur.fetchone()
    if not run:
        fail("RUN_MISSING", 404)
    if run["challenge_code"] and not run["deadline"]:
        cur.execute(
            "SELECT created_at FROM learning_challenges WHERE code=%s",
            (run["challenge_code"],),
        )
        challenge = cur.fetchone()
        if challenge:
            run["deadline"] = challenge["created_at"] + DUEL_DURATION
    if run["deadline"] and now() >= run["deadline"] and not run["finished_at"]:
        run["finished_at"] = now()
        cur.execute(
            "UPDATE learning_runs SET finished_at=%s WHERE id=%s",
            (run["finished_at"], rid),
        )
    return run


def view(run):
    mode = run["mode"]
    raw = json.loads(run["deck"])
    deck = raw["items"] if isinstance(raw, dict) else raw
    finished = bool(run["finished_at"])
    item = None if finished else deck[run["position"] % len(deck)]
    data = {
        k: run[k]
        for k in ("id", "mode", "position", "score", "lives", "points", "deadline")
    }
    data.update(
        finished=finished,
        challengeCode=run["challenge_code"],
        total=None if mode in ("speed", "endless") else len(deck),
    )
    if mode == "gesture_duel":
        data.update(deckType=raw["deckType"], promptItem=item)
    else:
        data["question"] = {k: item[k] for k in ("prompt", "options")} if item else None
        data["rivalScore"] = (
            4 + ord(run["id"][0]) % 4 if finished and mode == "bot" else None
        )
    return data


@router.post("/runs")
def create(body: dict, uid=User):
    mode = body.get("mode")
    topic = body.get("topic")
    if (
        not isinstance(mode, str)
        or mode not in limits
        or (
            topic is not None
            and (mode != "practice" or not isinstance(topic, str) or not topic)
        )
    ):
        fail("RUN_MISSING")
    with transaction() as cur:
        lock_user(cur, uid)
        key = period(mode)
        if key:
            cur.execute(
                "SELECT id FROM learning_runs WHERE user_id=%s AND mode=%s AND round_key=%s",
                (uid, mode, key),
            )
        elif not body.get("restart"):
            cur.execute(
                "SELECT id FROM learning_runs WHERE user_id=%s AND mode=%s AND topic <=> %s AND finished_at IS NULL AND (deadline IS NULL OR deadline>%s) ORDER BY started_at DESC LIMIT 1",
                (uid, mode, topic, now()),
            )
        previous = cur.fetchone() if key or not body.get("restart") else None
        rid = (
            previous["id"]
            if previous
            else add_run(cur, uid, mode, build_deck(cur, mode, topic), topic)
        )
        return view(load(cur, rid, uid))


@router.get("/runs/{rid}")
def get_run(rid: str, uid=User):
    with transaction() as cur:
        return view(load(cur, rid, uid))


def submit(rid, uid, position, choice, gesture):
    if (
        type(position) is not int
        or position < 0
        or type(choice) is not int
        or choice not in range(4)
    ):
        fail("RUN_POSITION", 409)
    with transaction() as cur:
        lock_user(cur, uid)
        run = load(cur, rid, uid)
        if gesture != (run["mode"] == "gesture_duel"):
            fail("RUN_POSITION", 409)
        raw = json.loads(run["deck"])
        deck = raw["items"] if gesture else raw
        question = deck[position % len(deck)]
        cur.execute(
            "SELECT choice FROM learning_answers WHERE run_id=%s AND position=%s",
            (rid, position),
        )
        previous = cur.fetchone()
        if previous:
            choice = previous["choice"]
        elif run["finished_at"]:
            return {"run": view(run)}
        elif position != run["position"]:
            fail("RUN_POSITION", 409)
        correct = bool(choice) if gesture else choice == question["correct"]
        if not previous:
            cur.execute(
                "INSERT INTO learning_answers VALUES(%s,%s,%s)", (rid, position, choice)
            )
            run["position"] += 1
            run["score"] += int(correct)
            if run["lives"] is not None and not correct:
                run["lives"] -= 1
            if run["lives"] == 0 or (
                run["mode"] not in ("speed", "endless") and run["position"] >= len(deck)
            ):
                run["finished_at"] = now()
                if run["mode"] in ("daily", "exam"):
                    run["points"] = run["score"]
                    cur.execute(
                        "UPDATE all_users SET learning_score=learning_score+%s,currency=currency+%s WHERE id=%s",
                        (run["score"], run["score"] * 3, uid),
                    )
            cur.execute(
                "UPDATE learning_runs SET position=%s,score=%s,lives=%s,points=%s,finished_at=%s WHERE id=%s",
                (
                    run["position"],
                    run["score"],
                    run["lives"],
                    run["points"],
                    run["finished_at"],
                    rid,
                ),
            )
        if gesture:
            return {"run": view(run), "matched": correct}
        return {
            "run": view(run),
            "feedback": {
                "correct": correct,
                "submitted": choice,
                "answer": question["options"][question["correct"]],
                "explanation": question["explanation"],
            },
        }


@router.post("/runs/{rid}/answers")
def answer(rid: str, body: dict, uid=User):
    return submit(rid, uid, body.get("position"), body.get("choice"), False)


@router.post("/runs/{rid}/gesture")
def gesture_answer(rid: str, body: dict, uid=User):
    if type(body.get("matched")) is not bool:
        fail("RUN_POSITION")
    return submit(rid, uid, body.get("position"), int(body["matched"]), True)


def gesture_deck(cur, kind):
    if kind == "numbers":
        items = catalog(cur, "digits")
    elif kind == "alphabet":
        items = [
            {
                "id": "letter-" + letter,
                "mode": "alphabet",
                "expected": letter,
                "number": None,
                "label": {"zh-CN": "字母 " + letter, "en": "Letter " + letter},
                "instructions": None,
            }
            for letter in "ABCDEFGHIKLMNOPQRSTUVWXY"
        ]
    else:
        kind = "course"
        items = catalog(cur, "vocabulary")
        for item in items:
            item["expected"] = str(item.get("number", item["id"]))
            item["mode"] = "numbers" if item.get("number") else "words"
    return {"kind": "gesture", "deckType": kind, "items": randomizer.sample(items, 10)}


def challenge_view(cur, code, uid):
    cur.execute(
        "SELECT * FROM learning_challenges WHERE code=%s AND (host_id=%s OR guest_id=%s)",
        (code, uid, uid),
    )
    row = cur.fetchone()
    if not row:
        fail("CHALLENGE_MISSING", 404)
    deadline = row["created_at"] + DUEL_DURATION
    expired = now() >= deadline
    if expired:
        cur.execute(
            """UPDATE learning_runs SET finished_at=%s WHERE challenge_code=%s
                    AND finished_at IS NULL""",
            (deadline, code),
        )
    deck = json.loads(row["deck"])
    cur.execute(
        """SELECT u.account_id,u.username,IF(r.finished_at IS NOT NULL OR u.id=%s,r.score,NULL) score,
 r.finished_at,IF(u.id=%s,r.id,NULL) run_id FROM all_users u JOIN learning_runs r ON r.user_id=u.id
 WHERE r.challenge_code=%s ORDER BY (u.id=%s) DESC""",
        (uid, uid, code, row["host_id"]),
    )
    return {
        "code": code,
        "deadline": deadline,
        "expired": expired,
        "kind": "gesture" if isinstance(deck, dict) else "quiz",
        "deckType": deck.get("deckType") if isinstance(deck, dict) else None,
        "players": cur.fetchall(),
    }


@router.get("/challenges")
def challenges(uid=User):
    with transaction() as cur:
        cur.execute(
            "SELECT code FROM learning_challenges WHERE host_id=%s OR guest_id=%s ORDER BY created_at DESC LIMIT 20",
            (uid, uid),
        )
        return {
            "challenges": [
                challenge_view(cur, row["code"], uid) for row in cur.fetchall()
            ]
        }


@router.get("/challenges/{code}")
def challenge(code: str, uid=User):
    with transaction() as cur:
        return challenge_view(cur, code.upper(), uid)


@router.post("/challenges", status_code=201)
def new_challenge(body: dict, uid=User):
    with transaction() as cur:
        code = secrets.token_hex(5).upper()
        gesture = body.get("kind") == "gesture"
        deck = (
            gesture_deck(cur, body.get("deckType"))
            if gesture
            else build_deck(cur, "duel")
        )
        cur.execute(
            "INSERT INTO learning_challenges(code,host_id,deck,created_at) VALUES(%s,%s,%s,%s)",
            (code, uid, json.dumps(deck), now()),
        )
        add_run(cur, uid, "gesture_duel" if gesture else "duel", deck, challenge=code)
        return challenge_view(cur, code, uid)


@router.post("/challenges/join")
def join(body: dict, uid=User):
    code = str(body.get("code", "")).upper()
    with transaction() as cur:
        cur.execute(
            "SELECT * FROM learning_challenges WHERE code=%s FOR UPDATE", (code,)
        )
        row = cur.fetchone()
        if not row:
            fail("CHALLENGE_MISSING", 404)
        if uid not in (row["host_id"], row["guest_id"]):
            if now() >= row["created_at"] + DUEL_DURATION:
                fail("CHALLENGE_EXPIRED", 409)
            if row["guest_id"]:
                fail("CHALLENGE_FULL", 409)
            cur.execute(
                "UPDATE learning_challenges SET guest_id=%s WHERE code=%s", (uid, code)
            )
            deck = json.loads(row["deck"])
            add_run(
                cur,
                uid,
                "gesture_duel" if isinstance(deck, dict) else "duel",
                deck,
                challenge=code,
            )
        return challenge_view(cur, code, uid)


@router.get("/ranking")
def ranking(mode: str = "marathon", uid=User):
    if mode not in ("daily", "exam", "endless", "speed", "marathon"):
        fail("RUN_MISSING")
    with transaction() as cur:
        cur.execute(
            """SELECT r.user_id,u.username,u.account_id,r.score,r.finished_at,0 historical
  FROM (SELECT *,ROW_NUMBER() OVER(PARTITION BY user_id ORDER BY score DESC,finished_at,id) AS rn
  FROM learning_runs WHERE mode=%s AND round_key <=> %s AND finished_at IS NOT NULL) r
  JOIN all_users u ON u.id=r.user_id WHERE rn=1 ORDER BY score DESC,finished_at,user_id LIMIT 100""",
            (mode, period(mode)),
        )
        rows = list(cur.fetchall())
        if mode == "marathon" and len(rows) < 100:
            cur.execute(
                """SELECT u.id user_id,u.username,u.account_id,m.correct_answers score,
   UNIX_TIMESTAMP(m.created_at)*1000 finished_at,1 historical FROM marathon_ranking m JOIN all_users u ON u.id=m.user_id
   WHERE NOT EXISTS(SELECT 1 FROM learning_runs r WHERE r.user_id=m.user_id AND mode='marathon' AND finished_at IS NOT NULL)
   ORDER BY score DESC,finished_at LIMIT %s""",
                (100 - len(rows),),
            )
            rows.extend(cur.fetchall())
        return {"results": rows}
