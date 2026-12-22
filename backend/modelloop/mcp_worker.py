"""/mcp: the AI's tools (annotation's agent_app/mcp_worker.py; the tools of an image run's worker
are annotation's own and not here). A tool calls the HTTP API of the same app in process, with
the place and chat the server gave the worker's CLI in the headers.
"""

import base64
import json
import logging
import time
from contextlib import asynccontextmanager

import anyio
import httpx
from mcp import types
from mcp.server import CacheHint, Server
from pydantic import ValidationError

from . import agent_calls, authority, config, figures
from .actions import DECISIONS
from .errors import ApiError
from .mcp_general import GENERAL, NEXT, Looked, kept_in_place, run_tool
from .mcp_schemas import Envelope, ToolError
from .settings import read_settings, tool_time_limit

logger = logging.getLogger("modelloop.mcp")
MCP_BODY_LIMIT = 16 * 1024 * 1024
# One map for every caller (the SDK gives one text to all): each sees only its own tools in
# tools/list.
INSTRUCTIONS = """Modelloop: experiments that train and evaluate image models. Two kinds of caller:
- A worker of an experiment or the library (proposal_make among its tools): read freely, write
  notes, and make every decision (a plan changed, an experiment made) ready with proposal_make; a
  person decides it. Things are read by type and conditions (read); start from read type
  experiment (at the library: every experiment).
- Any other caller: the decision tools are called directly.
Never blindly resend a write whose outcome is unknown."""


def _http_error(exc, out, committed):
    try:
        details = exc.response.json().get("error", {})
    except ValueError:
        details = {}
    code = details.get("code", "api_unavailable")
    if out["save_status"] == "unknown":
        if 400 <= exc.response.status_code < 500:
            # This write was refused; earlier writes of the same call stay saved.
            out["save_status"] = "saved" if committed else "not_attempted"
        else:
            code = "save_failed"
    return ToolError(
        code=code,
        message=details.get("message", "HTTP API rejected the operation"),
        details={"http_status": exc.response.status_code, **details.get("details", {})},
    )


# What to do instead when a call was refused (annotation's issue #3 U-07: a refusal said
# only no).
INSTEAD = {
    "invalid_input": "Correct the arguments using error.message and error.details, then call again",
    "library_decision": "Hand the request to the reception (answer kind=handoff): making an"
    " experiment is the library's",
    "not_found": "Read what exists now (read) and name it by its id or name",
}


def instead(tool, code):
    """The next actions of a refused call: the way that is open instead, if there is one."""
    if code == "agent_tool":
        if tool in DECISIONS:
            return [
                (
                    f"Make it ready for the person: proposal_make(tool={tool}, args=…), with"
                    f" {tool}'s own arguments"
                )
            ]
        return ["This worker cannot do it: tell the person, who can"]
    return [INSTEAD[code]] if code in INSTEAD else []


def annotations(name, tool):
    """The MCP hints of a tool, by its kind (annotation's issue #3 U-12): only reading is read-only and idempotent; a decision that removes,
    stops or overwrites is destructive."""
    return types.ToolAnnotations(
        read_only_hint=tool.kind == "read",
        destructive_hint=tool.kind == "decision" and DECISIONS[name].destructive,
        idempotent_hint=tool.kind == "read",
        open_world_hint=False,
    )


