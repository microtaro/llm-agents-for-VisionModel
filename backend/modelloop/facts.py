"""What is derived from the records and never stored (definition 3, 導く): the measure's state, the
data's facts, a trial's facts and the comparison of two trials. Values only: the screen's
dictionary words them, a worker reads them as they are (the earlier facts.py wrote sentences; its
computations are kept: the task's loss_facts, paired and mistaken, analyses.checkpoints). What
cannot be derived says why (missing: a reason's code), never stood in for.
"""

import hashlib
import json
from collections import OrderedDict
from decimal import Decimal
from pathlib import Path
from threading import Lock
from weakref import WeakValueDictionary

from . import (
    evalset,
    evaluate,
    experiments,
    image_facts,
    learning,
    plans,
    runner,
    scorings,
    shelf,
    snapshot,
    tasks,
    trials,
    watch,
)
from .settings import read_settings

# The plan's limits a run's measurements are held to (plans.PlanInput: {"latency_ms": 10, ...}).
MEASURED = tuple(plans.Limits.model_fields)  # the limits the plan can set, as measured
MOST_STEPS = 300  # a curve's points, thinned for drawing
MISTAKES = 24


class Reader:
    """What the derived types of one experiment read, loaded once."""

    def __init__(self, db, var, experiment_id):
        self.db, self.var, self.experiment_id = db, Path(var), experiment_id
        row = experiments.experiment_row(db, experiment_id)
        # The snapshot as it is (its data's facts), and as the experiment's scoring sees it
        # (its classes put together: what the runs learn, are scored by and compared on).
        self.raw = snapshot.load(self.var, row["snapshot_id"])
        self.scoring = scorings.of_experiment(db, experiment_id)
        self.snap = scorings.view(self.raw, self.scoring)
        self.root = experiments.root_of(self.var, experiment_id)
        self.task = tasks.of(self.snap)
        self.classes = self.snap.class_ids
        self.names = [c["name"] for c in self.snap.classes]
        self.labels = self.task.labels_of(self.snap, "val_select")
        plan = plans.latest(db, experiment_id)
        self.plan, self.plan_id = plan["content"], plan["id"]
        self.metric = self.scoring["values"]["metric"]
        # Runs are compared only within one scoring and one evaluator version (definition 16).
        self.basis = (self.scoring["key"], evaluate.digest())
        self._predictions = {}
        self._validation = {}

    def predictions(self, out_dir):
        if out_dir not in self._predictions:
            self._predictions[out_dir] = self.task.predictions(
                out_dir, evalset.items(self.root), self.snap
            )
        return self._predictions[out_dir]

    def validation(self, trial, run):
        """Only the images a worker and a person may inspect, by sha."""
        if run["id"] not in self._validation:
            folder = self.run_rows(trial["id"])[run["id"]]["out_dir"]
            self._validation[run["id"]] = {
                p["sha256"]: p for p in self.predictions(folder)["val_select"]
            }
        return self._validation[run["id"]]

    def trials(self):
        return trials.list_trials(self.db, self.experiment_id)["trials"]

    def run_rows(self, trial_id):
        return {r["id"]: r for r in trials.runs_of(self.db, trial_id)}


def _value(run, metric, split="val_select"):
    scores = run["evaluations"].get(split)
    return scores["task"][metric] if scores else None


def scored_runs(trial, basis):
    """A trial's runs with their scores on val by the basis (the experiment's scoring and the
    evaluator now; annotation's of_requirement): those that ran to their end, and those a person
    stopped whose last checkpoint was scored (annotation: a run stopped with some results made is
    used). The one place a run counts in a comparison, a figure or an adoption; a run scored
    another way is left out (definition 16: "採点が違う"), and so is one whose records were found
    broken, scored only to be seen (the contract: it does not count, however good; D12)."""
    return [
        r
        for r in trial["runs"]
        if r["status"] in ("scored", "stopped")
        and (ev := r["evaluations"].get("val_select"))
        and (ev["scoring"], ev["digest"]) == tuple(basis)
    ]


def _selection_values(trial, basis, metric):
    return [_value(run, metric) for run in scored_runs(trial, basis)]


def scored_elsewhere(trial, basis):
    return [
        r
        for r in trial["runs"]
        if r["status"] in ("scored", "stopped")
        and (ev := r["evaluations"].get("val_select"))
        and (ev["scoring"], ev["digest"]) != tuple(basis)
    ]


def _spread(values):
    """The runs' spread (largest minus smallest), None for fewer than two."""
    return round(max(values) - min(values), 4) if len(values) > 1 else None


