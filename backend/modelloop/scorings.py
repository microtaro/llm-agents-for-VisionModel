"""How an experiment's runs are scored (definition 16): values, never words, and an id made from
the values alone, as annotation's requirement_key is made from its plan's output shape
(agent_app/instructions.py: the labels' ids, not their names, order or explanations). The same
values give the same id; names are words and kept beside it, never compared.

Owned here: the table scorings. An experiment points to one, chosen when it is made and kept until
it ends (a variation keeps its origin's); a different scoring is a new experiment. Every
evaluation keeps the id it was scored by (trials.add_evaluation), and runs are compared only within
one id and one evaluator version (facts.Reader.basis, facts.scored_runs).

The values: the snapshot's classes put together into scoring classes (groups of label ids; each in
exactly one group), for boxes the overlap a right box needs (iou) and the score from which a box
counts as given (count_score), the main metric (higher is better) and the metrics watched beside
it. The splits are not values: val_select compares, val_watch watches, test is scored once.
"""

import hashlib
import json
from dataclasses import dataclass, field
from typing import Literal

from pydantic import Field

from . import tasks
from .db import encoded, now
from .errors import ApiError, Model, not_found
from .snapshot import Snapshot


class ScoringInput(Model):
    """A scoring's values as asked for; what is left out takes the task's default."""

    task: (
        Literal["classification", "detection", "segmentation", "features", "ocr"] | None
    ) = Field(
        None,
        description="What the runs learn and are scored as, of what the snapshot's labels allow"
        " (definition 16): a snapshot of classes, classification or features (an encoder"
        " trained without the labels, scored by a probe on its features: definition 17); of"
        " boxes, detection; of regions, segmentation (each object's region) or detection (their"
        " boxes alone); of values printed on objects, ocr (definition 18: read field by field,"
        " no places). None: the snapshot's own.",
    )

    groups: list[list[str]] | None = Field(
        None,
        description="The snapshot's classes (label ids) put together, one group per scoring"
        " class; every class in exactly one group. None: each class is scored as its own.",
    )
    names: list[str] | None = Field(
        None,
        description="The scoring classes' names, one per group in the order given (words: not"
        " part of the scoring's id). None: a group's classes' names joined. A class on its own"
        " is always said by the snapshot's name for it; only a group put together is named here.",
    )
    iou: float | None = Field(
        None,
        gt=0,
        le=1,
        description="Boxes only: a box is right when it overlaps a true box of its scoring"
        " class at least this much (IoU). Default 0.5.",
    )
    count_score: float | None = Field(
        None,
        gt=0,
        lt=1,
        description="Boxes only: the score from which a box counts as given (found, missed,"
        " extra, count_error). Default 0.5.",
    )
    probe: Literal["knn", "linear"] | None = Field(
        None,
        description="Features only (definition 17): how the server turns the features into"
        " classes, fitted on the training images' features and labels. knn: the 20 nearest by"
        " cosine similarity, their votes weighted by exp(similarity / 0.07) (DINO's); linear: a"
        " logistic regression on the features standardised. Default knn.",
    )
    metric: str | None = Field(
        None,
        description="The main metric trials are compared by, the best trial and the plateau"
        " judged by (higher is better): one of the task's metrics. Default: the task's first"
        " (accuracy for classes, map50 for boxes).",
    )
    watch: list[str] = Field(
        default_factory=list,
        description="Metrics watched beside the main one (for boxes also count_error, the mean"
        " of each image's |boxes given - true boxes|, lower is better; for values also cer, the"
        " character error rate, and count_error of the objects read, both lower is better).",
    )


