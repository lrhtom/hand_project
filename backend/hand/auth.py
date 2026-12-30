"""Student authentication and account management."""

import hashlib
import hmac
import io
import os
import re
import secrets
import time

from fastapi import APIRouter, Depends, HTTPException, Request, Response, UploadFile
from fastapi.responses import JSONResponse
from PIL import Image, ImageOps, UnidentifiedImageError
from pymysql.err import IntegrityError

from .db import ROOT, transaction
from .password_util import PwdUtil

router = APIRouter(prefix="/api")
AVATARS = ROOT / "data" / "avatars"
AVATARS.mkdir(exist_ok=True)
COOKIE = "hand_2027_session"
DAY = 86400000
KEY = bytes.fromhex(
    dict(
        line.split("=", 1)
        for line in (ROOT / ".env.hand").read_text(encoding="utf-8-sig").splitlines()
    )["HAND_MYSQL_PASSWORD"]
)
KEY = hmac.digest(KEY, b"hand-student-token", "sha256")


def now():
    return int(time.time() * 1000)


def fail(code, status=400):
    raise HTTPException(status, code)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def sign(value):
    scope = "test:" if os.getenv("HAND_TEST_DATABASE") == "1" else "studio:"
    return hmac.new(KEY, (scope + value).encode(), "sha256").hexdigest()


def matches(password, stored):
    if not isinstance(password, str) or not 1 <= len(password.encode()) <= 1024:
        return False
    return PwdUtil.verify_password(password, stored)


def new_password(password):
    if (
        not isinstance(password, str)
        or len(password) < 8
        or len(password.encode()) > 256
    ):
        fail("PASSWORD_RULE")
    return PwdUtil.hash_password(password)


def profile(cur, uid):
    cur.execute(
        "SELECT id,account_id,username,avatar_path,learning_score,currency,created_at FROM all_users WHERE id=%s",
        (uid,),
    )
    return cur.fetchone()


def audit(cur, uid, event, request):
    cur.execute(
        "INSERT INTO audit_logs(user_id,event_type,ip_address,user_agent,request_id,created_at) VALUES(%s,%s,%s,%s,%s,%s)",
        (
            uid,
            event,
            request.client.host,
            request.headers.get("user-agent", "")[:512],
            request.state.trace,
            now(),
        ),
    )


def session_request(request):
    if request.headers.get("x-session-request") != "1":
        fail("INVALID_SESSION", 403)


def session(request: Request):
    token = request.headers.get("authorization", "").removeprefix("Bearer ")
    try:
        sid, ts, sig = token.split(".")
        if len(sid) != 48 or not ts.isdecimal():
            fail("INVALID_SESSION", 401)
        if (
            not sid.isalnum()
            or len(ts) > 15
            or not sig.isascii()
            or int(ts) <= now()
            or not hmac.compare_digest(sign(sid + "." + ts), sig)
        ):
            fail("INVALID_SESSION", 401)
    except ValueError:
        fail("INVALID_SESSION", 401)
    with transaction() as cur:
        cur.execute(
            "SELECT id,user_id FROM auth_sessions WHERE id=%s AND revoked_at IS NULL AND idle_expires_at>%s AND expires_at>%s",
            (sid, now(), now()),
        )
        row = cur.fetchone()
        if not row:
            fail("INVALID_SESSION", 401)
        return row


ActiveSession = Depends(session)


def current_user(active=ActiveSession):
    return active["user_id"]


User = Depends(current_user)


def grant(cur, response, uid, sid):
    raw = secrets.token_urlsafe(48)
    cur.execute(
        "INSERT INTO auth_refresh_tokens(token_hash,session_id,issued_at) VALUES(%s,%s,%s)",
        (digest(raw), sid, now()),
    )
    response.set_cookie(
        COOKIE,
        raw,
        max_age=30 * 86400,
        httponly=True,
        secure=bool(os.getenv("HAND_PUBLIC_HOST")),
        samesite="strict",
        path="/api",
    )
    token = f"{sid}.{now() + 900000}"
    return {
        "success": True,
        "accessToken": token + "." + sign(token),
        "user": profile(cur, uid),
    }


def limit(key, maximum):
    with transaction() as cur:
        stamp = now()
        cur.execute(
            "INSERT INTO rate_limits(`key`,hits,reset_at) VALUES(%s,1,%s) ON DUPLICATE KEY UPDATE hits=IF(reset_at<=%s,1,hits+1), reset_at=IF(reset_at<=%s,%s,reset_at)",
            (key, stamp + 60000, stamp, stamp, stamp + 60000),
        )
        cur.execute("SELECT hits FROM rate_limits WHERE `key`=%s", (key,))
        hits = cur.fetchone()["hits"]
    if hits > maximum:
        fail("RATE_LIMIT", 429)


