import json
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Request
from pydantic import Field, StringConstraints

from . import actors
from .agents import AGENTS, AgentName, worker_of
from .db import encoded, now
from .errors import ApiError, Model, not_found
from .experiments import experiment_row
from .jobs import active_jobs, job_chat, job_row

router = APIRouter(prefix="/v1")

# The languages the screen has (ui/src/i18n), by the code it sends as Accept-Language.
LANGUAGES = {"ja": "Japanese", "en": "English"}


def language_of(request: Request):
    """The language of the person's screen: the first tag of the Accept-Language it sends (the
    language chosen on it), when the screen has it."""
    first = (request.headers.get("accept-language") or "").split(",")[0]
    code = first.split(";")[0].split("-")[0].strip().lower()
    return code if code in LANGUAGES else None


def chat_language(db, chat_id):
    """The language a chat is answered in: the screen's of the latest line in it that says one
    (a person's; a turn the server starts, after a run, goes on in it). None when none says."""
    row = db.one(
        "SELECT json_extract(data_json,'$.lang') FROM agent_events WHERE chat_id=?"
        " AND json_extract(data_json,'$.lang') IS NOT NULL ORDER BY id DESC LIMIT 1",
        (chat_id,),
    )
    return LANGUAGES.get(row[0]) if row else None


# The four main views (definition 39), followed by the existing detail pages.
TABS = (
    "purpose",
    "experiment",
    "report",
    "gallery",
    "data",
    "model",
    "results",
    "history",
)


class Showing(Model):
    """The set of a type shown on the right (types design 3.4: what the person filtered there
    goes with the words)."""

    type: Annotated[str, StringConstraints(max_length=20)]
    id: Annotated[str, StringConstraints(max_length=200)] | None = None
    where: Annotated[dict[str, Any], Field(default_factory=dict, max_length=12)]
    title: Annotated[str, StringConstraints(max_length=200)] = ""


class ScreenFocus(Model):
    kind: Literal["layer", "history", "image", "reason"]
    title: Annotated[str, StringConstraints(max_length=400)]
    reference: Annotated[str, StringConstraints(max_length=400)]
    trial: int | None = None


class LookingAt(Model):
    """What the person was looking at when they wrote (sent with the words, so "this trial" and
    "this image" are understood; definition 10: what the right shows goes to the worker)."""

    # The experiment the right shows, for the library's worker (an experiment's is in it).
    experiment_id: Annotated[str, StringConstraints(max_length=100)] | None = None
    # The right's tab: the axis looked at (definition 10).
    tab: Literal[TABS] | None = None
    trial: Annotated[int, Field(ge=1)] | None = None
    image: Annotated[str, StringConstraints(max_length=300)] | None = None
    focus: ScreenFocus | None = None
    # Came to this worker from another's talk (a box's author): kept on the line.
    came_from: AgentName | None = None
    # The set of a type shown on the right.
    showing: Showing | None = None


class MessageInput(Model):
    text: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)
    ]
    looking_at: LookingAt | None = None
    # The chat it goes on; none: the worker's latest.
    chat_id: int | None = None


def place_of(request: Request):
    """The place of a talk's route (definition 48.4): its experiment, or the library (None)."""
    experiment_id = request.path_params.get("experiment_id")
    if experiment_id:
        experiment_row(request.app.state.db, experiment_id)
    return experiment_id


def new_chat(db, experiment_id, agent):
    with db.transaction():
        db.execute(
            "INSERT INTO agent_chats(experiment_id, agent, created_at, updated_at)"
            " VALUES(?,?,?,?)",
            (experiment_id, agent, now(), now()),
        )
        return db.one("SELECT last_insert_rowid()")[0]


def current_chat(db, experiment_id, agent):
    """The worker's latest chat not deleted (a new one when it has none)."""
    row = db.one(
        "SELECT id FROM agent_chats WHERE experiment_id IS ? AND agent=?"
        " AND deleted_at IS NULL ORDER BY updated_at DESC, id DESC LIMIT 1",
        (experiment_id, agent),
    )
    return row["id"] if row else new_chat(db, experiment_id, agent)