def counts_at_score(run):
    """Errors and hits at the experiment's threshold, over the whole selection set."""
    return learning.detection_counts(run["evaluations"]["val_select"]["form"])


def chosen_run(r, trial, *, seed=None):
    """An exact seed if requested, otherwise the best scored run (also for adoption).
    Never substitute a representative when the requested side is missing."""
    scored = scored_runs(trial, r.basis)
    if seed is not None:
        return next((run for run in scored if run["seed"] == seed), None)
    if not scored:
        return None
    return max(scored, key=lambda run: _value(run, r.metric))


def seed_scores(r, trial, *, base=None):
    """Align the final selection scores by seed, not by run number or rank.

    Keep the union of the planned seeds, including an unscored or absent side.
    The ordinary mean and paired bootstrap use their own populations.
    """

    def side(t):
        if not t:
            return {}
        eligible = {run["seed"] for run in scored_runs(t, r.basis)}
        return {
            run["seed"]: (
                run["number"],
                _value(run, r.metric) if run["seed"] in eligible else None,
                run["status"],
            )
            for run in t["runs"]
        }

    a, b = side(base), side(trial)
    result = []
    for seed in sorted(a.keys() | b.keys()):
        old_run, old, old_status = a.get(seed, (None, None, None))
        run, score, status = b.get(seed, (None, None, None))
        result.append(
            {
                "seed": seed,
                "base_run": old_run,
                "before": old,
                "base_status": old_status,
                "run": run,
                "score": score,
                "status": status,
                # Respect a bound such as 0.10 on recorded scores 0.8 -> 0.9.
                "difference": float(Decimal(str(score)) - Decimal(str(old)))
                if old is not None and score is not None
                else None,
            }
        )
    return result


def _fits(r, trial, plan=None):
    """Whether every scored run of the trial is within the plan's limits (True with none)."""
    return all(
        m["margin"] is not None and m["margin"] >= 0
        for run in scored_runs(trial, r.basis)
        for m in _limits(r.plan if plan is None else plan, run["usage"]).values()
    )


def best_of(r, *, among=None, plan=None):
    """The best trial on the measure: the highest mean on val_select among the trials whose
    runs are all within the plan's limits (a model over a limit does not count, however good its
    metric). None with no scored trial, or none within the limits. The one place that says which
    trial is the best: the measure, the figures and the adoption's choice read it."""
    candidates = r.trials() if among is None else among
    means = {}
    for t in candidates:
        values = _selection_values(t, r.basis, r.metric)
        if values and _fits(r, t, plan):
            means[t["number"]] = sum(values) / len(values)
    if not means:
        return None
    number = max(means, key=means.__getitem__)
    return next(t for t in candidates if t["number"] == number)


def _limits(plan, usage):
    """Each of the plan's limits with the run's measurement and its margin (negative: over)."""
    limits = plan.get("limits") or {}
    return {
        key: {
            "limit": limits[key],
            "value": usage.get(key),
            "margin": round(limits[key] - usage[key], 3)
            if usage.get(key) is not None
            else None,
        }
        for key in MEASURED
        if key in limits
    }


# ---------- the measure's state ----------


def measure_state(db, var, experiment_id):
    """The measure: which metric, on how many images, the best trial (best_of) with its value and
    its distance to the ceiling (every metric is in [0, 1], higher better), each trial's runs'
    spread and whether it is within the plan's limits, and the limits against the best trial's
    chosen run."""
    r = Reader(db, var, experiment_id)
    out = {
        "metric": r.metric,
        "metrics": list(r.task.METRICS),
        "images": len(r.labels),
        "ceiling": 1.0,
        "limits": r.plan.get("limits") or {},
        # What trials are compared under (definition 7, the comparing conditions): the images
        # they learn from and are scored on, and the time one run may take now.
        "conditions": {
            "train_images": len(r.snap.rows("train")),
            "val_images": len(r.labels),
            "limit_seconds": read_settings(db)["run_seconds"],
        },
    }
    trials_ = []
    for t in r.trials():
        values = _selection_values(t, r.basis, r.metric)
        if values:
            trials_.append(
                {
                    "trial": t["number"],
                    "values": values,
                    "mean": round(sum(values) / len(values), 4),
                    "spread": _spread(values),
                    "within_limits": _fits(r, t),
                }
            )
    out["trials"] = trials_
    if not trials_:
        return {**out, "missing": "no_scored_run"}
    best_trial = best_of(r)
    if best_trial is None:
        return {**out, "missing": "none_within_limits"}
    best = next(t for t in trials_ if t["trial"] == best_trial["number"])
    out["best"] = {
        **best,
        "to_ceiling": round(1.0 - best["mean"], 4),
        "limits": _limits(r.plan, chosen_run(r, best_trial)["usage"]),
    }
    spreads = [t["spread"] for t in trials_ if t["spread"] is not None]
    out["largest_spread"] = max(spreads) if spreads else None
    return out


