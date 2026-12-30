"""Regression tests use test credentials only and perform no external model calls."""

import asyncio
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import httpx
import pytest

from . import learning, operations
from .db import transaction
from .test_migration import account


@pytest.fixture(autouse=True)
def isolated(monkeypatch):
    monkeypatch.setenv("HAND_TEST_DATABASE", "1")
    with transaction() as cur:
        cur.execute("SELECT DATABASE() AS name")
        assert cur.fetchone()["name"] == "hand_studio_test"


def test_coaching_lifecycle(monkeypatch):
    client, _ = account()
    other, _ = account()
    prompts = []

    async def post(self, url, headers, json):
        prompts.append(json)
        if len(prompts) == 1:
            msg = {
                "tool_calls": [
                    {
                        "type": "function",
                        "id": "toolA",
                        "function": {
                            "name": "lookup_asl_label",
                            "arguments": '{"concept":"hello"}',
                        },
                    }
                ]
            }
        else:
            msg = {"content": "Hello!"}
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"message": msg}]},
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    path = "/api/v1/coach/runs/" + str(uuid4())
    body = {
        "confirmed": True,
        "focus": "hello",
        "messages": [{"role": "user", "content": "Hi"}],
        "provider": "openai",
        "apiKey": "mock-key-test",
    }
    with client:
        assert client.post(path, json={**body, "confirmed": False}).status_code == 403
        assert client.post(path, json=body).status_code == 200
        assert other.get(path).status_code == 404
        for _ in range(50):
            data = client.get(path).json()
            if data["phase"] == "done":
                break
            time.sleep(0.05)
        assert data["phase"] == "done", data
        assert data["result"]["reply"] == "Hello!"
        assert [e["tool"] for e in data["events"] if e["tool"]] == ["lookup_asl_label"]
        assert client.get(path + "?after=1").json()["events"] == data["events"][1:]
        assert client.post(path, json=body).json() == data
        assert client.post(path, json={**body, "focus": "thanks"}).status_code == 409
        assert len(prompts) == 2 and "Hello" in prompts[0]["messages"][0]["content"]

        async def pause(*args, **kwargs):
            await asyncio.sleep(5)

        monkeypatch.setattr(httpx.AsyncClient, "post", pause)
        path = "/api/v1/coach/runs/" + str(uuid4())
        assert client.post(path, json=body).status_code == 200
        assert other.post(path + "/cancel").status_code == 404
        assert client.post(path + "/cancel").json()["phase"] == "cancelled"
        assert client.get(path).json()["result"] is None


def test_progress_and_personalized_focus():
    client, _ = account()
    today = "/api/v1/today"
    assert client.get("/api/v1/coach/focus").json() is None
    card = client.get(today).json()["next"]
    target = {key: card[key] for key in ("concept", "direction", "revision")}
    proof = client.post("/api/v1/reviews/reveal", json=target).json()["proof"]
    payload = {**target, "requestKey": "focus-review", "rating": 1, "proof": proof}
    result = client.post("/api/v1/reviews", json=payload)
    assert result.status_code == 200
    focus = client.get("/api/v1/coach/focus").json()
    assert (focus["concept"], focus["direction"]) == (
        card["concept"],
        card["direction"],
    )
    assert client.put(
        "/api/v1/reviews/paused", json={**target, "revision": 1, "paused": True}
    ).is_success
    assert client.get("/api/v1/coach/focus").json() is None


