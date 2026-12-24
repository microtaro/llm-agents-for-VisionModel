"""Proposals: the boxes a worker makes ready and a person decides (annotation's
agent_app/proposals.py). Palantir's way: a worker makes a decision ready (the tool, its arguments,
why) and a person applies or declines it. Applying runs the same tool with the same arguments
through the HTTP API, so the tool's own input rules and the server's checks hold as they do when
the AI calls it; what came of it is kept.

A box keeps which worker it is of, what it showed (preview) and what it stood on (premise).
Applying first compares the premise with the records now and withdraws a box whose premise
another decision changed first, saying what changed; a person may change the values, which are
applied once and recorded; a refusal of the API leaves the box failed with the reason. A box is
also withdrawn when a write moves its ground (settle) or the worker moves to another
question or offer in its chat (offer). Reading a box writes nothing.
"""

import json
from typing import Annotated, Any, Literal

import httpx
from fastapi import APIRouter, Request
from pydantic import Field, StringConstraints, ValidationError

from . import actions, actors, config, decisions, program_view, stops
from .actions import DECISION_TOOLS, DECISIONS, place
from .actors import who_of
from .agent_chat import chat_of, chat_row, current_chat, current_reply, event_chat
from .agents import AGENTS, AgentName, worker_at
from .box_facts import facts, what_changed
from .db import encoded, new_id, now
from .errors import ApiError, Model, invalid, not_found, problems_of
from .experiments import experiment_row
from .jobs import job_row
from .mcp_general import GENERAL, kept_in_place, run_tool
from .trials import EXPECTED_IMAGES, ExpectedImage

router = APIRouter(prefix="/v1")

# The decisions a proposal may hold: the decisions of the one list.
Tool = Literal[DECISION_TOOLS]
Text = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)
]


# What a worker's proposal stands on (definition 6): an observation (something looked wrong), a
# piece of knowledge (a way known to work), or exploration (nothing seen; a try).
KINDS = ("observation", "knowledge", "exploration")


class Ground(Model):
    """One thing a proposal stands on, as the right shows it: a type with an id or conditions."""

    type: Annotated[str, StringConstraints(max_length=20)]
    id: Annotated[str, StringConstraints(max_length=200)] | None = None
    where: Annotated[dict[str, Any], Field(default_factory=dict, max_length=12)]
    title: Annotated[str, StringConstraints(max_length=200)] = ""


class ProposalInput(Model):
    # The worker it is of (a rule's box made on the work screen); an AI's comes from the
    # headers the server gave its CLI.
    agent: AgentName | None = None
    tool: Tool
    args: dict[str, Any]
    title: Text
    reason: Text
    # A worker's (definition 6; a person deciding needs none of them).
    kind: Literal[KINDS] | None = None
    grounds: Annotated[list[Ground], Field(max_length=8)] | None = None
    expectation: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)
        ]
        | None
    ) = None
    # A worker's trial with a base: which way the main metric on val_select should go against
    # it (definition 6; drawn beside the result on the map and the card).
    expected: Literal["up", "down"] | None = None
    # A worker's trial with a base: the val_select images it should change, and how.
    expected_images: (
        Annotated[list[ExpectedImage], Field(min_length=1, max_length=EXPECTED_IMAGES)]
        | None
    ) = None


class ApplyInput(Model):
    args: dict[str, Any] | None = None


class DeclineInput(Model):
    text: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""


def _parsed(value):
    return json.loads(value) if value else None


def is_waiting(row):
    """A box waits for the person: to be decided (definition 16)."""
    return row["state"] == "open"


def is_trouble(row):
    """A box that failed and the person has not seen: trouble (the person's turn)."""
    return row["state"] == "failed" and row["seen_at"] is None


def is_decided(row):
    """A box decided: applied, or failed when it was carried out (declined and withdrawn ones were
    not decided on)."""
    return row["state"] in ("applied", "failed")


def _box_out(db, row):
    return {
        "id": row["id"],
        "experiment_id": row["experiment_id"],
        "bot": row["bot"],
        "agent": row["agent"],
        "tool": row["tool"],
        "args": json.loads(row["args_json"]),
        "title": row["title"],
        "reason": row["reason"],
        "made_by": row["made_by"],
        "state": row["state"],
        # What the state says, as the server counts it (the screen does not make it again).
        "waiting": is_waiting(row),
        "execution_blocked": actions.execution_blocked(row["tool"]),
        "trouble": is_trouble(row),
        "decided": is_decided(row),
        "created_at": row["created_at"],
        "decided_at": row["decided_at"],
        "decided_by": row["decided_by"],
        "outcome": _parsed(row["outcome_json"]),
        "preview": _parsed(row["preview_json"]),
        "changed": _parsed(row["changed_json"]),
        "from_event_id": row["from_event_id"],
        "seen_at": row["seen_at"],
        "chat_id": row["chat_id"],
        # The box's place, from what it changes (place, step); its author is agent.
        "stage": row["bot"],
        "step": row["step"],
        "kind": row["kind"],
        "grounds": grounds_of(db, row["id"]),
        "expectation": row["expectation"],
        "expected": row["expected"],
        "expected_images": expected_images_of(db, row["id"]),
    }


