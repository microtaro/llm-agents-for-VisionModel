"""An experiment's plan (definition 3: the goal and the measure): every write holds the whole
content, so the plan now is the last write. The table's owner: only this module writes or reads
`plan_writes`. Before the experiment first starts its worker writes it itself (draft, not a
decision) and a person decides its items by choosing a question's option or by deciding a change
(plan_set); the decision that starts it, its first trial, fixes it (fix). After that a change is
a decision (definition 4, 計画書の段; annotation's drafts, plan_state).

An item given as null is decided as none (no target, no limits…); an item never written is open.
"""

import json
from typing import Annotated, Literal

from pydantic import (
    Field,
    StringConstraints,
    field_validator,
    model_serializer,
    model_validator,
)

from . import actors, decisions, remote
from .db import encoded, now
from .errors import ApiError, Model, not_found

# What a trial's model is, as its program's record says it (facts.model_of): the shelf model it
# starts from (its backbone), the input size, the training length, the data augmentation, the
# optimizer and its rate. Compared between trials.
RECORDED = ("backbone", "input_size", "epochs", "augmentation", "optimizer")
# A proposal can name more changes than the run's record can later measure.
# Switching between models is governed separately by policy.candidates.
CHANGEABLE = (
    "input_size",
    "epochs",
    "augmentation",
    "optimizer",
    "network",
    "loss",
    "sampling",
)
TRIAL_CHANGES = (*CHANGEABLE, "backbone")


class Limits(Model):
    """The limits the server measures (facts.MEASURED): only these can be kept to."""

    latency_ms: float | None = Field(
        None,
        gt=0,
        description="Median ms of one image, batch 1, on the run's machine (its GPU, else its"
        " CPU with the app's threads).",
    )
    memory_mb: float | None = Field(
        None,
        gt=0,
        description="The memory loading and running the model takes, MB (on a GPU its allocated"
        " memory's growth, on a CPU the peak RSS's).",
    )


class Budget(Model):

    runs: int | None = Field(
        None, ge=1, description="Runs it may make in all, every trial's."
    )
    hours: float | None = Field(
        None,
        gt=0,
        description="Hours its runs may take in all, each from its start to its end (training,"
        " scoring and the checkpoints).",
    )

    @model_validator(mode="after")
    def something(self):
        if self.runs is None and self.hours is None:
            raise ValueError("Give runs, hours or both (none: no budget, budget null)")
        return self

    @model_serializer(mode="wrap")
    def given_only(self, handler):
        """Only what was given: a budget of runs is {"runs": n}, not with hours none."""
        return {k: v for k, v in handler(self).items() if v is not None}


class Scope(Model):

    way: Literal["consult", "delegated"] = Field(
        description="consult: every trial proposed for the person to decide; delegated: the"
        " worker runs its trials itself within the budget."
    )
    reporting: Literal["auto", "trial", "stop"] = Field(
        "auto",
        description="When to report without pausing work: at meaningful milestones, after each trial, or only on stopping.",
    )
    changeable: list[Literal[CHANGEABLE]] = Field(
        default_factory=list,
        description="delegated only: how a model is trained that the worker may change from the"
        " trial it builds on: input_size, epochs (the training length), augmentation,"
        " optimizer (including learning rate and schedule), network (layers and freezing),"
        " loss (objective or weights), sampling (training examples and regions)."
        " The plan's policy controls switching between its named models.",
    )

    @model_validator(mode="after")
    def _left_only_when_delegated(self):
        if self.way == "consult" and self.changeable:
            raise ValueError(
                "changeable is what a delegated worker may change; consult leaves no trial"
                " to the worker"
            )
        return self


class Policy(Model):

    candidates: list[str] = Field(
        min_length=1,
        max_length=6,
        description="Models of the shelf (type model), the strongest first: one, fixed to it;"
        " two to six, compared first and the best gone on with.",
    )
    why: str | None = Field(
        None,
        max_length=500,
        description="Why these models, in one line in the person's language: what of the goal,"
        " the use and the data they fit (the plan's row shows it beside them; improvements E8)."
        " A person's own choice has none.",
    )


SAMPLES = 6
PERSON_ONLY = ("samples",)