def chat_of(db, experiment_id, agent, chat_id):
    """The chat asked for, if it is the worker's; else its latest."""
    if chat_id and db.one(
        "SELECT 1 FROM agent_chats WHERE id=? AND experiment_id IS ? AND agent=?"
        " AND deleted_at IS NULL",
        (chat_id, experiment_id, agent),
    ):
        return chat_id
    return current_chat(db, experiment_id, agent)


# The lines a worker's answer makes (an answer that failed makes a "failed" line).
ANSWERED = ("ai", "question", "handoff_offer", "open")
# The lines waiting for the person: a question not answered, a failed answer not seen.
WAITING = ("question", "failed")


def line(db, event_id):
    """A line of a talk as stored, None when there is none: the one place a line is read by its
    id (fact inventory 8)."""
    return (
        db.one("SELECT * FROM agent_events WHERE id=?", (event_id,))
        if event_id
        else None
    )


def line_at(db, event_id, experiment_id, agent):
    """The line, when it is that worker's at that place (an experiment, the library: None); else
    None."""
    row = line(db, event_id)
    if row is None or row["experiment_id"] != experiment_id or row["agent"] != agent:
        return None
    return row


def event_chat(db, event_id):
    row = line(db, event_id)
    return row["chat_id"] if row else None


def close_event(db, event_id, data=None):
    """A line closed now (a question answered, set aside or stale; an offer handed over), its
    data rewritten when given; whether it was open."""
    with db.transaction():
        db.execute(
            "UPDATE agent_events SET closed_at=?, data_json=coalesce(?, data_json)"
            " WHERE id=? AND closed_at IS NULL",
            (now(), encoded(data) if data is not None else None, event_id),
        )
        return db.one("SELECT changes()")[0] > 0


def renote(db, event_id, data):
    """A note said again as now, with what it says now (one line while nothing else is said)."""
    db.execute(
        "UPDATE agent_events SET data_json=?, created_at=? WHERE id=?",
        (encoded(data), now(), event_id),
    )


def unsay(db, event_id):
    """A note taken back: what it said is no more (nothing changed after all)."""
    db.execute("DELETE FROM agent_events WHERE id=?", (event_id,))


def job_last_line(db, job_id):
    """The newest line a job wrote, None for one of none."""
    return db.one(
        "SELECT * FROM agent_events WHERE job_id=? ORDER BY id DESC LIMIT 1", (job_id,)
    )


def last_line(db, chat_id):
    """A chat's newest line, None for a chat of none."""
    return db.one(
        "SELECT * FROM agent_events WHERE chat_id=? ORDER BY id DESC LIMIT 1",
        (chat_id,),
    )


def last_note_at(db, experiment_id, agent, note):
    """When a worker's talk at a place last had the server's line of a kind, None before one."""
    return db.one(
        "SELECT max(created_at) FROM agent_events WHERE experiment_id IS ? AND agent=?"
        " AND kind='note' AND text=?",
        (experiment_id, agent, note),
    )[0]


def last_cut_off_at(db, experiment_id, agent):
    """When a worker's answer at a place was last cut off by the app stopping (its line says
    app_stopped, Answers.cut_off), None before one."""
    return db.one(
        "SELECT max(created_at) FROM agent_events WHERE experiment_id IS ? AND agent=?"
        " AND kind='failed' AND json_extract(data_json, '$.code')='app_stopped'",
        (experiment_id, agent),
    )[0]


def answer_failures(db, experiment_id, agent, since):
    """A worker's answers at a place that failed in a row after `since` and after its last answer:
    (how many, when the last one failed). One cut off by the app stopping is not counted (the
    app wakes it again on starting)."""
    count, last = 0, None
    for r in db.execute(
        "SELECT kind, created_at, data_json FROM agent_events WHERE experiment_id IS ?"
        " AND agent=? AND kind IN ('ai', 'failed') AND created_at > ? ORDER BY id DESC",
        (experiment_id, agent, since or ""),
    ):
        if r["kind"] == "ai":
            break
        if json.loads(r["data_json"] or "{}").get("code") == "app_stopped":
            continue
        count, last = count + 1, last or r["created_at"]
    return count, last


