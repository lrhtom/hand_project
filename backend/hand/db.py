import json
import os
from contextlib import closing, contextmanager
from functools import lru_cache
from pathlib import Path

import pymysql
from dbutils.pooled_db import PooledDB

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def connection_options(testing: bool):
    secrets = dict(
        line.split("=", 1)
        for line in (ROOT / ".env.hand").read_text(encoding="utf-8-sig").splitlines()
        if "=" in line
    )
    return {
        "host": "127.0.0.1",
        "port": 33727,
        "user": "hand_test" if testing else "hand_app",
        "password": secrets["HAND_MYSQL_PASSWORD"],
        "database": "hand_studio_test" if testing else "hand_studio",
        "charset": "utf8mb4",
        "cursorclass": pymysql.cursors.DictCursor,
        "init_command": "SET time_zone = '+00:00'",
        "connect_timeout": 5,
    }


@lru_cache(maxsize=2)
def pool(testing: bool):
    # Keep the application and test accounts in disjoint connection pools.
    return PooledDB(
        pymysql,
        maxcached=8,
        maxconnections=16,
        blocking=True,
        ping=1,
        reset=True,
        **connection_options(testing),
    )


@contextmanager
def transaction(*, dedicated=False):
    testing = os.getenv("HAND_TEST_DATABASE") == "1"
    # Schema preparation holds a connection-scoped GET_LOCK until disconnection.
    connection = (
        pymysql.connect(**connection_options(testing))
        if dedicated
        else pool(testing).connection(shareable=False)
    )
    with closing(connection):
        # Disable automatic reconnection during a transaction.
        connection.begin()
        try:
            with connection.cursor() as cur:
                yield cur
            connection.commit()
        except BaseException:
            connection.rollback()
            raise


def catalog(cur, section):
    cur.execute(
        "SELECT payload FROM hand_catalog WHERE section=%s ORDER BY ordinal", (section,)
    )
    return [json.loads(row["payload"]) for row in cur.fetchall()]


def seed_legacy_quiz(cur, questions):
    """Project the bilingual course into the original single-language quiz format once."""
    version = "hand-004-legacy-quiz"
    cur.execute("SELECT 1 FROM schema_migrations WHERE version=%s", (version,))
    if cur.fetchone():
        return

    for item in questions:
        prompt = item["prompt"]["zh-CN"]
        cur.execute(
            "SELECT 1 FROM sign_language_quiz WHERE question=%s LIMIT 1", (prompt,)
        )
        if cur.fetchone():
            continue
        options = [option["zh-CN"] for option in item["options"]]
        if len(options) != 4 or item["correct"] not in range(4):
            raise ValueError(f"Invalid quiz options for {item['id']}")
        cur.execute(
            """INSERT INTO sign_language_quiz
               (question, option_a, option_b, option_c, option_d,
                correct_answer, category, explanation)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s)""",
            (
                prompt,
                *options,
                "ABCD"[item["correct"]],
                item["topic"],
                item["explanation"]["zh-CN"],
            ),
        )
    cur.execute("INSERT INTO schema_migrations (version) VALUES (%s)", (version,))


def initialize():
    data = json.loads((HERE / "catalog.json").read_text(encoding="utf-8-sig"))
    with transaction(dedicated=True) as cur:
        cur.execute("SELECT GET_LOCK('hand_schema',20) AS acquired")
        if cur.fetchone()["acquired"] != 1:
            raise RuntimeError("Migration already in progress")
        for migration in sorted(HERE.glob("[0-9]*.sql")):
            for statement in migration.read_text(encoding="utf-8").split(";"):
                if statement.strip():
                    cur.execute(statement)
        for section, items in data.items():
            for index, item in enumerate(items):
                key = item.get("id", str(index))
                cur.execute(
                    "SELECT payload FROM hand_catalog WHERE section=%s AND item_id=%s",
                    (section, key),
                )
                if not cur.fetchone():
                    cur.execute(
                        "INSERT INTO hand_catalog VALUES(%s,%s,%s,%s)",
                        (section, key, index, json.dumps(item, ensure_ascii=False)),
                    )
            if catalog(cur, section) != items:
                raise RuntimeError(
                    f"Catalog conflict in {section}. Existing records preserved."
                )
            print(section, len(items))
        seed_legacy_quiz(cur, data["questions"])
        cur.execute("SELECT @@version AS version, @@datadir AS directory")
        print(cur.fetchone())
        cur.execute("SHOW TABLES")
        print(len(cur.fetchall()), "tables")


if __name__ == "__main__":
    initialize()