def box_row(db, proposal_id):
    """A box as stored: the one place a box is read by its id (fact inventory 7)."""
    row = db.one("SELECT * FROM proposals WHERE id=?", (proposal_id,))
    if row is None:
        raise not_found("Proposal")
    return row


def candidate_of(row):
    """Reference saved by the trial preview, if this was a concrete candidate."""
    return (_parsed(row["preview_json"]) or {}).get("candidate")


def scope_of(row):
    """How this trial was routed when proposed, even after the plan changes."""
    return (_parsed(row["preview_json"]) or {}).get("scope")


def decline_reason(row):
    if row["state"] == "declined":
        return (_parsed(row["outcome_json"]) or {}).get("text")
    return None


def prior_decline(db, experiment_id, plan, base, program):
    """The last human choice on this program under the same plan and comparison."""
    key = None
    for row in db.execute(
        "SELECT id, state, args_json, outcome_json FROM proposals"
        " WHERE experiment_id=? AND tool='trial_run' AND state IN ('declined','applied')"
        " AND decided_by IN (?,?) AND json_extract(premise_json,'$.plan')=?"
        " AND json_extract(args_json,'$.base') IS ? ORDER BY decided_at DESC, rowid DESC",
        (experiment_id, actors.PERSON, actors.OUTSIDE, plan, base),
    ):
        if key is None:
            key = program_view.program_key(program)
        if program_view.program_key(json.loads(row["args_json"])["program"]) == key:
            if row["state"] == "applied":
                return None
            return {"id": row["id"], "reason": decline_reason(row)}
    return None


def _place_boxes(db, experiment_id):
    return db.execute(
        "SELECT * FROM proposals WHERE experiment_id IS ? ORDER BY created_at",
        (experiment_id,),
    )


def history(db, experiment_id):
    """All proposals in this experiment, including ones older than the chat's short list."""
    return [_box_out(db, row) for row in _place_boxes(db, experiment_id)]


def index(db, experiment_id):
    """Titles and references for the full history, without loading programs or previews."""
    rows = db.execute(
        "SELECT id,experiment_id,agent,chat_id,tool,title,state,created_at,decided_at,decided_by,"
        " CASE WHEN state='declined' THEN outcome_json END AS outcome_json"
        " FROM proposals WHERE experiment_id IS ? ORDER BY coalesce(decided_at, created_at) DESC, rowid DESC",
        (experiment_id,),
    )
    items = []
    for row in rows:
        item = dict(row)
        item["decline_reason"] = decline_reason(row)
        del item["outcome_json"]
        items.append(item)
    return items


def last_decided_at(db, experiment_id):
    """When a box of an experiment was last decided or declined, None before one."""
    return db.one(
        "SELECT max(decided_at) FROM proposals WHERE experiment_id=?"
        " AND state IN ('applied', 'declined')",
        (experiment_id,),
    )[0]


def waiting_boxes(db, experiment_id):
    """The boxes waiting at a place (an experiment, the library: None) for a person, the oldest
    first."""
    return [r for r in _place_boxes(db, experiment_id) if is_waiting(r)]


def every_waiting_box(db):
    """The boxes waiting at every place."""
    return [r for r in db.execute("SELECT * FROM proposals") if is_waiting(r)]


def unseen_trouble(db, experiment_id):
    """The boxes of a place that failed and the person has not seen: its trouble."""
    return [r for r in _place_boxes(db, experiment_id) if is_trouble(r)]


def see_trouble(db, experiment_id):
    """The place's trouble seen now; how many."""
    found = unseen_trouble(db, experiment_id)
    with db.transaction():
        for r in found:
            db.execute("UPDATE proposals SET seen_at=? WHERE id=?", (now(), r["id"]))
    return len(found)


def box_of_decision(db, decision_id):
    """The box a decision came from (a worker's, a person applied it), None for a person's own
    press."""
    decision = decisions.get_decision(db, decision_id) if decision_id else None
    if decision is None or decision["proposal_id"] is None:
        return None
    return box_row(db, decision["proposal_id"])