def test_moderation(monkeypatch):
    author, _ = account()
    reader, _ = account()
    reviewer, _ = account()
    moderator = reviewer.get("/api/auth/me").json()["user"]["account_id"]
    monkeypatch.setenv("HAND_MODERATORS", moderator)
    text = secrets.token_hex(10)
    assert author.post("/api/add_comment", json={"data": {"content": text}}).is_success

    def visible():
        return [
            c
            for c in reader.get("/api/get_comment").json()["data"]
            if c["content"] == text
        ]

    cid = visible()[0]["id"]
    base = "/api/v1/community/"
    resource = base + str(cid)
    assert author.post(resource + "/report", json={"reason": "spam"}).status_code == 400
    for _ in range(2):
        assert reader.post(resource + "/report", json={"reason": "spam"}).is_success
    assert reader.get(base + "reports").status_code == 403
    assert reader.put(resource + "/decision", json={"hidden": True}).status_code == 403
    item = next(r for r in reviewer.get(base + "reports").json() if r["id"] == cid)
    assert item["reports"] == 1
    assert reviewer.put(resource + "/decision", json={"hidden": True}).is_success
    assert not visible()
    assert reviewer.put(resource + "/decision", json={"hidden": False}).is_success
    assert len(visible()) == 1
    assert reader.get("/api/v1/ops").status_code == 403
    assert reviewer.get("/api/v1/ops").is_success


def test_duel_finish_resume_and_expiry(monkeypatch):
    a, _ = account()
    b, _ = account()
    outsider, _ = account()
    path = "/api/learning/challenges"
    game = a.post(path, json={"kind": "quiz"}).json()
    code = game["code"]
    joined = b.post(path + "/join", json={"code": code}).json()
    assert outsider.post(path + "/join", json={"code": code}).status_code == 409
    assert outsider.get(path + "/" + code).status_code == 404
    first = "/api/learning/runs/" + game["players"][0]["run_id"]
    second = "/api/learning/runs/" + joined["players"][1]["run_id"]
    assert a.get(first).json()["deadline"] == b.get(second).json()["deadline"]
    for i in range(10):
        assert a.get(first).json()["question"] == b.get(second).json()["question"]
        for c, url, k in [(a, first, 0), (b, second, 1)]:
            reply = c.post(url + "/answers", json={"position": i, "choice": k}).json()
            assert reply["run"]["position"] == i + 1
    assert all(p["finished_at"] for p in a.get(path + "/" + code).json()["players"])
    waiting = a.post(path, json={"kind": "quiz"}).json()
    monkeypatch.setattr(learning, "now", lambda: waiting["deadline"] + 10)
    assert b.post(path + "/join", json={"code": waiting["code"]}).status_code == 409
    state = a.get(path + "/" + waiting["code"]).json()
    assert state["expired"] and state["players"][0]["finished_at"]


def test_outbox_dedup_and_concurrent_checkout():
    client, creds = account()
    for topic in client.get("/api/learning/catalog").json()["topics"]:
        assert client.post(
            "/api/learning/lessons/" + topic["id"] + "/complete"
        ).is_success
    with transaction() as cur:
        cur.execute("SELECT id FROM all_users WHERE username=%s", (creds["username"],))
        uid = cur.fetchone()["id"]
        cur.execute(
            "SELECT id FROM study_outbox WHERE user_id=%s AND kind='lesson'", (uid,)
        )
        events = cur.fetchall()
        assert len(events) == 3
        eid = events[0]["id"]
        cur.execute("UPDATE study_outbox SET status='sent' WHERE id=%s", (eid,))
    with ThreadPoolExecutor(max_workers=4) as pool:
        assert sum(pool.map(operations.process, [eid] * 8)) == 1
    body = {"data": {"requestKey": "repeat_order", "items": [{"id": 1, "quantity": 1}]}}
    with ThreadPoolExecutor(max_workers=4) as pool:
        replies = list(
            pool.map(lambda _: client.post("/api/buy_thing", json=body), range(8))
        )
    assert all(r.is_success for r in replies)
    assert len(client.get("/api/shop/orders").json()["orders"]) == 1
    body["data"]["items"][0]["quantity"] = 2
    assert client.post("/api/buy_thing", json=body).status_code == 409
    with transaction() as cur:
        cur.execute("SELECT SUM(total) n FROM study_rollups WHERE user_id=%s", (uid,))
        assert cur.fetchone()["n"] == 1