class Sample(Model):
    image: str = Field(
        pattern=r"^[0-9a-f]{64}$",
        description="An image of the experiment's snapshot, by its sha (as data_samples gives"
        " it): of train, val_select or val_watch, not of test.",
    )
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = (
        Field(
            "",
            description="What this image shows of what is to come out, or leaves unclear, in the"
            " person's language (read under the image): 「奥の小さな人には正解が無い」.",
        )
    )


class PlanInput(Model):
    """The plan's items (definition 3). Each is optional: what is not given stays as it was, and
    null decides it as none. How runs are scored is not the plan's: it is the experiment's, kept
    until it ends (scorings)."""

    goal: str | None = Field(
        None,
        max_length=2000,
        description="What the experiment is for and how its model will be used: what it"
        " recognises in what, where it will run (a phone, a small PC, a server with a GPU),"
        " what matters most (accuracy, speed, size) and which is worse, a thing missed or a"
        " thing put out that is not there. The other items follow from it.",
    )
    samples: list[Sample] | None = Field(
        None,
        min_length=1,
        max_length=SAMPLES,
        description="A few images whose true labels show what is to come out (the screen"
        " draws them as the model's output: a class, boxes, regions, a table of values), each"
        " with a note; they include what is unclear. Decided only by the person (the answer to"
        " 'is this what should come out?').",
    )
    leave_out: (
        list[
            Annotated[
                str,
                StringConstraints(strip_whitespace=True, min_length=1, max_length=200),
            ]
        ]
        | None
    ) = Field(
        None,
        max_length=10,
        description="What is in the images but not in the true labels (a small person far"
        " behind, a field left blank), a line each: a model putting it out is scored as wrong.",
    )
    target: float | None = Field(
        None,
        gt=0,
        le=1,
        description="The main metric's value aimed at on val_select (higher is better); null:"
        " none. Reached by the best trial, the experiment stops for the person to adopt or aim"
        " higher (definition 11).",
    )
    policy: Policy | None = Field(
        None,
        description="The models the trials use: one fixed, or two to six compared first;"
        " null: none said.",
    )
    limits: Limits | None = Field(
        None,
        description="Upper limits on the model the server measures; a trial over one does not"
        " count as the best.",
    )
    budget: Budget | None = Field(
        None, description="What the experiment may spend, as the server counts it."
    )
    machine: str | None = Field(
        None,
        description="Where the runs go (definition 3: the place of a run): local, the machine"
        " this app itself runs on, with what it has (GET /v1/runtime says its name and device:"
        " a GPU when it has one); or the name of another machine, reached over SSH (its GPU"
        " passed into the box). The list of other machines does not name this one. A run goes"
        " where the plan says when it starts; when that machine does not answer, it waits.",
    )
    scope: Scope | None = Field(
        None,
        description="What is left to the worker (definition 5): the way (consult or"
        " delegated) and, when delegated, what it may change in the trials it runs itself.",
    )

    @field_validator("machine")
    @classmethod
    def _a_machine(cls, name):
        known = ("local", *remote.machines())
        if name is not None and name not in known:
            raise ValueError(f"no machine {name!r}: {', '.join(known)}")
        return name


# The items in the order a worker asks them (annotation's plan_state.ASKED), and what an item no
# one decided is written as when the first trial fixes the plan.
ITEMS = (
    "goal",
    "samples",
    "leave_out",
    "target",
    "policy",
    "limits",
    "budget",
    "scope",
    "machine",
)
DEFAULTS = {
    "goal": "",
    "samples": None,
    "leave_out": None,
    "target": None,
    "policy": None,
    "limits": {},
    "budget": None,
    "scope": {"way": "consult", "changeable": []},
    "machine": "local",
}


def machine_of(db, experiment_id):
    """Where the experiment's runs go now: the latest plan's machine ("local": this one)."""
    return latest(db, experiment_id)["content"].get("machine") or "local"


def write(db, experiment_id, content, who, job_id=None, decision_id=None):
    """Inside the caller's transaction: the whole plan written; its id."""
    from .questions import outdate  # the questions stand on the plan; they import it

    db.execute(
        "INSERT INTO plan_writes(experiment_id, content_json, written_by, job_id, written_at,"
        " decision_id) VALUES(?,?,?,?,?,?)",
        (experiment_id, encoded(content), who, job_id, now(), decision_id),
    )
    written = db.one("SELECT last_insert_rowid() AS id")["id"]
    outdate(db, experiment_id)
    return written