def learning_grounds(db, experiment_id):
    """Only the references needed to reopen a curve. Do not load programs, images or previews."""
    grouped = {}
    for row in db.execute(
        "SELECT p.id, json_extract(p.preview_json,'$.candidate.write') AS writing,"
        " g.type,g.object_id,g.where_json,g.count FROM proposals p LEFT JOIN proposal_grounds g"
        " ON g.proposal_id=p.id AND g.count>0 AND (g.type='trial_facts'"
        " OR (g.type='figure' AND json_extract(g.where_json,'$.name')='trials_curve'))"
        " WHERE p.experiment_id=? AND p.tool='trial_run'"
        " AND (g.type IS NOT NULL OR json_extract(p.preview_json,'$.candidate.write') IS NOT NULL)"
        " ORDER BY p.id,g.position",
        (experiment_id,),
    ):
        grounds = grouped.setdefault((row["id"], row["writing"]), [])
        if row["type"]:
            grounds.append(
                {
                    "type": row["type"],
                    "id": row["object_id"],
                    "count": row["count"],
                    "where": json.loads(row["where_json"]),
                }
            )
    return grouped


def grounds_of(db, proposal_id):
    return [
        {
            "type": r["type"],
            "id": r["object_id"],
            "where": json.loads(r["where_json"]),
            "count": r["count"],
            "title": r["title"],
        }
        for r in db.execute(
            "SELECT * FROM proposal_grounds WHERE proposal_id=? ORDER BY position",
            (proposal_id,),
        )
    ]


def expected_images_of(db, proposal_id):
    found = [
        {"image": r["image"], "change": r["change"]}
        for r in db.execute(
            "SELECT * FROM proposal_images WHERE proposal_id=? ORDER BY position",
            (proposal_id,),
        )
    ]
    return found or None


def made_boxes(db, job, agent):
    """The boxes an answer made (its request's, since the answer began), with their state and
    why one was withdrawn."""
    return db.execute(
        "SELECT * FROM proposals WHERE from_event_id=? AND created_at>=? AND agent=?"
        " ORDER BY created_at, rowid",
        (job["request_event_id"], job["started_at"], agent),
    )


def chat_box_states(db, chat_id):
    """Include decided slots when reading the order on an old line."""
    return dict(
        db.execute(
            "SELECT id, state FROM proposals WHERE chat_id=? AND from_event_id IS NOT NULL",
            (chat_id,),
        )
    )


def chat_boxes(db, chat_id):
    """Outstanding proposals from this conversation, in the order the worker made them."""
    return db.execute(
        "SELECT * FROM proposals WHERE chat_id=? AND from_event_id IS NOT NULL"
        " AND state='open' ORDER BY created_at, rowid",
        (chat_id,),
    )


def offer(db, chat_id, made, keep):
    """Move the retained proposals to this offer. The order of keep never renumbers them."""
    retained, new = [], []
    for row in chat_boxes(db, chat_id):
        if row["id"] in made:
            new.append(row["id"])
        elif row["id"] in keep:
            retained.append(row["id"])
        else:
            _withdraw(db, row, {"kind": "passed"}, actors.SERVER)
    return retained + new


def with_experiment(tool, args, experiment_id):
    """A decision's arguments with its experiment: a decision of an experiment names the proposal's
    (a worker or the screen may leave it out; another one is refused); one of the library is
    of no experiment and names its own in its arguments (definition 22.2)."""
    library = DECISIONS[tool].scope == "library"
    if library != (experiment_id is None):
        raise invalid(
            f"{tool} is a decision of the library: it has no experiment"
            if library
            else f"{tool} is a decision of an experiment: give its experiment"
        )
    if library or "experiment_id" not in GENERAL[tool].input.model_fields:
        return dict(args)
    if args.get("experiment_id") not in (None, experiment_id):
        raise invalid("The proposal's arguments are of another experiment")
    return {**args, "experiment_id": experiment_id}


def _checked(db, experiment_id, body: ProposalInput):
    """The decision's arguments by the tool's own input rules, now, not when applied."""
    if experiment_id is not None:
        experiment_row(db, experiment_id)
    given = with_experiment(body.tool, body.args, experiment_id)
    return _valid_args(body.tool, given).model_dump(mode="json", by_alias=True)


