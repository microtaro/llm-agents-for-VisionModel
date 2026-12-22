"""The types of the things on the right (annotation's agent_app/object_types.py, its types design 2,
3): each with the fields a set of it is asked by, read through the functions that read it today.
A worker's answer may carry a "show" (a type with an id or conditions); the server checks it here
(the fields, the values, that it is within the experiment) and counts it, and the screen shows
that set on the right. A worker reads the same types by the same conditions (the tool read):
what it can show, it can read, and the facts of a type are read here once for both.

The ways of showing are the screen's, fixed per type; a worker never makes a screen. The types of
the data, the model and the results (definition 3) come with the training line (step 3).
"""

from typing import Annotated, Literal, get_args, get_origin

import anyio
from fastapi import APIRouter, Request
from fastapi.responses import FileResponse
from pydantic import Field, ValidationError, model_validator

from . import (
    agent_calls,
    decisions,
    experiments,
    facts,
    figures,
    gallery,
    image_changes,
    learning,
    models,
    notes,
    papers,
    plans,
    reports,
    scorings,
    shelf,
    snapshot,
    tasks,
    thoughts,
    trial_paths,
    trials,
)
from .actions import DECISIONS
from .config import VAR
from .errors import ApiError, Model, invalid, not_found
from .experiments import experiment_row
from .settings import GROUPS, explained, settings_history

router = APIRouter(prefix="/v1")
Ids = Annotated[list[str], Field(max_length=200)]


# ---------- the conditions of each type ----------


class ExperimentWhere(Model):
    model: str | None = Field(
        None,
        description="Exact model name in the trial start records, including non-shelf models. Returns matching model_trials with their selection means.",
    )
    name: str | None = Field(None, max_length=200, description="Part of its name.")
    number: int | None = Field(None, description="Its number (#3).")
    from_experiment: str | None = Field(
        None, description="The variations of this experiment (its id)."
    )


class SnapshotWhere(Model):
    label_id: str | None = Field(None, description="Snapshots defining this label ID.")
    form: Literal[tuple(tasks.BY_FORM)] | None = Field(
        None, description="The labels' form (a class per image, boxes…)."
    )


class PlanWhere(Model):
    all: bool | None = Field(
        None,
        description="true: every write of the plan, the newest first; else the plan now.",
    )


class DecisionWhere(Model):
    # The kinds of the one list of decisions (actions.DECISIONS).
    kind: Literal[tuple(sorted({d.kind for d in DECISIONS.values()}))] | None = None
    by: str | None = Field(
        None, description="Who decided it: person, or a worker's name."
    )


class ProposalWhere(Model):
    history: bool | None = Field(
        None,
        description="true: compact index of all proposals including declined and withdrawn, without program or preview. Read details separately by id.",
    )
    ids: Ids | None = None
    state: (
        Literal["open", "decided", "all", "applied", "declined", "failed", "withdrawn"]
        | None
    ) = None
    agent: str | None = None
    chat: int | None = None


class NoteWhere(Model):
    agent: str | None = None


class ThoughtWhere(learning.Selection):
    @model_validator(mode="after")
    def check_evidence(self):
        self.check_selection(archive=self.write is not None)
        return self

    write: int | None = Field(
        None,
        ge=1,
        description="One exact write id of a thought, even after it is revised.",
    )
    number: int | None = Field(None, description="The thought's number (考え 3).")
    state: Literal[thoughts.STATES] | None = Field(None, description="Its state now.")
    all: bool | None = Field(
        None,
        description="true: every write of the thoughts, the newest first; else each as it is"
        " now.",
    )


class CardWhere(Model):
    trial: int | None = Field(None, description="One trial's card (試行 3).")


class PathWhere(Model):
    trial: int | None = Field(
        None,
        description="One trial's evidence, decision, result and uses. paired_effects compares matching seeds on val_select in order from base to trial, with up to four classes by change in correct count and the number of distinct predicted classes (predictions), or total missed and extra counts.",
    )


class ReportWhere(Model):
    number: int | None = Field(
        None, ge=1, description="A progress report number in this experiment."
    )


