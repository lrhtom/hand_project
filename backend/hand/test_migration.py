import json
import secrets
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from hand_entry import app

from .db import HERE, catalog, seed_legacy_quiz, transaction


@pytest.fixture(autouse=True)
def isolated(monkeypatch):
    monkeypatch.setenv("HAND_TEST_DATABASE", "1")
    with transaction() as cur:
        cur.execute("SELECT DATABASE() db")
        assert cur.fetchone()["db"] == "hand_studio_test"


def account():
    name = "test_" + secrets.token_hex(6)
    creds = {"username": name, "password": secrets.token_urlsafe(20)}
    # Each virtual device has a separate rate-limit bucket.
    client = TestClient(
        app,
        headers={"X-Session-Request": "1"},
        client=("device-" + secrets.token_hex(8), 50000),
    )
    response = client.post("/api/sign", json=creds)
    assert response.status_code == 201, response.text
    response = client.post("/api/login", json=creds)
    assert response.status_code == 200, response.text
    client.headers["Authorization"] = "Bearer " + response.json()["accessToken"]
    return client, creds


def test_password_length_at_signup_and_change():
    # Each virtual device has a separate rate-limit bucket.
    client = TestClient(
        app,
        headers={"X-Session-Request": "1"},
        client=("device-" + secrets.token_hex(8), 50000),
    )
    name = "test_" + secrets.token_hex(6)
    password = secrets.token_hex(4)
    credentials = {"username": name, "password": password}
    for invalid in (password[:7], "x" * 257):
        response = client.post("/api/sign", json={**credentials, "password": invalid})
        assert response.status_code == 400
        assert response.json()["code"] == "PASSWORD_RULE"
    assert client.post("/api/sign", json=credentials).status_code == 201
    login = client.post("/api/login", json=credentials)
    assert login.status_code == 200
    client.headers["Authorization"] = "Bearer " + login.json()["accessToken"]

    change = {"currentPassword": password, "newPassword": password[:7]}
    rejected = client.post("/api/auth/password", json=change)
    assert rejected.status_code == 400
    assert rejected.json()["code"] == "PASSWORD_RULE"
    change["newPassword"] = secrets.token_hex(4)
    assert client.post("/api/auth/password", json=change).status_code == 200
    credentials["password"] = change["newPassword"]
    assert client.post("/api/login", json=credentials).status_code == 200


def test_rotation():
    client, creds = account()
    old = client.cookies.get("hand_2027_session")
    assert client.post("/api/auth/refresh").status_code == 200
    client.cookies.clear()
    client.cookies.set("hand_2027_session", old)
    assert client.post("/api/auth/refresh").status_code == 409
    assert client.get("/api/auth/sessions").json()["sessions"][0]["current"]
    assert client.get("/api/auth/audit-logs").json()["logs"]
    assert (
        client.post(
            "/api/auth/password",
            json={
                "currentPassword": creds["password"],
                "newPassword": secrets.token_urlsafe(15),
            },
        ).status_code
        == 200
    )
    assert client.get("/api/auth/me").status_code == 401
    assert client.post("/api/login", json=creds).status_code == 401


def test_orders_and_lessons():
    c, _ = account()
    items = {
        "data": {"requestKey": "same_request", "items": [{"id": 1, "quantity": 1}]}
    }
    assert c.post("/api/buy_thing", json=items).status_code == 409
    for topic in c.get("/api/learning/catalog").json()["topics"]:
        url = "/api/learning/lessons/" + topic["id"] + "/complete"
        assert c.post(url).json()["points"] == 2
        assert c.post(url).json()["points"] == 0
    first = c.post("/api/buy_thing", json=items)
    assert first.status_code == 200, first.text
    assert first.json() == c.post("/api/buy_thing", json=items).json()
    items["data"]["items"][0]["quantity"] = 2
    assert c.post("/api/buy_thing", json=items).status_code == 409
    assert len(c.get("/api/shop/orders").json()["orders"]) == 1
    assert float(c.get("/api/auth/me").json()["user"]["currency"]) == 0
    assert (
        c.post("/api/add_comment", json={"data": {"content": "ASL 谢谢"}}).status_code
        == 201
    )
    assert c.get("/api/get_comment").json()["data"][0]["content"] == "ASL 谢谢"