def _valid_args(tool, given):
    """A decision's arguments by its tool's input rules; wrong ones are refused as input, nothing
    written (issue #3 U-01: they went out as a broken write, "never blindly resend")."""
    try:
        return GENERAL[tool].input.model_validate(given)
    except ValidationError as exc:
        raise invalid(
            f"The arguments of {tool} are not valid; fix them and send again",
            problems=problems_of(exc.errors(), ("args",)),
        ) from exc


def _grounds(db, experiment_id, body: ProposalInput, actor):
    """A worker's proposal names its kind, what it looked at and what it expects (definition 6);
    each thing looked at is one the right can show, checked as a show is (object_types.
    check_show), and kept with its count. A person's own needs none."""
    from .object_types import LOOK_ONLY, check_show

    if not actors.is_agent(actor):
        return None
    missing = [
        name
        for name, given in (
            ("kind", body.kind),
            ("grounds", body.grounds),
            ("expectation", body.expectation),
        )
        if not given
    ]
    if (
        body.tool == "trial_run"
        and body.args.get("base") is not None
        and not body.expected
    ):
        missing.append("expected")
    if body.expected_images:
        _expected_images(db, experiment_id, body)
    if missing:
        raise invalid(
            "A worker's proposal says its kind, what it looked at (grounds) and what it"
            " expects (expectation; and for a trial with a base, expected: up or down, the way"
            " the main metric on val_select should go against it)",
            missing=missing,
        )
    checked = []
    for ground in body.grounds:
        if ground.type in LOOK_ONLY:
            raise invalid(
                "Scores by another scoring are for looking only: a proposal stands on the"
                " experiment's own scores (definition 16)",
                ground=ground.model_dump(),
            )
        show = {
            "type": ground.type,
            "id": ground.id,
            "where": [{"field": k, "value": str(v)} for k, v in ground.where.items()],
            "title": ground.title,
        }
        try:
            checked.append(check_show(db, experiment_id, show))
        except ApiError as exc:
            raise invalid(
                f"A ground cannot be shown: {exc.message}",
                ground=ground.model_dump(),
            ) from exc
    return checked


def _expected_images(db, experiment_id, body: ProposalInput):
    """A trial's expected images are of a trial with a base, each once, of val_select (the
    images a run is scored on, and the only ones its result is kept for), and of a task whose
    runs give each image's result (scorings.task_of: image_result; the features' probe is
    outside the box)."""
    from . import scorings, snapshot

    if body.tool != "trial_run" or body.args.get("base") is None:
        raise invalid(
            "Expected images are of a trial with a base (trial_run with base)"
        )
    if not hasattr(scorings.task_of(db, experiment_id), "image_result"):
        raise invalid("This task's runs give no result of each image to look at")
    names = [e.image for e in body.expected_images]
    if len(set(names)) != len(names):
        raise invalid("One expected image per image")
    shown = {
        r["sha256"]
        for r in snapshot.load(
            config.VAR, experiment_row(db, experiment_id)["snapshot_id"]
        ).rows("val_select")
    }
    unknown = [n[:12] for n in names if n not in shown]
    if unknown:
        raise invalid("Expected images are val_select's images", not_val_select=unknown)