class ChangesWhere(Model):
    trial: int = Field(ge=1, description="The trial after the change.")
    against: int = Field(ge=1, description="Trial to compare it with.")
    seed: int | None = Field(
        None,
        description="The same seed on both sides. Omit for each trial's highest-scoring run.",
    )
    category: Literal[
        "all", "more", "fewer", "changed", "confidence", "same", "expected"
    ] = "all"
    image: str | None = Field(
        None, pattern="^[a-f0-9]{64}$", description="One val_select image's sha."
    )


class TrialWhere(Model):
    number: int | None = Field(None, description="The trial's number (試行 3).")
    base: int | None = Field(None, description="The trials compared with this trial.")


class RunWhere(Model):
    trial: int | None = Field(None, description="The runs of this trial.")
    status: Literal[(*trials.ENDS, "unended")] | None = Field(
        None, description="How it ended; unended: waiting or going."
    )


class EvaluationWhere(Model):
    trial: int | None = Field(None, description="The evaluations of this trial's runs.")
    split: Literal["val_select", "val_watch"] | None = None


class StatusWhere(Model):
    pass


class NowWhere(Model):
    pass


class AdoptionWhere(Model):
    pass


class MeasureWhere(Model):
    pass


class DataWhere(Model):
    pass


class EstimateWhere(Model):
    pass


class FactWhere(Model):
    trial: int = Field(description="The trial whose facts are read (試行 3).")
    records_only: bool | None = Field(
        None,
        description="Only recorded scores, training log and counts. Skip checkpoint predictions and per-image analysis.",
    )


class ComparisonWhere(Model):
    a: int = Field(description="The trial compared (試行 3).")
    b: int = Field(description="The trial it is compared with, usually its base.")
    cost: Literal["latency_ms", "memory_mb"] | None = Field(
        None,
        description="Resource on the horizontal axis (default: inference latency).",
    )
    by_size: bool | None = Field(
        None,
        description="Include trial_by_size for both chosen runs of boxes or regions.",
    )


class ScoringWhere(Model):
    pass


class ScoredAsWhere(Model):
    scoring: str = Field(
        max_length=40,
        description="The id of a scoring of the library (scr-…) its runs are scored again by"
        " (one the type scoring lists in this experiment).",
    )


class ModelWhere(Model):
    name: str | None = Field(None, max_length=200, description="Part of its name.")


class SettingsWhere(Model):
    group: Literal[(*(name for name, _ in GROUPS), "machine")] | None = Field(
        None,
        description="One group of the settings screen, or machine (this machine's facts).",
    )


# ---------- reading ----------


def _experiments(db, experiment_id, w: ExperimentWhere):
    """At the library every experiment; in one, that one."""
    from .experiments import get_experiment, list_experiments

    rows = (
        list_experiments(db)["experiments"]
        if experiment_id is None
        else [get_experiment(db, experiment_id)]
    )
    if w.name:
        rows = [r for r in rows if w.name in r["name"]]
    if w.number is not None:
        rows = [r for r in rows if r["number"] == w.number]
    if w.from_experiment is not None:
        rows = [r for r in rows if r["from_experiment_id"] == w.from_experiment]
    if w.model:
        from . import evaluate

        digest = evaluate.digest()
        rows = [
            {**row, "model_trials": matches}
            for row in rows
            if (
                matches := [
                    trial
                    for trial in facts.trial_activity(db, row["id"], digest)
                    if trial["model"] == w.model
                ]
            )
        ]
    return rows


def _snapshot_card(snap, db=None):
    return {
        "id": snap.id,
        "form": snap.form,
        # The tasks its labels can be scored as, its own first (tasks.READS).
        "tasks": tasks.can_read(snap.form),
        "counts": snap.meta["counts"],
        "classes": [c["name"] for c in snap.classes],
        # The classes' label ids in the same order (what a scoring's groups name).
        "class_ids": snap.class_ids,
        "source": snap.meta["source"],
        **facts.dataset_facts(snap),
        **({"imports": snapshot.imports_of(db, snap.id)} if db is not None else {}),
    }


