"""Trials, their runs, the runs' evaluations and the adoption (definition 3, 4, 7). A trial is one
change tried: the trial it is compared with (none for the first), what it aims at and its
program. A trial has one run per seed; a run ends once, and its predictions are scored on the
validation splits. One trial may be adopted, its test scored once. The tables' owner: only this
module writes or reads `trials`, `runs`, `run_ends`, `evaluations` and `adoptions`; everything is
only added to.
"""

import json
from typing import Annotated

from pydantic import Field, StringConstraints

from . import decisions, plans, thoughts
from .config import VAR
from .db import encoded, new_id, now
from .errors import ApiError, Model, invalid, not_found
from .experiments import experiment_row, root_of

# How a run ended (training.py says which): scored is the one with evaluations.
ENDS = (
    "scored",
    "failed",
    "timeout",
    "no_model",
    "no_records",
    "records_broken",
    "eval_failed",
    "stopped",
    "interrupted",
)


EXPECTED_IMAGES = 4


class ExpectedImage(Model):
    image: str = Field(
        pattern=r"^[0-9a-f]{64}$",
        description="A val_select image by its sha (as trial_mistakes or trial_image give it).",
    )
    change: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
    ] = Field(
        description="What should change in it against the base, in the person's language:"
        " 「左の人の見落としが無くなる」."
    )


class TrialInput(Model):
    base: int | None = Field(
        None,
        description="The number of the trial this one is compared with (definition 7); none"
        " only for the experiment's first trial.",
    )
    aim: str = Field(
        min_length=1,
        max_length=2000,
        description="What the trial changes and what it should do, in a few lines.",
    )
    program: str = Field(
        min_length=1,
        max_length=200_000,
        description="The whole training program, as the box runs it (the experiment's"
        " contract says what it reads and writes).",
    )
    seeds: Annotated[list[int], Field(min_length=1, max_length=5)] = Field(
        default_factory=lambda: [0],
        description="One run per seed. One by default; more seeds are a way to see whether a"
        " difference is beyond the spread across seeds, proposed as such with what it costs of"
        " the budget (improvements C13).",
    )
    prepare_models: list[str] | None = Field(
        None,
        description="Only shelf model names whose pretrained weights the program needs."
        " Use [] for no new weights (e.g. a network trained from scratch)."
        " Omitted: prepare all plan candidates or, if unrestricted, the task's shelf.",
    )
    thought: int | None = Field(
        None,
        ge=1,
        description="The number of the thought this trial checks (thought_write); none when it"
        " checks none.",
    )


def trial_rows(db, experiment_id):
    return db.execute(
        "SELECT * FROM trials WHERE experiment_id=? ORDER BY number", (experiment_id,)
    )


def trial_row(db, experiment_id, number):
    row = db.one(
        "SELECT * FROM trials WHERE experiment_id=? AND number=?",
        (experiment_id, number),
    )
    if row is None:
        raise not_found("Trial")
    return row


def trial_by_id(db, trial_id):
    row = db.one("SELECT * FROM trials WHERE id=?", (trial_id,))
    if row is None:
        raise not_found("Trial")
    return row


def _run(row):
    """A run as read: its folder (kept relative to the records' folder, so the app can be moved:
    definition 2) under the records' folder of this app."""
    return {**dict(row), "out_dir": str(VAR / row["out_dir"])}


def run_row(db, run_id):
    row = db.one("SELECT * FROM runs WHERE id=?", (run_id,))
    if row is None:
        raise not_found("Run")
    return _run(row)


COUNTED = (
    "(coalesce(json_extract(e.usage_json, '$.steps'), 1) > 0"
    " OR json_extract(e.usage_json, '$.untrained') = 1)"
)


def run_count(db, experiment_id):
    return db.one(
        "SELECT count(*) FROM runs r LEFT JOIN run_ends e ON e.run_id = r.id"
        f" WHERE r.experiment_id=? AND (e.run_id IS NULL OR {COUNTED})",
        (experiment_id,),
    )[0]


def run_hours(db, experiment_id):
    """The hours the experiment's ended runs took, each from its start to its end, and how many
    runs have not ended (C9: the budget in time)."""
    ended = db.one(
        "SELECT coalesce(sum(julianday(e.ended_at) - julianday(e.started_at)), 0) * 24,"
        " count(e.run_id) FROM runs r JOIN run_ends e ON e.run_id = r.id"
        " WHERE r.experiment_id=? AND e.started_at IS NOT NULL",
        (experiment_id,),
    )
    going = db.one(
        "SELECT count(*) FROM runs r LEFT JOIN run_ends e ON e.run_id = r.id"
        " WHERE r.experiment_id=? AND e.run_id IS NULL",
        (experiment_id,),
    )[0]
    return {"used": ended[0], "ended": ended[1], "going": going}