def test_full_modes_and_rankings(monkeypatch):
    c, _ = account()
    base = "/api/learning/runs"
    for mode, count in [
        ("practice", 10),
        ("exam", 15),
        ("marathon", 30),
        ("bot", 10),
        ("endless", 1),
        ("speed", 1),
    ]:
        run = c.post(base, json={"mode": mode}).json()
        path = base + "/" + run["id"]
        with transaction() as cur:
            import json

            cur.execute("SELECT deck FROM learning_runs WHERE id=%s", (run["id"],))
            deck = json.loads(cur.fetchone()["deck"])
        for i in range(count):
            choice = (deck[i]["correct"] + int(mode == "endless")) % 4
            out = c.post(
                path + "/answers", json={"position": i, "choice": choice}
            ).json()
            run = out["run"]
        if mode == "speed":
            with monkeypatch.context() as patch:
                patch.setattr(
                    learning, "now", lambda deadline=run["deadline"]: deadline + 1
                )
                run = c.post(
                    path + "/answers", json={"position": 1, "choice": 0}
                ).json()["run"]
        assert run["finished"] and run["score"] == (0 if mode == "endless" else count)
        if mode == "bot":
            assert 4 <= run["rivalScore"] <= 7
        if mode in ("exam", "marathon", "endless", "speed"):
            rows = c.get("/api/learning/ranking", params={"mode": mode}).json()[
                "results"
            ]
            assert 1 <= len(rows) <= 100 and len({r["user_id"] for r in rows}) == len(
                rows
            )
            assert [r["score"] for r in rows] == sorted(
                (r["score"] for r in rows), reverse=True
            )
    assert c.get("/api/learning/ranking?mode=daily").is_success


def test_account_sessions_and_comment_limits(monkeypatch, tmp_path):
    from io import BytesIO

    from fastapi.testclient import TestClient
    from PIL import Image

    from hand_entry import app

    from . import auth

    c, creds = account()
    monkeypatch.setattr(auth, "AVATARS", tmp_path)
    stream = BytesIO()
    Image.new("RGB", (260, 180), "white").save(stream, format="PNG")
    uploaded = c.post(
        "/api/save_avatar",
        files={"avatar": ("image.png", stream.getvalue(), "image/png")},
    )
    assert uploaded.is_success
    with Image.open(next(tmp_path.glob("*.png"))) as im:
        assert im.size == (200, 200)
    other = TestClient(app, headers={"X-Session-Request": "1"})
    second = other.post("/api/login", json=creds)
    other.headers["Authorization"] = "Bearer " + second.json()["accessToken"]
    sessions = c.get("/api/auth/sessions").json()["sessions"]
    assert len(sessions) == 2 and sum(s["current"] for s in sessions) == 1
    sid = next(s["id"] for s in sessions if not s["current"])
    assert c.delete("/api/auth/sessions/" + str(sid)).is_success
    assert other.get("/api/auth/me").status_code == 401
    logs = c.get("/api/auth/audit-logs").json()["logs"]
    assert second.headers["X-Request-Id"] in {r["requestId"] for r in logs}
    for content in ("   ", "a" * 2001):
        assert (
            c.post("/api/add_comment", json={"data": {"content": content}}).status_code
            == 400
        )
    assert c.post("/api/auth/logout-all").is_success
    assert c.get("/api/auth/me").status_code == 401


def test_invalid_model_response_and_rate_limit(monkeypatch):
    c, _ = account()
    for status, code in [(429, "AI_RATE_LIMIT"), (200, "AI_UPSTREAM_ERROR")]:

        async def response(*args, status=status, **kwargs):
            return httpx.Response(
                status, request=httpx.Request("POST", "https://mock.invalid"), json={}
            )

        monkeypatch.setattr(httpx.AsyncClient, "post", response)
        result = c.post(
            "/api/ai/sparring",
            json={
                "provider": "openai",
                "confirmed": True,
                "apiKey": "mock-key-test",
                "messages": [{"role": "user", "content": "please"}],
            },
        )
        assert result.json()["code"] == code


