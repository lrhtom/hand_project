"""Short loopback latency check, isolated test database only."""

import os
import secrets
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from math import ceil

import httpx
import uvicorn


def summarize(label, samples):
    values = sorted(samples)
    stats = [round(values[ceil(q * len(values)) - 1], 1) for q in (0.50, 0.95, 0.99)]
    print(label, len(values), "p50/p95/p99 ms", stats, flush=True)


def check():
    os.environ["HAND_TEST_DATABASE"] = "1"
    from .db import transaction
    from .server import app

    with transaction() as cur:
        cur.execute("SELECT DATABASE() db")
        assert cur.fetchone()["db"] == "hand_studio_test"
    server = uvicorn.Server(
        uvicorn.Config(app, host="127.0.0.1", port=18728, log_level="warning")
    )
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        for _ in range(100):
            if server.started:
                break
            time.sleep(0.1)
        assert server.started
        with httpx.Client(
            base_url="http://127.0.0.1:18728",
            trust_env=False,
            timeout=15,
            headers={"X-Session-Request": "1"},
        ) as client:

            def register():
                credentials = {
                    "username": "load_" + secrets.token_hex(5),
                    "password": secrets.token_hex(8),
                }
                client.post("/api/sign", json=credentials).raise_for_status()
                token = (
                    client.post("/api/login", json=credentials)
                    .raise_for_status()
                    .json()["accessToken"]
                )
                client.headers["Authorization"] = "Bearer " + token
                client.put(
                    "/api/v1/preferences", json={"new_limit": 20, "timezone": "UTC"}
                ).raise_for_status()

            register()

            def read(url):
                start = time.perf_counter()
                client.get(url).raise_for_status()
                return (time.perf_counter() - start) * 1000

            with ThreadPoolExecutor(max_workers=4) as pool:
                for url in ["/api/learning/catalog", "/api/v1/today"]:
                    read(url)
                    summarize(url, list(pool.map(read, [url] * 100)))
            samples = []
            for learner in range(7):
                if learner:
                    register()
                for _ in range(15):
                    card = client.get("/api/v1/today").raise_for_status().json()["next"]
                    target = {
                        key: card[key] for key in ("concept", "direction", "revision")
                    }
                    proof = (
                        client.post("/api/v1/reviews/reveal", json=target)
                        .raise_for_status()
                        .json()["proof"]
                    )
                    start = time.perf_counter()
                    client.post(
                        "/api/v1/reviews",
                        json={
                            **target,
                            "rating": 4,
                            "proof": proof,
                            "requestKey": secrets.token_hex(10),
                        },
                    ).raise_for_status()
                    samples.append((time.perf_counter() - start) * 1000)
                assert len(client.get("/api/v1/reviews").json()) == 15
            summarize("POST /api/v1/reviews", samples)
    finally:
        server.should_exit = True
        thread.join(5)


if __name__ == "__main__":
    check()
