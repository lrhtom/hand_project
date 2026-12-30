"""In-page moderation. Only configured account IDs can resolve reports."""

import os
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, StrictBool

from .auth import User, audit, fail, limit
from .db import transaction

router = APIRouter(prefix="/api/v1/community")


def is_moderator(cur, uid):
    allowed = {
        s.strip() for s in os.getenv("HAND_MODERATORS", "").split(",") if s.strip()
    }
    cur.execute("SELECT account_id FROM all_users WHERE id=%s", (uid,))
    row = cur.fetchone()
    return bool(row and row["account_id"] in allowed)


class Report(BaseModel):
    reason: Literal["spam", "abuse", "other"]


@router.post("/{comment_id}/report")
def report(comment_id: int, body: Report, uid=User):
    limit(f"report:{uid}", 20)
    with transaction() as cur:
        cur.execute(
            "SELECT user_id FROM comments WHERE id=%s FOR UPDATE", (comment_id,)
        )
        comment = cur.fetchone()
        if not comment or comment["user_id"] == uid:
            fail("COMMENT_INVALID")
        cur.execute(
            """INSERT INTO comment_reports(comment_id,reporter,reason)
            VALUES(%s,%s,%s) ON DUPLICATE KEY UPDATE reason=%s""",
            (comment_id, uid, body.reason, body.reason),
        )
    return {"reported": True}


@router.get("/reports")
def queue(uid=User):
    with transaction() as cur:
        if not is_moderator(cur, uid):
            fail("FORBIDDEN", 403)
        cur.execute(
            """SELECT c.id,c.content,d.hidden,COUNT(r.reporter) AS reports,
            GROUP_CONCAT(DISTINCT r.reason ORDER BY r.reason) AS reasons
            FROM comments c LEFT JOIN comment_reports r ON c.id=r.comment_id
            LEFT JOIN comment_decisions d ON d.comment_id=c.id
            WHERE c.user_id IS NULL OR c.user_id<>%s
            GROUP BY c.id,c.content,d.hidden,d.decided_at
            HAVING d.hidden=1 OR MAX(r.created_at)>COALESCE(d.decided_at,'1970-01-01')
            ORDER BY reports DESC,c.id DESC""",
            (uid,),
        )
        return cur.fetchall()


class Decision(BaseModel):
    hidden: StrictBool


@router.put("/{comment_id}/decision")
def decide(comment_id: int, body: Decision, request: Request, uid=User):
    with transaction() as cur:
        if not is_moderator(cur, uid):
            fail("FORBIDDEN", 403)
        cur.execute(
            "SELECT user_id FROM comments WHERE id=%s FOR UPDATE", (comment_id,)
        )
        row = cur.fetchone()
        if not row or row["user_id"] == uid:
            fail("COMMENT_INVALID")
        cur.execute("SELECT 1 FROM comment_reports WHERE comment_id=%s", (comment_id,))
        if not cur.fetchone():
            fail("COMMENT_INVALID")
        cur.execute(
            """INSERT INTO comment_decisions VALUES(%s,%s,%s,UTC_TIMESTAMP(6))
            ON DUPLICATE KEY UPDATE hidden=%s,reviewer=%s,decided_at=UTC_TIMESTAMP(6)""",
            (comment_id, body.hidden, uid, body.hidden, uid),
        )
        action = "hide" if body.hidden else "allow"
        audit(cur, uid, f"comment.{action}.{comment_id}", request)
    return {"hidden": body.hidden}
