"""Adopting a trial (definition 4): one trial chosen, and test scored once with the sealed labels
(final_eval.py, the only reader of them). The run whose test predictions are scored is the
trial's best on val_select by the scoring's metric (chosen on validation, never on test). Once per
experiment; afterwards no trial runs (stops.py: adopted).
"""

import json
from pathlib import Path

from . import decisions, evaluate, facts, final_eval, scorings, snapshot, tasks, trials
from .errors import ApiError, Model
from .experiments import experiment_row
from .facts import Reader


class AdoptInput(Model):
    trial: int


def chosen_run(db, var, experiment_id, number):
    """The trial's run to be adopted: its best scored run on val_select by the scoring's
    metric."""
    reader = Reader(db, var, experiment_id)
    trial = trials.trial_row(db, experiment_id, number)
    runs = [
        trials.run_out(db, r) | {"out_dir": r["out_dir"]}
        for r in trials.runs_of(db, trial["id"])
    ]
    best = facts.chosen_run(reader, {"runs": runs})
    if best is None:
        raise ApiError(422, "not_scored", "The trial has no scored run to adopt")
    return trial, best, reader.metric


def adopt(db, var, experiment_id, body: AdoptInput, by):
    """The trial adopted, a decision, and its test scored once."""
    row = experiment_row(db, experiment_id)
    if trials.adoption_of(db, experiment_id):
        raise ApiError(
            409, "adopted", "A trial was adopted already: test is scored once"
        )
    trial, run, metric = chosen_run(db, var, experiment_id, body.trial)
    snap = scorings.view(
        snapshot.load(Path(var), row["snapshot_id"]),
        scorings.of_experiment(db, experiment_id),
    )
    lines = (Path(run["out_dir"]) / "pred_test.jsonl").read_text().splitlines()
    scores = final_eval.score(
        Path(var), snap, [json.loads(line) for line in lines], tasks.of(snap)
    )
    with db.transaction():
        decision_id = decisions.record(
            db,
            experiment_id,
            "adopt",
            {"trial": trial["number"], "run": run["number"], "metric": metric},
            by,
            outcome={"test": scores["task"]},
        )
        trials.add_adoption(
            db,
            experiment_id,
            trial["id"],
            run["id"],
            scores,
            evaluate.digest(),
            decision_id,
        )
    return trials.adoption_of(db, experiment_id)
