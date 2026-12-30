"""Local encrypted MySQL logical dump and isolated verification for the ASL dev instance."""

import argparse
import gzip
import os
import secrets
import shutil
import subprocess
from datetime import UTC, datetime
from pathlib import Path

import pymysql
from cryptography.fernet import Fernet

from .db import ROOT


def age_seconds():
    stamps = [p.stat().st_mtime for p in (ROOT / "backups").glob("hand-*.sql.gz.enc")]
    return int(datetime.now(UTC).timestamp() - max(stamps)) if stamps else None


def backup_if_due():
    if os.getenv("HAND_TEST_DATABASE") == "1":
        return
    age = age_seconds()
    if age is None or age >= 23 * 3600:
        backup(False)


def backup(verify: bool):
    config = dict(
        line.split("=", 1)
        for line in (ROOT / ".env.hand").read_text(encoding="utf-8-sig").splitlines()
    )
    home = os.environ.get("HAND_MYSQL_HOME")
    marker = ROOT / "data/native-mysql.ini"
    if not home and marker.exists():
        home = next(
            (
                line.partition("=")[2].strip()
                for line in marker.read_text(encoding="utf-8-sig").splitlines()
                if line.startswith("basedir=")
            ),
            None,
        )
    binary = shutil.which("mysqldump.exe")
    if not home and not binary:
        raise RuntimeError(
            "Set HAND_MYSQL_HOME or add the MySQL bin directory to PATH."
        )
    mysql_home = Path(home) / "bin" if home else Path(binary).parent
    key_path = ROOT / "data" / "hand-backup.key"
    out_dir = ROOT / "backups"
    out_dir.mkdir(exist_ok=True)
    if not key_path.exists():
        if any(out_dir.glob("*.enc")):
            raise RuntimeError(
                "Restore the original backup key before running another backup"
            )
        with key_path.open("xb") as f:
            f.write(Fernet.generate_key())
    cipher = Fernet(key_path.read_bytes())
    host = {
        "host": "127.0.0.1",
        "port": 33727,
        "user": "root",
        "password": config["HAND_ROOT_PASSWORD"],
    }
    with pymysql.connect(**host) as admin, admin.cursor() as cur:
        cur.execute("SELECT @@datadir")
        if Path(cur.fetchone()[0]).resolve() != (ROOT / "data/mysql").resolve():
            raise RuntimeError("Unexpected MySQL data directory")
        cur.execute(
            "SELECT COALESCE(SUM(DATA_LENGTH+INDEX_LENGTH),0) FROM information_schema.tables WHERE table_schema='hand_studio'"
        )
        if int(cur.fetchone()[0]) > 64 * 1024 * 1024:
            raise RuntimeError(
                "Local backup helper limited to 64 MiB for the development dataset"
            )
    args = [
        "--no-defaults",
        "--host=127.0.0.1",
        "--port=33727",
        "--protocol=tcp",
        "--user=root",
        "--default-character-set=utf8mb4",
    ]
    env = {**os.environ, "MYSQL_PWD": config["HAND_ROOT_PASSWORD"]}
    dump = subprocess.run(
        [
            mysql_home / "mysqldump.exe",
            *args,
            "--single-transaction",
            "--no-tablespaces",
            "--skip-add-drop-table",
            "--set-gtid-purged=OFF",
            "--triggers",
            "hand_studio",
        ],
        env=env,
        stdout=subprocess.PIPE,
        check=True,
    ).stdout
    filename = out_dir / (
        datetime.now(UTC).strftime("hand-%Y%m%dT%H%M%S")
        + "-"
        + secrets.token_hex(3)
        + ".sql.gz.enc"
    )
    pending = filename.with_suffix(".partial")
    with pending.open("xb") as output:
        output.write(cipher.encrypt(gzip.compress(dump)))
    sql = gzip.decompress(cipher.decrypt(pending.read_bytes()))
    if sql != dump:
        raise RuntimeError("Backup integrity failure")
    pending.rename(filename)
    print("Encrypted MySQL dump", filename.name)
    if not verify:
        return
    schema = "hand_verify_" + secrets.token_hex(5)
    with pymysql.connect(**host) as admin, admin.cursor() as cur:
        cur.execute(
            "CREATE DATABASE "
            + schema
            + " CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin"
        )
        subprocess.run(
            [mysql_home / "mysql.exe", *args, schema],
            env=env,
            input=sql,
            check=True,
        )
        cur.execute("SHOW TABLES FROM hand_studio")
        names = [r[0] for r in cur.fetchall()]
        cur.execute("SHOW TABLES FROM " + schema)
        if names != [r[0] for r in cur.fetchall()]:
            raise RuntimeError("Table list mismatch")
        for name in names:
            if not name.replace("_", "").isalnum():
                raise RuntimeError("Unexpected table name")
            cur.execute(
                f"CHECKSUM TABLE hand_studio.`{name}`,{schema}.`{name}` EXTENDED"
            )
            source, restored = cur.fetchall()
            if source[1] is None or source[1] != restored[1]:
                raise RuntimeError("Checksum mismatch: " + name)
        cur.execute("SHOW TRIGGERS FROM " + schema)
        print(
            schema,
            len(names),
            "tables with matching checksums,",
            len(cur.fetchall()),
            "triggers",
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--verify",
        action="store_true",
        help="restore into a new, separate local schema",
    )
    backup(parser.parse_args().verify)