def make(
    db,
    experiment_id,
    body: ProposalInput,
    actor,
    agent=None,
    from_event_id=None,
):
    kept = _checked(db, experiment_id, body)
    grounds = _grounds(db, experiment_id, body, actor)
    stage, step = place(body.tool, kept)
    # The library's decisions are the library's worker's (definition 22.5), an experiment's its
    # worker's (35.1): by the place (48.11).
    agent = (
        agent
        or body.agent
        or worker_at(None if DECISIONS[body.tool].scope == "library" else experiment_id)
    )
    if agent not in AGENTS:
        raise invalid("No such worker")
    for row in waiting_boxes(db, experiment_id):
        if (row["tool"], row["agent"]) != (body.tool, agent):
            continue
        waiting = json.loads(row["args_json"])
        if waiting == kept:
            return _box_out(db, row)
        if (
            body.tool == "trial_run"
            and actors.is_agent(actor)
            and waiting["base"] == kept["base"]
            and program_view.program_key(waiting["program"])
            == program_view.program_key(kept["program"])
        ):
            raise invalid(
                "This program is already waiting for a decision. Show that proposal.",
                proposal=row["id"],
            )
    preview, premise = facts(db, experiment_id, body.tool, kept)
    if body.tool == "trial_run" and (candidate := preview.get("candidate")):
        from . import thoughts

        if (
            actors.is_agent(actor)
            and kept.get("base") is not None
            and "source" in candidate
            and (candidate["state"] != "testing" or candidate["source"] is None)
        ):
            raise invalid(
                "Read trial_facts before proposing a changed trial. Write a testing hypothesis"
                " with the trial in trials and its measured basis or curve.",
                thought=kept["thought"],
            )
        if (
            candidate["plan"] != premise["plan"]
            or candidate["state"] in thoughts.JUDGED
        ):
            raise invalid(
                "Revisit the candidate against the current plan and write the active idea before proposing a trial.",
                thought=kept["thought"],
                write=candidate["write"],
                plan=premise["plan"],
            )
    proposal_id = new_id("prp-")
    with db.transaction():
        db.execute(
            "INSERT INTO proposals(id, experiment_id, bot, tool, args_json, title, reason,"
            " made_by, state, created_at, agent, premise_json, preview_json,"
            " from_event_id, step, chat_id, kind, expectation, expected)"
            " VALUES(?,?,?,?,?,?,?,?,'open',?,?,?,?,?,?,?,?,?,?)",
            (
                proposal_id,
                experiment_id,
                stage,
                body.tool,
                encoded(kept),
                body.title,
                body.reason,
                actor,
                now(),
                agent,
                encoded(premise),
                encoded(preview),
                from_event_id,
                step,
                _chat(db, experiment_id, agent, from_event_id),
                body.kind if grounds is not None else None,
                body.expectation if grounds is not None else None,
                body.expected if grounds is not None else None,
            ),
        )
        for position, ground in enumerate(grounds or []):
            db.execute(
                "INSERT INTO proposal_grounds(proposal_id, position, type, object_id,"
                " where_json, count, title) VALUES(?,?,?,?,?,?,?)",
                (
                    proposal_id,
                    position,
                    ground["type"],
                    ground["id"],
                    encoded(ground["where"]),
                    ground["count"],
                    ground["title"],
                ),
            )
        if grounds is not None:
            for position, image in enumerate(body.expected_images or []):
                db.execute(
                    "INSERT INTO proposal_images(proposal_id, position, image, change)"
                    " VALUES(?,?,?,?)",
                    (proposal_id, position, image.image, image.change),
                )
    made = _box_out(db, box_row(db, proposal_id))
    from .agent_chat import note_made

    note_made(db, made)
    return made


def _chat(db, experiment_id, agent, from_event_id):
    """The chat a box's lines go to: the one it was asked in, else the worker's latest at its
    place (the reception's in the library's talk, definition 22.5, 48.2)."""
    place = experiment_id if AGENTS[agent].place == "experiment" else None
    return event_chat(db, from_event_id) or current_chat(db, place, agent)


def _outdated(db, row):
    """The decision's (preview, premise) now when what it stood on changed, else None. What it
    names gone is a change too: (None, None). One that stands on nothing (making a new experiment)
    never goes out of date."""
    if not row["premise_json"] or json.loads(row["premise_json"]) == {}:
        return None
    try:
        preview, premise = facts(
            db, row["experiment_id"], row["tool"], json.loads(row["args_json"])
        )
    except ApiError:
        return None, None
    return None if premise == json.loads(row["premise_json"]) else (preview, premise)


def _withdraw(db, row, cause, actor, now_shown=None):
    """A waiting box whose ground moved on is withdrawn, saying what moved by name: the plan
    written again or what another decision changed first."""
    outcome = {"withdrawn": "changed", "cause": cause}
    if now_shown is not None:
        outcome["now"] = now_shown
    return _decide(db, row, "withdrawn", actor, outcome)


def _withdraw_changed(db, row, found, actor):
    """What the box stood on changed: what changed, as its type says (box_facts)."""
    preview, premise = found
    if premise is None:
        return _withdraw(db, row, {"kind": "gone"}, actor)
    cause = what_changed(
        db,
        row["experiment_id"],
        row["tool"],
        json.loads(row["args_json"]),
        json.loads(row["premise_json"]),
        premise,
    )
    return _withdraw(db, row, cause, actor, preview)


def settle(db):
    for row in every_waiting_box(db):
        if row["experiment_id"] and decisions.latest_of(
            db, row["experiment_id"], "adopt"
        ):
            _withdraw(db, row, {"kind": "experiment_ended"}, actors.SERVER)
            continue
        found = _outdated(db, row)
        if found is not None:
            _withdraw_changed(db, row, found, actors.SERVER)


def list_proposals(db, experiment_id, agent=None):
    """The open ones, oldest first (the longest waiting is not buried, the kanban research),
    then the last 20 decided, newest first (the decisions' record). No experiment: the library's."""
    if experiment_id is not None:
        experiment_row(db, experiment_id)
    where, params = "experiment_id IS ?", [experiment_id]
    if agent:
        where += " AND agent=?"
        params.append(agent)
    return _listed(db, where, params)


