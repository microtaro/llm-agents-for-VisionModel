"""Figures (definition 3, 10): what a figure reads, from which records, and how it is drawn. The
content is made from the records by the server, never by a worker; the screen draws it, and a
worker reads the same values (read type figure). Every figure names its two axes (as the screen
dictionary's keys with their values). What cannot be made says why (missing), never stood in for.
The basic figures of each tab are listed here. A worker looks at a figure (look): its values, and
for images the images themselves on one sheet; the look is a line of its chat, so the person sees
what it looked at. The figures shown by question (the right's ③) are derived from the chats: the
figures a worker showed in its answer and those it looked at.
"""

import base64
import hashlib
import io
import itertools
import json
import math
from pathlib import Path
from typing import Annotated, Literal

from PIL import Image, ImageDraw, ImageFont
from pydantic import Field, StringConstraints, model_validator

from . import (
    actors,
    evalset,
    facts,
    image_facts,
    learning,
    plans,
    program_view,
    runner,
    snapshot,
    tasks,
    thoughts,
)

# name -> (the tab's axis, how it is drawn)
CATALOG = {
    "plan_samples": ("purpose", "images"),
    "trials_map": ("results", "map"),
    "trials_curve": ("results", "lines"),
    "trials_training": ("results", "small"),
    "trials_usage": ("results", "panels"),
    "trials_by_class": ("results", "heat_table"),
    "trial_fit": ("results", "lines"),
    "trial_confusion": ("results", "matrix"),
    "trial_by_class": ("results", "bars"),
    "trial_found": ("results", "bars"),
    "trial_thresholds": ("results", "thresholds"),
    "trial_by_size": ("results", "bars"),
    "trial_mistakes": ("results", "images"),
    "trial_reconstructions": ("results", "pairs"),
    "data_classes": ("data", "bars"),
    "data_samples": ("data", "images"),
    "data_same_look": ("data", "images"),
    "data_box_sizes": ("data", "bars"),
    "data_box_aspects": ("data", "bars"),
    "data_box_places": ("data", "matrix"),
    "trial_pr": ("results", "lines"),
    "trial_box_errors": ("results", "bars"),
    "trial_overlaps": ("results", "bars"),
    "trial_image": ("results", "image"),
    "trial_expected": ("results", "expected"),
    "data_suspects": ("data", "images"),
    "trials_models": ("model", "table"),
    "trial_structure": ("model", "layers"),
    "trial_program": ("model", "diff"),
}
# The basic figures of the tabs every task shares, in their order (definition 10: the right's ②);
# the data and results tabs' are the task's own (its FIGURES).
BASIC = {
    "purpose": ["trials_map"],
    "model": ["trials_models", "trial_structure", "trial_program"],
}
SAMPLES = 8  # images of each class in its samples
MOST_SHOWN = 24  # the images a figure of images gives at most
SHOWN_SPLITS = ("train", "val_select", "val_watch")  # test's images are never shown
SHEET_COLUMNS = 6
SHEET_CELL = 112  # px of an image on a sheet
SHEET_BAND = 24  # px of the band under an image, its number in it


class FigureWhere(learning.Selection):
    """A figure by its name and conditions, as a show names it (type figure)."""

    name: Literal[tuple(CATALOG)] = Field(
        description="The figure, named by what it is about (plan_: the plan, trials_: across the"
        " trials, trial_: one trial, data_: the data): " + ", ".join(CATALOG) + "."
    )
    trial: int | None = Field(
        None, description="The trial a figure of one trial reads (else the best one)."
    )
    plan: int | None = Field(
        None,
        ge=1,
        description="plan_samples: plan write id of this experiment (default: the latest).",
    )
    edit: str | None = Field(
        None,
        min_length=1,
        max_length=800,
        description="trial_program: focus on one literal edit by its id (read the whole figure first).",
    )
    against: int | None = Field(
        None,
        ge=1,
        description="trials_curve with trial: compare to this other trial on the same step axis.",
    )
    seed: int | None = Field(
        None,
        description="trials_curve with trial: select this exact seed in both trials. Omit for each trial's representative.",
    )
    relative_to: int | None = Field(
        None,
        ge=1,
        description="trials_curve: the trial to subtract for by_seed differences. Keep it when pointing to either line. Defaults to the earlier trial.",
    )
    cutoff: float | None = Field(
        None,
        ge=0,
        le=1,
        description="trial_thresholds only. Explore counts for all selection images at this score cutoff, without changing the official count_score.",
    )

    max_missed: int | None = Field(
        None,
        ge=0,
        description="trial_thresholds: maximum number of misses in each run on the entire selection split.",
    )
    max_extra: int | None = Field(
        None,
        ge=0,
        description="trial_thresholds: maximum extra predictions per run. Limits return the exact common interval for all runs.",
    )

    @model_validator(mode="after")
    def check_observation(self):
        if self.name != "trial_thresholds" and any(
            v is not None for v in (self.cutoff, self.max_missed, self.max_extra)
        ):
            raise ValueError("A cutoff or count limits apply to trial_thresholds only.")
        current = self.name == "trials_curve" and self.trial is not None
        if self.seed is not None and not current:
            raise ValueError("A seed selects a specific trial's learning curve")
        self.check_selection(
            archive=self.name == "trial_program"
            and self.proposal is not None
            and self.trial is None,
            current=current,
        )
        if self.against is not None and (not current or self.against == self.trial):
            raise ValueError("Compare two different trials of a learning figure")
        if self.relative_to is not None and (
            self.against is None or self.relative_to not in (self.trial, self.against)
        ):
            raise ValueError("The reference is one of the two compared trials.")
        return self

    module: str | None = Field(
        None,
        min_length=1,
        max_length=400,
        description="trial_structure: the exact module path or subtree to compare with its base.",
    )
    label: str | None = Field(
        None,
        max_length=200,
        description="One class by its name: its samples, or the wrong images of it (mistakes).",
    )
    start: int | None = Field(
        None,
        ge=0,
        description="mistakes: from the start-th wrong image on (24 a figure; total says how"
        " many there are).",
    )
    image: str | None = Field(
        None,
        pattern=r"^[0-9a-f]{64}$",
        description="plan_samples, data_samples or trial_expected: only this image by sha. trial_image (of boxes and regions): one val_select image by its sha (the wrong"
        " images give theirs): every object given with its score and how the evaluator judged it"
        " (hit, or its kind of error), each true object with the score from which it is found.",
    )
    proposal: str | None = Field(
        None,
        pattern=r"^prp-[0-9a-f-]{36}$",
        description="trial_program or trial_expected: a trial proposal by its id, before its trial is decided (else"
        " name the trial).",
    )
    size: Literal["small", "medium", "large"] | None = Field(
        None,
        description="mistakes of boxes: the images with a true box of this size band (COCO's:"
        " small under 32x32 px, large over 96x96).",
    )


class LookInput(FigureWhere):
    question: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)
    ] = Field(
        description="What you look for in it, in the person's language (the person sees it)."
    )


def _axis(key, **values):
    return {"key": f"figure.axis.{key}", "values": values}


def _box_axis(r):
    score = r.scoring["values"].get("count_score")
    return _axis("boxesAt", score=score) if score is not None else _axis("boxes")


def _chosen(r, trial):
    """The trial's run a figure of one trial reads (facts.chosen_run: the one an adoption would
    score)."""
    return facts.chosen_run(r, trial)


def _trial(r, number):
    """The trial named, else the best one (facts.best_of), else (no measure yet, or none within
    the limits) the newest scored one; the figure names the trial it shows."""
    found = r.trials()
    if number is not None:
        return next((t for t in found if t["number"] == number), None)
    best = facts.best_of(r)
    if best is not None:
        return best
    scored = [t for t in found if _chosen(r, t)]
    return scored[-1] if scored else None