def values_of(snap, body: ScoringInput | None = None):
    """The scoring's values for a snapshot, checked and put in their one order, and the scoring
    classes' names in that order: (values, names). Refused when the groups do not cover the
    snapshot's classes once each, or a value is not the task's."""
    body = body or ScoringInput()
    allowed = tasks.can_read(snap.form)
    if body.task is not None and body.task not in allowed:
        raise ApiError(
            422,
            "scoring_task",
            f"This snapshot's labels cannot be scored as {body.task}",
            {"tasks": allowed},
        )
    task = tasks.BY_KIND[body.task or allowed[0]]
    ids = snap.class_ids
    by_id = {c["label_id"]: c["name"] for c in snap.classes}
    groups = body.groups if body.groups is not None else [[c] for c in ids]
    flat = [c for g in groups for c in g]
    if any(not g for g in groups) or sorted(flat) != sorted(ids):
        raise ApiError(
            422,
            "scoring_classes",
            "Put each of the snapshot's classes in exactly one group",
            {"classes": ids},
        )
    if body.names is not None and len(body.names) != len(groups):
        raise ApiError(422, "scoring_names", "Give one name per group")
    names = body.names or [" + ".join(by_id[c] for c in g) for g in groups]
    own = {"iou": body.iou, "count_score": body.count_score, "probe": body.probe}
    given = [k for k, v in own.items() if v is not None and k not in task.SCORING]
    if given:
        raise ApiError(
            422,
            "scoring_not_this_task",
            f"{', '.join(given)} is not a value of this task's scoring",
        )
    metric = body.metric or task.METRICS[0]
    if metric not in task.METRICS:
        raise ApiError(
            422,
            "scoring_metric",
            f"{metric} is not a main metric of this task",
            {"metrics": list(task.METRICS)},
        )
    watchable = (*task.METRICS, *task.WATCHED)
    unknown = [m for m in body.watch if m not in watchable]
    if unknown:
        raise ApiError(
            422,
            "scoring_watch",
            f"{', '.join(unknown)} cannot be watched in this task",
            {"metrics": list(watchable)},
        )
    # One order, whatever order they were given in: each group sorted, the groups by their
    # first class; the names go with their groups.
    paired = sorted(
        ((sorted(g), n) for g, n in zip(groups, names, strict=True)),
        key=lambda gn: gn[0],
    )
    values = {
        # What the runs learn and are scored as (definition 17: a snapshot of classes may be
        # learnt as classes or as features, so the form the labels are read as does not say it).
        "task": task.KIND,
        "groups": [g for g, _ in paired],
        "metric": metric,
        "watch": sorted(set(body.watch) - {metric}),
    }
    values |= {
        k: own[k] if own[k] is not None else default
        for k, default in task.SCORING.items()
    }
    return values, [n for _, n in paired]


def key_of(values):
    """The scoring's id: made from its values alone (the same values, the same id)."""
    return "scr-" + hashlib.sha256(encoded(values).encode()).hexdigest()[:16]


def keep(db, values, names, by):
    """Inside the caller's transaction: the scoring kept in the library (once per id; the names
    first given stay); its id."""
    key = key_of(values)
    db.execute(
        "INSERT OR IGNORE INTO scorings(key, values_json, names_json, created_by,"
        " created_at) VALUES(?,?,?,?,?)",
        (key, encoded(values), json.dumps(names, ensure_ascii=False), by, now()),
    )
    return key


def scoring_row(db, key):
    row = db.one("SELECT * FROM scorings WHERE key=?", (key,))
    if row is None:
        raise not_found("Scoring")
    return row


def axes_of(values):
    task = task_of_values(values)
    return {"class": task.CLASS_AXIS, "fit": task.FIT_METRIC}


def scoring_out(row):
    """A scoring as it is read, with its task's axes."""
    values = json.loads(row["values_json"])
    return {
        "key": row["key"],
        "values": values,
        "names": json.loads(row["names_json"]),
        "axes": axes_of(values),
        "created_by": row["created_by"],
        "created_at": row["created_at"],
    }


def every(db):
    """Every scoring of the library, the oldest first."""
    return [
        scoring_out(r)
        for r in db.execute("SELECT * FROM scorings ORDER BY created_at, key")
    ]


