"""Experiments (definition 2, 3): the place everything of one goal is in, as a dataset is in
annotation (agent_app/datasets.py; its dataset_row and dataset_rows are this module's
experiment_row and experiment_rows). An experiment uses one snapshot; a variation is made from
another experiment and keeps its goal, its measure and its snapshot (definition 2). The table's
owner: only this module writes or reads `experiments` and `experiment_numbers`.
"""

from pathlib import Path

from pydantic import Field

from . import decisions, plans, scorings, snapshot, tasks
from .config import VAR
from .db import new_id, now
from .errors import ApiError, Model, not_found


class ExperimentInput(Model):
    name: str = Field(min_length=1, max_length=200, description="What people call it.")
    snapshot_id: str | None = Field(
        None,
        description="The snapshot it learns from and is scored on. None for a variation:"
        " it keeps the one of the experiment it comes from.",
    )
    from_experiment_id: str | None = Field(
        None,
        description="The experiment this is a variation of (definition 2), or none for a new"
        " one. A variation keeps its goal, scoring and snapshot.",
    )
    goal: str = Field(
        "", max_length=2000, description="What it is for, in a few lines."
    )
    scoring: scorings.ScoringInput | None = Field(
        None,
        description="How its runs are scored (definition 16), kept until it ends: the"
        " snapshot's classes put together, for boxes the overlap and count score, the main"
        " metric and those watched. None: the task's default (each class its own; accuracy for"
        " classes, map50 for boxes). A variation keeps its origin's.",
    )


def root_of(var, experiment_id):
    """Where an experiment's files are kept: the box's data, the runs' outputs."""
    return Path(var) / "experiments" / experiment_id


def experiment_rows(db):
    """Every experiment as stored, the newest first."""
    return db.execute("SELECT * FROM experiments ORDER BY created_at DESC")


def of_scoring(db, key):
    """The experiments scored by a scoring: {id, number, name}, by their numbers (a scoring of the
    library is named to a person by the experiments it was made for)."""
    return [
        {"id": r["id"], "number": r["number"], "name": r["name"]}
        for r in db.execute(
            "SELECT id, number, name FROM experiments WHERE scoring_key=? ORDER BY number",
            (key,),
        )
    ]


def experiment_row(db, experiment_id):
    row = db.one("SELECT * FROM experiments WHERE id=?", (experiment_id,))
    if row is None:
        raise not_found("Experiment")
    return row


def snapshot_of(snapshot_id):
    """The snapshot, refused when it cannot be read or nothing can learn from its labels."""
    try:
        snap = snapshot.load(VAR, snapshot_id)
    except snapshot.DataError as exc:
        raise ApiError(
            422, "no_snapshot", f"The snapshot cannot be read: {exc}"
        ) from exc
    if snap.form not in tasks.BY_FORM:
        raise ApiError(
            422, "no_task", "Nothing here learns from this snapshot's labels"
        )
    return snap


def create_experiment(db, jobs, body: ExperimentInput, by):
    """An experiment made, a decision of the library: new from a snapshot, with its scoring (the
    task's default when none is given), or a variation of another (it keeps the goal, the
    scoring and the snapshot; the plan starts as that one's)."""
    if body.from_experiment_id is None and body.snapshot_id is None:
        raise ApiError(422, "no_snapshot", "A new experiment names its snapshot")
    origin = (
        experiment_row(db, body.from_experiment_id) if body.from_experiment_id else None
    )
    snapshot_id = origin["snapshot_id"] if origin else body.snapshot_id
    if origin and body.snapshot_id not in (None, snapshot_id):
        raise ApiError(
            422,
            "variation_keeps_snapshot",
            "A variation keeps its experiment's snapshot",
        )
    if origin and body.scoring is not None:
        raise ApiError(
            422,
            "variation_keeps_scoring",
            "A variation keeps its experiment's scoring; another scoring is a new experiment",
        )
    snap = snapshot_of(snapshot_id)
    values, names = (None, None) if origin else scorings.values_of(snap, body.scoring)
    content = (
        plans.latest(db, origin["id"])["content"]
        if origin
        else ({"goal": body.goal} if body.goal.strip() else {})
    )
    if origin and body.goal:
        content = {**content, "goal": body.goal}
    experiment_id = new_id("exp-")
    with db.transaction():
        scoring_key = (
            origin["scoring_key"]
            if origin
            else scorings.keep(db, values, names, by.who)
        )
        decision_id = decisions.record(
            db,
            None,
            "experiment",
            {
                "op": "create",
                "name": body.name,
                "snapshot_id": snapshot_id,
                "scoring": scoring_key,
                "from_experiment_id": body.from_experiment_id,
            },
            by,
        )
        number = db.one("SELECT last FROM experiment_numbers")["last"] + 1
        db.execute("UPDATE experiment_numbers SET last=?", (number,))
        db.execute(
            "INSERT INTO experiments(id, number, name, snapshot_id, scoring_key,"
            " from_experiment_id, created_by, created_at, decision_id)"
            " VALUES(?,?,?,?,?,?,?,?,?)",
            (
                experiment_id,
                number,
                body.name,
                snapshot_id,
                scoring_key,
                body.from_experiment_id,
                by.who,
                now(),
                decision_id,
            ),
        )
        plans.write(db, experiment_id, content, by.who, decision_id=decision_id)
    # A variation's plan may name its models: measured on its machine (definition 20).
    from . import estimates  # it reads the experiment

    estimates.ask(db, jobs, experiment_id)
    return get_experiment(db, experiment_id)


def _card(db, row):
    return {
        "id": row["id"],
        "number": row["number"],
        "name": row["name"],
        "snapshot_id": row["snapshot_id"],
        "scoring": scorings.scoring_out(scorings.scoring_row(db, row["scoring_key"])),
        "from_experiment_id": row["from_experiment_id"],
        "created_by": row["created_by"],
        "created_at": row["created_at"],
        "plan": plans.latest(db, row["id"])["content"],
    }


def list_experiments(db):
    return {"experiments": [_card(db, r) for r in experiment_rows(db)]}


def get_experiment(db, experiment_id):
    return _card(db, experiment_row(db, experiment_id))