def library_worker_boxes(db):
    """The library's worker's boxes, the library's and those of an experiment it made there: its
    talk shows them in its lines (definition 22.5)."""
    return _listed(db, "agent=?", [worker_at(None)])


def _listed(db, where, params):
    rows = db.execute(
        f"SELECT * FROM proposals WHERE {where} ORDER BY (state='open') DESC,"
        " coalesce(decided_at, created_at) DESC LIMIT 200",
        tuple(params),
    )
    open_ones = sorted(
        (r for r in rows if r["state"] == "open"), key=lambda r: r["created_at"]
    )
    decided = [r for r in rows if r["state"] != "open"][:20]
    return {"proposals": [_shown(db, r) for r in [*open_ones, *decided]]}


def _shown(db, row):
    """A box as read."""
    return _box_out(db, row)


def _decide(db, row, state, actor, outcome=None, changed=None, chat_id=None):
    with db.transaction():
        db.execute(
            "UPDATE proposals SET state=?, decided_at=?, decided_by=?, outcome_json=?,"
            " changed_json=? WHERE id=? AND state IN ('open', 'applying')",
            (
                state,
                now(),
                actor,
                encoded(outcome) if outcome else None,
                encoded(changed) if changed else None,
                row["id"],
            ),
        )
        won = db.one("SELECT changes()")[0]
    decided = _box_out(db, box_row(db, row["id"]))
    if won:
        _told(db, decided, chat_id)
    return decided


def _told(db, proposal, chat_id=None):
    """The worker's conversation hears what became of its box (step 24 design 3.7), in the chat
    it was decided in (_told_chat), else the one it was made in."""
    from .agent_chat import note_decided

    note_decided(db, proposal, chat_id)


def _told_chat(db, row, chat_id):
    made = chat_row(db, row["chat_id"])
    if not made:
        return row["chat_id"]
    return chat_of(db, made["experiment_id"], row["agent"], chat_id)


def changes(before, after):
    """The values a person changed: {key: [before, after]} of the keys either sets."""
    return {
        k: [before.get(k), after.get(k)]
        for k in sorted(set(before) | set(after))
        if before.get(k) != after.get(k)
    }


def settle_applying(db):
    for row in list(db.execute("SELECT * FROM proposals WHERE state='applying'")):
        done = decisions.of_box(db, row["id"])
        if done is None:
            with db.transaction():
                db.execute(
                    "UPDATE proposals SET state='open' WHERE id=? AND state='applying'",
                    (row["id"],),
                )
            continue
        outcome = json.loads(done["outcome_json"]) if done["outcome_json"] else None
        _decide(db, row, "applied", done["decided_by"], outcome or {"done": True})


def _check_offer(db, proposal_id, chat_id, event):
    """A kept proposal can still be open after the buttons on its old line expired."""
    if event is None:
        return
    reply = current_reply(db, chat_id)
    if not reply or reply["line"] != event or proposal_id not in reply["ids"]:
        raise ApiError(409, "reply_changed", "The choices in this conversation changed")


def _take(db, proposal_id, chat_id=None, event=None):
    """The box taken to be applied, by one press only (issue #5-1: two presses at once, the
    band and a "1" in the talk, both ran it): whether this one took it."""
    with db.transaction():
        _check_offer(db, proposal_id, chat_id, event)
        db.execute(
            "UPDATE proposals SET state='applying' WHERE id=? AND state='open'",
            (proposal_id,),
        )
        return db.one("SELECT changes()")[0] == 1


async def apply_box(
    request: Request, proposal_id, actor, override=None, chat_id=None, event=None
):
    db = request.app.state.db
    if not _take(db, proposal_id, chat_id, event):
        raise ApiError(409, "proposal_decided", "The proposal is decided already")
    try:
        decided = await _apply_taken(
            request, box_row(db, proposal_id), actor, override, chat_id
        )
    except BaseException:
        # Refused before it was decided (wrong values):
        # the box waits again as it was.
        with db.transaction():
            db.execute(
                "UPDATE proposals SET state='open' WHERE id=? AND state='applying'",
                (proposal_id,),
            )
        raise
    _turn_after(request, decided["experiment_id"])
    return decided


def _turn_after(request, experiment_id, chat_id=None):
    from . import progress  # progress reads the boxes

    if experiment_id:
        progress.wake_on_turn(
            request.app.state.db,
            config.VAR,
            request.app.state.jobs,
            experiment_id,
            chat_id,
        )