def _snapshots(db, experiment_id, w: SnapshotWhere):
    """At the library every snapshot there is; in an experiment, the one it learns from."""
    ids = (
        [experiment_row(db, experiment_id)["snapshot_id"]]
        if experiment_id
        else snapshot.ids(VAR)
    )
    rows = []
    for snapshot_id in ids:
        try:
            rows.append(_snapshot_card(snapshot.load(VAR, snapshot_id), db))
        except snapshot.DataError as exc:
            # Said, not left out: a snapshot that cannot be read is a fact too.
            rows.append({"id": snapshot_id, "error": str(exc)})
    return [
        r
        for r in rows
        if (w.form is None or r.get("form") == w.form)
        and (w.label_id is None or w.label_id in r.get("class_ids", []))
    ]


def _plans(db, experiment_id, w: PlanWhere):
    return (
        plans.history(db, experiment_id) if w.all else [plans.latest(db, experiment_id)]
    )


def _decisions(db, experiment_id, w: DecisionWhere):
    rows = decisions.experiment_decisions(db, experiment_id)
    if w.kind is not None:
        rows = [r for r in rows if r["kind"] == w.kind]
    if w.by is not None:
        rows = [r for r in rows if r["decided_by"] == w.by]
    return rows


def _proposals(db, experiment_id, w: ProposalWhere):
    from .proposals import history, index, list_proposals

    if w.history:
        rows = index(db, experiment_id)
    elif w.ids is not None:
        rows = history(db, experiment_id)
    else:
        rows = list_proposals(db, experiment_id)["proposals"]
    if w.ids is not None:
        rows = [p for p in rows if p["id"] in w.ids]
    state = w.state or "all"
    if state == "decided":
        rows = [p for p in rows if p["state"] != "open"]
    elif state != "all":
        rows = [p for p in rows if p["state"] == state]
    if w.agent is not None:
        rows = [p for p in rows if p["agent"] == w.agent]
    if w.chat is not None:
        rows = [p for p in rows if p["chat_id"] == w.chat]
    return rows


def _notes(db, experiment_id, w: NoteWhere):
    rows = notes.latest_notes(db, experiment_id, 200)
    return [r for r in rows if w.agent is None or r["agent"] == w.agent]


def _thoughts(db, experiment_id, w: ThoughtWhere):
    rows = (
        thoughts.history(db, experiment_id, w.number)
        if w.all or w.write is not None
        else thoughts.current(db, experiment_id)
    )
    matching = [
        r
        for r in rows
        if (w.write is None or r["id"] == w.write)
        and (w.number is None or r["number"] == w.number)
        and (w.state is None or r["state"] == w.state)
    ]
    if (
        w.write
        and matching
        and (
            w.series
            or w.curve_call
            or w.step is not None
            or (matching[0].get("candidate") or {}).get("basis")
        )
    ):
        from . import proposal_review

        row = matching[0]
        candidate = row.get("candidate") or {}
        curve, basis = candidate.get("curve"), candidate.get("basis")
        if not (curve or basis):
            raise invalid(
                "The selected write does not cite a measurement", write=w.write
            )
        row["evidence"] = proposal_review.curves(
            db, experiment_id, curve, w.model_dump(), basis=basis
        )
    return matching


def _cards(db, experiment_id, w: CardWhere):
    cards = facts.trial_cards(db, VAR, experiment_id)["cards"]
    return [c for c in cards if w.trial is None or c["trial"] == w.trial]


def _paths(db, experiment_id, w: PathWhere):
    return trial_paths.paths(facts.Reader(db, VAR, experiment_id), w.trial)


def _gallery(db, experiment_id, w: gallery.GalleryWhere):
    return [gallery.read(facts.Reader(db, VAR, experiment_id), w)]


def _reports(db, experiment_id, w: ReportWhere):
    return reports.timeline(db, VAR, experiment_id, w.number)


def _changes(db, experiment_id, w: ChangesWhere):
    return [image_changes.compare(facts.Reader(db, VAR, experiment_id), w)]


def _trials(db, experiment_id, w: TrialWhere):
    rows = trials.list_trials(db, experiment_id)["trials"]
    if w.number is not None:
        rows = [r for r in rows if r["number"] == w.number]
    if w.base is not None:
        rows = [r for r in rows if r["base"] == w.base]
    return rows


def _runs(db, experiment_id, w: RunWhere):
    rows = [
        {"trial": t["number"], **run}
        for t in trials.list_trials(db, experiment_id)["trials"]
        for run in t["runs"]
        if w.trial is None or t["number"] == w.trial
    ]
    if w.status is not None:
        rows = [r for r in rows if (r["status"] or "unended") == w.status]
    return rows


