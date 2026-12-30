"""Test-only exercise. Hold the test relay while users complete a lesson."""

import os
import secrets
import time
from concurrent.futures import ThreadPoolExecutor


def check(hold_seconds=300):
    if os.getenv("HAND_TEST_DATABASE") != "1" or not os.getenv("HAND_QUEUE_SECRET"):
        raise RuntimeError("Requires the isolated schema and local queue")
    from celery.contrib.testing.worker import start_worker

    from . import learning, operations
    from .db import catalog, transaction

    assert operations.namespace == "hand_test"
    assert operations.cache.ping()
    prefix = secrets.token_hex(6)
    ids = []
    with transaction() as cur:
        cur.execute("SELECT DATABASE() AS db")
        assert cur.fetchone()["db"] == "hand_studio_test"
        lesson = catalog(cur, "topics")[0]["id"]
        for n in range(100):
            uid = f"{prefix}_{n}"
            cur.execute(
                "INSERT INTO all_users(account_id,username) VALUES(%s,%s)", (uid, uid)
            )
            ids.append(cur.lastrowid)
    start = time.monotonic()
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda uid: learning.complete(lesson, uid), ids))
    assert sum(row["points"] for row in results) == 200
    with transaction() as cur:
        cur.execute(
            """SELECT COUNT(*) n FROM study_outbox o JOIN all_users u ON u.id=o.user_id
            WHERE u.id IN %s AND u.learning_score=2 AND u.currency=5 AND o.status='pending'""",
            (ids,),
        )
        assert cur.fetchone()["n"] == 100
    print(
        "100 completions with paused test relay in seconds",
        round(time.monotonic() - start, 2),
        flush=True,
    )
    time.sleep(max(0, hold_seconds - (time.monotonic() - start)))
    start = time.monotonic()
    with start_worker(
        operations.app, perform_ping_check=False, pool="solo", shutdown_timeout=30
    ):
        while operations.deliver_one():
            if time.monotonic() - start > 120:
                raise RuntimeError("Delivery stalled")
        while time.monotonic() - start < 120:
            with transaction() as cur:
                cur.execute(
                    """SELECT COUNT(*) n FROM study_rollups r
                 JOIN all_users u ON u.id=r.user_id WHERE u.id IN %s AND r.total=1
                 AND u.learning_score=2 AND u.currency=5""",
                    (ids,),
                )
                if cur.fetchone()["n"] == 100:
                    print(
                        "100 rollups recovered in seconds",
                        round(time.monotonic() - start, 2),
                        flush=True,
                    )
                    return
            time.sleep(0.5)
    raise RuntimeError("Rollup mismatch")


if __name__ == "__main__":
    check()
