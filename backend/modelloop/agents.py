"""The workers (annotation's agent_app/agents.py, its step 24 design 3.1): each a setting, not a
process (its icon, tools and rules); their states are computed from jobs, proposals and questions,
never stored.

Two workers, as annotation's: the library's reception, and in an experiment its steward, who looks
at the data, the model and the results, tries trials within what is left to it and proposes the
rest with what it looked at (definition 4, 6). What guards the records is the same for both: the
experiment bound in the headers, every decision a box a person decides, no shell.
"""

from dataclasses import dataclass
from typing import Literal

from fastapi import APIRouter, Request

from .errors import not_found
from .experiments import experiment_row
from .jobs import ANSWERS, active_jobs, bound_answers
from .mcp_general import GENERAL

router = APIRouter(prefix="/v1")

KEEP_WORDS = (
    "There is one choice at a time per conversation. When making new proposals, put the"
    " ids from context.chat_proposals still wanted alongside them in keep. For example,"
    " when asked for B as well as A, keep A. The screen moves those proposals before the"
    " new ones and withdraws the rest. Never mix a question with new proposals. A new"
    " question withdraws all earlier proposals. In every other case use keep=[]: an"
    " explanation alone changes nothing. The screen numbers"
    " the choices, including all and none. Never execute or remake pending proposals on"
    " a written request, even 'do both'. Give the waiting ids in boxes so the screen shows"
    " the same set again, and ask the person to choose by number or button. Leave boxes"
    " empty for an explanation alone."
)


# What every worker does with a request that is not this app's work, the same for every worker
# (annotation's definition 69).
NOT_HERE_WORDS = (
    "A request that is not about this app's work (its experiments, snapshots, models, trials,"
    " training, evaluations, its settings, or how to use it), such as general knowledge, the"
    " weather, writing code for something else, recommendations or other services: kind=answer, one short sentence that you are this"
    " app's worker and do not take it here, then one or two requests the person can make of you"
    " here, as they would write them. Do not answer it, even when you could."
)


# What every worker may call: every tool that reads, writes a note or proposes a decision; never
# a decision itself (a person decides it). The same for every worker: what each reads is its
# place's (authority).
TOOLS = tuple(
    name for name, tool in GENERAL.items() if tool.kind in ("read", "write", "propose")
)


@dataclass(frozen=True)
class Agent:
    """A worker: a role in a place. Its place is the library (its chats and lines have no
    experiment) or an experiment; kinds are the answers it gives (open: a place opened on the
    right, the library's; an experiment's worker shows a set of things instead)."""

    key: str
    icon: str
    tools: tuple
    place: str
    kinds: tuple
    # What it is for, and so whom a request goes to, in one line.
    does: str


AGENTS = {
    # The library's: it makes experiments, new or variations of another, and reads snapshots.
    "reception": Agent(
        "reception",
        "受",
        TOOLS,
        "library",
        ("answer", "question", "handoff", "open"),
        "the library's: makes experiments (new from a snapshot, or a variation of another that"
        " keeps its goal, measure and snapshot) and tells what snapshots there are",
    ),
    # An experiment's: it looks, judges and tries within what is left to it (definition 5).
    "steward": Agent(
        "steward",
        "担",
        TOOLS,
        "experiment",
        ("answer", "question", "handoff"),
        "the experiment's: looks at its data, model and results, tries trials within what is"
        " left to it, and proposes the rest (the plan, adopting a trial, asking annotation) with"
        " what it looked at",
    ),
}
ORDER = list(AGENTS)
# A worker named in an input (the keys of AGENTS).
AgentName = Literal["reception", "steward"]


def workers():
    """Every worker and what it is for, as a worker reads them."""
    return [{"agent": key, "does": AGENTS[key].does} for key in ORDER]


def place_kind(experiment_id):
    """A place's kind: an experiment (its id), or the library (None)."""
    return "experiment" if experiment_id else "library"