# ---------- the data's facts ----------


def dataset_facts(snap):
    """Identify the images independently of labels, the split and import names.
    The test manifest only contains image IDs. No test annotations enter the summary.
    """
    task = tasks.of(snap)
    train = snap.rows("train")
    # Count in the task's units, retaining label IDs even for duplicate display names.
    counts = task.data_counts(train, {key: key for key in snap.class_ids})
    by_label = next(v for v in counts.values() if isinstance(v, dict))
    partitions = {}
    for split in (*snapshot.SPLITS, "test"):
        rows = train if split == "train" else snap.rows(split)
        partitions[split] = sorted(row["sha256"] for row in rows)
    images = sorted(sha for group in partitions.values() for sha in group)
    # The manifest is in SHA order. Ignore importer metadata when comparing
    # training annotations for versions that have the same split assignment.
    labels = hashlib.sha256()
    for row in train:
        labels.update(json.dumps(row["label"], sort_keys=True).encode())
    return {
        "image_set": hashlib.sha256("".join(images).encode()).hexdigest()
        if images
        else None,
        "partition": hashlib.sha256(json.dumps(partitions).encode()).hexdigest(),
        "training_annotation_key": labels.hexdigest(),
        "training": {
            "unit": task.COUNTED,
            "by_label": {key: by_label.get(key, 0) for key in snap.class_ids},
            "empty_images": counts.get("images_without_objects"),
        },
    }


def data_facts(db, var, experiment_id):
    """Each split's counts by class (test's images only: its labels are sealed), the largest and
    smallest class of each, how far val_select's class shares are from train's, and what the
    snapshot says it did not check. The data as it is: its own classes, not the scoring's."""
    r = Reader(db, var, experiment_id)
    names = {c["label_id"]: c["name"] for c in r.raw.classes}
    splits = {}
    for split in ("train", "val_select", "val_watch"):
        counts = r.task.data_counts(r.raw.rows(split), names)
        by_class = next(v for v in counts.values() if isinstance(v, dict))
        values = list(by_class.values())
        splits[split] = {
            **counts,
            "images": len(r.raw.rows(split)),
            "largest": max(values) if values else 0,
            "smallest": min(values) if values else 0,
        }
    shares = {}
    for split in ("train", "val_select"):
        by_class = next(v for v in splits[split].values() if isinstance(v, dict))
        total = sum(by_class.values())
        shares[split] = {k: v / total for k, v in by_class.items()} if total else {}
    shift = max(
        (
            abs(shares["train"].get(name, 0.0) - shares["val_select"].get(name, 0.0))
            for name in set(shares["train"]) | set(shares["val_select"])
        ),
        default=0.0,
    )
    return {
        "form": r.raw.form,
        "classes": [c["name"] for c in r.raw.classes],
        "splits": splits,
        "test": {"images": len(r.raw.rows("test"))},
        "largest_share_shift": round(shift, 4),
        # The images' sizes and brightness, and those that look the same (image_facts: checked
        # now, so the snapshot's word that it did not check them is left out).
        "images": image_facts.summary(r.var, r.raw),
        "unchecked": [
            u for u in r.raw.meta.get("unchecked", []) if u != "near-duplicate images"
        ],
    }


# ---------- a trial's facts ----------