def reporting_lines(db, experiment_id):
    """Only recorded milestones, in event order. Never wake or create a chat on read."""
    for row in db.execute(
        "SELECT id,created_at,kind,text,data_json FROM agent_events"
        " WHERE experiment_id=? AND agent='steward' AND (kind IN ('ai','human') OR"
        " (kind='note' AND text IN ('run_ended','experiment_stopped')))"
        " ORDER BY id",
        (experiment_id,),
    ):
        yield (
            row["id"],
            row["created_at"],
            row["kind"],
            row["text"],
            json.loads(row["data_json"] or "{}"),
        )


def waiting_lines(db, experiment_id):
    """The lines of a place (an experiment, the library: None) waiting for the person (WAITING),
    the oldest first."""
    return db.execute(
        "SELECT * FROM agent_events WHERE experiment_id IS ? AND closed_at IS NULL"
        " AND chat_id IN (SELECT id FROM agent_chats WHERE deleted_at IS NULL)"
        f" AND kind IN ({','.join('?' * len(WAITING))}) ORDER BY id",
        (experiment_id, *WAITING),
    )


def question_lines(db, experiment_id):
    """Every question of a place, answered or not, the oldest first."""
    return db.execute(
        "SELECT * FROM agent_events WHERE experiment_id IS ? AND kind='question' ORDER BY id",
        (experiment_id,),
    )


def last_lines(db, experiment_id):
    """Each worker's newest line at a place not the person's own: agent -> the line."""
    return {
        r["agent"]: r
        for r in db.execute(
            "SELECT * FROM agent_events e WHERE e.experiment_id IS ? AND e.id = (SELECT"
            " max(id) FROM agent_events x WHERE x.experiment_id IS e.experiment_id"
            " AND x.agent=e.agent AND x.kind != 'human')",
            (experiment_id,),
        )
    }


def last_answer(db, experiment_id, agent, chat_id):
    """The worker's newest answer in a chat that went on in a CLI session (its model, session and
    rules), None before one."""
    return db.one(
        "SELECT * FROM agent_events WHERE experiment_id IS ? AND agent=?"
        f" AND kind IN ({','.join('?' * len(ANSWERED))})"
        " AND session_id IS NOT NULL AND chat_id IS ? ORDER BY id DESC LIMIT 1",
        (experiment_id, agent, *ANSWERED, chat_id),
    )


def asked_between(db, chat_id, after, until):
    """The person's lines of a chat after one line up to another."""
    return db.execute(
        "SELECT * FROM agent_events WHERE chat_id=? AND kind='human' AND id > ?"
        " AND id <= ? ORDER BY id",
        (chat_id, after, until),
    )


def chat_row(db, chat_id):
    """A chat as stored (its place, worker, whether it was deleted), None when there is none."""
    return (
        db.one("SELECT * FROM agent_chats WHERE id=?", (chat_id,)) if chat_id else None
    )


def add(db, experiment_id, agent, kind, text, by_actor=None, chat_id=None, **extra):
    """One line of a worker's chat; by_actor is who wrote it (definition 21.2): the worker
    itself, the server for its notes, else as given (the person, a worker handing over). A
    chat given (or a job's) is the line's place and worker (the reception's box of an experiment
    is told in the library's talk, 48.2); a deleted one gives way to the worker's latest."""
    with db.transaction():
        given = chat_id or (
            extra.get("job_id") and job_chat(db, job_row(db, extra["job_id"]))
        )
        chat = chat_row(db, given)
        if chat:
            experiment_id, agent = chat["experiment_id"], chat["agent"]
        chat_id = given if chat and not chat["deleted_at"] else None
        chat_id = chat_id or current_chat(db, experiment_id, agent)
        if by_actor is None:
            by_actor = (
                actors.SERVER if kind in ("note", "failed") else actors.agent(agent)
            )
        data = extra.get("data") or {}
        links = data.get("proposal_ids", [])
        ids = []
        if kind == "question" or extra.get("made"):
            from .proposals import offer

            close_questions(db, chat_id)
            asking = kind == "question"
            ids = offer(
                db,
                chat_id,
                [] if asking else extra["made"],
                [] if asking else extra.get("keep", []),
            )
        elif links:
            # The worker points back to a pending choice ("do both"). Show the same
            # choices here, including the decided slots. A plain answer changes nothing.
            current = current_reply(db, chat_id)
            if current and set(links).intersection(current["ids"]):
                ids = current["ids"]
        if links or ids:
            extra["data"] = {
                **data,
                "offer_ids": ids,
                "proposal_ids": list(dict.fromkeys(ids + links)),
            }
        db.execute("UPDATE agent_chats SET updated_at=? WHERE id=?", (now(), chat_id))
        db.execute(
            "INSERT INTO agent_events(experiment_id,agent,kind,text,by_actor,created_at,"
            "model,elapsed_ms,cost_json,tools_json,session_id,prompt_sha,job_id,data_json,"
            "chat_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                experiment_id,
                agent,
                kind,
                text,
                by_actor,
                now(),
                extra.get("model"),
                extra.get("elapsed_ms"),
                encoded(extra["cost"]) if extra.get("cost") else None,
                encoded(extra.get("tools") or []),
                extra.get("session_id"),
                extra.get("prompt_sha"),
                extra.get("job_id"),
                encoded(extra["data"]) if extra.get("data") else None,
                chat_id,
            ),
        )
        return db.one("SELECT last_insert_rowid()")[0]