@router.post("/sign", status_code=201)
def register(body: dict, request: Request):
    limit("register:" + request.client.host, 25)
    name = body.get("username")
    if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_]{1,64}", name):
        fail("USERNAME_INVALID")
    hashed = new_password(body.get("password"))
    try:
        with transaction() as cur:
            cur.execute(
                "INSERT INTO all_users(account_id,username) VALUES(%s,%s)",
                (secrets.token_hex(10), name),
            )
            uid = cur.lastrowid
            cur.execute(
                "INSERT INTO auth_credentials(user_id,password_hash,updated_at) VALUES(%s,%s,%s)",
                (uid, hashed, now()),
            )
            audit(cur, uid, "auth.register", request)
    except IntegrityError:
        fail("USERNAME_TAKEN", 409)
    return {"success": True}


@router.post("/login")
def login(body: dict, request: Request, response: Response):
    session_request(request)
    limit("login:" + request.client.host, 60)
    name = body.get("username")
    if not isinstance(name, str):
        fail("BAD_CREDENTIALS", 401)
    with transaction() as cur:
        cur.execute(
            "SELECT c.* FROM auth_credentials c JOIN all_users u ON u.id=c.user_id WHERE u.username=%s FOR UPDATE",
            (name,),
        )
        row = cur.fetchone()
        if not row:
            fail("BAD_CREDENTIALS", 401)
        uid = row["user_id"]
        stamp = now()
        if (row["locked_until"] or 0) > stamp:
            fail("ACCOUNT_LOCKED", 429)
        if not matches(body.get("password"), row["password_hash"]):
            count = (
                1
                if (row["last_failed_at"] or 0) < stamp - 300000
                else row["failed_attempts"] + 1
            )
            cur.execute(
                "UPDATE auth_credentials SET failed_attempts=%s,last_failed_at=%s,locked_until=%s WHERE user_id=%s",
                (count, stamp, stamp + 300000 if count >= 5 else None, uid),
            )
            audit(cur, uid, "auth.login.failed", request)
            return JSONResponse({"code": "BAD_CREDENTIALS"}, 401)
        cur.execute(
            "UPDATE auth_credentials SET failed_attempts=0,locked_until=NULL WHERE user_id=%s",
            (uid,),
        )
        cur.execute(
            "SELECT id FROM auth_sessions WHERE user_id=%s AND revoked_at IS NULL AND idle_expires_at>%s ORDER BY last_seen_at DESC,id",
            (uid, stamp),
        )
        for old in cur.fetchall()[9:]:
            revoke(cur, old["id"], uid, "limit")
        sid = secrets.token_hex(24)
        cur.execute(
            "INSERT INTO auth_sessions(id,user_id,user_agent,ip_address,created_at,last_seen_at,expires_at,idle_expires_at) VALUES(%s,%s,%s,%s,%s,%s,%s,%s)",
            (
                sid,
                uid,
                request.headers.get("user-agent", "")[:512],
                request.client.host,
                stamp,
                stamp,
                stamp + 30 * DAY,
                stamp + 7 * DAY,
            ),
        )
        audit(cur, uid, "auth.login", request)
        return grant(cur, response, uid, sid)


def revoke(cur, sid, uid, reason):
    cur.execute(
        "UPDATE auth_sessions SET revoked_at=%s,revoked_reason=%s WHERE user_id=%s AND revoked_at IS NULL AND (id=%s OR %s IS NULL)",
        (now(), reason, uid, sid, sid),
    )
    return cur.rowcount


@router.post("/auth/refresh")
def refresh(request: Request, response: Response):
    session_request(request)
    key = digest(request.cookies.get(COOKIE, ""))
    with transaction() as cur:
        cur.execute(
            "SELECT s.*,t.used_at FROM auth_refresh_tokens t JOIN auth_sessions s ON s.id=t.session_id WHERE t.token_hash=%s FOR UPDATE",
            (key,),
        )
        row = cur.fetchone()
        stamp = now()
        if not row or row["revoked_at"] or row["idle_expires_at"] <= stamp:
            fail("INVALID_SESSION", 401)
        uid, sid = row["user_id"], row["id"]
        if row["used_at"] is not None:
            if stamp - row["used_at"] < 5000:
                fail("REFRESH_IN_PROGRESS", 409)
            revoke(cur, sid, uid, "reuse")
            return JSONResponse({"code": "INVALID_SESSION"}, 401)
        cur.execute(
            "UPDATE auth_refresh_tokens SET used_at=%s WHERE token_hash=%s",
            (stamp, key),
        )
        cur.execute(
            "UPDATE auth_sessions SET last_seen_at=%s,idle_expires_at=LEAST(expires_at,%s) WHERE id=%s",
            (stamp, stamp + 7 * DAY, sid),
        )
        return grant(cur, response, uid, sid)