def _out_dir(r, trial, run):
    return r.run_rows(trial["id"])[run["id"]]["out_dir"]


def _base(name, **more):
    axis, draw = CATALOG[name]
    return {"name": name, "axis": axis, "draw": draw, **more}


def _ahead(r, all_trials):
    ends = sorted(
        (run["ended_at"], t["number"])
        for t in all_trials
        for run in t["runs"]
        if run["ended_at"]
    )
    now_of, changes = {}, []
    for w in reversed(thoughts.history(r.db, r.experiment_id)):
        before = now_of.get(w["number"])
        if before is None:
            change = "added"
        elif w["state"] != before["state"]:
            change = w["state"]
        elif w.get("expected") != before.get("expected"):
            change = "expected"
        else:
            change = "rewritten"
        done = [number for at, number in ends if at <= w["written_at"]]
        changes.append(
            {
                "thought": w["number"],
                "after": done[-1] if done else None,
                "change": change,
                "expected": w.get("expected"),
                "before": before.get("expected") if before else None,
                "at": w["written_at"],
            }
        )
        now_of[w["number"]] = w
    ahead = [
        {
            "thought": number,
            "hypothesis": w["hypothesis"],
            "expected": w["expected"],
            "state": w["state"],
            "trial": max(
                (t["number"] for t in all_trials if t["thought"] == number),
                default=None,
            ),
        }
        for number, w in sorted(now_of.items())
        if w["state"] in ("open", "testing") and w.get("expected") is not None
    ]
    return ahead, changes


def _trials_figure(r, _where):
    out = _base("trials_map", x=_axis("trial"), y=_axis("metric", metric=r.metric))
    cards = {c["trial"]: c for c in facts.cards_of(r)["cards"]}
    series, all_trials = [], r.trials()
    for t in all_trials:
        values = [
            x["evaluations"]["val_select"]["task"][r.metric]
            for x in facts.scored_runs(t, r.basis)
        ]
        card = cards[t["number"]]
        series.append(
            {
                "key": str(t["number"]),
                "x": t["number"],
                "points": [{"y": v} for v in values],
                "mean": round(sum(values) / len(values), 4) if values else None,
                "base": t["base"],
                "outcome": card["outcome"],
                "expected": card["expected"],
                "best": card["best"],
                # The plan's target when it was decided (the write in force then).
                "target": plans.write_of(r.db, r.experiment_id, t["plan_id"])[
                    "content"
                ].get("target"),
            }
        )
    ahead, changes = _ahead(r, all_trials)
    target = plans.latest(r.db, r.experiment_id)["content"].get("target")
    out = {
        **out,
        "series": series,
        "target": target,
        "ahead": ahead,
        "replans": changes,
    }
    if not any(s["points"] for s in series) and target is None and not ahead:
        return {**out, "missing": "no_scored_run"}
    return out


def _line(key, points):
    """Project step measurements onto the shared lines contract."""
    return {"key": str(key), "points": [{"x": x, "y": y} for x, y in points]}


def _learning_figure(r, where):
    """One trial and its optional counterpart on the same actual step axis."""
    out = _base("trials_curve", x=_axis("steps"))
    by_number = {t["number"]: t for t in r.trials()}
    selected = []
    seed = where.get("seed")
    for key in ("trial", "against"):
        if where.get(key) is None:
            continue
        trial = by_number.get(where[key])
        if not trial:
            return {**out, "missing": "no_trial"}
        run = facts.chosen_run(r, trial, seed=seed)
        if not run:
            return {**out, "missing": "no_scored_run"}
        selected.append((trial, run))
    records = [(facts.learning_of(r, trial, run), None) for trial, run in selected]
    from .proposal_review import cited_writes, reopen

    observed = learning.observe(records, where)
    observed["linked"] = cited_writes(r.db, r.experiment_id, observed)
    observed["reopen"] = reopen(r.db, r.experiment_id, observed)
    series = observed["series"]
    metric = (
        r.task.FIT_METRIC
        if series in ("train_used", "train_holdout")
        else "loss"
        if series == "loss"
        else r.metric
    )
    untrained = [row["trial"] for row in observed["sources"] if row["untrained"]]
    if not observed["available"]:
        return {
            **out,
            "missing": "untrained" if len(untrained) == len(records) else "no_records",
        }
    # Clicking the other trace swaps the focused trial. The sign of a comparison
    # must not change with the cursor. Name the earlier and later trials explicitly.
    order = sorted(trial["number"] for trial, _ in selected)
    if len(order) == 2 and where.get("relative_to") == order[1]:
        order.reverse()
    return {
        **out,
        "y": _axis(metric),
        "series": [
            _line(row["trial"], row["points"])
            for row in observed["sources"]
            if row["points"]
        ],
        "trial": where["trial"],
        "against": where.get("against"),
        "seed": seed,
        "seed_order": order,
        "by_seed": facts.seed_scores(
            r,
            by_number[order[-1]],
            base=by_number[order[0]] if len(order) == 2 else None,
        ),
        "observation": {**observed, "unavailable": []},
        "untrained": untrained,
        "metric": r.metric,
        "target": r.plan.get("target"),
        "plan": r.plan_id,
        "choices": [
            t["number"]
            for t in by_number.values()
            if any(
                seed is None or run["seed"] == seed
                for run in facts.scored_runs(t, r.basis)
            )
        ],
    }


def _curve_figure(r, where):
    if where.get("trial") is not None:
        return _learning_figure(r, where)
    out = _base("trials_curve", x=_axis("progress"), y=_axis("loss"))
    series, epochs, untrained = [], True, []
    for t in r.trials():
        run = _chosen(r, t)
        if run is None:
            continue
        curve = facts._curve(_out_dir(r, t, run))
        steps, used = curve.get("steps") or [], curve.get("used")
        if curve.get("untrained"):
            untrained.append(t["number"])
        if not steps:
            continue
        epochs = epochs and bool(used)
        series.append(
            {
                "key": str(t["number"]),
                "points": [
                    {
                        "x": round(s["step"] / steps[-1]["step"] * 100, 2),
                        "epoch": round(s["seen"] / used, 4) if used else None,
                        "y": s["loss"],
                    }
                    for s in steps
                ],
            }
        )
    if not series:
        return {**out, "missing": "untrained" if untrained else "no_records"}
    chosen = _trial(r, None)
    return {
        **out,
        # The trials with no curve because they did not train, said, not left out (D17).
        "untrained": untrained,
        "x_epoch": _axis("epoch") if epochs else None,
        "chosen": chosen["number"] if chosen else None,
        "latest": max(int(s["key"]) for s in series),
        "series": series,
    }