async def _apply_taken(request, row, actor, override, chat_id=None):
    db = request.app.state.db
    told = _told_chat(db, row, chat_id)
    actions.require_available(row["tool"])
    proposed = json.loads(row["args_json"])
    found = _outdated(db, row)
    if found is not None:
        _withdraw_changed(db, row, found, actor)
        raise ApiError(
            409,
            "proposal_withdrawn",
            "What the proposal was based on changed after it was made; it was withdrawn",
        )
    used = with_experiment(
        row["tool"], {**proposed, **(override or {})}, row["experiment_id"]
    )
    args = _valid_args(row["tool"], used)
    taken = args.model_dump(mode="json", by_alias=True)
    changed = changes(proposed, taken) if override else None
    headers = {**actors.headers_of(actor), "X-Modelloop-Proposal": row["id"]}
    try:
        kept = await _carry_out(request, row["tool"], args, headers)
    except httpx.HTTPStatusError as exc:
        # The API's own refusal, as it said it (a run going, nothing to save…).
        error = exc.response.json().get("error", {})
        if row["tool"] == "trial_run" and error.get("code") in {
            "experiment_stopped",
            "over_budget",
            "over_budget_hours",
        }:
            # The person can inspect the proposal before deciding whether to
            # resume. No run or decision was made. apply_box restores "open".
            raise _refused(exc) from exc
        _decide(
            db,
            row,
            "failed",
            actor,
            {"error": error.get("code"), "message": error.get("message")},
            changed,
            told,
        )
        raise _refused(exc) from exc
    return _decide(db, row, "applied", actor, kept or {"done": True}, changed, told)


async def _carry_out(request, tool, args, headers):
    """A decision carried out by its tool through the HTTP API, with the headers of who decides
    (and of the box applied), so the tool's input rules and the server's checks hold as when the
    AI calls it (step 22). What came of it, as the screen shows it."""
    transport = httpx.ASGITransport(app=request.app)
    async with httpx.AsyncClient(
        transport=transport, base_url=config.INSIDE, timeout=None
    ) as http:

        async def ask_api(method, path, allow=(), **kwargs):
            response = await http.request(
                method, kept_in_place(path), headers=headers, **kwargs
            )
            if response.status_code not in allow:
                response.raise_for_status()
            return response

        data = await run_tool(tool, args, ask_api, ask_api)
    return {
        k: data[k] for k in ("id", "number", "name", "status", "count") if k in data
    }


def _refused(exc):
    error = exc.response.json().get("error", {})
    return ApiError(
        exc.response.status_code,
        error.get("code", "apply_failed"),
        error.get("message", "The decision could not be carried out"),
        error.get("details"),
    )


def _made_by_request(request, experiment_id, body):
    """An AI worker's proposal (through its MCP tool): the worker and the message it answers
    come from the headers the server gave its CLI, not from what it wrote."""
    agent = request.headers.get("x-modelloop-agent")
    job = request.headers.get("x-modelloop-job")
    db = request.app.state.db
    asked = None
    if job:
        found = job_row(db, job)
        asked = found["request_event_id"] if found else None
    return make(
        db, experiment_id, body, who_of(request), agent=agent, from_event_id=asked
    )


@router.post("/experiments/{experiment_id}/proposals", status_code=201)
async def make_route(request: Request, experiment_id: str, body: ProposalInput):
    """Only a trial left to the worker by this plan and this hypothesis can run at once."""
    worker = request.headers.get("x-modelloop-agent")
    # make may return an existing proposal. Repeating it in words cannot approve it.
    pending = (
        {r["id"] for r in waiting_boxes(request.app.state.db, experiment_id)}
        if worker and body.tool == "trial_run"
        else set()
    )
    made = _made_by_request(request, experiment_id, body)
    if (
        worker
        and made["id"] not in pending
        and made["waiting"]
        and made["tool"] == "trial_run"
        and not made["execution_blocked"]
        and (made["preview"].get("scope") or {}).get("reason") == "delegated"
        # Within the budget and the server's rules: else it waits for the person, who decides
        # whether the experiment goes on (definition 11).
        and not stops.status(request.app.state.db, config.VAR, experiment_id)["reasons"]
    ):
        return await apply_box(request, made["id"], actors.agent(worker))
    return made


@router.post("/library/proposals", status_code=201)
def make_library_route(request: Request, body: ProposalInput):
    """A decision of the library made ready (making an experiment)."""
    return _made_by_request(request, None, body)


@router.get("/library/proposals")
def list_library_route(request: Request):
    return library_worker_boxes(request.app.state.db)