def test_public_and_restricted_paths():
    from fastapi.testclient import TestClient

    from hand_entry import app

    c = TestClient(app)
    for url in [
        "/",
        "/review",
        "/api/ready",
        "/api/health",
        "/api/get_people_count",
        "/api/learning/highlights",
    ]:
        assert c.get(url).is_success, url
    for url in ["/api/not-here", "/missing.js", "/.env.hand"]:
        assert c.get(url).status_code == 404
    for token in ["invalid", "a.b.c", "a" * 48 + ".9999999999999.bad"]:
        assert (
            c.get(
                "/api/auth/me", headers={"Authorization": "Bearer " + token}
            ).status_code
            == 401
        )
    assert not c.post("/api/auth/refresh").is_success
    assert not c.post("/api/sign", json={"username": "bad name"}).is_success
    assert (
        c.post("/api/auth/refresh", headers={"X-Session-Request": "1"}).status_code
        == 401
    )


def test_rejected_inputs_and_logout():
    c, creds = account()
    for path, body in [
        ("/api/sign", creds),
        ("/api/login", {"username": False}),
        (
            "/api/auth/password",
            {"currentPassword": "wrong", "newPassword": "newpassnewpass"},
        ),
        ("/api/delete_account", {"password": "wrong"}),
        ("/api/learning/lessons/missing/complete", {}),
        ("/api/learning/challenges/join", {"code": "INVALID"}),
        ("/api/learning/runs", {"mode": "daily", "topic": "other"}),
        ("/api/learning/runs", {"mode": "practice", "topic": "missing"}),
        ("/api/learning/runs", {"mode": "unknown"}),
        ("/api/buy_thing", {}),
        ("/api/buy_thing", {"data": {}}),
        (
            "/api/v1/reviews/reveal",
            {"concept": "missing", "revision": 0, "direction": "produce"},
        ),
    ]:
        assert 400 <= c.post(path, json=body).status_code < 500, path
    for items in [
        [{}],
        [1],
        [{"id": 2147483647, "quantity": 1}],
        [{"id": 1, "quantity": True}],
    ]:
        assert (
            400
            <= c.post(
                "/api/buy_thing",
                json={"data": {"requestKey": "reject", "items": items}},
            ).status_code
            < 500
        )
    assert c.get("/api/learning/ranking?mode=practice").status_code == 400
    assert c.delete("/api/auth/sessions/unknown").status_code == 404
    assert not c.put(
        "/api/v1/preferences", json={"new_limit": 4, "timezone": "Missing/Zone"}
    ).is_success
    assert not c.put(
        "/api/v1/preferences", json={"new_limit": 21, "timezone": "UTC"}
    ).is_success
    assert not c.put(
        "/api/v1/reviews/paused",
        json={"concept": "one", "revision": 12, "direction": "produce", "paused": True},
    ).is_success
    assert c.post("/api/auth/logout").is_success
    assert not c.get("/api/auth/me").is_success
    assert c.post("/api/auth/logout").is_success


def test_expired_sessions_and_run_conflicts(monkeypatch):
    from . import auth

    c, _ = account()
    path = "/api/learning/challenges"
    game = c.post(path, json={"kind": "gesture", "deckType": "course"}).json()
    assert any(row["code"] == game["code"] for row in c.get(path).json()["challenges"])
    url = "/api/learning/runs/" + game["players"][0]["run_id"]
    assert (
        c.post(url + "/answers", json={"position": 0, "choice": 1}).status_code == 409
    )
    assert not c.post(
        url + "/gesture", json={"position": 0, "matched": "yes"}
    ).is_success
    for position in [-1, 1]:
        assert (
            c.post(
                url + "/gesture", json={"position": position, "matched": True}
            ).status_code
            == 409
        )
    old = c.cookies.get("hand_2027_session")
    assert c.post("/api/auth/refresh").is_success
    c.cookies.clear()
    c.cookies.set("hand_2027_session", old)
    stamp = auth.now() + 6000
    monkeypatch.setattr(auth, "now", lambda: stamp)
    assert c.post("/api/auth/refresh").status_code == 401
    assert not c.get("/api/auth/me").is_success


