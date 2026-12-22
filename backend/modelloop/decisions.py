"""Decisions (definition 4): what a decision fixed and that changed the facts, who decided it,
who asked for it and the proposal it came from (one at most), only added to. The function that
carries a decision out records it in its own transaction, and what it made holds the decision's
id. A person's own press makes no proposal (only a worker's box waits for a person). Written as
annotation's (agent_app/decisions.py); the place is an experiment, not a dataset.
"""

import json
from dataclasses import dataclass

from . import actors
from .db import encoded, new_id, now
from .errors import ApiError


@dataclass(frozen=True)
class By:
    """Who decides, and through what: the proposal a person applies (the server names it in the
    inner call), or the id the server gave a person's own decision to tell it in the chat."""

    who: str
    proposal_id: str | None = None
    decision_id: str | None = None


def by_of(request):
    return By(
        actors.who_of(request),
        request.headers.get("x-modelloop-proposal"),
        request.headers.get("x-modelloop-decision"),
    )


def record(db, experiment_id, kind, content, by: By, outcome=None):
    """Inside the caller's transaction: the decision added; its id. A proposal it comes from is
    being applied, of the same experiment (a library's decision, experiment_id None, may come from
    an experiment's box: a derived experiment), and asked for it."""
    asked = by.who
    if by.proposal_id is not None:
        from .proposals import box_row  # a box is decided by recording its decision

        box = box_row(db, by.proposal_id)
        if box["state"] != "applying" or experiment_id not in (
            None,
            box["experiment_id"],
        ):
            raise ApiError(
                409,
                "proposal_not_applying",
                "The decision names a proposal that is not being applied here",
            )
        asked = box["made_by"]
    decision_id = by.decision_id or new_id("dec-")
    db.execute(
        "INSERT INTO decisions(id, experiment_id, kind, content_json, decided_by, requested_by,"
        " proposal_id, outcome_json, decided_at) VALUES(?,?,?,?,?,?,?,?,?)",
        (
            decision_id,
            experiment_id,
            kind,
            encoded(content),
            by.who,
            asked,
            by.proposal_id,
            encoded(outcome) if outcome is not None else None,
            now(),
        ),
    )
    return decision_id


def decision_out(row):
    return {
        "id": row["id"],
        "experiment_id": row["experiment_id"],
        "kind": row["kind"],
        "content": json.loads(row["content_json"]),
        "decided_by": row["decided_by"],
        "requested_by": row["requested_by"],
        "proposal_id": row["proposal_id"],
        "outcome": json.loads(row["outcome_json"]) if row["outcome_json"] else None,
        "decided_at": row["decided_at"],
    }


def of_box(db, proposal_id):
    """The decision a box was decided by, None before one."""
    return db.one("SELECT * FROM decisions WHERE proposal_id=?", (proposal_id,))


def get_decision(db, decision_id):
    row = db.one("SELECT * FROM decisions WHERE id=?", (decision_id,))
    return decision_out(row) if row else None


def last_at(db, experiment_id):
    """When an experiment's newest decision was made, None before one."""
    return db.one(
        "SELECT max(decided_at) FROM decisions WHERE experiment_id=?", (experiment_id,)
    )[0]


def latest_of(db, experiment_id, kind):
    """An experiment's newest decision of a kind, None before one."""
    row = db.one(
        "SELECT * FROM decisions WHERE experiment_id=? AND kind=?"
        " ORDER BY decided_at DESC, rowid DESC LIMIT 1",
        (experiment_id, kind),
    )
    return decision_out(row) if row else None


def experiment_decisions(db, experiment_id):
    """An experiment's decisions (the library's: None), the newest first."""
    return [
        decision_out(r)
        for r in db.execute(
            "SELECT * FROM decisions WHERE experiment_id IS ? ORDER BY decided_at DESC",
            (experiment_id,),
        )
    ]