def _evaluations(db, experiment_id, w: EvaluationWhere):
    return [
        {
            "trial": run["trial"],
            "run": run["number"],
            "seed": run["seed"],
            "split": split,
            "scores": scores,
        }
        for run in _runs(db, experiment_id, RunWhere(trial=w.trial))
        for split, scores in run["evaluations"].items()
        if w.split is None or split == w.split
    ]


# The derived types (definition 3, 導く): one object each, made from the records when read.


def _adoption(db, experiment_id, w: AdoptionWhere):
    found = trials.adoption_of(db, experiment_id)
    return [found] if found else []


FigureWhere = figures.FigureWhere


def _figure(db, experiment_id, w: FigureWhere):
    # Every condition the figure takes, as it names them (figures.FigureWhere).
    where = w.model_dump(exclude={"name"})
    return [figures.figure(db, VAR, experiment_id, w.name, where)]


def _status(db, experiment_id, w: StatusWhere):
    from . import stops

    return [stops.status(db, VAR, experiment_id)]


def _now(db, experiment_id, w: NowWhere):
    from . import progress

    return [progress.now(db, VAR, experiment_id)]


def _measure(db, experiment_id, w: MeasureWhere):
    return [facts.measure_state(db, VAR, experiment_id)]


def _data(db, experiment_id, w: DataWhere):
    return [facts.data_facts(db, VAR, experiment_id)]


def _estimate(db, experiment_id, w: EstimateWhere):
    from . import estimates  # it reads the experiment

    return [estimates.of(db, VAR, experiment_id)]


def _facts(db, experiment_id, w: FactWhere):
    return [
        facts.trial_facts(
            db, VAR, experiment_id, w.trial, records_only=bool(w.records_only)
        )
    ]


def _comparison(db, experiment_id, w: ComparisonWhere):
    pair = facts.comparison(db, VAR, experiment_id, w.a, w.b, details=True)
    pair["cost"] = w.cost or "latency_ms"
    if w.by_size and "missing" not in pair:
        for side, number in (("a", w.a), ("b", w.b)):
            pair[side]["by_size"] = figures.figure(
                db, VAR, experiment_id, "trial_by_size", {"trial": number}
            )
    return [pair]


def _scorings(db, experiment_id, w: ScoringWhere):
    """At the library every scoring; in an experiment, its own (own: true) and those its runs can
    be scored again by, their classes putting the runs' together (definition 16)."""
    found = [
        {**s, "experiments": experiments.of_scoring(db, s["key"])}
        for s in scorings.every(db)
    ]
    if experiment_id is None:
        return found
    own = scorings.of_experiment(db, experiment_id)
    # In an experiment, each class said as its snapshot names it (F12).
    snap = experiments.snapshot_of(
        experiments.experiment_row(db, experiment_id)["snapshot_id"]
    )
    return [
        {**s, "names": scorings.names_in(snap, s), "own": s["key"] == own["key"]}
        for s in found
        if s["key"] == own["key"]
        or scorings.put_together(own["values"], s["values"]) is not None
    ]


def _scored_as(db, experiment_id, w: ScoredAsWhere):
    return [facts.scored_as(db, VAR, experiment_id, w.scoring)]


def _models(db, experiment_id, w: ModelWhere):
    if experiment_id:
        found = shelf.of_task(db, scorings.task_of(db, experiment_id).KIND)
    else:
        found = shelf.entries(db)
    return [
        {**m, "load": models.load_line(m)}
        for m in found
        if not w.name or w.name in m["name"]
    ]


def _settings(db, experiment_id, w: SettingsWhere):
    """The app's settings, read only: the same at the library and in an experiment."""
    return explained(db, w.group)


class AgentCallWhere(Model):
    before_proposal: str | None = Field(
        None,
        pattern=r"^prp-[0-9a-f-]{36}$",
        description="Successful read/look calls of the answer before it made this proposal, in order. Separate from its declared grounds.",
    )

    job: str | None = Field(None, description="The calls of one answer (its job id).")
    tool: str | None = Field(None, description="The calls of one tool.")
    call: int | None = Field(
        None, description="One call, with what the worker was given, as it was given."
    )