def create_mcp_app(owner):
    """The MCP app; owner is the FastAPI app whose HTTP API the tools call."""

    @asynccontextmanager
    async def lifespan(server):
        transport = httpx.ASGITransport(app=owner)
        async with httpx.AsyncClient(
            transport=transport, base_url=config.INSIDE, timeout=None
        ) as http:
            yield http

    async def list_tools(ctx, params):
        headers = ctx.request.headers if ctx.request is not None else {}
        tools = authority.tools_of(authority.caller_of(headers), GENERAL)
        return types.ListToolsResult(
            tools=[
                types.Tool(
                    name=name,
                    description=tool.description,
                    input_schema=tool.input.model_json_schema(),
                    output_schema=Envelope.model_json_schema(),
                    annotations=annotations(name, tool),
                )
                for name, tool in tools.items()
            ]
        )

    async def call_tool(ctx, params):
        headers = ctx.request.headers if ctx.request is not None else {}
        caller = authority.caller_of(headers)
        began = time.monotonic()
        job = None
        forward = {"X-Actor": "ai"}
        if caller.kind == "agent":
            # What the API should know of the worker: which worker and job made a proposal.
            # The job is the answer going in the worker's chat now (its CLI is the chat's, kept
            # across answers).
            job = owner.state.jobs.answer_in(caller.agent, caller.chat_id)
            forward.update(
                {
                    "X-Modelloop-Agent": caller.agent,
                    "X-Modelloop-Experiment": caller.experiment_id or "",
                    "X-Modelloop-Job": job or "",
                }
            )
        out = {"save_status": "not_attempted", "data": None}
        error = None
        sheets = []  # images given with the data (look)

        async def request(method, path, allow=(), **kwargs):
            """An HTTP API call; statuses in allow are returned instead of raised."""
            await anyio.lowlevel.checkpoint()
            response = await ctx.lifespan_context.request(
                method, kept_in_place(path), headers=forward, **kwargs
            )
            if response.status_code not in allow:
                response.raise_for_status()
            return response

        committed = []

        async def write(method, path, **kwargs):
            out["save_status"] = "unknown"
            response = await request(method, path, **kwargs)
            out["save_status"] = "saved"
            committed.append(path)
            return response

        try:
            if params.name not in GENERAL:
                raise ValueError("Unknown tool; call tools/list")
            decided = authority.permit(caller, params.name, params.arguments or {})
            if isinstance(decided, authority.Denied):
                raise ApiError(403, decided.code, decided.message)
            args = GENERAL[params.name].input.model_validate(decided.args)
            limit = tool_time_limit(read_settings(owner.state.db))
            with anyio.fail_after(limit) as scope:
                done = await run_tool(params.name, args, request, write)
                if isinstance(done, Looked):
                    if done.cells:
                        png = await anyio.to_thread.run_sync(
                            figures.render_sheet,
                            owner.state.db,
                            config.VAR,
                            args.experiment_id,
                            done.cells,
                        )
                        sheets = [png] if png else []
                    done = done.data
                elif params.name == "read" and args.type == "agent_call":
                    # Replay only the call whose full answer was returned. A listing,
                    # a miss or a failed integrity check does not expose any sheets.
                    records = [done] if args.id else done["items"]
                    for record in records:
                        if "given" not in record or not record.get("sheets"):
                            continue
                        for index in range(record["sheets"]):
                            path = agent_calls.sheet(
                                owner.state.db, args.experiment_id, record["id"], index
                            )
                            try:
                                png = (
                                    await anyio.Path(path).read_bytes()
                                    if path
                                    else None
                                )
                            except FileNotFoundError:
                                png = None
                            if not png:
                                record.setdefault("missing_sheets", []).append(index)
                            else:
                                record.setdefault("included_sheets", []).append(index)
                                sheets.append(png)
                if (
                    GENERAL[params.name].kind == "read"
                    and anyio.current_time() >= scope.deadline
                ):
                    raise TimeoutError
                out["data"] = done
        except ApiError as exc:
            error = ToolError(code=exc.code, message=exc.message, details=exc.details)
        except ValidationError as exc:
            error = ToolError(
                code="invalid_input"
                if out["save_status"] == "not_attempted"
                else "internal_error",
                message="Request or API response does not match its schema",
                details={
                    "issues": [
                        {
                            "location": list(e["loc"]),
                            "type": e["type"],
                            "message": e["msg"],
                        }
                        for e in exc.errors()
                    ]
                },
            )
        except httpx.HTTPStatusError as exc:
            error = _http_error(exc, out, committed)
        except TimeoutError:
            sheets = []
            error = ToolError(
                code="timeout",
                message="Operation exceeded its time limit; check saved state before"
                " retrying a write",
            )
        except ValueError as exc:
            error = ToolError(code="invalid_input", message=str(exc))
        except Exception:
            logger.exception("MCP operation failed")
            error = ToolError(
                code="internal_error",
                message="Operation failed; check saved state before retrying a write",
            )
        actions = NEXT.get(params.name, [])
        if (
            error is None
            and params.name == "thought_write"
            and isinstance(out["data"], dict)
            and out["data"].get("assessment_issue")
        ):
            actions = [
                "Saved with an evidence gap. Read trial_path for the test trial. Check the original criteria, then correct the judgment in a new write or explain what remains unresolved."
            ]
        if (
            error is None
            and params.name == "proposal_make"
            and isinstance(out["data"], dict)
            and out["data"].get("tool") == "trial_run"
            and out["data"].get("state") == "applied"
        ):
            actions = [
                "The server started the trial. Answer now and end this turn. Do not poll, sleep or propose it again. On the next turn check the runs and read trial_path before judging."
            ]
        if error is not None and out["save_status"] != "unknown":
            actions = instead(params.name, error.code) or actions
            if (
                error.code == "timeout"
                and params.name == "read"
                and (params.arguments or {}).get("type")
                in ("trial_facts", "figure", "trial_compare")
            ):
                actions = [
                    "Read trial_facts with where={trial: N, records_only: true} for each trial separately. This omits checkpoint scores and individual mistakes.",
                    "For a required checkpoint, read one trials_curve figure at a time. Keep the hypothesis open if that evidence is missing.",
                ]
        if out["save_status"] == "unknown":
            actions = ["Read what was written before retrying; never blindly resend"]
        if not isinstance(out["data"], dict | None):
            out["data"] = {"items": out["data"]}
        structured = Envelope(
            ok=error is None, error=error, next_actions=actions, **out
        ).model_dump(mode="json")
        if caller.kind == "agent":
            agent_calls.keep(
                owner.state.db,
                caller,
                job,
                params.name,
                params.arguments,
                structured,
                sheets,
                (time.monotonic() - began) * 1000,
            )
        return types.CallToolResult(
            content=[
                types.TextContent(
                    type="text", text=json.dumps(structured, ensure_ascii=False)
                ),
                *(
                    types.ImageContent(
                        type="image",
                        data=base64.b64encode(png).decode(),
                        mime_type="image/png",
                    )
                    for png in sheets
                ),
            ],
            structured_content=structured,
            is_error=error is not None,
        )

    server = Server(
        "modelloop",
        version="1",
        instructions=INSTRUCTIONS,
        on_list_tools=list_tools,
        on_call_tool=call_tool,
        lifespan=lifespan,
        cache_hints={
            "server/discover": CacheHint(ttl_ms=300000, scope="public"),
            "tools/list": CacheHint(ttl_ms=300000, scope="private"),
        },
    )
    return server.streamable_http_app(
        streamable_http_path="/mcp",
        stateless_http=True,
        json_response=False,
        max_request_body_size=MCP_BODY_LIMIT,
    )
