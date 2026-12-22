"""When an experiment stops (definition 11): rules the server holds, not left to the goal or the
worker's judgment (dispatch's idea). Derived from the records each time, never stored: the
reasons a trial cannot run now, counted from the last start. Starting (its first trial, or
experiment_start to go on after it stopped), stopping (experiment_stop) and stopping one trial
(trial_stop) are decisions; the budget and the target are the plan's.
"""

from . import actors, decisions, facts, plans, trials
from .errors import ApiError
from .experiments import experiment_row

# Runs in a row that did not reach their scores (failed, timeout, …) stop the experiment.
FAILURES = 3
# Scored trials in a row that were not better than the best before them beyond the error stop it.
PLATEAU = 3
RULES = ("budget", "failures", "target", "plateau")


def _since(rows, at):
    return [r for r in rows if at is None or r["created_at"] >= at]


def _plateau(db, var, experiment_id, numbers):
    """Whether the last PLATEAU scored trials since the start were each not better than the best
    trial before them beyond the error (the paired interval on the same images), on the plan's
    scoring's metric. None when it cannot be judged (too few scored trials)."""
    measure = facts.measure_state(db, var, experiment_id)
    means = {t["trial"]: t["mean"] for t in measure.get("trials", [])}
    scored = [n for n in numbers if n in means]
    if len(scored) < PLATEAU:
        return None
    for number in scored[-PLATEAU:]:
        before = [n for n in means if n < number]
        if not before:
            return False
        best = max(before, key=means.__getitem__)
        compared = facts.comparison(db, var, experiment_id, number, best)
        if compared.get("missing"):
            return None
        if compared["diff"] > 0 and compared["paired"]["beyond_error"]:
            return False
    return True


def status(db, var, experiment_id):
    """The experiment now: when it last started, the budget used, and why a trial cannot run now
    (none: it can). Reasons: adopted, not_started, stopped (a person stopped it), budget (the
    plan's runs used), failures (FAILURES runs in a row not scored), target (the best trial
    reached the plan's target), plateau (PLATEAU scored trials in a row not better beyond the
    error; with a target not reached, how far it is: definition 11, 届かないと分かった)."""
    experiment_row(db, experiment_id)
    start = decisions.latest_of(db, experiment_id, "start")
    stop = decisions.latest_of(db, experiment_id, "stop")
    adopted = decisions.latest_of(db, experiment_id, "adopt")
    started_at = start["decided_at"] if start else None
    all_trials = trials.list_trials(db, experiment_id)["trials"]
    runs = [r for t in all_trials for r in t["runs"]]
    budget = budget_of(db, experiment_id)
    out = {"started_at": started_at, "budget": budget, "reasons": []}
    reasons = out["reasons"]
    if adopted:
        reasons.append({"code": "adopted", "trial": adopted["content"]["trial"]})
    if start is None:
        reasons.append({"code": "not_started"})
        return out
    if stop and stop["decided_at"] >= started_at:
        reasons.append({"code": "stopped", "at": stop["decided_at"]})
    if (budget["runs"] is not None and budget["used"] >= budget["runs"]) or (
        budget["hours"] is not None and budget["used_hours"] >= budget["hours"]
    ):
        reasons.append({"code": "budget", **budget})
    ended = [
        r
        for r in sorted(_since(runs, started_at), key=lambda r: r["ended_at"] or "")
        if r["status"] and r["status"] not in ("stopped", "interrupted")
    ]
    if len(ended) >= FAILURES and all(
        r["status"] != "scored" for r in ended[-FAILURES:]
    ):
        reasons.append({"code": "failures", "runs": FAILURES})
    target = plans.latest(db, experiment_id)["content"].get("target")
    best = None
    if target is not None:
        found = facts.measure_state(db, var, experiment_id).get("best")
        best = found["mean"] if found else None
        if best is not None and best >= target:
            reasons.append({"code": "target", "target": target, "best": best})
    numbers = [t["number"] for t in _since(all_trials, started_at)]
    if _plateau(db, var, experiment_id, numbers):
        plateau = {"code": "plateau", "trials": PLATEAU}
        if target is not None and (best is None or best < target):
            plateau["to_target"] = round(target - (best or 0.0), 4)
        reasons.append(plateau)
    return out


def budget_of(db, experiment_id):
    """The plan's budget and what is used of it: the runs (None: no limit) and the runs counted
    so far (C12), the hours (None: no limit) and those the ended runs took, how long a run takes
    here (from the runs that trained; None before any) and the runs not ended. The one place the
    budget is counted."""
    plan = plans.latest(db, experiment_id)["content"].get("budget") or {}
    hours = trials.run_hours(db, experiment_id)
    per_run = trials.hours_per_run(db, experiment_id)
    return {
        "runs": plan.get("runs"),
        "used": trials.run_count(db, experiment_id),
        "hours": plan.get("hours"),
        "used_hours": round(hours["used"], 4),
        "hours_per_run": None if per_run is None else round(per_run, 4),
        "going": hours["going"],
    }