def event_out(row):
    return {
        "id": row["id"],
        "agent": row["agent"],
        "kind": row["kind"],
        "text": row["text"],
        "by": row["by_actor"],
        "created_at": row["created_at"],
        "model": row["model"],
        "elapsed_ms": row["elapsed_ms"],
        "cost": json.loads(row["cost_json"]) if row["cost_json"] else None,
        "tools": json.loads(row["tools_json"]) if row["tools_json"] else [],
        "job_id": row["job_id"],
        "data": json.loads(row["data_json"]) if row["data_json"] else None,
        "closed_at": row["closed_at"],
        "chat_id": row["chat_id"],
    }


def figure_lines(db, experiment_id):
    """The experiment's lines that showed a figure (an answer's show) or looked at one (a
    worker's look), oldest first: what figures.shown reads."""
    return [
        event_out(r)
        for r in db.execute(
            "SELECT * FROM agent_events WHERE experiment_id=? AND ((kind='ai' AND"
            " json_extract(data_json,'$.show.type')='figure') OR (kind='note' AND"
            " json_extract(data_json,'$.note')='looked')) ORDER BY id",
            (experiment_id,),
        )
    ]


def conversation(db, experiment_id, agent, limit=100, chat_id=None):
    """A chat's lines, oldest first (the worker's latest chat when none is given)."""
    chat_id = chat_id or current_chat(db, experiment_id, agent)
    rows = db.execute(
        "SELECT * FROM agent_events WHERE experiment_id IS ? AND agent=? AND chat_id=?"
        " ORDER BY id DESC LIMIT ?",
        (experiment_id, agent, chat_id, limit),
    )
    return list(reversed(rows))


# The earlier lines of its chat a worker reads when its conversation starts (definition 68.1).
EARLIER = 8
# How a worker reads them, the same for every worker (said in each one's rules).
LINES_WORDS = (
    "context.earlier (a conversation starting) or context.since (going on: the lines after"
    " your last answer) are the chat's lines as the person sees them, oldest first: by is who"
    " said it (person, you, server, or another worker), a question has its options and the"
    " one chosen. looking_at is what the person pointed to then, show and proposal_ids what"
    " the answer offered then, and a looked note names the figure and question. Read again"
    " for their current state. context.request.by is who wrote"
    " the message: another worker handed it to you (its words are that worker's summary);"
    " handed_from is the chat it came from, where the person's own words (by person) are what"
    " they asked, and what that worker added is its own idea, not the person's."
)