def _agent_calls(db, experiment_id, w: AgentCallWhere):
    if w.before_proposal is not None:
        rows = agent_calls.inputs(db, experiment_id, w.before_proposal)
    elif w.call is None:
        return agent_calls.calls(db, experiment_id, w.job, w.tool)
    else:
        rows = []
    if w.call is not None:
        if w.before_proposal and not any(c["id"] == w.call for c in rows):
            return []
        one = agent_calls.given(db, w.call, experiment_id)
        rows = [one] if one else []
    return [
        c
        for c in rows
        if (not w.job or c["job"] == w.job) and (not w.tool or c["tool"] == w.tool)
    ]


class SettingsHistoryWhere(Model):
    key: str | None = Field(None, description="One setting's changes (its key).")


def _settings_history(db, experiment_id, w: SettingsHistoryWhere):
    return settings_history(db, w.key)


# The id field of one object of each type, for "id" (one thing) rather than conditions.
TYPES = {
    "experiment": (ExperimentWhere, _experiments, lambda r: r["id"]),
    "snapshot": (SnapshotWhere, _snapshots, lambda r: r["id"]),
    "plan": (PlanWhere, _plans, lambda r: str(r["id"])),
    "decision": (DecisionWhere, _decisions, lambda r: r["id"]),
    "proposal": (ProposalWhere, _proposals, lambda p: p["id"]),
    "paper": (papers.Where, papers.read, lambda r: r["paper_id"]),
    "note": (NoteWhere, _notes, lambda r: str(r["id"])),
    "thought": (ThoughtWhere, _thoughts, lambda r: str(r["number"])),
    "trial": (TrialWhere, _trials, lambda r: str(r["number"])),
    "run": (RunWhere, _runs, lambda r: r["id"]),
    "run_evaluation": (
        EvaluationWhere,
        _evaluations,
        lambda r: f"{r['trial']}-{r['run']}-{r['split']}",
    ),
    "shelf_model": (ModelWhere, _models, lambda r: r["name"]),
    "experiment_status": (StatusWhere, _status, lambda r: "experiment_status"),
    "experiment_now": (NowWhere, _now, lambda r: "experiment_now"),
    "figure": (FigureWhere, _figure, lambda r: r["name"]),
    "experiment_adoption": (AdoptionWhere, _adoption, lambda r: str(r["trial"])),
    "scoring_state": (MeasureWhere, _measure, lambda r: "scoring_state"),
    "data_facts": (DataWhere, _data, lambda r: "data_facts"),
    "estimate": (EstimateWhere, _estimate, lambda r: "estimate"),
    "trial_facts": (FactWhere, _facts, lambda r: str(r["trial"])),
    "trial_card": (CardWhere, _cards, lambda r: str(r["trial"])),
    "trial_path": (PathWhere, _paths, lambda r: str(r["trial"])),
    "gallery": (gallery.GalleryWhere, _gallery, lambda r: str(r["trial"])),
    "report": (ReportWhere, _reports, lambda r: str(r["number"])),
    "trial_changes": (ChangesWhere, _changes, lambda r: f"{r['trial']}-{r['against']}"),
    "trial_compare": (
        ComparisonWhere,
        _comparison,
        lambda r: "-".join(map(str, r["numbers"])),
    ),
    "settings": (SettingsWhere, _settings, lambda r: r["key"]),
    "agent_call": (AgentCallWhere, _agent_calls, lambda r: str(r["id"])),
    "settings_history": (
        SettingsHistoryWhere,
        _settings_history,
        lambda r: f"{r['key']}@{r['at']}",
    ),
    "scoring": (ScoringWhere, _scorings, lambda r: r["key"]),
    "scoring_other": (ScoredAsWhere, _scored_as, lambda r: r["scoring"]["key"]),
}

LOOK_ONLY = ("scoring_other",)


def where_of(kind, where):
    """The conditions as the type's model; an unknown field or value is refused."""
    if kind not in TYPES:
        raise invalid("No such type", type=kind)
    try:
        return TYPES[kind][0].model_validate(where or {})
    except ValidationError as exc:
        raise invalid(
            "Not a condition of this type",
            type=kind,
            errors=[
                e["msg"] + " " + ".".join(map(str, e["loc"])) for e in exc.errors()
            ],
        ) from exc


