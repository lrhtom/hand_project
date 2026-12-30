"""Reliable study rollups. Course and review transactions never call a broker."""

import argparse
import json
import logging
import os
import time
from urllib.parse import quote

from celery import Celery
from kombu.exceptions import KombuError
from redis import Redis, RedisError

from .db import transaction

log = logging.getLogger(__name__)
testing = os.getenv("HAND_TEST_DATABASE") == "1"
namespace = "hand_test" if testing else "hand"
secret = os.environ.get("HAND_QUEUE_SECRET", "")
broker = "amqp://studio:" + quote(secret, safe="") + "@127.0.0.1:33729/studio"
app = Celery(namespace, broker=broker)
app.conf.update(
    task_default_queue=namespace,
    task_ignore_result=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    accept_content=["json"],
    task_serializer="json",
    broker_connection_timeout=2,
    broker_transport_options={"confirm_publish": True},
    task_publish_retry=False,
)
cache = Redis(
    host="127.0.0.1",
    port=33728,
    password=secret,
    socket_timeout=0.4,
    socket_connect_timeout=0.4,
    decode_responses=True,
)


def cached_highlights(day, loader):
    # Only public vocabulary is cached. User queues always read MySQL.
    if not secret:
        return loader()
    key = f"{namespace}:today:{day}"
    try:
        raw = cache.get(key)
        if raw:
            value = json.loads(raw)
            if isinstance(value, dict) and "fact" in value and "word" in value:
                return value
    except (RedisError, ValueError):
        return loader()
    value = loader()
    try:
        cache.set(key, json.dumps(value), ex=600)
    except RedisError:
        pass
    return value


def record(cur, uid, kind, source):
    cur.execute(
        """INSERT INTO study_outbox(user_id,kind,source_id)
        VALUES(%s,%s,%s)""",
        (uid, kind, str(source)),
    )


def process(event_id):
    if type(event_id) is not int or event_id <= 0:
        return False
    with transaction() as cur:
        cur.execute(
            """SELECT * FROM study_outbox WHERE id=%s
          AND status='sent' FOR UPDATE""",
            (event_id,),
        )
        event = cur.fetchone()
        if not event:
            return False
        cur.execute(
            """INSERT INTO study_rollups(user_id,activity_day,kind,total)
          VALUES(%s,%s,%s,1) ON DUPLICATE KEY UPDATE total=total+1""",
            (event["user_id"], event["created_at"].date(), event["kind"]),
        )
        cur.execute("UPDATE study_outbox SET status='done' WHERE id=%s", (event_id,))
    return True


@app.task(name=namespace + ".aggregate")
def aggregate(event_id):
    return process(event_id)


def reserve():
    with transaction() as cur:
        cur.execute("""SELECT id,attempts FROM study_outbox
            WHERE status IN ('pending','sent') AND available_at<=UTC_TIMESTAMP(6)
            ORDER BY available_at,id LIMIT 1 FOR UPDATE SKIP LOCKED""")
        item = cur.fetchone()
        if not item:
            return None
        if item["attempts"] >= 4:
            cur.execute(
                "UPDATE study_outbox SET status='failed' WHERE id=%s", (item["id"],)
            )
            log.error("Study delivery failed for event %s", item["id"])
            return 0
        cur.execute(
            """UPDATE study_outbox SET status='sent',attempts=attempts+1,
            available_at=DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 180 SECOND) WHERE id=%s""",
            (item["id"],),
        )
        return item


def deliver_one():
    item = reserve()
    if not item:
        return item == 0
    try:
        aggregate.apply_async(args=[item["id"]], retry=False)
    except (KombuError, OSError, ConnectionError):
        delay = (5, 30, 120, 120)[item["attempts"]]
        with transaction() as cur:
            cur.execute(
                """UPDATE study_outbox SET status='pending',
                available_at=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL %s SECOND)
                WHERE id=%s AND status='sent' AND attempts=%s""",
                (delay, item["id"], item["attempts"] + 1),
            )
        log.warning("Broker unreachable. Delivery deferred for %s", item["id"])
        return False
    return True


def metrics():
    with transaction() as cur:
        cur.execute("""SELECT COUNT(*) AS pending,
            COALESCE(MAX(TIMESTAMPDIFF(SECOND,created_at,UTC_TIMESTAMP(6))),0) AS oldest
            FROM study_outbox WHERE status IN ('pending','sent')""")
        stats = cur.fetchone()
        cur.execute(
            "SELECT count(*) AS failures FROM study_outbox WHERE status='failed'"
        )
        stats.update(cur.fetchone())
    stats = {key: int(value) for key, value in stats.items()}
    stats["alert"] = bool(stats["failures"] or stats["oldest"] > 60)
    return stats


def relay():
    if not secret:
        raise RuntimeError("HAND_QUEUE_SECRET required")
    monitor_at = 0
    while True:
        try:
            if time.monotonic() >= monitor_at:
                state = metrics()
                if state["alert"]:
                    log.error("Study queue alert %s", state)
                try:
                    cache.set(namespace + ":relay", str(int(time.time())), ex=60)
                except RedisError:
                    log.warning("Cache unavailable. MySQL delivery continues.")
                monitor_at = time.monotonic() + 20
            if not deliver_one():
                time.sleep(1)
        except Exception:
            log.exception("Relay unavailable")
            time.sleep(5)


def replay(event_id):
    with transaction() as cur:
        cur.execute(
            """UPDATE study_outbox SET status='pending',attempts=0,
           available_at=UTC_TIMESTAMP(6) WHERE id=%s AND status='failed'""",
            (event_id,),
        )
        return cur.rowcount


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--retry", type=int)
    parser.add_argument("--status", action="store_true")
    args = parser.parse_args()
    if args.retry:
        print("Requeued", replay(args.retry))
    elif args.status:
        print(metrics())
    else:
        relay()