def _line(row, agent):
    """One line of a chat as a worker reads it (definition 68.1): who, its kind and words, and
    what the screen shows with it."""
    data = json.loads(row["data_json"] or "{}")
    line = {
        "by": actors.as_read_by(row["by_actor"], agent),
        "kind": row["kind"],
        "text": row["text"],
    }
    if row["kind"] == "human" and data.get("looking_at"):
        line["looking_at"] = data["looking_at"]
    if row["kind"] in ("ai", "question", "handoff_offer", "open"):
        for field in ("show", "proposal_ids"):
            if data.get(field):
                line[field] = data[field]
    if row["kind"] == "question":
        options = data.get("options") or []
        line["options"] = [o["label"] for o in options]
        chosen = (data.get("answered") or {}).get("option")
        if chosen is not None and chosen < len(options):
            line["chosen"] = options[chosen]["label"]
    elif row["kind"] == "handoff_offer":
        line |= {"to": data.get("agent"), "summary": data.get("summary")}
    elif row["kind"] == "open":
        line |= {"experiment_id": data.get("experiment_id"), "tab": data.get("tab")}
    elif row["kind"] == "note":
        line["text"] = data.get("note") or row["text"]
        if data.get("note") == "looked":
            for field in ("figure", "question", "as_of_trial"):
                if field in data:
                    line[field] = data[field]
        if data.get("title"):
            line["title"] = data["title"]
    return line


def worker_lines(db, request_id, agent):
    """What a worker reads of its chat with a message (definition 68.1): earlier, the lines
    before it (a conversation starting); since, those after its last answer it did not say
    (going on); and who wrote the message, with the chat it was handed from."""
    row = line(db, request_id)
    before = list(
        reversed(
            db.execute(
                "SELECT * FROM agent_events WHERE chat_id=? AND id<? ORDER BY id DESC"
                " LIMIT ?",
                (row["chat_id"], request_id, EARLIER),
            )
        )
    )
    mine = actors.agent(agent)
    last = max((i for i, r in enumerate(before) if r["by_actor"] == mine), default=None)
    since = before[last + 1 :] if last is not None else before
    request = {"by": actors.as_read_by(row["by_actor"], agent)}
    origin = json.loads(row["data_json"] or "{}").get("from_event_id")
    offer = line(db, origin)
    if offer:
        request["handed_from"] = [
            _line(r, agent)
            for r in reversed(
                db.execute(
                    "SELECT * FROM agent_events WHERE chat_id=? AND id<=? ORDER BY id DESC"
                    " LIMIT ?",
                    (offer["chat_id"], origin, EARLIER),
                )
            )
        ]
    return {
        "earlier": [_line(r, agent) for r in before],
        "since": [_line(r, agent) for r in since],
        "request": request,
    }


def chats(db, experiment_id, agent):
    """The worker's chats, the latest first: when, how many lines, its first words."""
    return [
        {
            "id": r["id"],
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
            "lines": r["lines"],
            "title": r["title"],
            "pending_question": r["pending_question"],
        }
        for r in db.execute(
            "SELECT c.id, c.created_at, c.updated_at, (SELECT text FROM agent_events q"
            " WHERE q.chat_id=c.id AND q.kind='question' AND q.closed_at IS NULL"
            " ORDER BY q.id DESC LIMIT 1) AS pending_question, (SELECT count(*) FROM agent_events e"
            " WHERE e.chat_id=c.id) AS lines, (SELECT text FROM agent_events e WHERE"
            " e.chat_id=c.id AND e.kind='human' ORDER BY e.id LIMIT 1) AS title"
            " FROM agent_chats c WHERE c.experiment_id IS ? AND c.agent=?"
            " AND c.deleted_at IS NULL ORDER BY c.updated_at DESC, c.id DESC",
            (experiment_id, agent),
        )
    ]


def close_questions(db, chat_id, only_plain=False):
    """Only free-form questions close on a message. A request for an explanation of
    numbered choices leaves those choices available until answered or replaced."""
    closed = []
    with db.transaction():
        for row in db.execute(
            "SELECT id, data_json FROM agent_events WHERE chat_id=? AND kind='question'"
            " AND closed_at IS NULL ORDER BY id",
            (chat_id,),
        ):
            if not (only_plain and json.loads(row["data_json"] or "{}").get("options")):
                close_event(db, row["id"])
                closed.append(row["id"])
    return closed


def reopened(data):
    """A question's data opened again after the answer to it was stopped before it reached the
    worker (definition 41.3), or None when it stays: choosing its option already did something
    (wrote the plan, started it again, kept a word for a label), or its plan moved on."""
    chosen = data.get("answered")
    if data.get("stale") or (
        chosen
        and any(
            (data.get("options") or [])[chosen["option"]].get(k)
            for k in ("plan", "start", "alias")
        )
    ):
        return None
    return {k: v for k, v in data.items() if k != "answered"}


