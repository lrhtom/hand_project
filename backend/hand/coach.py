"""Restricted text coaching. No shell, project access, or student record tools."""

import json
from typing import Literal

from pydantic import BaseModel, ConfigDict

from .auth import fail
from .db import HERE
from .vendor.codex import (
    FunctionDynamicToolSpec,
    InputTextDynamicToolCallOutputContentItem,
)

# Only the bilingual labels from the versioned ASL curriculum are available.
# Raw media, unreviewed motion corrections and student history never enter this module.
LABELS = {
    item["id"]: item["label"]
    for item in json.loads((HERE / "catalog.json").read_text(encoding="utf-8-sig"))[
        "vocabulary"
    ]
}
SCENES = {
    "hello": ["hello", "thanks", "bye"],
    "help": ["please", "help", "thanks"],
    "again": ["again", "please", "understand"],
}


class SceneArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    scene: Literal["hello", "help", "again"]


class TermArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")
    concept: str


def definition(name, description, schema):
    return FunctionDynamicToolSpec(
        type="function",
        name=name,
        description=description,
        input_schema=schema,
    )


term_schema = TermArgs.model_json_schema()
term_schema["properties"]["concept"]["enum"] = list(LABELS)
TOOLS = (
    definition(
        "lookup_asl_label",
        "Return a course label in English and Chinese. This does not assess any sign.",
        term_schema,
    ),
    definition(
        "practice_scene",
        "Get the ordered vocabulary targets of a practice scenario.",
        SceneArgs.model_json_schema(),
    ),
)


def provider_tools():
    return [
        {
            "type": spec.type,
            "function": {
                "name": spec.name,
                "description": spec.description,
                "parameters": spec.input_schema,
            },
        }
        for spec in TOOLS
    ]


def execute(name, arguments):
    if name == "lookup_asl_label":
        term = TermArgs.model_validate(arguments)
        if term.concept not in LABELS:
            fail("AI_INVALID_REQUEST")
        payload = {"concept": term.concept, "label": LABELS[term.concept]}
    elif name == "practice_scene":
        scene = SceneArgs.model_validate(arguments)
        payload = {"scene": scene.scene, "targets": SCENES[scene.scene]}
    else:
        fail("AI_INVALID_REQUEST")
    return InputTextDynamicToolCallOutputContentItem(
        type="inputText", text=json.dumps(payload, ensure_ascii=False)
    )


async def converse(client, url, key, model, messages, allow_tools, notify=None):
    seen = set()
    tool_ids = set()
    while True:
        payload = {"model": model, "messages": messages.copy()}
        if allow_tools and len(seen) < 4:
            payload["tools"] = provider_tools()
        if notify:
            notify("feedback" if seen else "thinking")
        response = await client.post(
            url, headers={"Authorization": "Bearer " + key}, json=payload
        )
        if response.status_code in (401, 403):
            fail("AI_AUTH_ERROR", 403)
        if response.status_code == 429:
            fail("AI_RATE_LIMIT", 429)
        response.raise_for_status()
        message = response.json()["choices"][0]["message"]
        if not isinstance(message, dict):
            fail("AI_UPSTREAM_ERROR", 502)
        requests = message.get("tool_calls")
        if not requests:
            reply = message.get("content")
            if not isinstance(reply, str) or not reply.strip() or len(reply) > 1000:
                fail("AI_UPSTREAM_ERROR", 502)
            return reply.strip(), len(seen)
        if (
            not allow_tools
            or not isinstance(requests, list)
            or len(seen) + len(requests) > 4
        ):
            fail("AI_TOOL_LIMIT", 502)
        accepted = []
        results = []
        for call in requests:
            if not isinstance(call, dict) or call.get("type") != "function":
                fail("AI_INVALID_REQUEST")
            call_id = call["id"]
            if (
                not isinstance(call_id, str)
                or not 1 <= len(call_id) <= 128
                or call_id in tool_ids
            ):
                fail("AI_INVALID_REQUEST")
            tool_ids.add(call_id)
            name = call["function"]["name"]
            raw = call["function"]["arguments"]
            if not isinstance(raw, str) or len(raw) > 512:
                fail("AI_INVALID_REQUEST")
            args = json.loads(raw)
            fingerprint = json.dumps([name, args], sort_keys=True)
            if fingerprint in seen:
                fail("AI_TOOL_LIMIT", 502)
            seen.add(fingerprint)
            output = execute(name, args)
            if notify:
                notify("tool", name)
            accepted.append(
                {
                    "id": call_id,
                    "type": "function",
                    "function": {"name": name, "arguments": raw},
                }
            )
            results.append(
                {"role": "tool", "tool_call_id": call_id, "content": output.text}
            )
        messages.append({"role": "assistant", "content": None, "tool_calls": accepted})
        messages.extend(results)