def _training_figure(r, where):
    out = _base("trials_training", x=_axis("epoch"), y=_axis("loss"))
    cards = {c["trial"]: c for c in facts.cards_of(r)["cards"]}
    series, untrained = [], []
    for t in r.trials():
        if where.get("trial") is not None and t["number"] != where["trial"]:
            continue
        rows = r.run_rows(t["id"])
        runs = [_chosen(r, t)] if _chosen(r, t) else t["runs"]
        curves = [facts._curve(rows[run["id"]]["out_dir"]) for run in runs]
        if any(c.get("untrained") for c in curves):
            untrained.append(t["number"])
        curve = next((c for c in curves if c.get("steps")), None)
        if curve is None:
            continue
        steps, used = curve["steps"], curve.get("used")
        tail = steps[-max(1, len(steps) // 10) :]
        series.append(
            {
                "key": str(t["number"]),
                "by_epoch": bool(used),
                "points": [
                    {
                        "x": s["epoch"] if used else s["step"],
                        "loss": s["loss"],
                        "lr": s["lr"],
                    }
                    for s in steps
                ],
                "watch": [
                    {"x": p["epoch"], "y": p["val_watch"][r.metric]}
                    for p in curve.get("watch", [])
                    if p.get("val_watch") and r.metric in p["val_watch"]
                ],
                "watch_failed": [
                    p["epoch"] for p in curve.get("watch", []) if p.get("error")
                ],
                # What changed in how it trains, on the same axis (B7), as values (F7).
                "changes": [
                    {
                        "x": c["epoch"] if used else c["step"],
                        **{
                            k: c[k]
                            for k in ("kind", "target", "before", "after", "via", "why")
                        },
                    }
                    for c in curve.get("changes", [])
                    if (c["epoch"] if used else c["step"]) is not None
                ],
                "summary": {
                    "steps": curve["last"]["step"],
                    "seen": curve["last"]["seen"],
                    "end_loss": round(sum(s["loss"] for s in tail) / len(tail), 4),
                    "min_loss": round(min(s["loss"] for s in steps), 4),
                    "mean": cards[t["number"]]["mean"],
                    # Why it has none: scored another way is not "no score" (F10).
                    "outcome": cards[t["number"]]["outcome"],
                },
            }
        )
    if not series:
        return {**out, "missing": "untrained" if untrained else "no_records"}
    return {
        **out,
        "untrained": untrained,
        "x_step": _axis("step"),
        "y_lr": _axis("lr"),
        "y_watch": _axis("watch", metric=r.metric),
        "metric": r.metric,
        "series": series,
    }


def _usage_figure(r, _where):
    out = _base("trials_usage", x=_axis("trial"), y=_axis("usage"))
    cards = [c for c in facts.cards_of(r)["cards"] if c["usage"]]
    if not cards:
        return {**out, "missing": "no_scored_run"}
    limits = r.plan.get("limits") or {}
    return {
        **out,
        "panels": [
            {
                "key": key,
                "y": _axis(f"usage_{key}"),
                "limit": limits.get(key),
                "points": [
                    {"x": c["trial"], "y": c["usage"][key]}
                    for c in cards
                    if c["usage"][key] is not None
                ],
            }
            for key in ("wall_seconds", "latency_ms", "memory_mb")
        ],
    }


def _class_table_figure(r, _where):
    key, axis = r.task.PER_CLASS
    out = _base("trials_by_class", x=_axis("trial"), y=_axis(axis))
    trials = [(t, _chosen(r, t)) for t in r.trials()]
    trials = [(t, run) for t, run in trials if run is not None]
    if not trials:
        return {**out, "missing": "no_scored_run"}
    columns = [t["number"] for t, _ in trials]
    values = [run["evaluations"]["val_select"]["form"][key] for _, run in trials]
    return {
        **out,
        "trials": columns,
        "rows": [
            {"class": name, "values": [v.get(label) for v in values]}
            for label, name in zip(r.classes, r.names, strict=True)
        ],
    }


def _fit_figure(r, where):
    """One trial's checkpoints: accuracy on the training images it learned from, on those it
    held out, and the metric on val_select, by step."""
    trial = _trial(r, where.get("trial"))
    out = _base("trial_fit", x=_axis("steps"), y=_axis(r.task.FIT_METRIC))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    run = _chosen(r, trial)
    if run is None:
        return {**out, "missing": "no_scored_run"}
    fact = facts.learning_of(r, trial, run)
    fit = fact["fit"]
    if fit.get("missing"):
        return {**out, "trial": trial["number"], "missing": fit["missing"]}
    lines = learning.series_of(fact)
    series = [
        _line(key, lines.get(source, []))
        for key, source in (
            ("used", "train_used"),
            ("holdout", "train_holdout"),
            ("val_select", "val_select"),
        )
    ]
    return {
        **out,
        "trial": trial["number"],
        "series": [s for s in series if s["points"]],
        "images": fit["images"],
    }


def _confusion_figure(r, where):
    """One trial's confusion on val_select: rows the true class, columns the predicted one."""
    trial = _trial(r, where.get("trial"))
    out = _base("trial_confusion", x=_axis("predicted"), y=_axis("actual"))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    form = _chosen(r, trial)["evaluations"]["val_select"]["form"]
    if "confusion" not in form:
        return {**out, "trial": trial["number"], "missing": "not_this_task"}
    return {
        **out,
        "trial": trial["number"],
        "classes": r.names,
        "cells": form["confusion"],
    }


def _by_class_figure(r, where):
    """Each class's value on val_select (the task's: recall for classes, AP50 for boxes), of one
    trial and of the trial it is compared with."""
    key, axis = r.task.PER_CLASS
    trial = _trial(r, where.get("trial"))
    out = _base("trial_by_class", x=_axis(r.task.CLASS_AXIS), y=_axis(axis))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    sides = [trial]
    if trial["base"]:
        base = next((t for t in r.trials() if t["number"] == trial["base"]), None)
        if base is not None and _chosen(r, base):
            sides.append(base)
    series = []
    for t in sides:
        values = _chosen(r, t)["evaluations"]["val_select"]["form"][key]
        series.append(
            {
                "key": str(t["number"]),
                "points": [
                    {"x": name, "y": values[label]}
                    for label, name in zip(r.classes, r.names, strict=True)
                    if label in values
                ],
            }
        )
    return {**out, "trial": trial["number"], "categories": r.names, "series": series}


def _found_figure(r, where):
    """One trial's boxes on val_select at the score, class by class: the true boxes found, those
    missed, and the boxes predicted where there is none of the class (extra)."""
    trial = _trial(r, where.get("trial"))
    out = _base("trial_found", x=_axis("class"), y=_box_axis(r))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    form = _chosen(r, trial)["evaluations"]["val_select"]["form"]
    if "at_score" not in form:
        return {**out, "trial": trial["number"], "missing": "not_this_task"}
    counts = form["at_score"]
    series = [
        {
            "key": kind,
            "points": [
                {"x": name, "y": counts[label][kind]}
                for label, name in zip(r.classes, r.names, strict=True)
                if label in counts
            ],
        }
        for kind in ("found", "missed", "extra")
    ]
    return {**out, "trial": trial["number"], "categories": r.names, "series": series}


def _png(pixels):
    """A uint8 [3, H, W] image as a PNG data URL."""
    buffer = io.BytesIO()
    Image.fromarray(pixels.permute(1, 2, 0).numpy()).save(buffer, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode()


def _reconstructions_figure(r, where):
    """One trial's reconstructions of val_select's first images (the features task, definition
    17): each input beside the model's output, with its mean squared error."""
    trial = _trial(r, where.get("trial"))
    out = _base("trial_reconstructions", x=_axis("image"), y=_axis("recon_mse"))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    if not hasattr(r.task, "reconstructions"):
        return {**out, "trial": trial["number"], "missing": "not_this_task"}
    run = _chosen(r, trial)
    made = r.task.reconstructions(_out_dir(r, trial, run), evalset.items(r.root))
    if made is None:
        return {**out, "trial": trial["number"], "missing": "no_reconstruct"}
    scored = run["evaluations"]["val_select"]["task"]
    return {
        **out,
        "trial": trial["number"],
        # The split's mean (the run's evaluation), beside the few images drawn.
        "val_select": {k: scored[k] for k in ("recon_mse", "recon_psnr")},
        "pairs": [
            {
                "sha": m["sha"],
                "mse": round(m["mse"], 6),
                "input": _png(m["input"]),
                "output": _png(m["output"]),
            }
            for m in made
        ],
    }


def _mistakes_figure(r, where):
    """One trial's wrong val_select images, the most confident first."""
    trial = _trial(r, where.get("trial"))
    out = _base("trial_mistakes", x=_axis("image"), y=_axis("confidence"))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    run = _chosen(r, trial)
    size = where.get("size")
    if size is not None and not hasattr(r.task, "SIZES"):
        return {**out, "trial": trial["number"], "missing": "not_this_task"}
    start = where.get("start") or 0
    # The size band only for boxes (checked above): a classification has none to take.
    narrowed = {"label": where.get("label"), **({"size": size} if size else {})}
    found = r.task.mistaken(
        _out_dir(r, trial, run),
        evalset.items(r.root),
        r.snap,
        facts.MISTAKES,
        start=start,
        **narrowed,
    )
    return {
        **out,
        "trial": trial["number"],
        "total": found["total"],
        "start": start,
        "label": where.get("label"),
        "size": size,
        # What the images can be narrowed by: the classes, and for boxes the size bands.
        "classes": r.names,
        "sizes": list(getattr(r.task, "SIZES", {})),
        "order": found["order"],
        "count_score": r.scoring["values"].get("count_score"),
        "images": [
            {
                "sha": m["sha"],
                "split": "val_select",
                # A class's (actual, predicted, confidence) or values' (missed, extra) mistake.
                "caption": {
                    k: m[k]
                    for k in ("actual", "predicted", "confidence", "missed", "extra")
                    if k in m
                },
                **{k: m[k] for k in ("size", "boxes") if k in m},
            }
            for m in found["examples"]
            if "sha" in m
        ],
    }


def _by_size_figure(r, where):
    trial = _trial(r, where.get("trial"))
    out = _base("trial_by_size", x=_axis("size"), y=_box_axis(r))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    if not hasattr(r.task, "by_size"):
        return {**out, "trial": trial["number"], "missing": "not_this_task"}
    run = _chosen(r, trial)
    preds = r.predictions(_out_dir(r, trial, run))
    bands = r.task.by_size(
        preds["val_select"], r.labels, r.classes, r.scoring["values"]
    )
    return {
        **out,
        "trial": trial["number"],
        "categories": list(bands),
        "missed_share": {
            band: round(b["missed"] / b["true"], 4) if b["true"] else None
            for band, b in bands.items()
        },
        "series": [
            {
                "key": kind,
                "points": [{"x": band, "y": b[kind]} for band, b in bands.items()],
            }
            for kind in ("found", "missed")
        ],
    }


def _label_name(r, label):
    """An image's label in words: its class, or its objects' classes for boxes."""
    names = {c["label_id"]: c["name"] for c in r.raw.classes}
    if "label_id" in label:
        return names[label["label_id"]]
    return ", ".join(sorted({names[o["label_id"]] for o in label["objects"]})) or "-"


def _same_look_figure(r, _where):
    """The images that look the same (image_facts: their difference hashes at most NEAR bits
    apart; an image of another look may join a group, so a person judges), group by group, of the
    splits a person may look at. A group's test images are counted, never shown (D7, D8)."""
    out = _base("data_same_look", x=_axis("image"), y=_axis("group"))
    found = image_facts.facts_of(r.var, r.raw)
    labels = {
        row["sha256"]: row["label"]
        for split in SHOWN_SPLITS
        for row in r.raw.rows(split)
    }
    images, test = [], 0
    for k, group in enumerate(found["groups"], start=1):
        with_test = any(split == "test" for split, _ in group)
        test += sum(split == "test" for split, _ in group)
        for split, sha in group:
            if split != "test" and len(images) < MOST_SHOWN:
                images.append(
                    {
                        "sha": sha,
                        "split": split,
                        "caption": {
                            "actual": _label_name(r, labels[sha]),
                            "group": k,
                            "split": split,
                            "with_test": with_test,
                        },
                    }
                )
    return {
        **out,
        "near": found["near"],
        "order": "groups",
        "total": len(found["groups"]),
        "test_images": test,
        "images": images,
        **({} if found["groups"] else {"missing": "none_look_the_same"}),
    }


def _suspects_figure(r, where):
    """The training images whose label the trial's model doubts: those its last checkpoint gives
    another class, the most confident first (the server's predictions of the training images;
    the model says so, it is no proof). Of the best trial unless one is named."""
    trial = _trial(r, where.get("trial"))
    out = _base("data_suspects", x=_axis("image"), y=_axis("confidence"))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    if not hasattr(r.task, "suspected"):
        return {**out, "trial": trial["number"], "missing": "not_this_task"}
    run_dir = _out_dir(r, trial, _chosen(r, trial))
    if facts._curve(run_dir).get("untrained"):
        # No checkpoint to doubt the labels with: it did not train (D17).
        return {**out, "trial": trial["number"], "missing": "untrained"}
    try:
        checkpoint, doubted = r.task.suspected(run_dir, r.snap)
    except OSError:
        return {**out, "trial": trial["number"], "missing": "no_checkpoint_predictions"}
    return {
        **out,
        "trial": trial["number"],
        "checkpoint": checkpoint,
        "order": "confidence",
        "total": len(doubted),
        "images": [
            {
                "sha": d["sha"],
                "split": "train",
                "caption": {k: d[k] for k in ("actual", "predicted", "confidence")},
            }
            for d in doubted[:MOST_SHOWN]
        ],
    }


def _bounds(bounds, unit=""):
    """A bin's words from its bounds: under the first, between two, and the last on."""
    said = [f"<{bounds[0]}{unit}"]
    said += [f"{a}–{b}{unit}" for a, b in itertools.pairwise(bounds)]
    return [*said, f"≥{bounds[-1]}{unit}"]


def _shapes(r):
    sizes = {
        sha: (look["w"], look["h"])
        for sha, look in image_facts.facts_of(r.var, r.raw)["images"].items()
    }
    return r.task.box_shapes(r.raw, sizes)


def _box_sizes_figure(r, _where):
    """The true boxes of train and val_select by size (the square root of the area, px), in
    bins holding COCO's bounds (32, 96): what sizes the model must find, and whether val_select
    asks the same (D3)."""
    out = _base("data_box_sizes", x=_axis("box_side"), y=_axis("objects"))
    if not hasattr(r.task, "box_shapes"):
        return {**out, "missing": "not_this_task"}
    side = _shapes(r)["side"]
    categories = _bounds(r.task.SIDE_BINS, " px")
    return {
        **out,
        "categories": categories,
        "series": [
            {
                "key": split,
                "points": [
                    {"x": c, "y": n} for c, n in zip(categories, counts, strict=True)
                ],
            }
            for split, counts in side.items()
        ],
    }


def _box_aspects_figure(r, _where):
    """The true boxes of train and val_select by shape (width over height), in bins from a
    quarter to four (D3)."""
    out = _base("data_box_aspects", x=_axis("box_aspect"), y=_axis("objects"))
    if not hasattr(r.task, "box_shapes"):
        return {**out, "missing": "not_this_task"}
    aspect = _shapes(r)["aspect"]
    categories = _bounds(r.task.ASPECT_BINS)
    return {
        **out,
        "categories": categories,
        "series": [
            {
                "key": split,
                "points": [
                    {"x": c, "y": n} for c, n in zip(categories, counts, strict=True)
                ],
            }
            for split, counts in aspect.items()
        ],
    }


def _box_places_figure(r, _where):
    """Where the true boxes' centers are in their images (train and val_select), on an 8 x 8 grid
    of each image: rows top to bottom, columns left to right (D3)."""
    out = _base("data_box_places", x=_axis("place_x"), y=_axis("place_y"))
    if not hasattr(r.task, "box_shapes"):
        return {**out, "missing": "not_this_task"}
    n = r.task.PLACE_BINS
    return {
        **out,
        "classes": [f"{k}/{n}–{k + 1}/{n}" for k in range(n)],
        "cells": _shapes(r)["places"],
    }


def _common_cutoff(rows, cutoff):
    """Intersect the exact bounds. A missing run cannot certify a common cutoff."""
    if not rows or any(
        "bounds" not in row or row["status"] != "scored" for row in rows
    ):
        return {"state": "unavailable"}
    bounds = [row["bounds"] for row in rows]
    lower = max((b["gt"] for b in bounds if b["gt"] is not None), default=None)
    upper = (
        None if any(b["le"] is None for b in bounds) else min(b["le"] for b in bounds)
    )
    if upper is None or (lower is not None and lower >= upper):
        return {"state": "none", "gt": lower, "le": upper}
    # Prefer a short, verifiable example. Preserve exact bounds separately.
    example = upper
    if lower is None:
        example = 0.0
    for digits in range(1, 7):
        candidate = round(((lower or 0) + upper) / 2, digits)
        if (lower is None or candidate > lower) and candidate <= upper:
            example = candidate
            break
    return {
        "state": "possible",
        "gt": lower,
        "le": upper,
        "example": example,
        "at_cutoff": (lower is None or cutoff > lower) and cutoff <= upper,
    }


def _thresholds_figure(r, where):
    """Read on demand. One scoring, all runs, same thresholds, selection only."""
    trial = _trial(r, where.get("trial"))
    out = _base("trial_thresholds", x=_axis("cutoff"), y=_axis("objects"))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    out["trial"] = trial["number"]
    if not hasattr(r.task, "threshold_counts"):
        return {**out, "missing": "not_this_task"}
    fixed = r.scoring["values"]["count_score"]
    cutoff = where.get("cutoff") if where.get("cutoff") is not None else fixed
    # Include the exact fixed value even if it is between the sample points.
    nearby = {
        round(fixed + d, 10) for d in (-0.2, -0.1, -0.05, -0.025, 0.025, 0.05, 0.1, 0.2)
    }
    thresholds = tuple(sorted({fixed, cutoff} | {n for n in nearby if 0 <= n <= 1}))
    limits = {
        k: where[k] for k in ("max_missed", "max_extra") if where.get(k) is not None
    }
    rows = []
    scored = {run["id"] for run in facts.scored_runs(trial, r.basis)}
    folders = r.run_rows(trial["id"])
    for run in sorted(trial["runs"], key=lambda run: run["seed"]):
        data = {"missing": "no_scored_run"}
        if run["id"] in scored:
            data = facts.threshold_table(
                r, run, folders[run["id"]]["out_dir"], thresholds, limits
            )
        rows.append(
            {"run": run["number"], "seed": run["seed"], "status": run["status"], **data}
        )
    if limits:
        out.update(limits=limits, common=_common_cutoff(rows, cutoff))
    return {
        **out,
        "split": "val_select",
        "images": len(r.labels),
        "count_score": fixed,
        "cutoff": cutoff,
        "iou": r.scoring["values"]["iou"],
        "runs": rows,
    }


def _pr_figure(r, where):
    """One trial's precision at each recall on val_select, a line a class (D3): where each class's
    AP is lost, high scores wrong or low recall."""
    trial = _trial(r, where.get("trial"))
    out = _base("trial_pr", x=_axis("recall"), y=_axis("precision"))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    if not hasattr(r.task, "pr_curves"):
        return {**out, "trial": trial["number"], "missing": "not_this_task"}
    preds = r.predictions(_out_dir(r, trial, _chosen(r, trial)))
    curves = r.task.pr_curves(
        preds["val_select"], r.labels, r.classes, r.scoring["values"]
    )
    names = dict(zip(r.classes, r.names, strict=True))
    return {
        **out,
        "trial": trial["number"],
        "series": [
            {
                "key": names[c],
                "points": [{"x": round(x, 4), "y": round(y, 4)} for x, y in points],
            }
            for c, points in curves.items()
        ],
    }


def _box_errors_figure(r, where):
    """One trial's boxes at the score on val_select sorted by kind of error as TIDE sorts them,
    and the true boxes missed (D3): what to fix first."""
    trial = _trial(r, where.get("trial"))
    out = _base("trial_box_errors", x=_axis("error_kind"), y=_box_axis(r))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    if not hasattr(r.task, "error_kinds"):
        return {**out, "trial": trial["number"], "missing": "not_this_task"}
    preds = r.predictions(_out_dir(r, trial, _chosen(r, trial)))
    count = r.task.error_kinds(
        preds["val_select"], r.labels, r.classes, r.scoring["values"]
    )
    return {
        **out,
        "trial": trial["number"],
        "categories": list(count),
        "series": [
            {"key": "boxes", "points": [{"x": k, "y": v} for k, v in count.items()]}
        ],
    }


def _overlaps_figure(r, where):
    """One trial's objects at the score on val_select by how well they are placed: the overlap of
    each hit, and of each localization error, with its true object (detection.overlaps)."""
    trial = _trial(r, where.get("trial"))
    out = _base("trial_overlaps", x=_axis("overlap"), y=_box_axis(r))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    if not hasattr(r.task, "overlaps"):
        return {**out, "trial": trial["number"], "missing": "not_this_task"}
    preds = r.predictions(_out_dir(r, trial, _chosen(r, trial)))
    count = r.task.overlaps(
        preds["val_select"], r.labels, r.classes, r.scoring["values"]
    )
    lows = list(next(iter(count.values())))
    return {
        **out,
        "trial": trial["number"],
        "iou": r.scoring["values"]["iou"],
        "count_score": r.scoring["values"]["count_score"],
        "categories": [f"{low:.2f}" for low in lows],
        "series": [
            {
                "key": kind,
                "points": [{"x": f"{low:.2f}", "y": n} for low, n in bins.items()],
            }
            for kind, bins in count.items()
        ],
    }


def _image_figure(r, where):
    """One val_select image of one trial (named by its sha): its objects as the evaluator judged
    them, to look at from any score (detection.one_image)."""
    trial = _trial(r, where.get("trial"))
    out = _base("trial_image")
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    if not hasattr(r.task, "one_image"):
        return {**out, "trial": trial["number"], "missing": "not_this_task"}
    if not where.get("image"):
        return {**out, "trial": trial["number"], "missing": "no_image_named"}
    found = r.task.one_image(
        _out_dir(r, trial, _chosen(r, trial)),
        evalset.items(r.root),
        r.snap,
        where["image"],
    )
    if found is None:
        return {**out, "trial": trial["number"], "missing": "not_val_select"}
    values = r.scoring["values"]
    return {
        **out,
        "trial": trial["number"],
        "split": "val_select",
        "iou": values["iou"],
        "count_score": values["count_score"],
        **found,
    }


def _image_of(r, trial, sha):
    """One val_select image as a trial's chosen run got it, with its errors (the task's
    draw_result); None when the trial has no scored run."""
    run = _chosen(r, trial) if trial else None
    if run is None or sha not in r.labels or not hasattr(r.task, "draw_result"):
        return None
    return r.task.draw_result(r.validation(trial, run)[sha], r.labels[sha], r.snap)


def _expected_figure(r, where):
    from .proposals import box_of_decision, box_row, expected_images_of

    out = _base("trial_expected", x=_axis("image"), y=_axis("errors"))
    found = r.trials()
    if where.get("proposal"):
        box = box_row(r.db, where["proposal"])
        if box is None or box["experiment_id"] != r.experiment_id:
            return {**out, "missing": "no_proposal"}
        trial = next(
            (
                t
                for t in found
                if t["decision_id"]
                and (b := box_of_decision(r.db, t["decision_id"])) is not None
                and b["id"] == box["id"]
            ),
            None,
        )
    else:
        trial = _trial(r, where.get("trial"))
        if trial is None:
            return {**out, "missing": "no_scored_run"}
        box = (
            box_of_decision(r.db, trial["decision_id"])
            if trial["decision_id"]
            else None
        )
    expected = expected_images_of(r.db, box["id"]) if box is not None else None
    said = {
        "trial": trial["number"] if trial else None,
        "proposal": box["id"] if box else None,
        "state": box["state"] if box else None,
    }
    if not expected:
        return {**out, **said, "missing": "no_expected_images"}
    if where.get("image"):
        expected = [e for e in expected if e["image"] == where["image"]]
        if not expected:
            return {**out, **said, "missing": "no_image"}
    base_number = json.loads(box["args_json"])["base"]
    base = next((t for t in found if t["number"] == base_number), None)
    images = []
    for e in expected:
        before, after = _image_of(r, base, e["image"]), _image_of(r, trial, e["image"])
        change = None
        if before is not None and after is not None:
            change = (
                "fewer"
                if after["errors"] < before["errors"]
                else "more"
                if after["errors"] > before["errors"]
                else "same"
            )
        images.append(
            {
                "sha": e["image"],
                "change": e["change"],
                "base": before,
                "trial": after,
                "came": change,
                "comparison": {
                    "trial": trial["number"],
                    "against": base_number,
                    "category": "expected",
                    "image": e["image"],
                }
                if change is not None and hasattr(r.task, "image_summary")
                else None,
            }
        )
    return {
        **out,
        **said,
        "base": base_number,
        "images": images,
        "count_score": r.scoring["values"].get("count_score"),
    }


def _classes_figure(r, _where):
    """Each class's images (or objects) in each split: the data's balance and its shift."""
    data = facts.data_facts(r.db, r.var, r.experiment_id)
    series = []
    for split, counts in data["splits"].items():
        by_class = next(v for v in counts.values() if isinstance(v, dict))
        series.append(
            {
                "key": split,
                "points": [{"x": name, "y": by_class.get(name, 0)} for name in r.names],
            }
        )
    return _base(
        "data_classes",
        x=_axis(r.task.CLASS_AXIS),
        y=_axis(r.task.COUNTED),
        categories=r.names,
        series=series,
    )


def _samples_figure(r, where):
    """The first training images of each class (of one class when named), class by class, as the
    task draws them (its boxes on a box snapshot's images)."""
    images = [
        {**image, "split": "train"}
        for image in r.task.samples(r.snap, where.get("label"), SAMPLES)
    ]
    out = _base("data_samples", x=_axis(r.task.CLASS_AXIS), y=_axis("image"))
    if where.get("label") is not None:
        out["label"] = where["label"]
    # Only narrow the training examples already selected for this class. Never
    # resolve an arbitrary SHA against the snapshot (including its test split).
    if where.get("image"):
        out["image"] = where["image"]
        images = [image for image in images if image["sha"] == where["image"]]
        if not images:
            return {**out, "missing": "no_image"}
    return {**out, "images": images} if images else {**out, "missing": "no_records"}


def _plan_samples_figure(r, where):
    out = _base("plan_samples", x=_axis(r.task.CLASS_AXIS), y=_axis("image"))
    write = int(where.get("plan") or r.plan_id)
    out["plan"] = write
    if write == r.plan_id:
        content = r.plan
    else:
        content = next(
            (
                p["content"]
                for p in plans.history(r.db, r.experiment_id)
                if p["id"] == write
            ),
            None,
        )
        if content is None:
            return {**out, "missing": "no_plan"}
    samples = content.get("samples") or []
    if where.get("image"):
        samples = [s for s in samples if s["image"] == where["image"]]
        out["image"] = where["image"]
        if not samples:
            return {**out, "missing": "no_image"}
    if not samples:
        return {**out, "missing": "no_samples"}
    found = {
        row["sha256"]: (split, row)
        for split in SHOWN_SPLITS
        for row in r.snap.rows(split)
    }
    images = []
    for sample in samples:
        split, row = found[sample["image"]]
        images.append(
            {**r.task.truth_image(r.snap, row), "split": split, "note": sample["note"]}
        )
    return {**out, "images": images, "leave_out": content.get("leave_out") or []}


def _models_figure(r, _where):
    out = _base("trials_models", x=_axis("trial"), y=_axis("model_item"))
    rows = [
        {
            "trial": t["number"],
            "base": t["base"],
            "model": facts.model_of(r, t),
            **(facts.model_changes(r, t) or {"changed": None, "outside": None}),
        }
        for t in r.trials()
    ]
    if not any(row["model"] for row in rows):
        return {**out, "missing": "no_model_said"}
    return {**out, "items": list(plans.RECORDED), "rows": rows}


def _structure_of(r, trial):
    """The layers of a trial's chosen run, as the evaluation box read them from its model."""
    probe = Path(_out_dir(r, trial, _chosen(r, trial))) / "eval" / "out" / "probe.json"
    return json.loads(probe.read_text())["structure"]


def _base_of(r, trial):
    """The trial a trial changes (its base), when it has one."""
    if not trial["base"]:
        return None
    return next((t for t in r.trials() if t["number"] == trial["base"]), None)


def _about(r, trial):
    model = facts.model_of(r, trial)
    changes = facts.model_changes(r, trial)
    base = _base_of(r, trial)
    lines = runner.changes(base["program"], trial["program"])["lines"] if base else []
    thought = None
    if trial["thought"] is not None:
        writes = thoughts.history(r.db, r.experiment_id, trial["thought"])
        if then := thoughts.as_of(writes, trial["created_at"]):
            thought = {
                "number": trial["thought"],
                "hypothesis": then["hypothesis"],
                "check": then["check"],
                "state": writes[0]["state"],
                "result": writes[0].get("result"),
            }
    return {
        "aim": trial["aim"],
        "base": base["number"] if base else None,
        "backbone": model["backbone"] if model else None,
        "input_size": model.get("input_size") if model else None,
        "shelf": model["shelf"] if model else None,
        "changed": changes["changed"] if changes else None,
        "added": sum(1 for line in lines if line["kind"] == "added"),
        "removed": sum(1 for line in lines if line["kind"] == "removed"),
        "thought": thought,
    }


def _structure_figure(r, where):
    """One trial's model layer by layer, as the evaluation box read it from the model the run
    wrote: each module's class, its own parameters and the shape it gives out; beside the trial
    it changes, each layer said as added, changed or the same, and the base's layers gone."""
    trial = _trial(r, where.get("trial"))
    out = _base("trial_structure", x=_axis("layer"), y=_axis("params"))
    if trial is None:
        return {**out, "missing": "no_scored_run"}
    out["about"] = _about(r, trial)
    mine = _structure_of(r, trial)
    if mine.get("missing"):
        return {**out, "trial": trial["number"], "missing": mine["missing"]}
    base = _base_of(r, trial)
    theirs = _structure_of(r, base) if base and _chosen(r, base) else None
    if theirs is not None and theirs.get("missing"):
        theirs = None
    previous_layers = (
        program_view.recorded_layers(base["program"], theirs["layers"])
        if theirs is not None
        else []
    )
    current = program_view.recorded_layers(trial["program"], mine["layers"])
    before = (
        program_view.layer_matches(
            base["program"], trial["program"], previous_layers, current
        )
        if previous_layers
        else {}
    )
    keys = ("kind", "params", "out")
    layers = []
    for layer in current:
        old = before.get(layer["path"])
        if theirs is None:
            change = None
        elif old is None:
            change = "added"
        elif any(layer.get(k) != old.get(k) for k in keys):
            change = "changed"
        else:
            change = "same"
        entry = {**layer, "change": change}
        if old is not None:
            entry["base_position"] = old["position"]
            if old["path"] != layer["path"]:
                entry["base_path"] = old["path"]
        if change == "changed":
            entry["previous"] = old
        layers.append(entry)
    kept = {layer["path"] for layer in mine["layers"]}
    gone = [layer for path, layer in before.items() if path not in kept]
    module = where.get("module")
    if module:

        def matches(layer):
            return layer["path"] == module or layer["path"].startswith(module + ".")

        layers = list(filter(matches, layers))
        gone = list(filter(matches, gone))
        if not layers and not gone:
            return {**out, "trial": trial["number"], "missing": "no_module"}
        out["module"] = module
    return {
        **out,
        "trial": trial["number"],
        "base": base["number"] if theirs is not None else None,
        "base_model": (facts.model_of(r, base) or {}).get("backbone")
        if theirs is not None
        else None,
        "params": mine["params"],
        "other_params": mine["other_params"],
        "buffers": mine["buffers"],
        "base_params": theirs["params"] if theirs is not None else None,
        # The floating-point operations for one image (or why none: an older run, a failure).
        "flops": mine.get("flops"),
        "base_flops": theirs.get("flops") if theirs is not None else None,
        "layers": layers,
        "gone": gone,
    }


def _program_figure(r, where):
    """One trial's program against the program of the trial it changes: the lines kept, added
    and removed (a unified diff); the first trial's program as it is."""
    from . import proposal_review
    from .proposals import box_row, decline_reason, expected_images_of, grounds_of

    out = _base("trial_program", x=_axis("line"), y=_axis("change"))
    proposal = where.get("proposal")
    if proposal:
        row = box_row(r.db, proposal)
        if (
            row is None
            or row["experiment_id"] != r.experiment_id
            or row["tool"] != "trial_run"
            or where.get("trial") is not None
        ):
            return {**out, "missing": "no_proposal"}
        trial = {"number": None, "base": None, **json.loads(row["args_json"])}
        out.update(
            proposal=proposal,
            state=row["state"],
            decided_by=row["decided_by"],
            decline_reason=decline_reason(row),
            agent=row["agent"],
            chat_id=row["chat_id"],
            title=row["title"],
            grounds=grounds_of(r.db, proposal),
            expected_images=expected_images_of(r.db, proposal),
        )
        out["review"] = proposal_review.review(r, row, trial, out["grounds"], where)
    else:
        trial = _trial(r, where.get("trial"))
        if trial is None:
            return {**out, "missing": "no_scored_run"}
    mine = trial["program"].splitlines()
    base = _base_of(r, trial)
    if base is None:
        lines = [{"kind": "same", "text": line} for line in mine]
        if proposal:
            out["initial"] = program_view.initial(trial["program"])
    else:
        lines = runner.changes(base["program"], trial["program"])["lines"]
        out["edits"] = program_view.edits(base["program"], trial["program"])
    if edit := where.get("edit"):
        if not any(
            x["id"] == edit for x in out.get("edits") or out.get("initial") or []
        ):
            return {**out, "missing": "no_edit"}
        out["edit"] = edit
    return {
        **out,
        "trial": trial["number"],
        "base": base["number"] if base else None,
        "lines": lines,
    }


MAKERS = {
    "plan_samples": _plan_samples_figure,
    "trials_map": _trials_figure,
    "trials_models": _models_figure,
    "trials_curve": _curve_figure,
    "trials_training": _training_figure,
    "trials_usage": _usage_figure,
    "trials_by_class": _class_table_figure,
    "trial_fit": _fit_figure,
    "trial_confusion": _confusion_figure,
    "trial_by_class": _by_class_figure,
    "trial_found": _found_figure,
    "trial_by_size": _by_size_figure,
    "trial_mistakes": _mistakes_figure,
    "trial_reconstructions": _reconstructions_figure,
    "data_classes": _classes_figure,
    "data_samples": _samples_figure,
    "data_same_look": _same_look_figure,
    "data_box_sizes": _box_sizes_figure,
    "data_box_aspects": _box_aspects_figure,
    "data_box_places": _box_places_figure,
    "trial_pr": _pr_figure,
    "trial_thresholds": _thresholds_figure,
    "trial_box_errors": _box_errors_figure,
    "trial_overlaps": _overlaps_figure,
    "trial_image": _image_figure,
    "trial_expected": _expected_figure,
    "data_suspects": _suspects_figure,
    "trial_structure": _structure_figure,
    "trial_program": _program_figure,
}
assert set(MAKERS) == set(CATALOG), "Every figure has its maker"


def _made(r, name, where):
    if name not in MAKERS:
        return {"name": name, "missing": "no_figure"}
    number = where.get("trial")
    # A proposal and its program or expected examples can be read even before
    # a trial is run. Only the other single-trial figures need a scored run.
    draft = name in ("trial_expected", "trial_program")
    if (
        number is not None
        and (name.startswith("trial_") or name == "data_suspects")
        and not (draft and where.get("proposal"))
    ):
        trial = _trial(r, number)
        if trial is None:
            return _base(name, trial=number, missing="no_trial")
        if not draft and _chosen(r, trial) is None:
            return _base(name, trial=number, missing="no_scored_run")
    return MAKERS[name](r, where)


def figure(db, var, experiment_id, name, where):
    """A figure made from the records now: its values and its axes' names."""
    return _made(facts.Reader(db, var, experiment_id), name, where)


def basic(db, var, experiment_id, axis):
    """The basic figures of a tab (definition 10: the right's ②): the task's own on the data and
    results tabs, the shared ones elsewhere, all from one reading of the records (improvements
    H14: each figure read the snapshot and a run's predictions again)."""
    r = facts.Reader(db, var, experiment_id)
    names = r.task.FIGURES.get(axis) or BASIC.get(axis, [])
    return [_made(r, name, {}) for name in names]


# The figures that read every trial: what they show grows as trials are added.
SPANS_TRIALS = ("trials_map", "trials_curve")


def pinned(where, made):
    """A figure's conditions as it was made: the trial it read when none was named (the best one
    then), so a link to it shows the same figure later, not the best of a later time."""
    if made.get("name") == "plan_samples" and made.get("plan") is not None:
        return {**where, "plan": made["plan"]}
    if (
        where.get("trial") is None
        and not where.get("proposal")
        and made.get("trial") is not None
    ):
        return {**where, "trial": made["trial"]}
    return where


def look(db, var, experiment_id, body: LookInput, agent, job_id):
    """A worker looks at a figure: made from the records now, and kept as a line of its chat (the
    chat of the answer it is in) with what it looked for."""
    from . import agent_chat

    where = body.model_dump(exclude={"question"}, exclude_none=True)
    made = figure(db, var, experiment_id, body.name, where)
    where = pinned(where, made)
    # A figure of every trial is said with the trials there were when it was looked at.
    numbers = [t["number"] for t in facts.Reader(db, var, experiment_id).trials()]
    as_of = (
        {"as_of_trial": max(numbers)} if body.name in SPANS_TRIALS and numbers else {}
    )
    agent_chat.add(
        db,
        experiment_id,
        agent,
        "note",
        body.question,
        by_actor=actors.agent(agent),
        job_id=job_id,
        data={"note": "looked", "figure": where, "question": body.question, **as_of},
    )
    return made


def shown(db, experiment_id, axis=None):
    """The figures shown by question (definition 10: the right's ③), newest first: those a
    worker showed in its answer (shown) and those it looked at (looked), of one tab's axis when
    given."""
    from . import agent_chat

    out = []
    for line in agent_chat.figure_lines(db, experiment_id):
        data = line["data"]
        if line["kind"] == "note":
            how, where, words = "looked", data["figure"], data["question"]
        else:
            how, where, words = "shown", data["show"]["where"], data["show"]["title"]
        name = where.get("name")
        if name not in CATALOG or axis not in (None, CATALOG[name][0]):
            continue
        out.append(
            {
                "line": line["id"],
                "how": how,
                "agent": line["agent"],
                "where": where,
                "words": words,
                "at": line["created_at"],
                **(
                    {"as_of_trial": data["as_of_trial"]}
                    if "as_of_trial" in data
                    else {}
                ),
            }
        )
    return out[::-1]


# The boxes' colors on a sheet: the true ones and the predicted ones (the screen's --chart-1 and
# --chart-2), the predicted drawn thinner.
SHEET_BOX = {"true": ("#2a78d6", 3), "predicted": ("#eb6834", 2)}
SHEET_REGION = 110  # how much of a region's color is laid over the image (of 255)


def _paint(canvas, region, color, at, scale):
    """A region (masks.picture: its box and a grey PNG of it) laid over the image at `at` in its
    mark's color, at the image's scale on the sheet."""
    x0, y0, x1, y1 = region["box"]
    data = base64.b64decode(region["src"].split(",", 1)[1])
    size = (max(1, round((x1 - x0) * scale)), max(1, round((y1 - y0) * scale)))
    with Image.open(io.BytesIO(data)) as grey:
        shown = grey.convert("L").resize(size, Image.Resampling.NEAREST)
    shown = shown.point(lambda v: SHEET_REGION if v else 0)
    canvas.paste(
        Image.new("RGB", size, color),
        (round(at[0] + x0 * scale), round(at[1] + y0 * scale)),
        shown,
    )


def expected_cells(made):
    """Exactly the images named in this figure. A missing prediction stays missing."""
    if made.get("missing"):
        return []
    if made.get("draw") == "images":
        return made["images"]
    cells = []
    if made.get("draw") == "expected":
        for row in made["images"]:
            for side in ("base", "trial"):
                result = row.get(side)
                if result is not None and "boxes" in result:
                    cells.append(
                        {
                            "sha": row["sha"],
                            "role": side,
                            "trial": made[side],
                            "boxes": result["boxes"],
                        }
                    )
            if not cells or cells[-1]["sha"] != row["sha"]:
                cells.append({"sha": row["sha"], "role": "photo"})
    return cells


def comparison_cells(pair):
    """The person's selected validation image, from the pair that was just returned."""
    detail = pair.get("detail")
    if not detail:
        return []
    before, after = detail["before"], detail["after"]
    sha = after["sha"]
    cells = [{"sha": sha, "role": "photo"}]
    if "boxes" in after:
        cells.append(
            {
                "sha": sha,
                "role": "truth",
                "boxes": [b for b in after["boxes"] if b["kind"] == "true"],
            }
        )
        for role, n, result in (
            ("base", pair["against"], before),
            ("trial", pair["trial"], after),
        ):
            cells.append(
                {
                    "sha": sha,
                    "role": role,
                    "trial": n,
                    "boxes": [b for b in result["boxes"] if b["kind"] == "predicted"],
                }
            )
    return cells


def sheet_index(cells):
    """The numbering on the sheet, without duplicating mask data."""
    return [
        {"number": n, **{k: c[k] for k in ("sha", "role", "trial") if k in c}}
        for n, c in enumerate(cells, 1)
    ]


def sheet(db, var, experiment_id, where):
    made = figure(db, var, experiment_id, where["name"], where)
    return render_sheet(db, var, experiment_id, expected_cells(made))


def render_sheet(db, var, experiment_id, images):
    """Render already-selected cells so a concurrent run cannot change the subject."""
    if not images:
        return None
    facts_of = [[i["sha"], i.get("boxes", [])] for i in images]
    key = hashlib.sha256(json.dumps(facts_of, sort_keys=True).encode()).hexdigest()
    kept = Path(var) / "cache" / "sheets" / f"{key}.png"
    if kept.is_file():
        return kept.read_bytes()
    folder = Path(facts.Reader(db, var, experiment_id).snap.dir) / "images"
    boxed = any(image.get("boxes") for image in images)
    columns, cell = (4, 256) if boxed else (SHEET_COLUMNS, SHEET_CELL)
    rows = math.ceil(len(images) / columns)
    height = cell + SHEET_BAND
    canvas = Image.new("RGB", (columns * cell, rows * height), (250, 251, 252))
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.load_default(size=16)
    for i, shown_image in enumerate(images):
        x, y = (i % columns) * cell, (i // columns) * height
        with Image.open(folder / f"{shown_image['sha']}.png") as source:
            width, high = source.size
            scale = (cell - 4) / max(width, high)
            picture = source.convert("RGB")
            if scale < 1:
                # Made small before anything else (annotation's sheets: thumbnail).
                picture.thumbnail((cell - 4, cell - 4), Image.Resampling.LANCZOS)
            else:
                size = (round(width * scale), round(high * scale))
                # A small image made larger keeps its pixels sharp from twice its size on.
                resample = (
                    Image.Resampling.NEAREST if scale >= 2 else Image.Resampling.LANCZOS
                )
                picture = picture.resize(size, resample)
        canvas.paste(picture, (x + 2, y + 2))
        for mark in shown_image.get("boxes", []):
            color, line = SHEET_BOX[mark["kind"]]
            if mark.get("mask"):
                _paint(canvas, mark["mask"], color, (x + 2, y + 2), scale)
            x0, y0, x1, y1 = (
                x + 2 + v * scale if k % 2 == 0 else y + 2 + v * scale
                for k, v in enumerate(mark["box"])
            )
            draw.rectangle((x0, y0, x1, y1), outline=color, width=line)
        draw.text((x + 6, y + cell + 3), str(i + 1), fill=(60, 70, 84), font=font)
    buffer = io.BytesIO()
    canvas.save(buffer, "PNG")
    kept.parent.mkdir(parents=True, exist_ok=True)
    kept.write_bytes(buffer.getvalue())
    return buffer.getvalue()


SMALLEST_WIDTH, LARGEST_WIDTH = 64, 1024


def smaller(path, width):
    """The image made at most `width` pixels on its longer side, as a JPEG; None when it is that
    small already (it is sent as it is)."""
    width = min(max(width, SMALLEST_WIDTH), LARGEST_WIDTH)
    with Image.open(path) as image:
        if max(image.size) <= width:
            return None
        image = image.convert("RGB")
        image.thumbnail((width, width), Image.Resampling.LANCZOS)
        buffer = io.BytesIO()
        image.save(buffer, "JPEG", quality=85)
    return buffer.getvalue()


def _training_examples(rows, limit, label_id=None):
    """Prefer different labels, then fill from the same stable training order."""
    picked, more, seen = [], [], set()
    for row in rows:
        label = row["label"]
        objects = label.get("objects", [label])
        labels = {o["label_id"] for o in objects}
        if label_id is not None and label_id not in labels:
            continue
        if labels - seen:
            picked.append(row)
            seen.update(labels)
            if len(picked) == limit:
                break
        elif len(more) < limit:
            more.append(row)
    return (picked + more)[:limit]


def training_samples(var, snapshot_id, *, large=False, label_id=None):
    """A small contact sheet for the library, shared by experiments on this snapshot.
    There is deliberately no split, filename or image id supplied by the caller."""
    snap = snapshot.load(var, snapshot_id)
    task = tasks.of(snap)
    samples = []
    for row in _training_examples(snap.rows("train"), 6, label_id):
        sha = row["sha256"]
        path = snap.dir / "images" / f"{sha}.png"
        if len(sha) != 64 or any(c not in "0123456789abcdef" for c in sha):
            raise snapshot.DataError("Invalid training image id")
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != sha:
            raise snapshot.DataError("Invalid training image")
        thumb = smaller(io.BytesIO(data), 640 if large else 160)
        mime = "image/jpeg" if thumb else "image/png"
        image = base64.b64encode(thumb or data).decode("ascii")
        truth = task.truth_image(snap, row)
        samples.append(
            {
                "sha": sha,
                "label": truth["caption"]["actual"],
                **{k: truth[k] for k in ("size", "boxes", "values") if k in truth},
                "src": f"data:{mime};base64,{image}",
            }
        )
    return {"samples": samples}


def image_path(db, var, experiment_id, sha):
    """An image of the experiment's snapshot a figure shows: only of train and the validation
    splits (test's images are never shown); None when it is not one of them."""
    r = facts.Reader(db, var, experiment_id)
    for split in SHOWN_SPLITS:
        if any(row["sha256"] == sha for row in r.snap.rows(split)):
            return Path(r.snap.dir) / "images" / f"{sha}.png"
    return None
