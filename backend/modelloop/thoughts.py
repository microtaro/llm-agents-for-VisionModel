import json
from typing import Annotated, Literal

from fastapi import APIRouter, Request
from pydantic import Field, StringConstraints, model_validator

from . import actors, criteria, learning, papers, plans
from .db import encoded, now
from .errors import ApiError, Model, not_found
from .experiments import experiment_row

router = APIRouter(prefix="/v1")

# open: not checked yet; testing: a trial checks it; supported / refuted: the check bore it out or
# broke it; held: set aside, the check said neither (its result says why).
STATES = ("open", "testing", "supported", "refuted", "held")
JUDGED = ("supported", "refuted", "held")
Text = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)
]


class CurveSpan(Model):
    trial: int = Field(ge=1)
    seed: int | None = Field(
        None, description="When comparing runs, name the seed whose interval was read."
    )
    series: Literal[learning.SERIES]
    start_step: int = Field(ge=0)
    end_step: int = Field(ge=1)
    call: int | None = Field(
        None,
        ge=1,
        description="An earlier read of trial_facts or a trials_curve figure for this trial in this experiment. Either trial in a comparison may be cited. Omit for this turn's latest read containing both points.",
    )


Brief = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
]


class Reading(Model):
    trial: int = Field(ge=1)
    call: int = Field(
        ge=1, description="An archived read of trial_facts for this trial."
    )


class Candidate(Model):
    aim: Brief = Field(
        description="One aspect of the person's goal this option serves."
    )
    change: Brief = Field(
        description="A short concrete change, naming the layer, group or setting."
    )
    risk: Brief = Field(
        description="The trade-off or alternative explanation to check."
    )
    criterion: Brief = Field(
        description="What would justify keeping the change, including what must not get worse."
    )
    changes: list[Literal[plans.TRIAL_CHANGES]] = Field(
        default_factory=list,
        max_length=len(plans.TRIAL_CHANGES),
        description="All kinds of change from the base, including those outside delegated scope."
        " network includes layers and freezing, loss includes weights, sampling includes training"
        " regions. backbone is a switch between the plan's models. Omit for an unchanged rerun.",
    )
    consult: Brief | None = Field(
        None,
        description="Only when a person needs to weigh a trade-off for this trial. State it"
        " briefly in their language. The proposal then waits even within delegated scope.",
    )
    basis: Reading | None = Field(
        None,
        description="The measured trial behind this change. Omit to use this turn's latest"
        " read of trial_facts among trials. A cited curve already provides its own source.",
    )
    curve: CurveSpan | None = None
    checks: list[criteria.Check] = Field(
        default_factory=list,
        max_length=6,
        description="Optional, one explicit numerical condition per measure in this idea. Separate from expected and the plan. Omit where no threshold is justified.",
    )

    @model_validator(mode="after")
    def unique_measures(self):
        if len(set(self.changes)) != len(self.changes):
            raise ValueError("Name each kind of change once")
        if len({check.measure for check in self.checks}) != len(self.checks):
            raise ValueError("Give one condition per measure for the idea")
        return self


class ThoughtInput(Model):
    number: int | None = Field(
        None,
        ge=1,
        description="The thought to write again (its number); none: a new thought.",
    )
    hypothesis: Text = Field(
        description="The cause and the effect you suppose, in the person's language.",
    )
    check: Text = Field(
        description="How it is checked: the trial that checks it and what would show it wrong.",
    )
    state: Literal[STATES] = Field(
        "open",
        description="open: not checked yet; testing: a trial checks it now; supported /"
        " refuted: the check bore it out or broke it; held: set aside, the check said neither.",
    )
    result: Text | None = Field(
        None,
        description="What the check showed, with the trials' numbers; needed for supported,"
        " refuted and held.",
    )
    trials: list[Annotated[int, Field(ge=1)]] = Field(
        default_factory=list,
        description="The trials whose results you read for this write (their numbers): those"
        " it came from and those that checked it. The trial that checks it names it itself"
        " (trial_run's thought).",
    )
    expected: float | None = Field(
        None,
        description="The main metric on val_select you expect if it holds, roughly (none: not"
        " said). The thoughts not checked yet that say it are the experiment's plan ahead: the"
        " person sees them past the last trial, faint, against the plan's target.",
    )
    references: list[papers.Citation] = Field(
        default_factory=list,
        max_length=5,
        description="Only paper passages actually opened in this answer with read(type=paper,where={paper_id,part}). Include their relevance to the observations.",
    )
    candidate: Candidate | None = Field(
        None,
        description="A possible next change grounded in the trials read. Optional curve names two measured steps from read(trial_facts) or a trials_curve read.",
    )

    @model_validator(mode="after")
    def judged_says_why(self):
        if self.candidate and any(
            c.repeat_trial is not None and c.repeat_trial not in self.trials
            for c in self.candidate.checks
        ):
            raise ValueError("Name the repeated comparison trial in trials.")
        if (
            self.candidate
            and self.candidate.basis
            and (self.candidate.basis.trial not in self.trials or self.candidate.curve)
        ):
            raise ValueError(
                "Name the basis trial in trials. Use basis or curve, not both."
            )
        if self.candidate and self.candidate.curve:
            span = self.candidate.curve
            if span.trial not in self.trials or span.end_step <= span.start_step:
                raise ValueError(
                    "Cite the trial in trials and two steps in increasing order"
                )
        if self.state in JUDGED and self.result is None:
            raise ValueError(
                f"a thought {self.state} says what the check showed (result)"
            )
        return self


