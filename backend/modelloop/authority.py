"""What a caller of the AI tools may do (annotation's agent_app/authority.py, its step 24 design
3.2): one pure function, reading neither the database nor the request.

A worker is bound by the server, in the MCP connection's headers it cannot change, to one place
and one chat (its CLI is kept for the chat): it sees and calls only its own tools, and every
experiment it names is that one. The reception is the library's: bound to the experiment the
person has open on the right, or to none; it reads the library and proposes the library's
decisions (making an experiment), and works in the experiment it is bound to, or else in the
experiment a call names, as an experiment's worker does. The API (no agent headers) keeps
everything.
"""

from dataclasses import dataclass

from .actions import DECISIONS
from .agents import AGENTS
from .mcp_general import GENERAL
from .object_types import LIBRARY_TYPES


def library_read(tool, args):
    """What the library's worker reads with no experiment open: the library's types."""
    return tool == "read" and args.get("type") in LIBRARY_TYPES


@dataclass(frozen=True)
class Caller:
    kind: str  # "agent" or "person"
    agent: str | None = None
    experiment_id: str | None = None
    chat_id: int | None = None


@dataclass(frozen=True)
class Allowed:
    args: dict
    # The experiment the call is of: the worker's own, or the one it named; None for none.
    experiment_id: str | None = None


@dataclass(frozen=True)
class Denied:
    code: str
    message: str


def caller_of(headers):
    """The caller as the server bound it."""
    agent = headers.get("x-modelloop-agent")
    if agent is None:
        return Caller("person")
    return Caller(
        "agent",
        agent=agent,
        experiment_id=headers.get("x-modelloop-experiment") or None,
        chat_id=int(headers["x-modelloop-chat"])
        if (headers.get("x-modelloop-chat") or "").isdigit()
        else None,
    )


def tools_of(caller, general):
    """The tools a caller sees in tools/list."""
    if caller.kind != "agent":
        return dict(general)
    allowed = AGENTS[caller.agent].tools if caller.agent in AGENTS else ()
    return {name: spec for name, spec in general.items() if name in allowed}


def permit(caller, tool, args):
    """Allowed (with the arguments to use) or Denied. args is the tool's raw input."""
    if caller.kind != "agent":
        return Allowed(dict(args))
    if caller.agent not in AGENTS:
        return Denied("agent_scope", "No such worker")
    if tool not in AGENTS[caller.agent].tools:
        return Denied("agent_tool", f"{tool} is not one of this worker's tools")
    proposed = DECISIONS.get(args.get("tool")) if tool == "proposal_make" else None
    # What a worker may do by its place: the library's worker the library's decisions and
    # reads, an experiment's worker its experiment's.
    library = AGENTS[caller.agent].place == "library"
    if proposed is not None and proposed.scope == "library":
        if not library:
            return Denied(
                "library_decision",
                f"{args.get('tool')} is a decision of the library: the library's worker's",
            )
        return Allowed(
            {k: v for k, v in args.items() if k != "experiment_id"},
            caller.experiment_id,
        )
    given = _named_experiment(tool, args)
    bound = caller.experiment_id
    if not bound:
        if library and library_read(tool, args):
            return Allowed(dict(args))
        # The library's worker works in the experiment a call names, as an experiment's
        # worker in its own.
        bound = given if library else None
        if not bound:
            return Denied(
                "agent_scope",
                "This is of one experiment: name it (experiment_id)"
                if library
                else "This worker is not bound to an experiment",
            )
    if given not in (None, bound):
        return Denied(
            "agent_scope",
            f"This work is bound to experiment {bound}; another experiment is another"
            " worker's",
        )
    fixed = dict(args)
    # A tool that names an experiment names this one.
    if "experiment_id" in GENERAL[tool].input.model_fields:
        fixed["experiment_id"] = bound
    if tool == "proposal_make":
        inner = dict(fixed.get("args") or {})
        if inner.get("experiment_id") not in (None, bound):
            return Denied("agent_scope", "A proposal of another experiment")
    return Allowed(fixed, bound)


def _named_experiment(tool, args):
    """The experiment a call names: its experiment_id, or the experiment read."""
    if tool == "read" and args.get("type") == "experiment" and args.get("id"):
        return args.get("id")
    if tool == "proposal_make":
        return args.get("experiment_id") or (args.get("args") or {}).get(
            "experiment_id"
        )
    return args.get("experiment_id")
