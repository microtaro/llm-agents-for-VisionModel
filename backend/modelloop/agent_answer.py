"""A worker's answers (annotation's agent_app/agent_answer.py, its step 24 design 3.5), each a job
of the line of work.

Each chat has the worker's own CLI kept running (residents.py) with only its tools, bound to the
experiment and the chat by the MCP connection's headers (authority.py); it proposes through
proposal_make and never changes anything itself. Every line of the person goes to it. What it
reads with each answer is only what its judgment needs, read from the records each time
(definition 8: no worker's summary passed on to the next).
"""

import asyncio
import hashlib
import json
import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from . import (
    facts,
    library_here,
    papers,
    plans,
    reports,
    scorings,
    stops,
    system,
    thoughts,
    trials,
)
from .agent_chat import (
    LINES_WORDS,
    add,
    changes_since,
    chat_language,
    last_answer,
    line,
    reopen_question,
    worker_lines,
)
from .agents import AGENTS, KEEP_WORDS, NOT_HERE_WORDS, workers
from .codex_execution import selected_execution_settings
from .config import VAR
from .costs import api_cost
from .decisions import experiment_decisions
from .errors import ApiError
from .experiments import experiment_row, experiment_rows, get_experiment
from .handoff import handoff
from .jobs import keep_said
from .notes import latest_notes
from .object_types import check_show, show_schema, show_words
from .proposals import (
    chat_boxes,
    library_worker_boxes,
    list_proposals,
    made_boxes,
    waiting_boxes,
)
from .questions import question_schema, valued
from .residents import AnswerTimeout
from .screen_words import LANGUAGE, words
from .settings import read_settings

logger = logging.getLogger("modelloop.agent_answer")
# The screen's words and what a show may say, from their one places.
RULES = (
    (Path(__file__).parent / "agent_prompt.yaml")
    .read_text(encoding="utf-8")
    .replace("{words}", words())
    .replace("{show}", show_words())
    .replace("{lines}", LINES_WORDS)
    .replace("{language}", LANGUAGE)
    .replace("{keep}", KEEP_WORDS)
    .replace("{not_here}", NOT_HERE_WORDS)
)


def shown(db, experiment_id, show):
    """A worker's show for its line, checked and counted; ApiError when refused."""
    return check_show(db, experiment_id, show)


def _nullable(body):
    return {"anyOf": [body, {"type": "null"}]}


def answer_schema(agent):
    """A worker's answer: one form, its kinds the worker's. An experiment's worker shows a set
    of things on the right; the library's opens a place."""
    worker = AGENTS[agent]
    text = {"type": "string"}
    properties = {
        "kind": {"type": "string", "enum": list(worker.kinds)},
        "message": text,
        "question": _nullable(question_schema()),
        # A request for another worker: an experiment's names its experiment.
        "handoff": _nullable(
            {
                "type": "object",
                "properties": {
                    "agent": {
                        "type": "string",
                        "enum": [k for k in AGENTS if k != agent],
                    },
                    "experiment_id": _nullable(text),
                    "summary": text,
                    # The person asked for it already: handed at once.
                    "now": {"type": "boolean"},
                },
                "required": ["agent", "experiment_id", "summary", "now"],
                "additionalProperties": False,
            }
        ),
        # Waiting proposals made before that the answer is about (their links on the line).
        "boxes": {"type": "array", "items": text},
        "keep": {"type": "array", "items": text},
    }
    if worker.place == "experiment":
        # A set of things to show on the right.
        properties["show"] = _nullable(show_schema())
        number = {"type": "integer"}
        properties["report"] = _nullable(
            {
                "type": "object",
                "properties": {
                    "title": text,
                    "trial": _nullable(number),
                    "against": _nullable(number),
                    "trials": {"type": "array", "items": number},
                    "reading": _nullable(reports.reading_schema()),
                },
                "required": ["title", "trial", "against", "trials", "reading"],
                "additionalProperties": False,
            }
        )
    if "open" in worker.kinds:
        properties["open"] = _nullable(
            {
                "type": "object",
                "properties": {
                    "experiment_id": text,
                    "tab": _nullable(
                        {"type": "string", "enum": list(library_here.TABS)}
                    ),
                    "now": {"type": "boolean"},
                },
                "required": ["experiment_id", "tab", "now"],
                "additionalProperties": False,
            }
        )
    return {
        "type": "object",
        "properties": properties,
        "required": list(properties),
        "additionalProperties": False,
    }