def assessment_issue(content):
    """Flag gaps between a judgment and what its author had at the time.

    Never derive a verdict from a constraint. In particular a numerical success
    alone cannot settle the explanation or a non-numeric trade-off.
    """
    if content["state"] not in ("supported", "refuted"):
        return None
    got = content.get("readings")
    if got is None:
        return "unknown"
    if not got["tests"]:
        return "no_linked_test"
    observed = [s for s in got["sources"] if s["trial"] in got["tests"]]
    if not observed:
        return "test_unread"
    paths = [s for s in observed if "write" in s]
    if not paths:
        return "checks_unread"
    results = [{c["state"] for c in p.get("checks", [])} for p in paths]
    incomplete = {"pending", "unavailable", "untried"}
    # A missing attempt can neither establish success nor erase a failed
    # check on a completed retry. Keep non-numeric criteria undecided.
    completed = [states for states in results if not states & incomplete]
    if not completed:
        return "incomplete"
    if content["state"] == "supported" and all(
        states & {"outside", "split"} for states in completed
    ):
        return "checks_not_met"
    return None


def _out(row, read):
    content = json.loads(row["content_json"])
    if issue := assessment_issue(content):
        content["assessment_issue"] = issue
    return {
        "id": row["id"],
        "number": row["number"],
        **content,
        "trials": read.get(row["id"], []),
        "written_by": row["written_by"],
        "written_at": row["written_at"],
    }


def _read(db, experiment_id):
    read = {}
    for r in db.execute(
        "SELECT r.write_id, t.number FROM thought_reads r JOIN trials t ON t.id=r.trial_id"
        " WHERE t.experiment_id=? ORDER BY t.number",
        (experiment_id,),
    ):
        read.setdefault(r["write_id"], []).append(r["number"])
    return read


def numbers(db, experiment_id):
    return {
        r["number"]
        for r in db.execute(
            "SELECT DISTINCT number FROM thought_writes WHERE experiment_id=?",
            (experiment_id,),
        )
    }


def history(db, experiment_id, number=None):
    """Every write of the experiment's thoughts (or of one), the newest first."""
    rows = db.execute(
        "SELECT * FROM thought_writes WHERE experiment_id=?"
        + (" AND number=?" if number is not None else "")
        + " ORDER BY id DESC",
        (experiment_id, number) if number is not None else (experiment_id,),
    )
    read = _read(db, experiment_id)
    return [_out(r, read) for r in rows]


def by_number(db, experiment_id):
    """All versions, newest first within a thought."""
    versions = {}
    for w in history(db, experiment_id):
        versions.setdefault(w["number"], []).append(w)
    return versions


def as_of(writes, at, reference=None):
    """An explicit candidate write is authoritative, even for writes in the same millisecond."""
    if reference:
        return next((w for w in writes if w["id"] == reference["write"]), None)
    return next((w for w in writes if w["written_at"] <= at), None)


def current(db, experiment_id):
    """Each thought as it is now (its last write), by number, with how many times it was
    written."""
    rows = history(db, experiment_id)
    now_of = {}
    for row in rows:
        if row["number"] in now_of:
            now_of[row["number"]]["writes"] += 1
        else:
            now_of[row["number"]] = {**row, "writes": 1}
    return [now_of[n] for n in sorted(now_of)]


def _returned(kind, item, number):
    """Trials actually returned by a result read. A query or a cited number is not a result."""
    if not isinstance(item, dict) or item.get("missing"):
        return
    if kind == "trial_path":
        entry = {}
        before = item.get("before") or {}
        if (
            before.get("number") == number
            and (item.get("card") or {}).get("thought") == number
        ):
            entry["write"] = before["id"]
            entry["checks"] = [
                {"measure": c["measure"], "state": c["state"]}
                for c in item.get("checks", [])
                if c["source"] == "candidate"
            ]
        yield item.get("trial"), entry
    elif kind == "trial_compare" and item.get("diff") is not None:
        for trial in item.get("numbers", []):
            yield trial, {}
    elif kind == "trial_changes" and item.get("errors"):
        for trial in (item["against"], item["trial"]):
            yield trial, {}
    elif kind == "figure" and item.get("name") == "trials_curve":
        for source in (item.get("observation") or {}).get("sources", []):
            if source.get("points"):
                yield source["trial"], {}
    elif kind == "figure" and item.get("name") == "trial_thresholds":
        if any(row.get("points") for row in item.get("runs", [])):
            yield (
                item["trial"],
                {
                    "name": item["name"],
                    "cutoff": item["cutoff"],
                    **({"limits": item["limits"]} if item.get("limits") else {}),
                },
            )
    elif (
        (
            kind == "run_evaluation"
            and item.get("split") == "val_select"
            and item.get("scores")
        )
        or kind in ("trial_facts", "trial_card")
        and item.get("mean") is not None
    ):
        yield item["trial"], {}