def _out(row):
    return {
        "id": row["id"],
        "content": json.loads(row["content_json"]),
        "written_by": row["written_by"],
        "written_at": row["written_at"],
        "decision_id": row["decision_id"],
    }


def outside(content, changes, backbone):
    """The same boundary for the proposed changes and the recorded ones."""
    allowed = (content.get("scope") or {}).get("changeable") or []
    models = models_named(content)
    return [
        key
        for key in changes
        if (backbone not in models if key == "backbone" else key not in allowed)
    ]


def models_named(content):
    """The models a plan's content names (policy.candidates); none: any of its task's shelf."""
    return (content.get("policy") or {}).get("candidates") or []


def latest(db, experiment_id):
    row = db.one(
        "SELECT * FROM plan_writes WHERE experiment_id=? ORDER BY id DESC LIMIT 1",
        (experiment_id,),
    )
    if row is None:
        raise not_found("Plan")
    return _out(row)


def write_of(db, experiment_id, plan_id):
    """One write of the plan, by its id (a trial's: the one in force when it was decided)."""
    row = db.one(
        "SELECT * FROM plan_writes WHERE experiment_id=? AND id=?",
        (experiment_id, plan_id),
    )
    if row is None:
        raise not_found("Plan")
    return _out(row)


def changed_since(db, experiment_id, plan_id):
    """The items the plan now says otherwise than its write plan_id did: {item: {then, now}},
    {} when none (definition 3: a trial's plan, read beside the plan now)."""
    then = {**DEFAULTS, **write_of(db, experiment_id, plan_id)["content"]}
    now = {**DEFAULTS, **latest(db, experiment_id)["content"]}
    return {
        item: {"then": then.get(item), "now": now.get(item)}
        for item in ITEMS
        if then.get(item) != now.get(item)
    }


def history(db, experiment_id):
    """Every write of the plan, the newest first."""
    return [
        _out(r)
        for r in db.execute(
            "SELECT * FROM plan_writes WHERE experiment_id=? ORDER BY id DESC",
            (experiment_id,),
        )
    ]


def validate_models(db, experiment_id, names):
    if not names:
        return
    from . import scorings, shelf  # the tasks read the plans

    known = {m["name"]: m for m in shelf.entries(db)}
    unknown = [n for n in names if n not in known]
    if unknown:
        raise ApiError(
            422, "not_on_shelf", f"Not on the shelf (type model): {', '.join(unknown)}"
        )
    waiting = [
        f"{n} ({known[n]['state']})" for n in names if known[n]["state"] != "usable"
    ]
    if waiting:
        raise ApiError(
            422,
            "shelf_not_usable",
            f"Not usable on the shelf now: {', '.join(waiting)}",
        )
    kind = scorings.task_of(db, experiment_id).KIND
    usable = {m["name"] for m in shelf.of_task(db, kind)}
    other = [n for n in names if n not in usable]
    if other:
        raise ApiError(
            422,
            "not_this_task",
            f"Not of the {kind} shelf (type model lists it): {', '.join(other)}",
        )


def _of_its_snapshot(row, given):
    names = [s["image"] for s in given.get("samples") or []]
    if not names:
        return
    if len(set(names)) != len(names):
        raise ApiError(422, "invalid_input", "One sample per image")
    from . import snapshot
    from .config import VAR

    snap = snapshot.load(VAR, row["snapshot_id"])
    known = {r["sha256"] for split in snapshot.SPLITS for r in snap.rows(split)}
    unknown = [n for n in names if n not in known]
    if unknown:
        raise ApiError(
            422,
            "not_in_snapshot",
            "Not an image of the snapshot's train, val_select or val_watch:"
            f" {', '.join(n[:12] for n in unknown)}",
        )


def checked(db, experiment_id, body: PlanInput):
    """The items given, checked against the experiment (its task's shelf, its snapshot's
    images): what a decision, a worker's write and a question's option write."""
    from .experiments import experiment_row

    row = experiment_row(db, experiment_id)
    given = body.model_dump(exclude_unset=True)
    validate_models(db, row["id"], models_named(given))
    _of_its_snapshot(row, given)
    return given