def test_builtin_data_and_legacy_quizzes():
    source = json.loads((HERE / "catalog.json").read_text(encoding="utf-8-sig"))
    with transaction() as cur:
        for section, items in source.items():
            assert catalog(cur, section) == items
        seed_legacy_quiz(cur, source["questions"])
        cur.execute("SELECT COUNT(*) AS total FROM sign_language_quiz")
        assert cur.fetchone()["total"] == 30

    client, _ = account()
    course = client.get("/api/learning/catalog").json()
    assert course["topics"] == source["topics"]
    assert course["vocabulary"] == source["vocabulary"]
    highlights = client.get("/api/learning/highlights").json()
    assert highlights["fact"] in source["facts"]
    assert highlights["word"] in source["vocabulary"]
    products = client.get("/api/get_all_shop_item").json()["data"]
    assert any(p["name"] == "手语练习册" and float(p["price"]) == 15 for p in products)

    expected = {item["prompt"]["zh-CN"]: item for item in source["questions"]}
    marathon = client.get("/api/get_marathon_quiz").json()["data"]
    assert len(marathon) == len(expected) == 30
    assert {row["question"] for row in marathon} == set(expected)
    for row in marathon:
        item = expected[row["question"]]
        assert row["category"] == item["topic"]
        assert row["correctAnswer"] == "ABCD"[item["correct"]]
        assert [row[f"option{key}"] for key in "ABCD"] == [
            option["zh-CN"] for option in item["options"]
        ]
    daily = client.get("/api/daily_quiz").json()["data"]
    assert len({row["id"] for row in daily}) == 5
    for row in daily:
        item = expected[row["question"]]
        assert row["explanation"] == item["explanation"]["zh-CN"]
        assert row["correct_answer"] == "ABCD"[item["correct"]]


def test_gesture_duel_prompts():
    client, _ = account()
    for kind in ("numbers", "alphabet"):
        challenge = client.post(
            "/api/learning/challenges", json={"kind": "gesture", "deckType": kind}
        ).json()
        url = "/api/learning/runs/" + challenge["players"][0]["run_id"]
        run = client.get(url).json()
        seen = set()
        for position in range(10):
            item = run["promptItem"]
            symbol = item["expected"]
            seen.add(symbol)
            if kind == "numbers":
                assert item["id"] == "digit-" + symbol
                assert item["label"] == {
                    "zh-CN": "数字 " + symbol,
                    "en": "Digit " + symbol,
                }
                assert item["instructions"]["zh-CN"] and item["instructions"]["en"]
            else:
                assert item["id"] == "letter-" + symbol
                assert item["label"] == {
                    "zh-CN": "字母 " + symbol,
                    "en": "Letter " + symbol,
                }
            run = client.post(
                url + "/gesture", json={"position": position, "matched": True}
            ).json()["run"]
        assert len(seen) == 10 and run["finished"]
        if kind == "numbers":
            assert seen == set("0123456789")


def test_learning():
    c, _ = account()
    other, _ = account()
    for mode in ["practice", "daily", "exam", "marathon", "speed", "endless", "bot"]:
        url = "/api/learning/runs"
        run = c.post(url, json={"mode": mode}).json()
        assert c.post(url, json={"mode": mode}).json()["id"] == run["id"]
        path = url + "/" + run["id"]
        assert other.get(path).status_code == 404
        answer = {"position": 0, "choice": 0}
        first = c.post(path + "/answers", json=answer).json()
        assert first["run"]["position"] == 1
        assert c.post(path + "/answers", json=answer).json() == first
        if mode == "daily":
            for i in range(1, 5):
                result = c.post(
                    path + "/answers", json={"position": i, "choice": 0}
                ).json()["run"]
            assert result["finished"]
            assert c.get("/api/learning/ranking?mode=daily").json()["results"]
            assert (
                float(c.get("/api/auth/me").json()["user"]["currency"])
                == result["score"] * 3
            )
    for kind in ["quiz", "gesture"]:
        path = "/api/learning/challenges"
        match = c.post(path, json={"kind": kind, "deckType": "alphabet"}).json()
        code = match["code"]
        assert other.get(path + "/" + code).status_code == 404
        joined = other.post(path + "/join", json={"code": code}).json()
        assert joined == other.post(path + "/join", json={"code": code}).json()
        assert len(joined["players"]) == 2 and joined["players"][0]["run_id"] is None
        if kind == "gesture":
            url = "/api/learning/runs/" + joined["players"][1]["run_id"] + "/gesture"
            assert (
                other.post(url, json={"position": 0, "matched": True}).json()["run"][
                    "score"
                ]
                == 1
            )


def test_review():
    c, _ = account()
    other, _ = account()
    path = "/api/v1/reviews"
    card = c.get("/api/v1/today").json()["next"]
    target = {k: card[k] for k in ("concept", "direction", "revision")}
    body = {**target, "rating": 3, "requestKey": "first_attempt", "proof": "bad"}
    assert c.post(path, json=body).status_code == 403
    preview = c.post(path + "/reveal", json=target).json()
    assert len(preview["intervals"]) == 4
    body["proof"] = preview["proof"]
    assert other.post(path, json=body).status_code == 403
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda _: c.post(path, json=body).json(), range(100)))
    assert len({r["id"] for r in results}) == 1
    assert len(c.get(path).json()) == 1
    assert c.post(path, json={**body, "rating": 4}).status_code == 409
    assert c.post(path, json={**body, "requestKey": "second_try"}).status_code == 409
    assert other.get(path).json() == []
    assert c.post("/api/ai/sparring", json={"confirmed": False}).status_code == 403


