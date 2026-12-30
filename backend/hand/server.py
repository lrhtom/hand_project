"""Sign Language Studio API and web application."""

import asyncio
import logging
import os
import re
import secrets
from contextlib import asynccontextmanager, suppress
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pymysql.err import OperationalError

from . import auth, coaching_runs, community, learning, moderation, study
from .auth import User, fail, limit
from .coach import converse
from .db import ROOT, transaction


async def daily_backups():
    from .backup import backup_if_due

    while True:
        try:
            await asyncio.to_thread(backup_if_due)
        except Exception:
            logging.getLogger(__name__).exception("Scheduled backup failed")
        await asyncio.sleep(1800)


@asynccontextmanager
async def lifespan(app):
    job = None
    if os.getenv("HAND_AUTOBACKUP") == "1" and os.getenv("HAND_TEST_DATABASE") != "1":
        job = asyncio.create_task(daily_backups())
    try:
        yield
    finally:
        if job:
            job.cancel()
            with suppress(asyncio.CancelledError):
                await job


app = FastAPI(
    lifespan=lifespan,
    title="Sign Language Studio",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=["localhost", "127.0.0.1", "testserver"]
    + ([os.environ["HAND_PUBLIC_HOST"]] if os.getenv("HAND_PUBLIC_HOST") else []),
)
for module in [auth, learning, community, study, coaching_runs, moderation]:
    app.include_router(module.router)


@app.exception_handler(HTTPException)
async def error(request: Request, exc: HTTPException):
    return JSONResponse({"code": exc.detail}, status_code=exc.status_code)


@app.exception_handler(RequestValidationError)
async def invalid(request: Request, exc: RequestValidationError):
    return JSONResponse({"code": "INVALID_REQUEST"}, status_code=422)


@app.exception_handler(OperationalError)
async def unavailable(request: Request, exc: OperationalError):
    return JSONResponse({"code": "DATABASE_UNAVAILABLE"}, status_code=503)


@app.middleware("http")
async def trace(request: Request, call_next):
    request.state.trace = secrets.token_hex(12)
    response = await call_next(request)
    response.headers["X-Request-Id"] = request.state.trace
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/v1/ops")
def operations_status(uid=User):
    from .backup import age_seconds
    from .operations import RedisError, cache, metrics, namespace, secret

    with transaction() as cur:
        if not moderation.is_moderator(cur, uid):
            fail("FORBIDDEN", 403)
    data = metrics()
    data["backupAgeSeconds"] = age_seconds()
    try:
        data["relayAlive"] = bool(secret and cache.get(namespace + ":relay"))
    except RedisError:
        data["relayAlive"] = False
    return data


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/ready")
def ready():
    with transaction() as cur:
        cur.execute("SELECT COUNT(*) n FROM hand_catalog WHERE section='vocabulary'")
        if cur.fetchone()["n"] < 15:
            fail("CATALOG_UNAVAILABLE", 503)
    return {"ok": True}


providers = {
    "openai": ("https://api.openai.com/v1/chat/completions", "gpt-4o-mini"),
    "deepseek": ("https://api.deepseek.com/chat/completions", "deepseek-chat"),
}


@app.post("/api/ai/sparring")
async def sparring_endpoint(body: dict, uid=User):
    return await sparring(body, uid)


async def sparring(body, uid, notify=None):
    if body.get("confirmed") is not True:
        fail("AI_CONFIRMATION_REQUIRED", 403)
    await asyncio.to_thread(limit, f"coach:{uid}", 30)
    provider = body.get("provider")
    if not isinstance(provider, str) or provider not in providers:
        fail("AI_INVALID_REQUEST")
    url, default = providers[provider]
    key = body.get("apiKey")
    if not isinstance(key, str) or not re.fullmatch("[!-~]{8,512}", key):
        fail("AI_KEY_REQUIRED")
    mode = body.get("mode", "chat")
    model = body.get("model") or default
    if not isinstance(model, str) or not re.fullmatch(
        r"[A-Za-z0-9._:/-]{1,100}", model
    ):
        fail("AI_INVALID_REQUEST")
    if mode == "translate":
        text = body.get("text")
        if not isinstance(text, str) or not 1 <= len(text.strip()) <= 500:
            fail("AI_INVALID_REQUEST")
        prompt = "Convert this text to simple English for a word-by-word demonstration. Return only the English text."
        messages = [{"role": "user", "content": text}]
    elif mode == "chat":
        history = body.get("messages")
        if not isinstance(history, list) or not 1 <= len(history) <= 20:
            fail("AI_INVALID_REQUEST")
        messages = []
        for item in history:
            if (
                not isinstance(item, dict)
                or item.get("role") not in ("user", "assistant")
                or not isinstance(item.get("content"), str)
                or not 1 <= len(item["content"].strip()) <= 1000
            ):
                fail("AI_INVALID_REQUEST")
            messages.append({"role": item["role"], "content": item["content"]})
        prompt = "You are a conversation partner for beginner ASL learners. Reply in one or two short English sentences. You see text only. Never assess movements or score a learner."
    else:
        fail("AI_INVALID_REQUEST")
    scenarios = {
        "hello": "Greet a new acquaintance.",
        "again": "Repeat the last short greeting slowly in simple words.",
        "help": "Offer help to the learner.",
    }
    if mode == "chat":
        prompt += " " + scenarios.get(str(body.get("scenario", "")), "")
        focus = body.get("focus")
        if isinstance(focus, str) and focus in coaching_runs.LABELS:
            prompt += (
                " Include the practice word " + coaching_runs.LABELS[focus]["en"] + "."
            )
    try:
        async with (
            asyncio.timeout(15),
            httpx.AsyncClient(timeout=14, trust_env=False) as client,
        ):
            reply, calls = await converse(
                client,
                url,
                key,
                model,
                [{"role": "system", "content": prompt}] + messages,
                allow_tools=mode == "chat",
                notify=notify,
            )
            return {
                "reply": reply,
                "model": model,
                "provider": provider,
                "toolCalls": calls,
            }
    except (TimeoutError, httpx.HTTPError, ValueError, IndexError, TypeError, KeyError):
        fail("AI_UPSTREAM_ERROR", 502)


app.mount("/avatars", StaticFiles(directory=auth.AVATARS), name="avatars")
web = Path(os.environ.get("HAND_DIST", ROOT / "frontend/web/dist-hand")).resolve()


@app.get("/{path:path}")
def student_page(path: str):
    if path.startswith("api/"):
        fail("NOT_FOUND", 404)
    resource = (web / path).resolve()
    if not resource.is_relative_to(web) or any(
        part.startswith(".") for part in Path(path).parts
    ):
        fail("NOT_FOUND", 404)
    if resource.is_file():
        return FileResponse(resource)
    if "." in Path(path).name:
        fail("NOT_FOUND", 404)
    if not (web / "index.html").exists():
        fail("BUILD_REQUIRED", 503)
    return FileResponse(web / "index.html")