@router.post("/auth/logout")
def logout(request: Request, response: Response):
    session_request(request)
    with transaction() as cur:
        cur.execute(
            "SELECT session_id,user_id FROM auth_refresh_tokens JOIN auth_sessions ON session_id=id WHERE token_hash=%s",
            (digest(request.cookies.get(COOKIE, "")),),
        )
        row = cur.fetchone()
        if row:
            revoke(cur, row["session_id"], row["user_id"], "logout")
    response.delete_cookie(COOKIE, path="/api")
    return {"success": True}


@router.get("/auth/me")
def me(uid=User):
    with transaction() as cur:
        return {"user": profile(cur, uid)}


@router.get("/auth/sessions")
def sessions(active=ActiveSession):
    with transaction() as cur:
        cur.execute(
            "SELECT id,user_agent AS userAgent,ip_address AS ipAddress,last_seen_at AS lastSeenAt,id=%s AS currentSession FROM auth_sessions WHERE user_id=%s AND revoked_at IS NULL AND idle_expires_at>%s ORDER BY last_seen_at DESC",
            (active["id"], active["user_id"], now()),
        )
        rows = cur.fetchall()
        for row in rows:
            row["current"] = bool(row.pop("currentSession"))
        return {"sessions": rows}


@router.get("/auth/audit-logs")
def logs(uid=User):
    with transaction() as cur:
        cur.execute(
            "SELECT id,event_type AS eventType,ip_address AS ipAddress,request_id AS requestId,created_at AS createdAt FROM audit_logs WHERE user_id=%s ORDER BY id DESC LIMIT 50",
            (uid,),
        )
        return {"logs": cur.fetchall()}


@router.delete("/auth/sessions/{sid}")
def end_session(sid: str, uid=User):
    with transaction() as cur:
        if not revoke(cur, sid, uid, "requested"):
            fail("NO_SESSION", 404)
    return {"success": True}


@router.post("/auth/logout-all")
def end_all(uid=User):
    with transaction() as cur:
        revoke(cur, None, uid, "logout-all")
    return {"success": True}


@router.post("/auth/password")
@router.post("/delete_account")
def credentials(body: dict, request: Request, uid=User):
    deleting = request.url.path.endswith("delete_account")
    with transaction() as cur:
        cur.execute(
            "SELECT password_hash FROM auth_credentials WHERE user_id=%s FOR UPDATE",
            (uid,),
        )
        if not matches(
            body.get("password" if deleting else "currentPassword"),
            cur.fetchone()["password_hash"],
        ):
            fail("CURRENT_PASSWORD", 403)
        if deleting:
            audit(cur, uid, "auth.delete", request)
            cur.execute("DELETE FROM all_users WHERE id=%s", (uid,))
        else:
            hashed = new_password(body.get("newPassword"))
            cur.execute(
                "UPDATE auth_credentials SET password_hash=%s,updated_at=%s WHERE user_id=%s",
                (hashed, now(), uid),
            )
            revoke(cur, None, uid, "password")
            audit(cur, uid, "auth.password", request)
    return {"success": True}


@router.post("/save_avatar")
def avatar(avatar: UploadFile, uid=User):
    data = avatar.file.read(2097153)
    if len(data) > 2097152:
        fail("AVATAR_FORMAT")
    try:
        with Image.open(io.BytesIO(data), formats=["JPEG", "PNG"]) as img:
            if img.width * img.height > 20000000:
                fail("AVATAR_FORMAT")
            file = secrets.token_hex(18) + ".png"
            ImageOps.fit(ImageOps.exif_transpose(img).convert("RGB"), (200, 200)).save(
                AVATARS / file
            )
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        fail("AVATAR_FORMAT")
    path = "/avatars/" + file
    with transaction() as cur:
        cur.execute("UPDATE all_users SET avatar_path=%s WHERE id=%s", (path, uid))
    return {"success": True, "avatarUrl": path}
