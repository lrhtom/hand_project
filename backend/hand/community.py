import json

from fastapi import APIRouter, Request

from .auth import User, audit, fail
from .db import transaction
from .learning import lock_user
from .moderation import is_moderator

router = APIRouter(prefix="/api")


@router.get("/get_people_count")
def count():
    with transaction() as cur:
        cur.execute("SELECT COUNT(*) AS count FROM all_users")
        return {"success": True, **cur.fetchone()}


@router.get("/daily_quiz")
@router.get("/get_marathon_quiz")
def quizzes(request: Request, uid=User):
    with transaction() as cur:
        daily = request.url.path.endswith("daily_quiz")
        fields = (
            "*"
            if daily
            else "id,question,option_a optionA,option_b optionB,option_c optionC,option_d optionD,UPPER(correct_answer) correctAnswer,difficulty,category"
        )
        cur.execute(
            f"SELECT {fields} FROM sign_language_quiz ORDER BY RAND() LIMIT %s",
            (5 if daily else 30,),
        )
        return {"success": True, "data": cur.fetchall()}


@router.get("/get_marathon")
def history(uid=User):
    with transaction() as cur:
        cur.execute(
            "SELECT user_id AS id,username,correct_answers,created_at FROM marathon_ranking ORDER BY correct_answers DESC,created_at LIMIT 100"
        )
        return {"success": True, "data": cur.fetchall()}


@router.post("/submit_marathon_ranking")
def submit_history(uid=User):
    # Rankings are now computed only from verified rounds.
    fail("SERVER_SCORING_ONLY", 410)


@router.get("/get_comment")
def comments(uid=User):
    with transaction() as cur:
        cur.execute(
            """SELECT c.*,u.avatar_path,u.account_id AS author_account_id,
          r.reporter IS NOT NULL AS reported FROM comments c
          LEFT JOIN all_users u ON c.user_id=u.id
          LEFT JOIN comment_decisions d ON d.comment_id=c.id
          LEFT JOIN comment_reports r ON r.comment_id=c.id AND r.reporter=%s
          WHERE COALESCE(d.hidden,0)=0 ORDER BY c.publish_date DESC,c.id DESC""",
            (uid,),
        )
        return {
            "success": True,
            "data": cur.fetchall(),
            "moderator": is_moderator(cur, uid),
        }


@router.post("/add_comment", status_code=201)
def add(body: dict, uid=User):
    payload = body.get("data")
    text = payload.get("content") if isinstance(payload, dict) else None
    if not isinstance(text, str) or not text.strip() or len(text) > 2000:
        fail("COMMENT_INVALID")
    with transaction() as cur:
        cur.execute(
            "INSERT INTO comments(user_id,name,content) SELECT id,username,%s FROM all_users WHERE id=%s",
            (text.strip(), uid),
        )
    return {"success": True}


@router.get("/get_all_shop_item")
def shop(uid=User):
    with transaction() as cur:
        cur.execute("SELECT * FROM products WHERE is_active=1 ORDER BY id")
        return {"success": True, "data": cur.fetchall()}


def receipt(row):
    return {
        "success": True,
        "id": row["id"],
        "orderId": row["id"],
        "currency": row["balance_after"],
        "totalPrice": row["total_cents"] / 100,
        "createdAt": row["created_at"],
        "items": json.loads(row["contents"])["items"],
    }


@router.get("/shop/orders")
def orders(uid=User):
    with transaction() as cur:
        cur.execute(
            "SELECT * FROM shop_orders WHERE user_id=%s ORDER BY id DESC LIMIT 50",
            (uid,),
        )
        return {"success": True, "orders": [receipt(r) for r in cur.fetchall()]}


@router.post("/buy_thing")
def buy(body: dict, request: Request, uid=User):
    data = body.get("data")
    if not isinstance(data, dict):
        fail("INVALID_CART")
    key = data.get("requestKey", body.get("requestKey"))
    items = data.get("items")
    if (
        not isinstance(key, str)
        or not 1 <= len(key) <= 191
        or not isinstance(items, list)
        or not 1 <= len(items) <= 100
    ):
        fail("INVALID_CART")
    cart = {}
    for line in items:
        if not isinstance(line, dict):
            fail("INVALID_CART")
        product_id, quantity = line.get("id"), line.get("quantity")
        if (
            type(product_id) != int
            or not 0 < product_id < 2**63
            or product_id in cart
            or type(quantity) != int
            or not 1 <= quantity <= 100
        ):
            fail("INVALID_CART")
        cart[product_id] = quantity
    requested = [{"id": i, "quantity": cart[i]} for i in sorted(cart)]
    with transaction() as cur:
        lock_user(cur, uid)
        cur.execute(
            "SELECT * FROM shop_orders WHERE user_id=%s AND request_key=%s", (uid, key)
        )
        previous = cur.fetchone()
        if previous:
            if json.loads(previous["contents"])["requested"] != requested:
                fail("ORDER_CONFLICT", 409)
            return receipt(previous)
        total = 0
        purchased = []
        for line in requested:
            cur.execute(
                "SELECT * FROM products WHERE id=%s AND is_active=1 FOR UPDATE",
                (line["id"],),
            )
            product = cur.fetchone()
            if not product or (product["stock_quantity"] or 0) < line["quantity"]:
                fail("STOCK", 409)
            cents = int(product["price"] * 100)
            total += cents * line["quantity"]
            purchased.append({**line, "name": product["name"], "unitCents": cents})
        cur.execute("SELECT currency FROM all_users WHERE id=%s", (uid,))
        balance = int(cur.fetchone()["currency"] * 100) - total
        if balance < 0:
            fail("BALANCE", 409)
        cur.execute("UPDATE all_users SET currency=%s/100 WHERE id=%s", (balance, uid))
        for line in requested:
            cur.execute(
                "UPDATE products SET stock_quantity=stock_quantity-%s WHERE id=%s",
                (line["quantity"], line["id"]),
            )
        cur.execute(
            "INSERT INTO shop_orders(user_id,request_key,contents,total_cents,balance_after) VALUES(%s,%s,%s,%s,%s/100)",
            (
                uid,
                key,
                json.dumps({"requested": requested, "items": purchased}),
                total,
                balance,
            ),
        )
        order = cur.lastrowid
        audit(cur, uid, "shop.order.created", request)
        cur.execute("SELECT * FROM shop_orders WHERE id=%s", (order,))
        return receipt(cur.fetchone())