def reopen_question(db, line_id):
    """The question the stopped answer's line answered, open again to be answered with one
    press (reopened says when)."""
    said = line(db, line_id)
    answered = json.loads((said and said["data_json"]) or "{}").get("answer_to")
    row = line(db, answered)
    row = row if row and row["kind"] == "question" else None
    data = row and reopened(json.loads(row["data_json"] or "{}"))
    # A newer question or proposal in its chat replaced it.
    newer = row and db.one(
        "SELECT 1 FROM agent_events WHERE (kind='question' OR json_array_length(data_json, '$.offer_ids')>0)"
        " AND id>? AND chat_id IS ?",
        (answered, row["chat_id"]),
    )
    if not row or data is None or newer:
        return
    with db.transaction():
        db.execute(
            "UPDATE agent_events SET data_json=?, closed_at=NULL WHERE id=?",
            (encoded(data), answered),
        )


def ask(jobs, experiment_id, agent, text, by_actor, data=None, chat_id=None, lang=None):
    """A message to a worker in one of its chats: kept with the language of the person's screen,
    the chat's open question answered by it, and the job of the worker's answer (its CLI kept
    for the chat; definition 28: no quick answer of a fast model before it)."""
    db = jobs.db
    if lang:
        data = {**(data or {}), "lang": lang}
    if experiment_id:
        experiment_row(db, experiment_id)
    worker_of(agent, experiment_id)
    chat_id = chat_of(db, experiment_id, agent, chat_id)
    closed = close_questions(db, chat_id, only_plain=True)
    # Words that close a question answer it, as a pressed option does.
    if closed and "answer_to" not in (data or {}):
        data = {**(data or {}), "answer_to": closed[-1]}
    event_id = add(
        db,
        experiment_id,
        agent,
        "human",
        text,
        by_actor=by_actor,
        data=data,
        chat_id=chat_id,
    )
    # Bound to its place's experiment, or, a library's worker, to the one the request reads.
    reads = ((data or {}).get("looking_at") or {}).get("experiment_id")
    queued = jobs.enqueue(
        experiment_id, agent, "answer_heavy", text[:60], event_id, bound=reads
    )
    return {
        "event_id": event_id,
        "job_id": queued["id"],
        "position": queued["position"],
    }


def _origin(db, event_id):
    """The worker a request was handed from and the chat of its offer (else None, None)."""
    if not event_id:
        return None, None
    row = line(db, event_id)
    data = json.loads(row["data_json"]) if row and row["data_json"] else {}
    return data.get("from_agent"), event_chat(db, data.get("from_event_id"))


def note_decided(db, proposal, chat_id=None):
    """A box was decided (applied, declined, outdated, failed): a line in its worker's
    conversation (chat_id: the chat it was decided in, else the one it was made in), and in the
    conversation it was handed from."""
    data = {
        "note": f"box_{proposal['state']}",
        "proposal_id": proposal["id"],
        "title": proposal["title"],
        "changed": proposal.get("changed"),
        "outcome": proposal.get("outcome"),
    }
    agent = proposal.get("agent")
    if agent in AGENTS:
        add(
            db,
            proposal["experiment_id"],
            agent,
            "note",
            data["note"],
            data=data,
            chat_id=chat_id or proposal.get("chat_id"),
        )
    origin, chat = _origin(db, proposal.get("from_event_id"))
    if origin in AGENTS and origin != agent:
        add(
            db,
            proposal["experiment_id"],
            origin,
            "note",
            data["note"],
            data=data,
            chat_id=chat,
        )


def note_own_decision(db, experiment_id, decision, agent, chat_id):
    """A person's own decision (no box, definition 21.3): a line in the steward's
    conversation of the experiment it was decided in (a library's decision too), as a box decided
    there has (what it was, what came of it)."""
    add(
        db,
        experiment_id,
        agent,
        "note",
        "decided",
        chat_id=chat_id,
        data={
            "note": "decided",
            "decision_id": decision["id"],
            "kind": decision["kind"],
            "title": decision["title"],
            "outcome": decision["outcome"],
        },
    )