def _evidence(db, experiment_id, job, number, cited, trials):
    """Freeze links at write time, before later calls can make a claim look grounded.

    Keep the newest returned observation per kind and cited trial. A trial_path also
    locates the checks from the version at proposal, even for an incomplete run.
    """
    from . import agent_calls

    tests = sorted(
        t["number"] for t in trials if t["thought"] == number and t["number"] in cited
    )
    found = {}
    if job and cited:
        for call in agent_calls.calls(db, experiment_id, job):
            if call["tool"] not in ("read", "look"):
                continue
            args = call["arguments"]
            looked = call["tool"] == "look"
            kind = "figure" if looked else args.get("type")
            if not call["ok"] or kind not in (
                "trial_facts",
                "trial_card",
                "trial_path",
                "trial_compare",
                "trial_changes",
                "run_evaluation",
                "figure",
            ):
                continue
            where = args if looked else args.get("where") or {}
            if kind == "figure" and where.get("name") not in (
                "trials_curve",
                "trial_thresholds",
            ):
                continue
            record = agent_calls.given(db, call["id"], experiment_id) or {}
            data = (record.get("given") or {}).get("data") or {}
            if looked:
                data = data.get("figure") or {}
            for item in data.get("items", [data]):
                for trial, extra in _returned(kind, item, number):
                    if trial in cited:
                        found.setdefault(
                            (trial, kind, extra.get("name")),
                            {
                                "trial": trial,
                                "type": kind,
                                "call": call["id"],
                                **extra,
                            },
                        )
    return {"tests": tests, "sources": list(found.values())}


def write(db, experiment_id, body: ThoughtInput, who, job_id=None):
    """A thought written whole: a new one takes the next number. The trials it read are the
    experiment's; a worker's write keeps the answer (job) it was written in."""
    from .trials import (
        trial_rows,  # trials name the thought they check; they import this
    )

    experiment_row(db, experiment_id)
    with db.transaction():
        known = numbers(db, experiment_id)
        if body.number is not None and body.number not in known:
            raise not_found("Thought")
        trials = trial_rows(db, experiment_id)
        made = {t["number"]: t["id"] for t in trials}
        unknown = sorted(set(body.trials) - set(made))
        if unknown:
            raise ApiError(
                422,
                "trial_unknown",
                "Name trials of this experiment",
                {"trials": unknown},
            )
        number = body.number or max(known, default=0) + 1
        content = body.model_dump(
            mode="json", exclude={"number", "trials", "candidate", "references"}
        )
        if body.references:
            content["references"] = papers.citations(
                db, experiment_id, job_id, body.references
            )
        content["readings"] = _evidence(
            db, experiment_id, job_id, number, set(body.trials), trials
        )
        if body.candidate:
            from . import proposal_review, scorings

            if body.candidate.checks:
                criteria.validate_scoring(
                    body.candidate.checks,
                    scorings.of_experiment(db, experiment_id)["values"],
                )
            option = body.candidate.model_dump(
                mode="json", exclude_unset=True, exclude_none=True
            )
            if span := body.candidate.curve:
                option["curve"]["call"] = proposal_review.cited_call(
                    db, experiment_id, job_id, span
                )
            elif body.candidate.basis or (
                body.state == "testing"
                and (body.candidate.changes or body.candidate.consult)
                and body.trials
            ):
                option["basis"] = proposal_review.cited_facts(
                    db, experiment_id, job_id, body.trials, body.candidate.basis
                )
            content["candidate"] = option
            content["candidate_plan"] = plans.latest(db, experiment_id)["id"]
        db.execute(
            "INSERT INTO thought_writes(experiment_id, number, content_json, written_by,"
            " written_at, job_id) VALUES(?,?,?,?,?,?)",
            (experiment_id, number, encoded(content), who, now(), job_id),
        )
        row = db.one("SELECT * FROM thought_writes WHERE id=last_insert_rowid()")
        for trial in sorted(set(body.trials)):
            db.execute(
                "INSERT INTO thought_reads(write_id, trial_id) VALUES(?,?)",
                (row["id"], made[trial]),
            )
    return _out(row, _read(db, experiment_id))


@router.get("/experiments/{experiment_id}/thoughts")
def list_route(request: Request, experiment_id: str):
    db = request.app.state.db
    experiment_row(db, experiment_id)
    return {"thoughts": current(db, experiment_id)}


@router.post("/experiments/{experiment_id}/thoughts", status_code=201)
def write_route(request: Request, experiment_id: str, body: ThoughtInput):
    return write(
        request.app.state.db,
        experiment_id,
        body,
        actors.who_of(request),
        request.headers.get("x-modelloop-job") or None,
    )