def test_tool_errors_are_bounded(monkeypatch):
    c, _ = account()
    body = {
        "confirmed": True,
        "provider": "openai",
        "apiKey": "mock-test-only",
        "messages": [{"role": "user", "content": "please"}],
    }
    url = "/api/ai/sparring"
    for changes in [
        {"apiKey": ""},
        {"model": "bad name"},
        {"mode": "other"},
        {"mode": "translate", "text": ""},
        {"messages": []},
        {"messages": [{"role": "user", "content": " "}]},
        {"messages": [{"role": "system", "content": "x"}]},
    ]:
        assert c.post(url, json={**body, **changes}).status_code == 400
    call = {
        "type": "function",
        "function": {"name": "practice_scene", "arguments": '{"scene":"help"}'},
        "id": "1",
    }
    for msg in [
        "invalid",
        {"content": ""},
        {"tool_calls": [call] * 5},
        {"tool_calls": [call, call]},
        {"tool_calls": [{}]},
        {
            "tool_calls": [
                {**call, "function": {"name": "practice_scene", "arguments": False}}
            ]
        },
    ]:

        async def respond(*args, msg=msg, **kwargs):
            return httpx.Response(
                200,
                request=httpx.Request("POST", "https://mock.invalid"),
                json={"choices": [{"message": msg}]},
            )

        monkeypatch.setattr(httpx.AsyncClient, "post", respond)
        assert c.post(url, json=body).status_code in (400, 502)

    async def no_key(*args, **kwargs):
        return httpx.Response(
            403, request=httpx.Request("POST", "https://mock.invalid")
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", no_key)
    assert c.post(url, json=body).status_code == 403


def test_redis_fallback(monkeypatch):
    monkeypatch.setattr(operations, "secret", "test")

    class Memory:
        item = None

        def get(self, key):
            return self.item

        def set(self, key, value, ex):
            self.item = value

    store = Memory()
    monkeypatch.setattr(operations, "cache", store)
    result = {"word": "hello", "fact": "asl"}
    assert operations.cached_highlights(3, lambda: result) == result
    assert operations.cached_highlights(3, lambda: None) == result

    def unavailable(key):
        raise operations.RedisError()

    monkeypatch.setattr(store, "get", unavailable)
    assert operations.cached_highlights(3, lambda: result) == result


def test_event_delivery_failure_and_replay(monkeypatch):
    c, _ = account()
    uid = c.get("/api/auth/me").json()["user"]["id"]
    with transaction() as cur:
        operations.record(cur, uid, "lesson", "exercise")
        event = cur.lastrowid
        cur.execute(
            "UPDATE study_outbox SET status='sent',attempts=1 WHERE id=%s", (event,)
        )
    monkeypatch.setattr(operations, "reserve", lambda: {"id": event, "attempts": 0})

    def refused(*args, **kwargs):
        raise ConnectionError()

    monkeypatch.setattr(operations.aggregate, "apply_async", refused)
    assert not operations.deliver_one()
    with transaction() as cur:
        cur.execute("SELECT status FROM study_outbox WHERE id=%s", (event,))
        assert cur.fetchone()["status"] == "pending"
        cur.execute("UPDATE study_outbox SET status='failed' WHERE id=%s", (event,))
    assert operations.metrics()["alert"]
    assert operations.replay(event) == 1
    assert operations.replay(event) == 0
    assert not operations.process(event)
    assert not operations.process(-1)


def test_rate_limits_apply_to_one_device():
    from fastapi.testclient import TestClient

    from hand_entry import app

    client = TestClient(app, client=("device-" + secrets.token_hex(8), 50000))
    for _ in range(25):
        assert client.post("/api/sign", json={"username": ""}).status_code == 400
    assert client.post("/api/sign", json={"username": ""}).status_code == 429