def note_made(db, proposal):
    """A box was made from a handed request: the conversation it came from hears it."""
    origin, chat = _origin(db, proposal.get("from_event_id"))
    if origin in AGENTS and origin != proposal.get("agent"):
        add(
            db,
            proposal["experiment_id"],
            origin,
            "note",
            "box_made",
            chat_id=chat,
            data={
                "note": "box_made",
                "proposal_id": proposal["id"],
                "title": proposal["title"],
                "by_agent": proposal.get("agent"),
            },
        )


def changes_since(db, experiment_id, agent):
    """What happened since the worker's last answer: the server's lines after it."""
    last = db.one(
        "SELECT max(id) FROM agent_events WHERE experiment_id IS ? AND agent=?"
        f" AND kind IN ({','.join('?' * (len(ANSWERED) + 1))})",
        (experiment_id, agent, *ANSWERED, "failed"),
    )[0]
    rows = db.execute(
        "SELECT data_json FROM agent_events WHERE experiment_id IS ? AND agent=?"
        " AND kind='note' AND id>?",
        (experiment_id, agent, last or 0),
    )
    return [json.loads(r["data_json"]) for r in rows if r["data_json"]]


def answering(db, experiment_id, agent, chat_id=None):
    """The worker answers (in that chat, when one is given)."""
    return any(
        j["agent"] == agent
        and j["kind"] == "answer_heavy"
        and (chat_id is None or job_chat(db, j) == chat_id)
        for j in active_jobs(db, experiment_id)
    )


def jobs_of(request: Request):
    return request.app.state.jobs


# The talk's routes, one set for every place: an experiment's worker under
# /experiments/{experiment_id}, the library's under /library.
EXPERIMENT = "/experiments/{experiment_id}/agents/{agent}"
LIBRARY = "/library/agents/{agent}"


def current_reply(db, chat_id):
    """Only one line owns the numbers, even when several lines link to the same choices."""
    from .proposals import chat_box_states

    chat = chat_row(db, chat_id)
    if not chat or chat["deleted_at"]:
        return None
    # Before offer_ids, a proposal was displayed on its first mention in this chat.
    # A later link to it did not offer it again.
    states = chat_box_states(db, chat_id)
    latest = None
    seen = set()
    for row in db.execute(
        "SELECT id, kind, closed_at, json_extract(data_json, '$.offer_ids') AS offered,"
        " json_extract(data_json, '$.proposal_ids') AS linked FROM agent_events"
        " WHERE chat_id=? AND (kind='question' OR json_array_length(data_json, '$.proposal_ids')>0)"
        " ORDER BY id",
        (chat_id,),
    ):
        links = json.loads(row["linked"] or "[]")
        ids = (
            json.loads(row["offered"])
            if row["offered"]
            else [key for key in links if key in states and key not in seen]
        )
        seen.update(links)
        if row["kind"] == "question":
            latest = None if row["closed_at"] else {"line": row["id"], "ids": []}
        elif ids:
            latest = (
                {"line": row["id"], "ids": ids}
                if any(states.get(key) == "open" for key in ids)
                else None
            )
    return latest


@router.get(EXPERIMENT + "/events")
@router.get(LIBRARY + "/events")
def events_route(request: Request, agent: str, chat: int | None = None):
    db = request.app.state.db
    place = place_of(request)
    worker_of(agent, place)
    chat_id = chat_of(db, place, agent, chat)
    recent = conversation(db, place, agent, chat_id=chat_id)
    # An unanswered question or failure may predate the most recent page.
    # Keep the jump from the worker tied to the original, actionable line.
    earlier = [
        row
        for row in waiting_lines(db, place)
        if row["chat_id"] == chat_id and recent and row["id"] < recent[0]["id"]
    ]
    reply = current_reply(db, chat_id)
    if reply and reply["ids"] and recent and reply["line"] < recent[0]["id"]:
        earlier.append(line(db, reply["line"]))
        earlier.sort(key=lambda r: r["id"])
    return {
        "chat_id": chat_id,
        "reply": reply,
        "events": [event_out(r) for r in earlier + recent],
        "answering": answering(db, place, agent, chat_id),
    }


