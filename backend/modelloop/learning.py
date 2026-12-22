"""Learning measurements, shared by live figures and historical evidence (definition 37).
A point belongs to one series of one run. Never substitute a different time, split or run.
"""

from decimal import Decimal
from itertools import pairwise
from typing import Literal

from pydantic import Field

from .errors import Model

SERIES = ("val_select", "train_used", "train_holdout", "val_watch", "loss")


class Selection(Model):
    series: Literal[SERIES] | None = Field(
        None,
        description="Measurement to inspect. Defaults to the cited series or first measured evaluation series, then loss.",
    )
    curve_call: int | None = Field(
        None,
        ge=1,
        description="Archived evidence only. Use the source call returned in the observation.",
    )
    step: int | None = Field(
        None,
        ge=0,
        description="Exact recorded step of the selected series, or end of an interval.",
    )
    curve_trial: int | None = Field(
        None,
        ge=1,
        description="Trial within the archived read. Required to choose a line of a comparison.",
    )
    from_step: int | None = Field(
        None,
        ge=0,
        description="With step: start of the interval on this same trial and series, including zero.",
    )

    def check_selection(self, *, archive=False, current=False):
        if not any(
            v is not None
            for v in (
                self.series,
                self.curve_call,
                self.curve_trial,
                self.step,
                self.from_step,
            )
        ):
            return
        if not (archive or current):
            raise ValueError(
                "A curve is of a specific thought write, a trial proposal or a trial's learning figure"
            )
        if self.curve_trial is not None and self.curve_call is None:
            raise ValueError("Give the archive call for the selected trial")
        if self.from_step is not None and (
            self.step is None or self.from_step >= self.step
        ):
            raise ValueError("Use two recorded steps in increasing order")
        if self.step is not None and self.series is None:
            raise ValueError("Give the measured series with the step")
        if (self.curve_call is not None) != (archive and self.step is not None):
            raise ValueError(
                "Use curve_call only together with a step of an archived read"
            )


def _points(rows, key, read):
    return [
        [row[key], value]
        for row in rows
        if row.get(key) is not None and (value := read(row)) is not None
    ]


def _steps(curve):
    # The server keeps the last point separately if a long series was thinned.
    steps = curve.get("steps") or []
    last = curve.get("last")
    if last and (not steps or last["step"] > steps[-1]["step"]):
        return [*steps, last]
    return steps


def series_of(data):
    # A read of a figure gives just the selected series. Never fill it from a new read.
    if observation := data.get("observation"):
        return (
            {observation["series"]: data["trace"]["points"]}
            if data["trace"]["points"]
            else {}
        )
    metric = data["metric"]
    curve = data.get("curve") or {}
    fit = data.get("fit") or {}
    checkpoints = fit.get("checkpoints") or []
    lines = {
        "val_select": _points(
            checkpoints,
            "after_steps",
            lambda c: (c.get("val_select") or {}).get(metric),
        ),
        "train_used": _points(
            checkpoints, "after_steps", lambda c: c.get("train_used")
        ),
        "train_holdout": _points(
            checkpoints, "after_steps", lambda c: c.get("train_holdout")
        ),
        "val_watch": _points(
            curve.get("watch") or [],
            "after_steps",
            lambda c: (c.get("val_watch") or {}).get(metric),
        ),
        "loss": _points(_steps(curve), "step", lambda c: c.get("loss")),
    }
    return {k: points for k, points in lines.items() if points}


def _at_step(data, lines, step):
    """Other measurements at this precise step, never the nearest checkpoint."""
    if obs := data.get("observation"):
        for key, detail in (("point", "at_step"), ("from_point", "at_start")):
            if (
                (obs.get(key) or {}).get("trial") == data["trial"]
                and obs[key]["step"] == step
                and obs.get(detail)
            ):
                return obs[detail]
    batch = next((p for p in _steps(data.get("curve") or {}) if p["step"] == step), {})
    return {
        "epoch": batch.get("epoch"),
        "lr": batch.get("lr") or {},
        "values": {
            key: y for key, points in lines.items() for x, y in points if x == step
        },
    }


def _milestones(points):
    """First and last measurements and any interior extremes, in measured step order."""
    if not points:
        return []
    labels = {points[0][0]: "start", points[-1][0]: "end"}
    for kind, pick in (("low", min), ("high", max)):
        step, _ = pick(points, key=lambda p: p[1])
        labels.setdefault(step, kind)
    return [
        {"kind": labels[x], "step": x, "value": y} for x, y in points if x in labels
    ]


def from_zero(points):
    """Last measured checkpoint vs the same run at step 0, at recorded precision."""
    if len(points) < 2 or points[0][0] != 0:
        return None
    if any(a[0] >= b[0] for a, b in pairwise(points)):
        return None
    first = points[0][1]
    step, last = points[-1]
    return {
        "step": step,
        "initial": first,
        "latest": last,
        "difference": float(Decimal(str(last)) - Decimal(str(first))),
    }