def refuse_runs(db, experiment_id, asked):
    """Inside the transaction that makes the runs: refused when the runs asked for do not fit
    in what is left of the budget, so two requests cannot both take the last run. In hours, the
    runs not ended and those asked for are each taken to take as long as a run here takes (none
    known before the first run ends: the first trial is never refused for its hours)."""
    budget = budget_of(db, experiment_id)
    if budget["runs"] is not None and budget["used"] + asked > budget["runs"]:
        left = max(0, budget["runs"] - budget["used"])
        raise ApiError(
            409,
            "over_budget",
            f"{asked} runs asked for, {left} left of the plan's budget",
            {"asked": asked, "left": left},
        )
    per_run = budget["hours_per_run"]
    if budget["hours"] is not None and per_run is not None:
        needed = (budget["going"] + asked) * per_run
        left = budget["hours"] - budget["used_hours"]
        if needed > left:
            raise ApiError(
                409,
                "over_budget_hours",
                f"{asked} runs of about {per_run:.2f} h asked for, {max(0.0, left):.2f} h left"
                " of the plan's budget",
                {
                    "asked": asked,
                    "hours_per_run": per_run,
                    "left_hours": round(max(0.0, left), 4),
                },
            )


def refuse_trial(db, var, experiment_id):
    """A trial runs only while the experiment goes: refused, with the reasons, when it stopped."""
    reasons = status(db, var, experiment_id)["reasons"]
    if reasons:
        raise ApiError(
            409,
            "experiment_stopped",
            "The experiment does not go now: " + ", ".join(r["code"] for r in reasons),
            {"reasons": [r["code"] for r in reasons]},
        )


def start(db, experiment_id, by):
    """The experiment goes on after it stopped: a decision, with the plan it goes on with.
    Refused once a trial was adopted, and before it first started: its first trial starts it
    (definition 4: the decision that starts it fixes the plan, and one decision does both)."""
    if decisions.latest_of(db, experiment_id, "adopt"):
        raise ApiError(409, "adopted", "A trial was adopted: the experiment has ended")
    if not plans.started(db, experiment_id):
        raise ApiError(
            409,
            "start_by_trial",
            "The experiment starts with its first trial: decide one (trial_run)",
        )
    with db.transaction():
        decision_id = decisions.record(
            db,
            experiment_id,
            "start",
            {"plan_id": plans.latest(db, experiment_id)["id"]},
            by,
        )
    return decisions.get_decision(db, decision_id)


def begin(db, var, experiment_id, by):
    """Before a trial is made: refused while the experiment does not go, except that a person's
    first trial starts it. Returns whether this trial starts it (then begun() fixes the plan
    and records the start inside the trial's transaction). A worker never starts it: its first
    trial is proposed, whatever the plan leaves to it."""
    codes = [r["code"] for r in status(db, var, experiment_id)["reasons"]]
    if codes == ["not_started"]:
        if actors.is_agent(by.who) and by.proposal_id is None:
            raise ApiError(
                409,
                "first_trial_person",
                "The first trial starts the experiment and fixes its plan: propose it",
            )
        return True
    refuse_trial(db, var, experiment_id)
    return False


def begun(db, experiment_id, by):
    """Inside the first trial's transaction: the plan fixed (the items no one decided written
    with their defaults) and the start recorded, as the person's who decided the trial."""
    who = decisions.By(who=by.who)
    decision_id = decisions.record(
        db,
        experiment_id,
        "start",
        {"plan_id": plans.latest(db, experiment_id)["id"], "with_trial": True},
        who,
    )
    plans.fix(db, experiment_id, by.who, decision_id)


def stop(db, experiment_id, by):
    """The experiment stops: a decision; the caller stops its runs waiting or going."""
    experiment_row(db, experiment_id)
    with db.transaction():
        decision_id = decisions.record(db, experiment_id, "stop", {}, by)
    return decisions.get_decision(db, decision_id)


def stop_trial(db, experiment_id, number, by):
    """One trial stops (trial_stop): a decision, refused when none of its runs waits or goes;
    the caller stops them. The experiment goes on."""
    trial = trials.trial_row(db, experiment_id, number)
    with db.transaction():
        if not active_runs(db, experiment_id, trial["id"]):
            raise ApiError(409, "trial_ended", f"Trial {number} has no run going")
        decision_id = decisions.record(
            db, experiment_id, "trial_stop", {"trial": number}, by
        )
    return decisions.get_decision(db, decision_id)


def active_runs(db, experiment_id, trial_id=None):
    """The experiment's runs with no end yet (waiting or going); trial_id: of that trial only."""
    return [
        r
        for t in trials.list_trials(db, experiment_id)["trials"]
        if trial_id in (None, t["id"])
        for r in t["runs"]
        if r["status"] is None
    ]