@router.get(EXPERIMENT + "/chats")
@router.get(LIBRARY + "/chats")
def chats_route(request: Request, agent: str):
    place = place_of(request)
    worker_of(agent, place)
    return {"chats": chats(request.app.state.db, place, agent)}


@router.post(EXPERIMENT + "/chats", status_code=201)
@router.post(LIBRARY + "/chats", status_code=201)
def new_chat_route(request: Request, agent: str):
    if request.headers.get("x-modelloop-agent"):
        raise ApiError(403, "agent_scope", "Only a person starts a chat")
    place = place_of(request)
    worker_of(agent, place)
    return {"id": new_chat(request.app.state.db, place, agent)}


@router.delete(EXPERIMENT + "/chats/{chat_id}")
@router.delete(LIBRARY + "/chats/{chat_id}")
def delete_chat_route(request: Request, agent: str, chat_id: int):
    """A chat and its lines go; boxes, notes and data stay. Not while it is answered."""
    if request.headers.get("x-modelloop-agent"):
        raise ApiError(403, "agent_scope", "Only a person deletes a chat")
    db = request.app.state.db
    place = place_of(request)
    worker_of(agent, place)
    if not db.one(
        "SELECT 1 FROM agent_chats WHERE id=? AND experiment_id IS ? AND agent=?",
        (chat_id, place, agent),
    ):
        raise not_found("Chat")
    if answering(db, place, agent, chat_id):
        raise ApiError(
            409, "agent_answering", "The worker is answering in it; delete after"
        )
    with db.transaction():
        # Hidden, not gone: a box or a write made from its lines still says which (#4 F-09).
        db.execute(
            "UPDATE agent_chats SET deleted_at=?, deleted_by=? WHERE id=?",
            (now(), actors.who_of(request), chat_id),
        )
    jobs_of(request).forget_chat(agent, chat_id)
    return {"deleted": chat_id}


@router.post(EXPERIMENT + "/messages", status_code=202)
@router.post(LIBRARY + "/messages", status_code=202)
def message_route(request: Request, agent: str, body: MessageInput):
    if request.headers.get("x-modelloop-agent"):
        raise ApiError(403, "agent_scope", "Workers do not write to workers")
    place = place_of(request)
    looking = body.looking_at.model_dump(exclude_none=True) if body.looking_at else None
    if looking and looking.get("experiment_id"):
        # The experiment the right shows, for the library's worker (else 404 before the line).
        experiment_row(request.app.state.db, looking["experiment_id"])
    data = {"looking_at": looking} if looking else None
    return ask(
        jobs_of(request),
        place,
        agent,
        body.text,
        actors.who_of(request),
        data=data,
        chat_id=body.chat_id,
        lang=language_of(request),
    )


def close_line(db, row, actor):
    """A person saw a failed answer (［確かめた］) or does not answer a question (［答えない］):
    it no longer counts. A question not answered says so, and its worker hears it in its next
    answer (a note; definition 44.2)."""
    data = json.loads(row["data_json"] or "{}")
    if row["kind"] == "question":
        data["unanswered"] = {"by": actor, "at": now()}
    closed = close_event(db, row["id"], data if row["kind"] == "question" else None)
    if closed and row["kind"] == "question":
        note = {"note": "question_unanswered", "title": row["text"]}
        add(
            db,
            row["experiment_id"],
            row["agent"],
            "note",
            note["note"],
            data=note,
            chat_id=row["chat_id"],
        )


@router.post(EXPERIMENT + "/events/{event_id}/close")
@router.post(LIBRARY + "/events/{event_id}/close")
def close_route(request: Request, agent: str, event_id: int):
    db = request.app.state.db
    row = line_at(db, event_id, place_of(request), agent)
    if row is None:
        raise not_found("Event")
    close_line(db, row, actors.who_of(request))
    return event_out(line(db, event_id))


def retry_notice(db, job_id, delay):
    db.execute(
        "UPDATE agent_events SET data_json=json_set(coalesce(data_json,'{}'),'$.retry_seconds',?) WHERE job_id=? AND kind='failed'",
        (delay, job_id),
    )