def experiment_context(db, experiment_id, agent):
    """What the worker's screen shows of its experiment, and nothing else (need-only context):
    the experiment, its snapshot, its plan now, its decisions, its trials and how their runs
    ended (no program: the worker reads one with read type trial), the program's contract, what
    changed since the worker's last answer, the notes and the waiting boxes. The chat's lines
    are the answer path's (worker_lines)."""
    from .object_types import query

    experiment = get_experiment(db, experiment_id)
    return {
        "paper_count": papers.count(db),
        "experiment_id": experiment_id,
        "number": experiment["number"],
        "name": experiment["name"],
        "from_experiment_id": experiment["from_experiment_id"],
        "snapshot": query(db, experiment_id, "snapshot")["items"][0],
        "plan": plans.latest(db, experiment_id),
        # Start and individual item sources are independent (F141).
        "plan_state": plans.state(db, experiment_id),
        # How runs are scored: the experiment's, kept until it ends (definition 16).
        "scoring": experiment["scoring"],
        "decisions": experiment_decisions(db, experiment_id)[:10],
        "trials": [
            {
                "number": t["number"],
                "base": t["base"],
                "aim": t["aim"],
                "thought": t["thought"],
                "runs": [
                    {
                        "seed": r["seed"],
                        "status": r["status"] or "unended",
                        "val_select": (r["evaluations"].get("val_select") or {}).get(
                            "task"
                        ),
                    }
                    for r in t["runs"]
                ],
            }
            for t in trials.list_trials(db, experiment_id)["trials"]
        ],
        # Whether it goes, the budget used, and why a trial cannot run now (definition 11).
        "status": stops.status(db, VAR, experiment_id),
        # The measure's state: the metric, the best trial, the runs' spread, the limits.
        "measure": {
            k: v
            for k, v in facts.measure_state(db, VAR, experiment_id).items()
            if k != "trials"
        },
        # What a trial's program must do in the box (the task's contract).
        "contract": scorings.task_of(db, experiment_id).contract(db),
        "workers": workers(),
        "changes": changes_since(db, experiment_id, agent),
        # The thoughts as they are now (their history: read type thought, all true).
        "thoughts": [
            {
                k: t[k]
                for k in (
                    "id",
                    "number",
                    "hypothesis",
                    "check",
                    "state",
                    "result",
                    "trials",
                    "readings",
                    "assessment_issue",
                    "references",
                    "expected",
                    "candidate_plan",
                    "candidate",
                )
                if k in t
            }
            for t in thoughts.current(db, experiment_id)
        ],
        "notes": [
            {"by": n["agent"], "text": n["text"]}
            for n in latest_notes(db, experiment_id)
        ],
        # Every waiting box of the experiment, with the worker that made it.
        "open_boxes": [
            {
                "id": p["id"],
                "title": p["title"],
                "tool": p["tool"],
                "made_by": p["agent"],
                **(
                    {"scope": p["preview"]["scope"]}
                    if (p.get("preview") or {}).get("scope")
                    else {}
                ),
            }
            for p in list_proposals(db, experiment_id)["proposals"]
            if p["state"] == "open"
        ],
    }


# Said to the worker when the server cannot use parts of its answer.
ANSWER_AGAIN = (
    "The server could not use these parts of your answer: {problems}. Give the same answer"
    " again (make no box and write nothing again) with those parts mended as said, or left"
    " out."
)


NAMED = re.compile(r"#(\d+)\s*[「『]([^」』]+)[」』]")


