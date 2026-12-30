"""Subset extracted from OpenAI Codex under Apache-2.0.

Upstream openai/codex, commit cc8ab2ea5654c15673ca3095fee461c88429a0c3
sdk/python/src/openai_codex/generated/v2_all.py, lines 1374-1381 and 1446-1461.
Changed here: keep just the two standalone declarations and their imports.
See LICENSE and NOTICE in this directory.
"""
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class InputTextDynamicToolCallOutputContentItem(BaseModel):
    model_config = ConfigDict(
        populate_by_name=True,
    )
    text: str
    type: Annotated[
        Literal["inputText"], Field(title="InputTextDynamicToolCallOutputContentItemType")
    ]


class FunctionDynamicToolSpec(BaseModel):
    model_config = ConfigDict(
        populate_by_name=True,
    )
    defer_loading: Annotated[bool | None, Field(alias="deferLoading")] = None
    description: str
    input_schema: Annotated[Any, Field(alias="inputSchema")]
    name: str
    output_schema: Annotated[
        Any | None,
        Field(
            alias="outputSchema",
            description="JSON Schema for the `structuredContent` payload. Supply this for tools that return `structuredContent` on success and `errorMessage` on failure in Code Mode.",
        ),
    ] = None
    type: Annotated[Literal["function"], Field(title="FunctionDynamicToolSpecType")]
