"""The result envelope every MCP tool returns (annotation's agent_app/mcp_schemas.py; its inputs of
an image run's worker and the views it was shown are annotation's own and not here).
"""

from typing import Literal

from pydantic import Field

from .errors import Model


class ToolError(Model):
    code: str = Field(description="Original API error code or an MCP-side code.")
    message: str = Field(description="Failure and recovery context.")
    details: dict = Field(default_factory=dict, description="API error details.")


class Envelope(Model):
    ok: bool = Field(description="True only when the whole operation succeeded.")
    save_status: Literal["not_attempted", "saved", "unknown"] = Field(
        description="saved: the write committed, even if a later step failed; not_attempted:"
        " nothing was written; unknown: read state before retrying a write."
    )
    data: dict | None = Field(None, description="Result of the operation.")
    error: ToolError | None = Field(None, description="Structured failure.")
    next_actions: list[str] = Field(description="Tool names to use next.")