def _words(said):
    """Every text of an answer the person reads: its message, its question and options, what
    it hands over."""
    question = said.get("question") or {}
    return [
        said.get("message") or "",
        question.get("text") or "",
        *(o.get("label") or "" for o in question.get("options") or []),
        (said.get("handoff") or {}).get("summary") or "",
    ]


def misnamed(db, said):
    names = {r["number"]: r["name"] for r in experiment_rows(db)}
    found = {}
    for text in _words(said):
        for number, name in NAMED.findall(text):
            right = names.get(int(number))
            if right is not None and name != right:
                found[(int(number), name)] = right
    return [{"number": n, "said": s, "name": right} for (n, s), right in found.items()]


def usable(db, place, agent, said, job=None):
    """What of a worker's answer the server can use, made ready for its lines, and the parts it
    cannot with why: (ready, problems)."""
    worker = AGENTS[agent]
    kind = said.get("kind")
    ready, problems = {}, []

    def cannot(part, why, **more):
        problems.append({"part": part, **more, "why": why})

    if worker.place == "experiment" and said.get("report"):
        report = reports.check(db, place, said["report"], var=VAR)
        if report and kind not in ("question", "handoff"):
            ready["report"] = report
        else:
            cannot(
                "report",
                "Use a normal answer, a title of 1-120 characters and existing trial numbers with a distinct comparison. Check reading lengths and use unique val_select image IDs of a scored trial.",
            )
    if worker.place == "experiment" and said.get("show"):
        try:
            ready["show"] = shown(db, place, said["show"])
        except ApiError as exc:
            cannot(
                "show",
                f"{exc.message} {json.dumps(exc.details, ensure_ascii=False)}".strip(),
            )
    for part in ("question", "handoff", "open"):
        if said.get(part) and kind != part:
            cannot(
                part, f"given with kind={kind}: give kind={part} for it, or {part} null"
            )
        elif kind == part and not said.get(part):
            cannot(part, f"kind={part} needs {part}")
    known = {r["id"] for r in experiment_rows(db)}
    if kind == "question" and said.get("question"):
        ready["question"], dropped = valued(db, place, said["question"])
        for d in dropped:
            cannot("option", d["reason"], label=d["label"])
    elif kind == "handoff" and said.get("handoff"):
        offer = said["handoff"]
        to = AGENTS.get(offer.get("agent"))
        if to is None or to.key == agent:
            cannot(
                "handoff",
                "hand it to another worker: agents are "
                + ", ".join(k for k in AGENTS if k != agent),
            )
        elif to.place == "experiment" and offer.get("experiment_id") not in known:
            cannot("handoff", "experiment_id is not an experiment of the library")
        else:
            ready["handoff"] = offer
    elif kind == "open" and said.get("open"):
        try:
            ready["open"] = library_here.where_to(db, said["open"], known)
        except (ValueError, ApiError) as exc:
            cannot("open", exc.message if isinstance(exc, ApiError) else str(exc))
    # A box it made withdrawn within the answer (what it stood on changed): it says the box is
    # ready, and none waits. One made again after it (its own remaking, or asked again) is no
    # problem: the new one waits.
    if job is not None:
        boxes = made_boxes(db, job, agent)
        for box in boxes:
            # Made again after it (the same decision waits): no problem.
            again = any(
                b["tool"] == box["tool"]
                and b["state"] == "open"
                and b["created_at"] > box["created_at"]
                for b in boxes
            )
            cause = json.loads(box["outcome_json"] or "{}").get("cause") or {}
            if box["state"] == "withdrawn" and not again:
                cannot(
                    "box",
                    f"your decision 「{box['title']}」 was withdrawn ({json.dumps(cause)}):"
                    " make it again of what is now",
                    title=box["title"],
                )
    # An experiment named by a number and another's name: the words go to the person as they
    # are, so the worker says them again.
    for wrong in misnamed(db, said):
        cannot(
            "name",
            f"#{wrong['number']} is 「{wrong['name']}」, not 「{wrong['said']}」",
            **wrong,
        )
    return ready, problems