def set_plan(db, jobs, experiment_id, body: PlanInput, by):
    """The plan's items changed, a decision of the experiment (plan_set): the items given
    replace theirs, the rest stay."""
    given = checked(db, experiment_id, body)
    with db.transaction():
        content = {**latest(db, experiment_id)["content"], **given}
        decision_id = decisions.record(db, experiment_id, "plan", {"items": given}, by)
        write(db, experiment_id, content, by.who, decision_id=decision_id)
    _written(db, jobs, experiment_id)
    return latest(db, experiment_id)


def _written(db, jobs, experiment_id):
    """After a plan is written: the models it names measured on its machine (definition 20)."""
    from . import estimates  # it reads the plan

    estimates.ask(db, jobs, experiment_id)


def started(db, experiment_id):
    """Whether the experiment ever started: its plan is fixed then."""
    return decisions.latest_of(db, experiment_id, "start") is not None


def draft(db, jobs, experiment_id, body: PlanInput, who, job_id=None):
    """Before the experiment first starts, its worker writes the plan itself (annotation's
    draft_write): not a decision; the items it wrote show as the worker's until a person decides
    them. Refused once it started: a change is a decision then (plan_set)."""
    if not actors.is_agent(who):
        raise ApiError(
            403, "agent_only", "A person changes the plan by deciding it (POST /plan)"
        )
    if started(db, experiment_id):
        raise ApiError(
            409,
            "plan_started",
            "The experiment has started: propose the change (plan_set)",
        )
    given = checked(db, experiment_id, body)
    with db.transaction():
        write(
            db,
            experiment_id,
            {**latest(db, experiment_id)["content"], **given},
            who,
            job_id=job_id,
        )
    _written(db, jobs, experiment_id)
    return latest(db, experiment_id)


def fix(db, experiment_id, who, decision_id):
    """Inside the transaction of the decision that first starts the experiment (its first
    trial): the items no one decided written with their defaults, as that decision's."""
    content = latest(db, experiment_id)["content"]
    missing = {k: v for k, v in DEFAULTS.items() if k not in content}
    if missing:
        write(db, experiment_id, {**content, **missing}, who, decision_id=decision_id)


_OPEN = object()


def state(db, experiment_id):
    """Who set each current item, and whether the experiment started (F141). Starting
    fixes the whole plan, without turning a draft or a default into an individual choice.
    Only while drafting is there a next item to ask (open, or PERSON_ONLY still a draft).
    The screen, the "now" and the steward read this one place."""
    rows = list(reversed(history(db, experiment_id)))  # oldest first
    fixed = started(db, experiment_id)
    status = dict.fromkeys(ITEMS, "open")
    content = {}
    for r in rows:
        decision = (
            decisions.get_decision(db, r["decision_id"]) if r["decision_id"] else None
        )
        given = decision["content"] if decision else {}
        origin = given.get("from_experiment_id")
        inherited = {}
        # A variation inherits its plan except for an optional new goal. Later edits
        # of the original must never affect the attribution here.
        if origin:
            original = db.one(
                "SELECT content_json FROM plan_writes WHERE experiment_id=? AND id<?"
                " ORDER BY id DESC LIMIT 1",
                (origin, r["id"]),
            )
            inherited = json.loads(original["content_json"])
        for item, value in r["content"].items():
            # An explicit decision can confirm an unchanged value (e.g. samples).
            if item not in given.get("items", {}) and value == content.get(item, _OPEN):
                continue
            if decision and decision["kind"] == "start":
                status[item] = "default"
            elif value == inherited.get(item, _OPEN):
                status[item] = "inherited"
            else:
                by = r["written_by"]
                status[item] = "agent" if actors.is_agent(by) else by
        content = r["content"]
    return {
        "plan_id": rows[-1]["id"],
        "started": fixed,
        "items": [
            {"item": item, "status": status[item]}
            | ({"value": content[item]} if item in content else {})
            for item in ITEMS
        ],
        "next": None
        if fixed
        else next(
            (
                item
                for item in ITEMS
                if status[item] == "open"
                or (item in PERSON_ONLY and status[item] == "agent")
            ),
            None,
        ),
    }