@router.post("/experiments/{experiment_id}/proposals/preview")
def preview_route(request: Request, experiment_id: str, body: ProposalInput):
    return _preview(request.app.state.db, experiment_id, body)


@router.post("/library/proposals/preview")
def preview_library_route(request: Request, body: ProposalInput):
    """What a person's own decision of the library would do (making an experiment: how its runs
    will be scored, seen before it is made; definition 16)."""
    return _preview(request.app.state.db, None, body)


def _preview(db, experiment_id, body: ProposalInput):
    kept = _checked(db, experiment_id, body)
    preview, _ = facts(db, experiment_id, body.tool, kept)
    return {"tool": body.tool, "args": kept, "preview": preview, "title": body.title}


@router.post("/experiments/{experiment_id}/decisions", status_code=201)
async def decide_route(
    request: Request, experiment_id: str, body: ProposalInput, chat: int | None = None
):
    if request.headers.get("x-modelloop-agent"):
        raise ApiError(403, "agent_scope", "A worker proposes; only a person decides")
    db = request.app.state.db
    who = who_of(request)
    agent = worker_at(experiment_id)
    chat_id = chat_of(db, experiment_id, agent, chat)
    kept = _checked(db, experiment_id, body)
    decision_id = new_id("dec-")
    headers = {**actors.headers_of(who), "X-Modelloop-Decision": decision_id}
    try:
        outcome = await _carry_out(
            request, body.tool, _valid_args(body.tool, kept), headers
        )
    except httpx.HTTPStatusError as exc:
        raise _refused(exc) from exc
    # The experiment's worker's talk hears it (definition 35.1), as of a box decided there: the
    # chat it was decided in (chat), else its latest.
    decision = {
        **decisions.get_decision(db, decision_id),
        "title": body.title,
        "outcome": outcome,
    }
    from .agent_chat import note_own_decision

    note_own_decision(db, experiment_id, decision, agent, chat_id)
    _turn_after(request, experiment_id, chat_id)
    return decision


@router.get("/experiments/{experiment_id}/proposals")
def list_proposals_route(
    request: Request, experiment_id: str, agent: str | None = None
):
    return list_proposals(request.app.state.db, experiment_id, agent)


@router.get("/proposals/{proposal_id}")
def get_proposal_route(request: Request, proposal_id: str):
    db = request.app.state.db
    return _shown(db, box_row(db, proposal_id))


@router.post("/proposals/{proposal_id}/apply")
async def apply_route(
    request: Request,
    proposal_id: str,
    body: ApplyInput | None = None,
    chat: int | None = None,
    event: int | None = None,
):
    """chat: the chat it is decided in (definition 81), told what came of it."""
    if request.headers.get("x-modelloop-agent"):
        raise ApiError(403, "agent_scope", "Only a person applies a proposal")
    override = body.args if body else None
    return await apply_box(request, proposal_id, who_of(request), override, chat, event)


def decline(db, proposal_id, actor, chat_id=None, text="", event=None):
    """A person does not do it (［しない］, and closing the person's turns, definition 44.2):
    the box closed, nothing changed, its worker told (in the chat it was declined in)."""
    # The decline and its line (including the person's words) become visible together.
    # No apply can take the open proposal between this check and the decision.
    with db.transaction():
        _check_offer(db, proposal_id, chat_id, event)
        row = box_row(db, proposal_id)
        if row["state"] != "open":
            raise ApiError(409, "proposal_decided", "The proposal is decided already")
        return _decide(
            db,
            row,
            "declined",
            actor,
            outcome={"text": text} if text else None,
            chat_id=_told_chat(db, row, chat_id),
        )


@router.post("/proposals/{proposal_id}/decline")
def decline_route(
    request: Request,
    proposal_id: str,
    chat: int | None = None,
    body: DeclineInput | None = None,
    event: int | None = None,
):
    if request.headers.get("x-modelloop-agent"):
        raise ApiError(403, "agent_scope", "Only a person declines a proposal")
    declined = decline(
        request.app.state.db,
        proposal_id,
        who_of(request),
        chat,
        body.text if body else "",
        event,
    )
    _turn_after(request, declined["experiment_id"])
    return declined


@router.post("/proposals/{proposal_id}/seen")
def seen_route(request: Request, proposal_id: str):
    """A person saw a failed or outdated box: it no longer counts as trouble."""
    db = request.app.state.db
    row = box_row(db, proposal_id)
    with db.transaction():
        db.execute(
            "UPDATE proposals SET seen_at=? WHERE id=? AND seen_at IS NULL",
            (now(), row["id"]),
        )
    return _box_out(db, box_row(db, row["id"]))