def added(first, second):
    """Two turns' token counts as one answer's, the counts inside too."""
    if not first or not second:
        return second or first
    return {
        k: added(first.get(k), v)
        if isinstance(v, dict)
        else first.get(k, 0) + v
        if isinstance(v, (int, float)) and isinstance(first.get(k, 0), (int, float))
        else v
        for k, v in second.items()
    }


def _costs(settings, usage, began, tools=()):
    return {
        "model": settings and settings.get("model"),
        "elapsed_ms": (time.monotonic() - began) * 1000,
        "cost": api_cost(usage, settings, reason=None if usage else "No usage")
        if settings
        else None,
        "tools": list(tools),
    }


def call_name(item):
    """A tool call's name as kept and shown: a call of a type its tool and type, read:plan, else
    its tool."""
    kind = (item.get("arguments") or {}).get("type")
    tool = item.get("tool")
    return f"{tool}:{kind}" if isinstance(kind, str) and kind else tool


def tool_recorder(tools, began, doing=None):
    """A CLI event recorder that keeps a turn's MCP tool calls in tools: each one's tool,
    whether it went, when it started (at: ms after the answer began, the time.monotonic of
    began) and how long it took (ms), from the CLI's start and end of the call. Calls at once
    overlap; a call whose start was not seen has no times. doing hears the calls going now and
    the tools of those done, for what the worker is doing."""
    started, going = {}, {}

    async def note_event(event):
        item = event.get("item", {})
        if item.get("type") != "mcp_tool_call":
            return
        now = (time.monotonic() - began) * 1000
        if event.get("type") == "item.writing":
            # A call still being written (B4): its tool and how far, until it starts.
            going[item.get("id")] = {
                "tool": item.get("tool"),
                "args": {},
                "written": item.get("written"),
            }
        elif event.get("type") == "item.started":
            started[item.get("id")] = now
            going[item.get("id")] = {
                "tool": call_name(item),
                "args": item.get("arguments") or {},
            }
        elif event.get("type") == "item.completed":
            at = started.pop(item.get("id"), None)
            going.pop(item.get("id"), None)
            tools.append(
                {
                    "tool": call_name(item),
                    "ok": item.get("status") == "completed",
                    "at": None if at is None else round(at),
                    "ms": None if at is None else round(now - at),
                }
            )
        else:
            return
        if doing is not None:
            doing({"going": list(going.values()), "done": [t["tool"] for t in tools]})

    return note_event


async def worker_settings(db):
    """The workers' own model for a turn with tools, from the settings."""
    chosen = read_settings(db)
    try:
        selected = await asyncio.to_thread(
            selected_execution_settings, chosen["agent_model"], chosen["agent_effort"]
        )
    except ApiError as error:
        if error.code != "invalid_model":
            raise
        # The settings' model is not of a CLI this machine has: said as the setting to change.
        raise ApiError(
            422,
            "agent_model_unavailable",
            "The workers' model in the settings is not usable here; choose another",
            {"model": chosen["agent_model"]},
        ) from error
    return {**selected, **chosen}


@dataclass(frozen=True)
class Role:
    """A worker's role data for the one answer path: its rules and what it reads (made by
    found(db, place, agent, looking); the chat's lines are worker_lines)."""

    rules: str
    found: Callable

    @property
    def sha(self):
        return hashlib.sha256(self.rules.encode()).hexdigest()


def _steward_found(db, place, agent, looking):
    found = experiment_context(db, place, agent)
    if looking:
        found["looking_at"] = looking  # what the person was looking at
    return found


def _reception_found(db, place, agent, looking):
    return library_here.library_context(db, looking)


ROLES = {
    "steward": Role(RULES, _steward_found),
    "reception": Role(library_here.RULES, _reception_found),
}
assert set(ROLES) == set(AGENTS), "Every worker has its role's data"