def task_of_values(values):
    """The task a scoring's values score."""
    return tasks.BY_KIND[values["task"]]


def task_of(db, experiment_id):
    """The task an experiment's runs learn and are scored as (its scoring's)."""
    return task_of_values(of_experiment(db, experiment_id)["values"])


def of_experiment(db, experiment_id):
    """The scoring an experiment points to."""
    from .experiments import experiment_row  # experiments make scorings

    return scoring_out(
        scoring_row(db, experiment_row(db, experiment_id)["scoring_key"])
    )


def class_id(group):
    """A scoring class's id: its classes' label ids joined (a class on its own keeps its id)."""
    return "+".join(group)


def put_together(own, other):
    """Whether another scoring's classes are the own's or put them together (definition 16: a
    run's predictions can be scored again by it, its classes being made of the run's): {own
    scoring class id: other scoring class id}, or None when the form differs, the classes are
    not the same snapshot classes, or an own class is split between two of the other's. A probe is
    part of the predictions (features: the classes the server gives the features), so another
    probe cannot re-mark them."""
    if own["task"] != other["task"] or own.get("probe") != other.get("probe"):
        return None
    flat = sorted(c for g in own["groups"] for c in g)
    if flat != sorted(c for g in other["groups"] for c in g):
        return None
    to = {}
    for group in own["groups"]:
        into = [g for g in other["groups"] if set(group) <= set(g)]
        if len(into) != 1:
            return None
        to[class_id(group)] = class_id(into[0])
    return to


@dataclass
class Scored(Snapshot):
    """A snapshot as a scoring sees it: its classes the scoring classes, in the snapshot's order
    of their first class, and every label put to its scoring class. The box's training data, the
    evaluation, the facts and the figures all read it, so the program learns and outputs the
    classes it is scored by (definition 16: no snapshot made again to put classes together)."""

    scoring: dict = field(default_factory=dict)
    to: dict = field(default_factory=dict)

    @property
    def task(self):
        """The task the scoring learns and scores (tasks.of)."""
        return self.scoring.get("task")

    @property
    def form(self):
        """The form the scoring reads the labels as (its task's): regions may be read as their
        boxes, and classes as classes (classification or features)."""
        return tasks.BY_KIND[self.task].FORM if self.task else self.meta["form"]

    def label(self, label):
        """A label (one class, or boxes with theirs) put to the scoring's classes; an object's
        region left out when the scoring reads boxes alone."""
        if "objects" in label:
            regions = tasks.reads_regions(self.form)
            objects = [
                {
                    **{k: v for k, v in o.items() if regions or k != "mask"},
                    "label_id": self.to[o["label_id"]],
                }
                for o in label["objects"]
            ]
            return {**label, "objects": objects}
        return {**label, "label_id": self.to[label["label_id"]]}

    def rows(self, split):
        return [
            {**row, "label": self.label(row["label"])} if "label" in row else row
            for row in super().rows(split)
        ]


def names_in(snap, scoring):
    by_id = {c["label_id"]: c["name"] for c in snap.classes}
    return [
        by_id[group[0]] if len(group) == 1 else name
        for group, name in zip(
            scoring["values"]["groups"], scoring["names"], strict=True
        )
    ]


def view(snap, scoring):
    """The snapshot as the scoring sees it (Scored)."""
    values = scoring["values"]
    names = dict(
        zip(
            (class_id(g) for g in values["groups"]),
            names_in(snap, scoring),
            strict=True,
        )
    )
    to = {c: class_id(g) for g in values["groups"] for c in g}
    order = [c["label_id"] for c in snap.classes]
    first = sorted(values["groups"], key=lambda g: min(order.index(c) for c in g))
    classes = [{"label_id": class_id(g), "name": names[class_id(g)]} for g in first]
    return Scored(snap.id, snap.dir, snap.meta, classes, scoring=values, to=to)