def worker_at(experiment_id):
    """The worker of a place, one each: an experiment's, or the library's (None). What is a
    place's worker's is found by its place, never by a worker's name."""
    return next(key for key in ORDER if AGENTS[key].place == place_kind(experiment_id))


def worker_of(agent, experiment_id):
    """The worker of a place (an experiment, or the library: None), or not found: a worker talks
    in its own place only."""
    found = AGENTS.get(agent)
    if found is None or found.place != place_kind(experiment_id):
        raise not_found("Worker")
    return found


def counts(db, experiment_id):
    """Per worker: jobs going and waiting, the person's turn (open proposals and questions,
    apart and together) and trouble (failed proposals and failed answers not yet
    seen). experiment_id None: the library's (its boxes)."""
    found = {
        a: {
            "running": 0,
            "queued": 0,
            "answering": 0,
            "boxes": 0,
            "questions": 0,
            "trouble": 0,
            "pending": [],
            # Answers going or waiting bound to this place's experiment, of any worker (one of
            # the library reading it too): they may write its plan.
            "bound": 0,
        }
        for a in AGENTS
    }
    from .agent_chat import last_lines, waiting_lines  # a line is a worker's
    from .proposals import unseen_trouble, waiting_boxes  # a box is a worker's

    for r in active_jobs(db, experiment_id):
        if r["agent"] in found:
            found[r["agent"]][r["state"]] += 1
            # Answers going or waiting at this place (not the server's jobs).
            if r["kind"] in ANSWERS:
                found[r["agent"]]["answering"] += 1
    for r in bound_answers(db, experiment_id):
        if r["agent"] in found:
            found[r["agent"]]["bound"] += 1
    for key, kind, boxes in (
        ("boxes", "proposal", waiting_boxes(db, experiment_id)),
        ("trouble", "trouble", unseen_trouble(db, experiment_id)),
    ):
        for r in boxes:
            if r["agent"] in found:
                count = found[r["agent"]]
                count[key] += 1
                count["pending"].append(
                    {
                        "kind": kind,
                        "id": r["id"],
                        "chat_id": r["chat_id"],
                        "title": r["title"],
                        "created_at": r["created_at"],
                    }
                )
    for r in waiting_lines(db, experiment_id):
        if r["agent"] in found:
            key = "questions" if r["kind"] == "question" else "trouble"
            count = found[r["agent"]]
            count[key] += 1
            # The index leads to the original line, even in an earlier chat.
            # Keep the failure details in the conversation.
            count["pending"].append(
                {
                    "kind": r["kind"],
                    "id": r["id"],
                    "chat_id": r["chat_id"],
                    "title": r["text"] if key == "questions" else "",
                    "created_at": r["created_at"],
                }
            )
    for count in found.values():
        count["waiting"] = count["boxes"] + count["questions"]
        count["last_event"] = None
        count["last_event_chat"] = None
    # The newest line not the person's own, for the "new" mark on the worker's button.
    # And its chat: unread lines in another chat open that chat.
    for agent, r in last_lines(db, experiment_id).items():
        if agent in found:
            found[agent]["last_event"] = r["id"]
            found[agent]["last_event_chat"] = r["chat_id"]
    return found


def state_of(count):
    if count["trouble"]:
        return "trouble"
    if count["waiting"]:
        return "you"
    if count["running"] or count["queued"]:
        return "working"
    return "idle"


def agent_list(db, experiment_id):
    """Every worker's counts in a place (an experiment, or the library: None)."""
    if experiment_id:
        experiment_row(db, experiment_id)
    found = counts(db, experiment_id)
    return {
        "agents": [
            {
                "agent": key,
                "icon": AGENTS[key].icon,
                # Its place (the screen reads each worker's counts from its own).
                "place": AGENTS[key].place,
                "state": state_of(found[key]),
                **found[key],
            }
            for key in ORDER
        ]
    }


@router.get("/experiments/{experiment_id}/agents")
@router.get("/library/agents")
def list_agents_route(request: Request):
    return agent_list(request.app.state.db, request.path_params.get("experiment_id"))