class Answers:
    """The runner of every worker's answer jobs (jobs.JobQueue), one way for every place."""

    def __init__(self, db, jobs):
        self.db = db
        self.jobs = jobs

    async def heavy(self, job):
        db, place, agent = self.db, job["experiment_id"], job["agent"]
        if place:
            experiment_row(db, place)
        began = time.monotonic()
        tools, settings, usage = [], None, None
        record = tool_recorder(
            tools, began, lambda doing: self.jobs.now_doing(job["id"], doing)
        )
        asked = line(db, job["request_event_id"])
        looking = json.loads(asked["data_json"] or "{}").get("looking_at") or {}
        try:
            settings = await worker_settings(db)
            session = self._session(place, agent, settings["model"], asked["chat_id"])
            try:
                said, usage, evidence = await self._turn(
                    job, asked["text"], looking, settings, session, record
                )
            except (RuntimeError, ValueError) as exc:
                if session is None:
                    raise
                logger.warning("A worker could not resume its session: %s", exc)
                said, usage, evidence = await self._turn(
                    job, asked["text"], looking, settings, None, record
                )
            ready, problems = usable(db, place, agent, said, job)
            turns = [{"said": said, "problems": problems}]
            if problems:
                # Parts the server cannot use (a show finding nothing, an option it cannot make
                # a plan of, a part its kind does not use): the worker is told why and answers
                # again in the same conversation, once (68.2).
                said, again, evidence = await self._turn(
                    job,
                    ANSWER_AGAIN.format(
                        problems=json.dumps(problems, ensure_ascii=False)
                    ),
                    looking,
                    settings,
                    (evidence or {}).get("session_id"),
                    record,
                    again=True,
                )
                usage = added(usage, again)
                ready, problems = usable(db, place, agent, said, job)
                turns.append({"said": said, "problems": problems})
            # The answer as the worker gave it, kept to check what reached the person (74).
            keep_said(db, job["id"], turns)
            extra = {
                "job_id": job["id"],
                "session_id": (evidence or {}).get("session_id"),
                "prompt_sha": ROLES[agent].sha,
                **_costs(settings, usage, began, tools),
            }
            self._record(job, said, ready, problems, extra)
        except asyncio.CancelledError:
            if self.jobs.closing:
                # The app closing stopped it: said as when it stopped by a crash (72).
                self.cut_off(job)
                raise
            reopen_question(db, job["request_event_id"])
            add(
                db,
                place,
                agent,
                "note",
                "answer_cancelled",
                job_id=job["id"],
                data={"note": "answer_cancelled"},
                **_costs(settings, usage, began, tools),
            )
            raise
        except Exception as exc:
            logger.exception("A worker's answer failed")
            add(
                db,
                place,
                agent,
                "failed",
                str(exc) or type(exc).__name__,
                job_id=job["id"],
                data={"code": exc.code, "seconds": exc.seconds}
                if isinstance(exc, AnswerTimeout)
                else {"code": exc.code}
                if isinstance(exc, ApiError)
                else None,
                **_costs(settings, getattr(exc, "usage", usage), began, tools),
            )
        finally:
            self.jobs.now_doing(job["id"], None)

    def cut_off(self, job):
        """An answer the app stopped in the middle (it closed, or it ended without closing and
        started again): its question open again, as when a person stops it (41.3), and a line
        saying the app stopped, to ask again."""
        reopen_question(self.db, job["request_event_id"])
        add(
            self.db,
            job["experiment_id"],
            job["agent"],
            "failed",
            "The app stopped while answering; ask again.",
            job_id=job["id"],
            data={"code": "app_stopped"},
        )

    def _record(self, job, said, ready, problems, extra):
        """The answer as its lines, by what of it the server can use,
        with the boxes it made and the waiting ones it points at; then, when parts of it could
        not be used, a note saying which."""
        db, place, agent = self.db, job["experiment_id"], job["agent"]
        made = [b["id"] for b in made_boxes(db, job, agent) if b["state"] == "open"]
        waiting = (
            {r["id"] for r in waiting_boxes(db, place)}
            if place is not None
            else {
                p["id"] for p in library_worker_boxes(db)["proposals"] if p["waiting"]
            }
        )
        pointed = [b for b in said.get("boxes") or [] if b in waiting and b not in made]
        data = {
            **({"show": ready["show"]} if "show" in ready else {}),
            **({"report": ready["report"]} if "report" in ready else {}),
            "proposal_ids": [*made, *dict.fromkeys(pointed)],
        }
        extra = {**extra, "made": made, "keep": said.get("keep") or []}
        message = (said.get("message") or "").strip()
        if "question" in ready:
            if message and message != said["question"]["text"].strip():
                add(
                    db,
                    place,
                    agent,
                    "ai",
                    message,
                    job_id=extra.get("job_id"),
                    chat_id=extra.get("chat_id"),
                )
            add(
                db,
                place,
                agent,
                "question",
                said["question"]["text"],
                data={**ready["question"], **data},
                **extra,
            )
        elif "handoff" in ready:
            line = add(
                db,
                place,
                agent,
                "handoff_offer",
                said["message"],
                data={**ready["handoff"], **data},
                **extra,
            )
            # Asked for already: the request goes to that worker at once.
            if ready["handoff"].get("now"):
                handoff(self.jobs, line)
        elif "open" in ready:
            add(
                db,
                place,
                agent,
                "open",
                said["message"],
                data={**ready["open"], **data},
                **extra,
            )
        else:
            add(db, place, agent, "ai", said["message"], data=data, **extra)
        # Still not right after the worker answered again: said to the person (68.2), the
        # parts not used apart from the names its words have wrong (they are shown; 73).
        unused = [p for p in problems if p["part"] != "name"]
        names = [p for p in problems if p["part"] == "name"]
        for note, parts in (("answer_unused", unused), ("answer_names", names)):
            if parts:
                add(
                    db,
                    place,
                    agent,
                    "note",
                    note,
                    data={"note": note, "parts": parts},
                    job_id=extra.get("job_id"),
                )

    def _session(self, place, agent, model, chat_id=None):
        row = last_answer(self.db, place, agent, chat_id)
        if row and row["model"] == model and row["prompt_sha"] == ROLES[agent].sha:
            return row["session_id"]
        return None

    async def _turn(self, job, text, looking, settings, session, record, again=False):
        """One turn of the chat's CLI with the worker's tools, bound to the job's experiment
        (its place's, or the one its request reads), with the chat's lines it
        reads (68.1; an answer asked again has none new)."""
        db, place, agent = self.db, job["experiment_id"], job["agent"]
        asked = line(db, job["request_event_id"])
        role = ROLES[agent]
        found = role.found(db, place, agent, looking)
        if not system.MODEL_EXECUTION:
            found["model_execution"] = (
                "Review and planning only. Discuss saved evidence, hypotheses and plans. "
                "You can propose trials for later, even when delegated. No model can be "
                "run, measured or checked here. Never claim a proposal started."
            )
        found["chat_proposals"] = [
            {"id": r["id"], "title": r["title"]}
            for r in chat_boxes(db, asked["chat_id"])
        ]
        lines = worker_lines(db, job["request_event_id"], agent)
        found |= {"request": lines["request"]} if again else lines
        # The person's time now (the app runs on their machine).
        found["now"] = datetime.now().astimezone().isoformat(timespec="minutes")
        language = chat_language(db, asked["chat_id"])
        talk = self.jobs.talk(job)
        return await self.jobs.residents.turn(
            talk,
            settings=settings,
            schema=answer_schema(agent),
            tools=AGENTS[agent].tools,
            headers={
                "X-Actor": "ai",
                "X-Modelloop-Agent": agent,
                "X-Modelloop-Experiment": job["bound_experiment_id"] or "",
                "X-Modelloop-Chat": str(talk[2]),
            },
            rules=role.rules.replace("{agent}", agent),
            context={**found, "language": language} if language else found,
            message=text,
            session=session,
            record=record,
        )