def measured_run(data):
    """Only an explicitly named representative or one run identified by its recorded seed."""
    if data.get("trace"):
        return data["trace"].get("run")
    if data.get("representative") is not None:
        return data["representative"]
    seed = (data.get("curve") or {}).get("seed")
    numbers = [
        run["run"]
        for run in data.get("runs", [])
        if seed is not None and run.get("seed") == seed
    ]
    return numbers[0] if len(numbers) == 1 else None


def measured_seed(data):
    if data.get("trace"):
        return data["trace"].get("seed")
    if data.get("seed") is not None:
        return data["seed"]
    return (data.get("curve") or {}).get("seed")


def detection_counts(form):
    """Use the scoring threshold for both final evaluations and saved checkpoints."""
    counts = form.get("at_score")
    if not counts:
        return None
    return {k: sum(c[k] for c in counts.values()) for k in ("found", "missed", "extra")}


def _trace(data, call, lines, key):
    points = lines.get(key, [])
    change = (
        from_zero(points)
        if key in ("val_select", "train_used", "train_holdout")
        else None
    )
    if data.get("observation"):
        return {
            **data["trace"],
            "call": call,
            "points": points,
            "milestones": _milestones(points),
            "from_zero": change,
        }
    fit = data.get("fit") or {}
    curve = data.get("curve") or {}
    return {
        "trial": data["trial"],
        "call": call,
        "run": measured_run(data),
        "seed": measured_seed(data),
        "metric": data["metric"],
        "mean": data.get("mean"),
        "model": (data.get("model") or {}).get("backbone"),
        "untrained": curve.get("untrained"),
        "fit_metric": fit.get("metric"),
        "images": fit.get("images"),
        "selection_counts": [
            {"step": point["after_steps"], **counts}
            for point in fit.get("checkpoints") or []
            if point.get("after_steps") is not None
            and (counts := (point.get("val_select") or {}).get("counts"))
        ]
        if key == "val_select"
        else [],
        "classes": [
            {k: row[k] for k in ("class", "wrong", "extra")}
            for row in (data.get("where_lost") or [])
            if all(k in row for k in ("class", "wrong", "extra"))
        ],
        "points": points,
        "milestones": _milestones(points),
        "from_zero": change,
    }


def observe(records, where, span=None):
    """An explicit selection and the agent's cited range are separate facts.
    Without either, the whole history is the subject, never an inferred diagnosis.
    """
    measured = [(data, call, series_of(data)) for data, call in records]
    available = [key for key in SERIES if any(key in lines for _, _, lines in measured)]
    series = (
        where.get("series") or (span or {}).get("series") or next(iter(available), None)
    )
    sources = [_trace(data, call, lines, series) for data, call, lines in measured]
    step = where.get("step")
    start = where.get("from_step")
    cited = span if span and span["series"] == series else None
    point = first = at_step = at_start = None
    if step is not None:
        selected = (
            where.get("curve_trial") if where.get("curve_call") else where.get("trial")
        )
        matches = [
            (data, lines, call)
            for data, call, lines in measured
            if call == where.get("curve_call")
            and (selected is None or data["trial"] == selected)
        ]
        if len(matches) == 1:
            data, lines, call = matches[0]
            values = dict(lines.get(series, []))
            if step in values and (start is None or start in values):
                source = {"trial": data["trial"], "call": call}
                point = {**source, "step": step, "value": values[step]}
                at_step = _at_step(data, lines, step)
                if start is not None:
                    first = {**source, "step": start, "value": values[start]}
                    at_start = _at_step(data, lines, start)

    citation = None
    if cited:
        for row in sources:
            if row["call"] == cited["call"] and row["trial"] == cited["trial"]:
                values = dict(row["points"])
                if cited["start_step"] in values and cited["end_step"] in values:
                    citation = {
                        **cited,
                        "start_value": values[cited["start_step"]],
                        "end_value": values[cited["end_step"]],
                    }
    return {
        "sources": sources,
        "series": series,
        "available": available,
        "point": point,
        "from_point": first,
        "at_step": at_step,
        "at_start": at_start,
        "cited": citation,
        "missing_point": step is not None and point is None,
    }


def same_selection(data, observation):
    """Can the current selection be opened on this archived record without moving it?
    Equality of the metric and of every recorded point in the interval matters as well as
    the trial and run. This proves availability only, never the worker's intent.
    """
    point = observation.get("point")
    if not data or not point or data["trial"] != point["trial"]:
        return False
    live = next(s for s in observation["sources"] if s["trial"] == point["trial"])
    if not live.get("run") or measured_run(data) != live["run"]:
        return False
    series = observation["series"]
    lines = series_of(data)
    if not lines.get(series):
        return False
    archive = _trace(data, None, lines, series)
    key = "fit_metric" if series in ("train_used", "train_holdout") else "metric"
    if not live.get(key) or live[key] != archive.get(key):
        return False
    start = (observation.get("from_point") or point)["step"]

    def within(row):
        return [(x, y) for x, y in row["points"] if start <= x <= point["step"]]

    old = within(archive)
    return (
        bool(old)
        and old == within(live)
        and old[0] == (start, (observation.get("from_point") or point)["value"])
        and old[-1] == (point["step"], point["value"])
    )
