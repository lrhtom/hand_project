"""Create a dedicated local test schema and test-only principal."""

import os

import pymysql

from .db import ROOT, initialize


def prepare():
    vars = dict(
        line.split("=", 1)
        for line in (ROOT / ".env.hand").read_text(encoding="utf-8-sig").splitlines()
    )
    with (
        pymysql.connect(
            host="127.0.0.1",
            port=33727,
            user="root",
            password=vars["HAND_ROOT_PASSWORD"],
        ) as conn,
        conn.cursor() as cur,
    ):
        cur.execute(
            "CREATE DATABASE IF NOT EXISTS hand_studio_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin"
        )
        cur.execute(
            "CREATE USER IF NOT EXISTS 'hand_test'@'localhost' IDENTIFIED BY %s",
            (vars["HAND_MYSQL_PASSWORD"],),
        )
        cur.execute("GRANT ALL ON hand_studio_test.* TO 'hand_test'@'localhost'")
    os.environ["HAND_TEST_DATABASE"] = "1"
    initialize()


if __name__ == "__main__":
    prepare()