def _curve(out_dir):
    """The records' steps (each with its epoch and each named param group's learning rate), thinned
    for drawing, the changes in how it trained, and what it trained on and how many epochs it
    planned (the box's record.Record wrote them from Lightning)."""
    log = Path(out_dir) / "work" / "record" / "log.jsonl"
    if not log.is_file():
        return {"missing": "no_records"}
    rows = []
    for line in log.read_text().splitlines():
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            break  # a line still being written
    steps = [x for x in rows if x.get("type") == "step"]
    stride = max(1, len(steps) // MOST_STEPS)
    watch_points = watch.points(out_dir)
    measured = {
        x.get("after_steps") for x in rows if x.get("type") in ("checkpoint", "change")
    }
    measured.update(x.get("after_steps") for x in watch_points)
    measured.add(len(steps))
    start = next((x for x in rows if x.get("type") == "start"), None)

    used = len(start["used"]) if start and isinstance(start.get("used"), list) else 0

    def point(x):
        return {
            "step": x["step"],
            "seen": x["seen"],
            "epoch": runner.epoch(x["seen"], used),
            "loss": x["loss"],
            "lr": x["lr"],
        }

    planned = (start or {}).get("epochs")
    # Where each step was, to place a change after it (a change counts the batches recorded
    # before it).
    by_count = {k + 1: x for k, x in enumerate(steps)}
    changes = []
    for x in rows:
        if x.get("type") == "change":
            after = by_count.get(x.get("after_steps"))
            changes.append(
                {
                    **{
                        k: x.get(k)
                        for k in ("kind", "target", "before", "after", "via", "why")
                    },
                    "after_steps": x.get("after_steps"),
                    "step": after["step"] if after else None,
                    "epoch": runner.epoch(after["seen"], used) if after else None,
                }
            )
    return {
        "steps": [
            point(x)
            for i, x in enumerate(steps)
            if i % stride == 0 or i + 1 in measured
        ],
        # What changed in how it trains, at the batch it changed after (B7).
        "changes": changes,
        # The server's val_watch at each epoch's end so far (watch.py): the right points between
        # which the minibatch loss shows the way.
        "watch": watch_points,
        # An untrained trial's run: no steps, no checkpoints, as its program asked (D17).
        "untrained": runner.untrained(start),
        # The newest step of a run in progress, also kept in the thinned series.
        "last": point(steps[-1]) if steps else None,
        # The epochs it planned in all (the Trainer's max_epochs), None when it set none:
        # how far a run going is, against where it means to end.
        "epochs": planned
        if isinstance(planned, (int, float))
        and not isinstance(planned, bool)
        and planned > 0
        else None,
        **(
            {
                "seed": start["seed"],
                "used": len(start["used"]),
                "holdout": len(start["holdout"]),
            }
            if start
            else {}
        ),
    }


# Only completed runs of an immutable snapshot. Cache the small numeric table, never
# predictions or images. The scoring and evaluator are part of the key, as for scores.
_tables = OrderedDict()
_table_lock = Lock()
_table_in_progress = WeakValueDictionary()


def _table_key(r, run, files):
    stamps = []
    for path in files:
        try:
            st = path.stat()
        except FileNotFoundError:
            stamps.append((path, None))
        else:
            stamps.append((path, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns))
    return run["id"], r.basis, tuple(stamps)


def _cached_table(key, compute):
    # Each concurrent caller holds a strong reference while it waits. Other
    # runs, changed files and other scorings remain independent.
    with _table_lock:
        gate = _table_in_progress.setdefault(key, Lock())
    with gate:
        with _table_lock:
            if key in _tables:
                _tables.move_to_end(key)
                return _tables[key]
        result = compute()
        with _table_lock:
            _tables[key] = result
            if len(_tables) > 64:
                _tables.popitem(last=False)
        return result


def _fit_key(r, out_dir, run):
    directory = Path(out_dir)
    files = [
        directory / "work/record/log.jsonl",
        *sorted((directory / "checkpoints/out").glob("*")),
        r.root / "eval_index.json",
        r.root / "data/train.pt",
    ]
    return _table_key(r, run, files)


def _fit(r, run_row, run):
    """Checkpoints on the used and held-out training images and on val_select."""

    def measure():
        fit = r.task.checkpoint_fit(
            r.root, run_row["out_dir"], r.snap, r.metric, r.scoring["values"]
        )
        return {"metric": r.task.FIT_METRIC, **fit}

    try:
        return _cached_table(_fit_key(r, run_row["out_dir"], run), measure)
    except (OSError, LookupError):
        return {"missing": "no_checkpoint_predictions"}


def threshold_table(r, run, folder, thresholds, limits):
    """Check the official cutoff against the stored evaluation before showing
    alternatives. Do not retain predictions from several runs in the reader.
    """
    files = [r.root / "eval_index.json", Path(folder) / "eval/out/boxes.pt"]
    if r.task.KIND == "segmentation":
        files.append(Path(folder) / "eval/out/masks.pt")
    scoring = r.scoring["values"]

    def measure():
        preds = r.task.predictions(folder, evalset.items(r.root), r.snap)
        return r.task.threshold_counts(
            preds["val_select"],
            r.labels,
            r.classes,
            scoring["iou"],
            thresholds,
            **limits,
        )

    try:
        key = (_table_key(r, run, files), thresholds, tuple(sorted(limits.items())))
        table = _cached_table(key, measure)
    except (OSError, ValueError, LookupError, RuntimeError, EOFError):
        return {"missing": "no_predictions"}
    fixed = table["points"][thresholds.index(scoring["count_score"])]
    if {k: fixed[k] for k in ("found", "missed", "extra")} != counts_at_score(run):
        return {"missing": "counts_differ"}
    return table


def learning_of(r, trial, run, *, records_only=False):
    """The requested run, representative unless an explicit seed was selected."""
    row = r.run_rows(trial["id"])[run["id"]]
    curve = _curve(row["out_dir"])
    data = {
        "trial": trial["number"],
        "representative": run["number"],
        "seed": run.get("seed"),
        "metric": r.metric,
        "curve": curve,
    }
    if not records_only:
        data["fit"] = (
            {"missing": "untrained"} if curve.get("untrained") else _fit(r, row, run)
        )
        # The comparison is on the saved selection measurements, not the mean
        # across runs or the best-scoring of the intermediate checkpoints.
        if data["fit"].get("checkpoints"):
            points = learning.series_of(data).get("val_select", [])
            data["fit"] = {
                **data["fit"],
                "val_select_from_zero": learning.from_zero(points),
            }
    return data


def _recorded_model(runs):
    """The first run with a start record, even if a later run has the best score."""
    for run in runs:
        start = _start_at(run["out_dir"])
        if start is not None:
            return {k: start.get(k) for k in plans.RECORDED}
    return None


def model_of(r, trial):
    """What a trial's model is (the records' start: the plan's changeable items), read
    from its first run that kept records; None before any did. shelf: whether its backbone is a
    model of the shelf."""
    said = _recorded_model(r.run_rows(trial["id"]).values())
    if said is None:
        return None
    names = {m["name"] for m in shelf.entries(r.db)}
    return {**said, "shelf": said["backbone"] in names}


def library_activity(db):
    """Only recorded models and the experiment's own selection means, in trial order.
    Listing the library never reads predictions, loads a dataset or re-evaluates a run."""
    digest = evaluate.digest()
    return {
        row["id"]: trial_activity(db, row["id"], digest)
        for row in experiments.experiment_rows(db)
    }


def trial_activity(db, key, digest):
    scoring = scorings.of_experiment(db, key)
    basis = (scoring["key"], digest)
    metric = scoring["values"]["metric"]
    result = []
    for row in trials.trial_rows(db, key):
        runs = trials.runs_of(db, row["id"])
        trial = {"runs": [trials.run_out(db, run) for run in runs]}
        values = _selection_values(trial, basis, metric)
        model = _recorded_model(runs)
        result.append(
            {
                "number": row["number"],
                "model": model and model["backbone"],
                "scored": len(values),
                "runs": len(runs),
                "mean": _mean(values) if values else None,
                "other_scoring": len(scored_elsewhere(trial, basis)),
            }
        )
    return result


def model_changes(r, trial):
    """What a trial's model changes from its base's, as their programs said them (model_of):
    changed, the items that differ; outside, those of them its plan (the write in force when it
    was decided) did not leave to the worker (changeable), for a trial the worker decided itself
    (definition 5: delegated); a person's decision may change anything. None when either did not
    say."""
    base = next((t for t in r.trials() if t["number"] == trial["base"]), None)
    mine, theirs = model_of(r, trial), base and model_of(r, base)
    if mine is None or theirs is None:
        return None
    changed = [k for k in plans.RECORDED if mine[k] != theirs[k]]
    left = plans.write_of(r.db, r.experiment_id, trial["plan_id"])["content"]
    by_worker = trial["created_by"].startswith("agent:")

    return {
        "changed": changed,
        "outside": plans.outside(left, changed, mine["backbone"]) if by_worker else [],
    }


def start_of(r, trial, run):
    """Use the specified run's settings. Do not parse all its steps for the first record."""
    folder = r.run_rows(trial["id"])[run["id"]]["out_dir"]
    return _start_at(folder)


def _start_at(folder):
    path = Path(folder) / "work" / "record" / "log.jsonl"
    if not path.is_file():
        return None
    with path.open() as stream:
        for line in stream:
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                break  # a line still being written
            if row.get("type") == "start":
                return row
    return None


def trial_facts(db, var, experiment_id, number, *, records_only=False):
    """A trial's facts: each run's end, scores and limits; the metric's mean and the runs'
    spread; the gap to the ceiling; where the metric is lost, how training went and the wrong
    images, of its representative run."""
    r = Reader(db, var, experiment_id)
    trial = next((t for t in r.trials() if t["number"] == number), None)
    if trial is None:
        return {"trial": number, "missing": "no_trial"}
    rows = r.run_rows(trial["id"])
    out = {
        "trial": number,
        "base": trial["base"],
        # The plan's write in force when it was decided, and what the plan now says otherwise
        # (its limits below are the plan now's; then: as it was decided, definition 3).
        "plan": {
            "id": trial["plan_id"],
            "changed": plans.changed_since(db, experiment_id, trial["plan_id"]),
        },
        "thought": trial["thought"],
        # What its program says the model is, and what that changes from its base's.
        "model": model_of(r, trial),
        "model_changes": model_changes(r, trial),
        "metric": r.metric,
        "runs": [
            {
                "run": run["number"],
                "seed": run["seed"],
                "status": run["status"],
                # A stopped run scored by its last checkpoint: which one (training._stopped).
                "checkpoint": (run["usage"] or {}).get("from_checkpoint"),
                "error": run["error"],
                "problems": run["problems"],
                "val_select": (run["evaluations"].get("val_select") or {}).get("task"),
                "val_watch": (run["evaluations"].get("val_watch") or {}).get("task"),
                "limits": _limits(r.plan, run["usage"] or {}),
            }
            for run in trial["runs"]
        ],
    }
    scored = scored_runs(trial, r.basis)
    if not scored:
        return {**out, "missing": "no_scored_run"}
    representative = chosen_run(r, trial)
    out.update(learning_of(r, trial, representative, records_only=records_only))
    if records_only:
        out["not_requested"] = ["fit", "mistakes"]
    else:
        out["mistakes"] = r.task.mistaken(
            rows[representative["id"]]["out_dir"],
            evalset.items(r.root),
            r.snap,
            MISTAKES,
        )
    values = [_value(run, r.metric) for run in scored]
    out["mean"] = round(sum(values) / len(values), 4)
    out["spread"] = _spread(values)
    out["to_ceiling"] = round(1.0 - out["mean"], 4)
    scores = representative["evaluations"]["val_select"]
    out["where_lost"] = [
        {"key": key, "images": images, **values}
        for key, _item, _text, images, values in r.task.loss_facts(
            scores["task"],
            scores["form"],
            r.classes,
            r.names,
            r.metric,
            r.scoring["values"],
        )
    ]
    return out


# ---------- the comparison of two trials ----------


def comparison(db, var, experiment_id, a, b, *, details=False):
    r = Reader(db, var, experiment_id)
    out = _compare(r, a, b)
    if details and "missing" not in out:
        trials = {t["number"]: t for t in r.trials()}
        for side, n in (("a", a), ("b", b)):
            t = trials[n]
            run = chosen_run(r, t)
            model = model_of(r, t)
            out[side]["representative"] = {
                "run": run["number"],
                "seed": run["seed"],
                "model": model["backbone"] if model else None,
                "usage": _usage(run),
                "counts": counts_at_score(run),
                "count_score": r.scoring["values"].get("count_score"),
            }
    return out


def _usage(run):
    return {
        k: (run["usage"] or {}).get(k)
        for k in ("wall_seconds", "latency_ms", "memory_mb", "measured_on")
    }


_COMPARED = {}
_COMPARED_MOST = 256


def _compare(r, a, b):
    by_number = {t["number"]: t for t in r.trials()}
    out = {"a": a, "b": b, "numbers": [a, b], "metric": r.metric}
    if a not in by_number or b not in by_number:
        return {**out, "missing": "no_trial"}
    sides = {}
    for key, number in (("a", a), ("b", b)):
        scored = scored_runs(by_number[number], r.basis)
        if not scored:
            return {**out, "missing": "no_scored_run"}
        values = [_value(run, r.metric) for run in scored]
        rows = r.run_rows(by_number[number]["id"])
        sides[key] = {
            "values": values,
            "mean": round(sum(values) / len(values), 4),
            "spread": _spread(values),
            "out_dirs": [rows[run["id"]]["out_dir"] for run in scored],
            "runs": tuple(run["id"] for run in scored),
        }
    made_of = (sides["a"]["runs"], sides["b"]["runs"], tuple(r.basis), r.metric)
    paired = _COMPARED.get(made_of)
    if paired is None:
        items = evalset.items(r.root)
        paired = r.task.paired(
            [r.task.guesses(d, items, r.snap) for d in sides["a"]["out_dirs"]],
            [r.task.guesses(d, items, r.snap) for d in sides["b"]["out_dirs"]],
            r.labels,
            r.classes,
            r.metric,
            r.scoring["values"],
        )
        if len(_COMPARED) >= _COMPARED_MOST:
            _COMPARED.pop(next(iter(_COMPARED)))
        _COMPARED[made_of] = paired
    # The one difference: the paired one, of the runs' means unrounded (F1).
    diff = paired["diff"]
    spreads = [s["spread"] for s in sides.values() if s["spread"] is not None]
    outcome = "within"
    if paired["beyond_error"]:
        outcome = "better" if diff > 0 else "worse"
    return {
        **out,
        **{
            key: {k: s[k] for k in ("values", "mean", "spread")}
            for key, s in sides.items()
        },
        "diff": diff,
        "outcome": outcome,
        "beyond_spread": abs(diff) > max(spreads) if len(spreads) == 2 else None,
        "paired": paired,
        "seed_order": [b, a],
        "by_seed": seed_scores(r, by_number[a], base=by_number[b]),
    }


def _outcome(r, trial, compared):
    """How a trial came out against its base, as the plateau rule judges a better trial (the
    paired interval on the same images): going (a run of it has not ended, none scored),
    other_scoring (scored only by another scoring or evaluator version: scored_elsewhere), failed
    (every run ended unscored), first (no base), base_other_scoring / base_unscored (the base is
    so), better / worse (beyond the error), within (not beyond it)."""
    if not scored_runs(trial, r.basis):
        if any(run["status"] is None for run in trial["runs"]):
            return "going"
        return "other_scoring" if scored_elsewhere(trial, r.basis) else "failed"
    if trial["base"] is None:
        return "first"
    if compared.get("missing"):
        base = next((t for t in r.trials() if t["number"] == trial["base"]), None)
        if base is not None and scored_elsewhere(base, r.basis):
            return "base_other_scoring"
        return "base_unscored"
    return compared["outcome"]


def _verdict(expected, outcome):
    """How a worker's expected way (up or down) came out, by the trial's outcome (_outcome: the
    paired interval): hit, miss, unchanged (within the error), pending (going), or unjudged (no
    score, or no base scored); None when it expected nothing."""
    if expected is None:
        return None
    if outcome == "going":
        return "pending"
    if outcome == "within":
        return "unchanged"
    if outcome in ("better", "worse"):
        return "hit" if (outcome == "better") == (expected == "up") else "miss"
    return "unjudged"


def _trial_scores(r, trial, base):
    """The trial and its actual base. An earlier observation is not a comparison base."""
    values = _selection_values(trial, r.basis, r.metric)
    prior = _selection_values(base, r.basis, r.metric) if base else []
    compared = _compare(r, trial["number"], trial["base"]) if trial["base"] else {}
    return {
        "trial": trial["number"],
        "base": trial["base"],
        "scored": len(values),
        "mean": _mean(values) if values else None,
        "spread": _spread(values),
        "base_mean": _mean(prior) if prior else None,
        "diff": compared.get("diff"),
        "interval95": compared.get("paired", {}).get("interval95"),
        "base_scored": len(prior) if base else None,
        "outcome": _outcome(r, trial, compared),
    }


def measured_change(r, trial, by_number, card=None):
    """The same result on a proposal and every link to the trial it produced."""
    if not trial:
        return None
    base = by_number.get(trial["base"])
    scores = card or _trial_scores(r, trial, base)
    counts = []
    if base and scores["diff"] is not None:
        for item in (base, trial):
            run = chosen_run(r, item)
            if run and (measured := counts_at_score(run)):
                counts.append(
                    {"trial": item["number"], "run": run["number"], **measured}
                )
    return {
        **{
            k: scores[k]
            for k in (
                "trial",
                "base",
                "scored",
                "mean",
                "base_mean",
                "diff",
                "outcome",
                "interval95",
            )
        },
        "running": any(run["status"] is None for run in trial["runs"]),
        "counts": counts if len(counts) == 2 else [],
        "count_score": r.scoring["values"].get("count_score"),
    }


def trial_cards(db, var, experiment_id):
    """Each trial as one card (definition 10, the trial cards; annotation's RunCardView): its
    base and the base's mean, what it changed (its aim, the proposal's kind, the program's lines
    added and removed, its model's changed items), and what came of it (its mean and spread, the
    difference from its base and how it came out, the chosen run's time, latency and memory
    against the plan's limits), with what the plan now says otherwise than when it was decided.
    The one place the map's marks and the cards read."""
    return cards_of(Reader(db, var, experiment_id))


def cards_of(r):
    from .proposals import (  # proposals read the facts for their previews
        box_of_decision,
        expected_images_of,
    )

    db, experiment_id = r.db, r.experiment_id
    found = r.trials()
    by_number = {t["number"]: t for t in found}
    best = best_of(r)
    cards = []
    for t in found:
        base = by_number.get(t["base"])
        scores = _trial_scores(r, t, base)
        program = runner.changes(base["program"], t["program"]) if base else None
        lines = [line["kind"] for line in (program or {"lines": []})["lines"]]
        chosen = chosen_run(r, t)
        box = box_of_decision(db, t["decision_id"]) if t["decision_id"] else None
        cards.append(
            {
                **scores,
                "aim": t["aim"],
                "thought": t["thought"],
                "kind": box["kind"] if box else None,
                "runs": len(t["runs"]),
                # What the worker expected of it, and how that came out (definition 6).
                "expected": box["expected"] if box else None,
                "verdict": _verdict(
                    box["expected"] if box else None, scores["outcome"]
                ),
                "expected_images": len(expected_images_of(db, box["id"]) or [])
                if box
                else 0,
                "best": best is not None and best["number"] == t["number"],
                "added": lines.count("added") if base else None,
                "removed": lines.count("removed") if base else None,
                "model_changes": model_changes(r, t),
                "usage": _usage(chosen) if chosen else None,
                "limits": _limits(r.plan, chosen["usage"] or {}) if chosen else {},
                "plan_changed": sorted(
                    plans.changed_since(db, experiment_id, t["plan_id"])
                ),
            }
        )
    return {"metric": r.metric, "cards": cards}


# ---------- the runs' scores by another scoring ----------


def _remarker(r, other):
    """Re-marking by another scoring (definition 16, 後から別の採点で見る): (remark, None) with
    remark(trial) giving each of the trial's scored runs' val scores by it, made from the
    predictions the run kept and the labels and written nowhere; or (None, why) when it cannot:
    own_scoring (it is the experiment's own), other_task (it scores another task) or
    not_put_together (its classes do not put the
    runs' together: a run that learnt ten colours can be re-marked as one circle, not back).
    val only: test is scored once, by the experiment's own scoring, when adopted."""
    if other["key"] == r.scoring["key"]:
        return None, "own_scoring"
    if scorings.task_of_values(other["values"]) is not r.task:
        return None, "other_task"
    to = scorings.put_together(r.scoring["values"], other["values"])
    if to is None:
        return None, "not_put_together"
    seen = scorings.view(r.raw, other)
    index = [seen.class_ids.index(to[c]) for c in r.classes]
    labels = {s: r.task.labels_of(seen, s) for s in ("val_select", "val_watch")}
    items = []  # read once, at the first scored run

    def remark(trial):
        rows = r.run_rows(trial["id"])
        out = []
        for run in scored_runs(trial, r.basis):
            items[:] = items or evalset.items(r.root)
            preds = r.task.predictions(rows[run["id"]]["out_dir"], items, r.snap)
            out.append(
                {
                    "run": run["number"],
                    "seed": run["seed"],
                    "own": _value(run, r.metric),
                    **{
                        split: r.task.score(
                            r.task.put_together(
                                preds[split], index, len(seen.class_ids)
                            ),
                            labels[split],
                            seen.class_ids,
                            other["values"],
                        )["task"]
                        for split in labels
                    },
                }
            )
        return out

    return remark, None


def _mean(values):
    return round(sum(values) / len(values), 4)


def scored_as(db, var, experiment_id, key):
    r = Reader(db, var, experiment_id)
    other = {
        **scorings.scoring_out(scorings.scoring_row(db, key)),
        "experiments": experiments.of_scoring(db, key),
    }
    out = {
        "scoring": other,
        "own": r.scoring["key"],
        "metric": other["values"]["metric"],
        "own_metric": r.metric,
        "trials": [],
    }
    remark, why = _remarker(r, other)
    if why:
        return {**out, "missing": why}
    for t in r.trials():
        runs = remark(t)
        if runs:
            values = [x["val_select"][out["metric"]] for x in runs]
            out["trials"].append(
                {
                    "trial": t["number"],
                    "runs": runs,
                    "mean": _mean(values),
                    "spread": _spread(values),
                }
            )
    if not out["trials"]:
        return {**out, "missing": "no_scored_run"}
    return out


def remarked_by(db, var, snapshot_id, scoring):
    out = []
    for row in sorted(experiments.experiment_rows(db), key=lambda x: x["number"]):
        if row["snapshot_id"] != snapshot_id:
            continue
        r = Reader(db, var, row["id"])
        best = best_of(r)
        if best is None:
            continue
        item = {
            "experiment": {
                "id": row["id"],
                "number": row["number"],
                "name": row["name"],
            },
            "trial": best["number"],
            "own_metric": r.metric,
            "own": _mean([_value(run, r.metric) for run in scored_runs(best, r.basis)]),
            "metric": scoring["values"]["metric"],
        }
        remark, why = _remarker(r, scoring)
        if why:
            out.append({**item, "missing": why})
            continue
        runs = remark(best)
        out.append(
            {**item, "mean": _mean([x["val_select"][item["metric"]] for x in runs])}
        )
    return out