def hours_per_run(db, experiment_id):
    """How long a run of this experiment takes, as far as its counted runs say (COUNTED): the
    median of their hours, start to end (None before any)."""
    rows = db.execute(
        "SELECT (julianday(e.ended_at) - julianday(e.started_at)) * 24 AS hours"
        " FROM runs r JOIN run_ends e ON e.run_id = r.id WHERE r.experiment_id=?"
        f" AND e.started_at IS NOT NULL AND {COUNTED} ORDER BY hours",
        (experiment_id,),
    )
    if not rows:
        return None
    middle = len(rows) // 2
    hours = [r["hours"] for r in rows]
    return hours[middle] if len(hours) % 2 else (hours[middle - 1] + hours[middle]) / 2


def runs_of(db, trial_id):
    return [
        _run(row)
        for row in db.execute(
            "SELECT * FROM runs WHERE trial_id=? ORDER BY number", (trial_id,)
        )
    ]


def run_end(db, run_id):
    return db.one("SELECT * FROM run_ends WHERE run_id=?", (run_id,))


def unfinished(db, experiment_id):
    return (
        db.one(
            "SELECT 1 FROM runs r LEFT JOIN run_ends e ON e.run_id=r.id"
            " WHERE r.experiment_id=? AND e.run_id IS NULL LIMIT 1",
            (experiment_id,),
        )
        is not None
    )


def last_end_at(db, experiment_id):
    """When an experiment's newest run ended, None before one."""
    return db.one(
        "SELECT max(e.ended_at) FROM run_ends e JOIN runs r ON r.id = e.run_id"
        " WHERE r.experiment_id=?",
        (experiment_id,),
    )[0]


def check_preparation(db, experiment_id, plan, names):
    if not names:
        return
    plans.validate_models(db, experiment_id, names)
    allowed = plans.models_named(plan)
    if allowed and not set(names).issubset(allowed):
        raise invalid(
            "Only prepare models from the plan's candidates.", candidates=allowed
        )


def preparation(db, trial):
    """Omission keeps earlier trials' preparation policy. An empty list opts out."""
    decision = decisions.get_decision(db, trial["decision_id"])
    return decision["content"].get("prepare_models") if decision else None


def check_pairing(db, base, candidate, seeds):
    """A check on every seed must be possible with the runs about to be started."""
    from . import evaluate, facts, scorings

    check = next(
        (c for c in candidate.get("checks", []) if c["measure"] == "paired_gain"),
        None,
    )
    if check is None:
        return False
    if base is None:
        raise invalid("A paired_gain check needs a base trial.")
    required = sorted(run["seed"] for run in runs_of(db, base["id"]))
    if sorted(seeds) != required:
        raise invalid(
            "For paired_gain, use all of the base trial's seeds exactly once.",
            base=base["number"],
            required_seeds=required,
            seeds=seeds,
        )
    references = [base]
    if repeat := check.get("repeat_trial"):
        other = trial_row(db, base["experiment_id"], repeat)
        if repeat == base["number"] or other["program"] != base["program"]:
            raise invalid(
                "For repeat_trial, cite a separate trial of the exact base program.",
                base=base["number"],
                repeat_trial=repeat,
            )
        references.append(other)
    basis = (
        scorings.of_experiment(db, base["experiment_id"])["key"],
        evaluate.digest(),
    )
    for row in references:
        previous = trial_out(db, row)
        scored = [
            run["seed"]
            for run in facts.scored_runs(previous, basis)
            if run["status"] == "scored"
        ]
        if sorted(scored) != required or len(previous["runs"]) != len(required):
            raise invalid(
                "The paired_gain comparison requires a complete selection score "
                "under the current evaluator for every seed of each control trial.",
                trial=row["number"],
                required_seeds=required,
                scored_seeds=sorted(scored),
            )
    return True


def create_trial(db, var, experiment_id, body: TrialInput, by):
    """A trial and its runs, a decision of the experiment (trial_run). The first trial has no
    base; every later one names one of this experiment (definition 7)."""
    experiment_row(db, experiment_id)
    if len(set(body.seeds)) != len(body.seeds):
        raise ApiError(422, "seeds_repeated", "Give each seed once")
    with db.transaction():
        last = db.one(
            "SELECT max(number) FROM trials WHERE experiment_id=?", (experiment_id,)
        )[0]
        if last is None and body.base is not None:
            raise ApiError(
                422, "base_none_yet", "The first trial is compared with nothing"
            )
        if last is not None and body.base is None:
            raise ApiError(
                422, "base_required", "Name the trial this one is compared with"
            )
        base = trial_row(db, experiment_id, body.base) if body.base else None
        if body.thought is not None:
            versions = thoughts.history(db, experiment_id, body.thought)
            if not versions:
                raise ApiError(
                    422,
                    "thought_unknown",
                    "Name a thought of this experiment (thought_write)",
                )
            check_pairing(db, base, versions[0].get("candidate") or {}, body.seeds)
        # The plan in force as it is decided (a first trial's: the one it fixed just before).
        plan = plans.latest(db, experiment_id)
        check_preparation(db, experiment_id, plan["content"], body.prepare_models)
        plan_id = plan["id"]
        number = (last or 0) + 1
        decision_id = decisions.record(
            db,
            experiment_id,
            "trial",
            {
                "number": number,
                "base": body.base,
                "aim": body.aim,
                "seeds": body.seeds,
                **(
                    {"prepare_models": body.prepare_models}
                    if body.prepare_models is not None
                    else {}
                ),
                "plan_id": plan_id,
                "thought": body.thought,
            },
            by,
        )
        trial_id = new_id("trl-")
        db.execute(
            "INSERT INTO trials(id, experiment_id, number, base_trial_id, aim, program,"
            " created_by, created_at, decision_id, plan_id, thought)"
            " VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            (
                trial_id,
                experiment_id,
                number,
                base["id"] if base else None,
                body.aim,
                body.program,
                by.who,
                now(),
                decision_id,
                plan_id,
                body.thought,
            ),
        )
        for index, seed in enumerate(body.seeds, start=1):
            db.execute(
                "INSERT INTO runs(id, trial_id, experiment_id, number, seed, out_dir,"
                " created_at) VALUES(?,?,?,?,?,?,?)",
                (
                    new_id("run-"),
                    trial_id,
                    experiment_id,
                    index,
                    seed,
                    # Relative to the records' folder: no absolute path of this machine.
                    str(
                        (
                            root_of(var, experiment_id)
                            / "runs"
                            / f"{number:02d}-{index}"
                        ).relative_to(var)
                    ),
                    now(),
                ),
            )
    return trial_out(db, trial_by_id(db, trial_id))