# The types read at the library, of no experiment: every experiment, every snapshot, the
# library's decisions (experiments made), the model shelf, papers, settings and scorings.
LIBRARY_TYPES = (
    "experiment",
    "snapshot",
    "decision",
    "shelf_model",
    "paper",
    "settings",
    "settings_history",
    "scoring",
)


def query(db, experiment_id, kind, where=None, object_id=None):
    """A set of one type by its conditions, in an experiment or at the library (None)."""
    if experiment_id is not None:
        experiment_row(db, experiment_id)
    elif kind not in LIBRARY_TYPES:
        raise ApiError(
            422,
            "experiment_required",
            f"A {kind} is of one experiment: give the experiment",
            {"library_types": list(LIBRARY_TYPES)},
        )
    model = where_of(kind, where)
    _, read, ident = TYPES[kind]
    # An id can refer to a previous plan or a proposal older than the chat's list.
    # Keep the caller's actual conditions in "where".
    selection = model
    if object_id is not None:
        if kind == "paper":
            if model.paper_id and model.paper_id != object_id:
                raise invalid("Conflicting paper ids")
            selection = where_of(kind, {**model.model_dump(), "paper_id": object_id})
        if kind == "plan" and not model.all:
            selection = PlanWhere(all=True)
        if kind == "proposal" and model.ids is None:
            selection = model.model_copy(update={"ids": [object_id]})
    items = read(db, experiment_id, selection)
    if object_id is not None:
        items = [i for i in items if ident(i) == str(object_id)]
        if not items:
            raise not_found(f"{kind} of this experiment")
    return {
        "type": kind,
        "where": model.model_dump(exclude_none=True),
        "id": object_id,
        "count": len(items),
        "items": items,
    }


def pairs(where):
    """A worker's conditions as [{field, value}] pairs (its answer's strict schema) to a dict:
    "true"/"false" as booleans, digits as numbers, ids as a list split at commas."""
    out = {}
    for pair in where or []:
        field, value = pair["field"], pair["value"]
        if field == "ids":
            out[field] = [v.strip() for v in value.split(",") if v.strip()]
        elif field == "q":
            out[field] = value
        elif value in ("true", "false"):
            out[field] = value == "true"
        elif value.isdigit() and field in ("number", "chat", "base", "trial", "a", "b"):
            out[field] = int(value)
        else:
            out[field] = value
    return out


PINS = {"figure": figures.pinned}


def check_show(db, experiment_id, show):
    """A worker's show checked and counted: {type, id, where, count, title}. Raises ApiError
    when the type, a field, a value or the scope is wrong, or when the right would show
    nothing."""
    kind = show.get("type")
    where = pairs(show.get("where"))
    object_id = show.get("id") or None
    # One thing in a list of one is that thing pointed at, as by its id.
    if (
        object_id is None
        and kind in TYPES
        and "ids" in TYPES[kind][0].model_fields
        and len(where.get("ids") or []) == 1
    ):
        object_id = where.pop("ids")[0]
    found = query(db, experiment_id, kind, where, object_id)
    count = found["count"]
    if count == 1 and kind in ("figure", "thought") and where.get("series"):
        item = found["items"][0]
        observed = (
            item.get("review") or item.get("evidence") or item.get("observation") or {}
        )
        if observed.get("missing_point") or where["series"] not in observed.get(
            "available", []
        ):
            raise invalid(
                "Show a series and exact steps returned by read",
                type=kind,
                where=found["where"],
            )
    if not count:
        # A link to nothing: refused, so the worker says it again (agent_answer).
        raise ApiError(
            422,
            "show_empty",
            "The show finds nothing to show; check its conditions",
            {"type": kind, "where": found["where"]},
        )
    where = found["where"]
    if kind in PINS and count == 1:
        where = PINS[kind](where, found["items"][0])
    # A proposal that cites today's plan must still open that write once the plan changes.
    if kind == "plan" and count == 1 and not where.get("all"):
        object_id = str(found["items"][0]["id"])
    checked = {
        "type": kind,
        "id": object_id,
        "where": where,
        "count": count,
        "title": (show.get("title") or "")[:80],
    }
    return checked