def test_bidirectional_and_pause():
    c, _ = account()
    today = "/api/v1/today"
    path = "/api/v1/reviews"

    def rate(card, rating):
        target = {key: card[key] for key in ("concept", "direction", "revision")}
        feedback = c.post(path + "/reveal", json=target).json()
        res = c.post(
            path,
            json={
                **target,
                "proof": feedback["proof"],
                "rating": rating,
                "requestKey": secrets.token_hex(8),
            },
        )
        assert res.status_code == 200
        return res.json()

    first = c.get(today).json()["next"]
    assert first["direction"] == "recognize"
    result = rate(first, 4)
    assert c.get(today).json()["next"]["concept"] != first["concept"]
    with transaction() as cur:
        uid = c.get("/api/auth/me").json()["user"]["id"]
        cur.execute(
            "UPDATE review_events SET reviewed_at=reviewed_at - INTERVAL 1 DAY WHERE user_id=%s",
            (uid,),
        )
    other = c.get(today).json()["next"]
    assert other["direction"] == "produce" and other["concept"] == first["concept"]
    rate(other, 1)
    states = c.get(today).json()["states"]
    assert (
        len(states) == 2
        and next(s for s in states if s["direction"] == "recognize")["due"]
        == result["due"]
    )
    for paused in (True, False):
        assert (
            c.put(path + "/paused", json={**states[0], "paused": paused}).status_code
            == 200
        )
        assert c.get(today).json()["states"][0]["paused"] == paused
    assert (
        c.put(
            "/api/v1/preferences", json={"new_limit": 0, "timezone": "Asia/Shanghai"}
        ).status_code
        == 200
    )
    assert c.get(today).json()["new"] == 0


def test_legacy_compatibility_and_revocation():
    c, creds = account()
    for path in [
        "daily_quiz",
        "get_marathon_quiz",
        "get_marathon",
        "get_all_shop_item",
    ]:
        assert c.get("/api/" + path).status_code == 200
    assert (
        c.post(
            "/api/submit_marathon_ranking", json={"data": {"correct_answers": 30}}
        ).status_code
        == 410
    )
    assert (
        c.post(
            "/api/ai/sparring", json={"confirmed": True, "provider": "unknown"}
        ).status_code
        == 400
    )
    assert (
        c.post(
            "/api/save_avatar",
            files={"avatar": ("bad.png", b"not a picture", "image/png")},
        ).status_code
        == 400
    )
    assert (
        c.post("/api/delete_account", json={"password": creds["password"]}).status_code
        == 200
    )
    assert c.get("/api/auth/me").status_code == 401
    assert c.post("/api/login", json=creds).status_code == 401


def test_model_contract_without_network(monkeypatch):
    import httpx

    calls = []

    async def post(client, url, headers, json):
        calls.append(json)
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"message": {"content": "Please repeat."}}]},
        )

    c, _ = account()
    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    payload = {
        "provider": "openai",
        "apiKey": "fake-test-only",
        "messages": [{"role": "user", "content": "again", "frames": "discard"}],
    }
    assert c.post("/api/ai/sparring", json=payload).status_code == 403
    assert not calls
    assert (
        c.post("/api/ai/sparring", json={**payload, "confirmed": True}).json()["reply"]
        == "Please repeat."
    )
    assert calls[0]["messages"][-1] == {"role": "user", "content": "again"}
    assert (
        c.post(
            "/api/ai/sparring",
            json={**payload, "confirmed": True, "mode": "translate", "text": "请重复"},
        ).status_code
        == 200
    )


def test_read_only_coach_tools(monkeypatch):
    import json

    import httpx

    c, _ = account()
    calls = []
    route = "/api/ai/sparring"
    payload = {
        "provider": "openai",
        "apiKey": "fake-test-only",
        "confirmed": True,
        "messages": [{"role": "user", "content": "please"}],
    }
    planned = []

    async def post(client, url, headers, json):
        calls.append(json)
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"message": planned.pop(0)}]},
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", post)

    def request(name, args, call_id="one"):
        return {
            "tool_calls": [
                {
                    "type": "function",
                    "id": call_id,
                    "function": {"name": name, "arguments": json.dumps(args)},
                }
            ]
        }

    planned.extend(
        [request("lookup_asl_label", {"concept": "thanks"}), {"content": "Thank you."}]
    )
    assert c.post(route, json=payload).json()["toolCalls"] == 1
    assert json.loads(calls[-1]["messages"][-1]["content"])["label"]["zh-CN"] == "谢谢"
    assert {tool["function"]["name"] for tool in calls[0]["tools"]} == {
        "lookup_asl_label",
        "practice_scene",
    }
    planned.append(request("change_score", {"rating": 4}))
    assert c.post(route, json=payload).status_code == 400
    planned.append(request("practice_scene", {"scene": "help", "user_id": 1}))
    assert c.post(route, json=payload).status_code == 502
    planned.extend(
        [
            request("practice_scene", {"scene": "help"}),
            request("practice_scene", {"scene": "help"}, "two"),
        ]
    )
    assert c.post(route, json=payload).json()["code"] == "AI_TOOL_LIMIT"
    assert not planned
    assert c.get("/api/v1/reviews").json() == []