def end_run(db, run_id, status, started_at, usage, error=None, problems=()):
    """A run ended, once: how, when, what it used, the tail of its error, what its records lack."""
    if status not in ENDS:
        raise ValueError(f"No such end: {status}")
    with db.transaction():
        if run_end(db, run_id):
            raise ApiError(409, "run_ended", "The run has ended already")
        db.execute(
            "INSERT INTO run_ends(run_id, status, started_at, ended_at, usage_json, error,"
            " problems_json) VALUES(?,?,?,?,?,?,?)",
            (
                run_id,
                status,
                started_at,
                now(),
                encoded(usage),
                error,
                encoded(list(problems)),
            ),
        )


def add_evaluation(db, run_id, split, scores, scoring, digest):
    """A run's predictions on a split scored by a scoring (its id) and the evaluator of digest."""
    db.execute(
        "INSERT INTO evaluations(run_id, split, scores_json, scoring, digest, created_at)"
        " VALUES(?,?,?,?,?,?)",
        (run_id, split, encoded(scores), scoring, digest, now()),
    )


def evaluations_of(db, run_id):
    """A run's scores by split, each with the scoring and the evaluator it was scored by."""
    return {
        r["split"]: {
            **json.loads(r["scores_json"]),
            "scoring": r["scoring"],
            "digest": r["digest"],
        }
        for r in db.execute(
            "SELECT * FROM evaluations WHERE run_id=? ORDER BY id", (run_id,)
        )
    }


def add_adoption(db, experiment_id, trial_id, run_id, scores, digest, decision_id):
    db.execute(
        "INSERT INTO adoptions(experiment_id, trial_id, run_id, scores_json, digest,"
        " decision_id, created_at) VALUES(?,?,?,?,?,?,?)",
        (experiment_id, trial_id, run_id, encoded(scores), digest, decision_id, now()),
    )


def adoption_of(db, experiment_id):
    """The experiment's adoption, None before one."""
    row = db.one("SELECT * FROM adoptions WHERE experiment_id=?", (experiment_id,))
    if row is None:
        return None
    run = run_row(db, row["run_id"])
    return {
        "trial": trial_by_id(db, row["trial_id"])["number"],
        "run": run["number"],
        "seed": run["seed"],
        "test": json.loads(row["scores_json"]),
        "digest": row["digest"],
        "decision_id": row["decision_id"],
        "created_at": row["created_at"],
    }


def run_out(db, row):
    end = run_end(db, row["id"])
    return {
        "id": row["id"],
        "number": row["number"],
        "seed": row["seed"],
        "created_at": row["created_at"],
        # None until it ended: whether it waits or goes is its job's (jobs).
        "status": end["status"] if end else None,
        "started_at": end["started_at"] if end else None,
        "ended_at": end["ended_at"] if end else None,
        "usage": json.loads(end["usage_json"]) if end else None,
        "error": end["error"] if end else None,
        "problems": json.loads(end["problems_json"]) if end else [],
        "evaluations": evaluations_of(db, row["id"]),
    }


def trial_out(db, row):
    base = trial_by_id(db, row["base_trial_id"]) if row["base_trial_id"] else None
    return {
        "id": row["id"],
        "number": row["number"],
        "base": base["number"] if base else None,
        "aim": row["aim"],
        "program": row["program"],
        "prepare_models": preparation(db, row),
        # The plan's write in force when it was decided, and the thought it checks.
        "plan_id": row["plan_id"],
        "thought": row["thought"],
        "created_by": row["created_by"],
        "created_at": row["created_at"],
        "decision_id": row["decision_id"],
        "runs": [run_out(db, r) for r in runs_of(db, row["id"])],
    }


def list_trials(db, experiment_id):
    experiment_row(db, experiment_id)
    return {"trials": [trial_out(db, r) for r in trial_rows(db, experiment_id)]}