def _condition_values(annotation):
    """The values a condition takes, said in a prompt: a choice's, true|false, or a list."""
    args = [a for a in get_args(annotation) if a is not type(None)]
    if get_origin(annotation) is Literal:
        return list(get_args(annotation))
    if annotation is bool or args == [bool]:
        return ["true", "false"]
    for arg in args:
        found = _condition_values(arg)
        if found:
            return found
    if get_origin(annotation) is list:
        return ["a comma list"]
    return []


def types_words():
    """The types and each one's conditions, from the types themselves (the one place): what a
    worker shows and what it reads say them alike."""
    said = []
    for kind, (model, _, _) in TYPES.items():
        fields = []
        for name, info in model.model_fields.items():
            values = _condition_values(info.annotation)
            fields.append(f"{name} ({'|'.join(values)})" if values else name)
        said.append(f"{kind}: {', '.join(fields) if fields else 'no field'}")
    return f"type is one of {', '.join(TYPES)}; their fields: {'; '.join(said)}."


def show_words():
    """What a worker's show may say, per type, from the types' conditions."""
    return (
        f"{types_words()} Give id for one thing, else where as [{{field, value}}] with only"
        " those fields."
    )


def show_schema():
    """The show of a worker's answer (strict: every field given)."""
    return {
        "type": "object",
        "properties": {
            "type": {"type": "string", "enum": list(TYPES)},
            "id": {"type": ["string", "null"]},
            "where": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "field": {"type": "string"},
                        "value": {"type": "string"},
                    },
                    "required": ["field", "value"],
                    "additionalProperties": False,
                },
            },
            "title": {"type": "string"},
        },
        "required": ["type", "id", "where", "title"],
        "additionalProperties": False,
    }


# ---------- routes ----------


def _conditions(request):
    return pairs([{"field": k, "value": v} for k, v in request.query_params.items()])


@router.get("/experiments/{experiment_id}/calls/{call_id}/sheets/{index}")
def call_sheet(request: Request, experiment_id: str, call_id: int, index: int):
    """The exact image sheet returned at the time, separate from the tool's JSON."""
    path = agent_calls.sheet(request.app.state.db, experiment_id, call_id, index)
    if path is None:
        raise not_found("Sheet")
    return FileResponse(path, media_type="image/png")


async def _read(request, experiment_id, kind, object_id=None):
    """The worker calls these routes in process, under its tool deadline.

    Starlette shields a synchronous route until it returns. Let the caller stop
    waiting on a read-only query instead. The thread may finish computing, but
    its late value must never become the recorded answer (H22).
    """
    return await anyio.to_thread.run_sync(
        query,
        request.app.state.db,
        experiment_id,
        kind,
        _conditions(request),
        object_id,
        abandon_on_cancel=True,
    )


@router.get("/experiments/{experiment_id}/objects/{kind}")
async def objects_route(request: Request, experiment_id: str, kind: str):
    """A set of one type by its conditions, given as the query (ids as a comma list)."""
    return await _read(request, experiment_id, kind)


@router.get("/experiments/{experiment_id}/objects/{kind}/{object_id}")
async def object_route(request: Request, experiment_id: str, kind: str, object_id: str):
    found = await _read(request, experiment_id, kind, object_id)
    if found["count"] != 1:
        raise ApiError(409, "not_one", "More than one object has this id")
    return found["items"][0]


@router.get("/objects/{kind}")
async def library_objects_route(request: Request, kind: str):
    """A set of a library's type (LIBRARY_TYPES) by its conditions."""
    return await _read(request, None, kind)


@router.get("/objects/{kind}/{object_id}")
async def library_object_route(request: Request, kind: str, object_id: str):
    found = await _read(request, None, kind, object_id)
    if found["count"] != 1:
        raise ApiError(409, "not_one", "More than one object has this id")
    return found["items"][0]


@router.get("/object-types")
def types_route():
    """Each type's conditions and actions (the screen's buttons come from the actions)."""
    from .actions import action_listing

    actions = action_listing()
    return {
        kind: {
            "where": list(model.model_fields),
            "actions": actions.get(kind, []),
        }
        for kind, (model, _, _) in TYPES.items()
    }
