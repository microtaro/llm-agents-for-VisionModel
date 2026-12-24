"""An experiment now (definition 3, 10): whose turn it is and what moves, derived from the records
each time and never stored, as annotation's agent_app/progress.py says a dataset's one line (a run
going, the plan's next step, or done). The screen's band, the workers and the API read this one
place; nothing else says whether the experiment "goes".

Whose turn: the server's while runs go or wait; the steward's answer while it answers; the
person's while boxes or questions wait or the experiment stopped or has not started (definition
11: the person decides then); and the steward's when the experiment goes and none of these holds.
Nothing moves then until the steward does, so the server wakes it (definition 9: wake). Before an
experiment first starts, its plan stage begins when the person opens it (begin_plan, annotation's
start_interview): the steward is woken then to write and ask its plan (definition 4, 計画書の段).
"""

import json

from . import (
    agent_chat,
    decisions,
    experiments,
    facts,
    plans,
    proposals,
    scorings,
    stops,
    system,
    trials,
)
from .agents import worker_at
from .jobs import ANSWERS, active_jobs, bound_answers, run_job
from .settings import read_settings

# The server's line that wakes the steward, the request of its answer.
TURN = "steward_turn"


def turns(ended, stopped, runs, answers, boxes, questions, failed=False, woken=False):
    if ended:
        return ["ended"]
    by_person = [code for code in stopped if code not in stops.RULES]
    held = [
        ("server", bool(runs)),
        ("answering", bool(answers)),
        (
            "person",
            bool(boxes or questions or by_person or (stopped and woken) or failed),
        ),
    ]
    return [turn for turn, holds in held if holds] or ["steward"]


def _run(db, var, job, limit):
    """A run going or waiting: its trial, number and seed, since when it goes and its limit, and
    for one going, its records' steps so far (read while the program writes them) and the epochs
    it plans in all (None: the program did not say), and before its box starts, the model whose
    weights it waits on (preparing: training._prepare; definition 19 O2)."""
    run = trials.run_row(db, job["run_id"])
    out = {
        "run_id": run["id"],
        "trial": trials.trial_by_id(db, run["trial_id"])["number"],
        "run": run["number"],
        "seed": run["seed"],
        "state": job["state"],
        "since": job["started_at"],
        "limit_seconds": limit,
    }
    if job["state"] == "running":
        preparing = experiments.root_of(var, run["experiment_id"]) / "preparing.json"
        try:
            out["preparing"] = json.loads(preparing.read_text())
        except (FileNotFoundError, json.JSONDecodeError):  # none, or being written now
            out["preparing"] = None
        curve = facts._curve(run["out_dir"])
        out["steps"] = curve.get("steps") or []
        out["last"] = curve.get("last")
        out["epochs"] = curve.get("epochs")
        # The server's val_watch at each epoch's end so far (watch.py).
        out["watch"] = curve.get("watch") or []
        # What changed in how it trains, where, as values (B7, F7).
        out["changes"] = curve.get("changes") or []
        if not out["steps"]:
            # An untrained trial's run takes no step, as its program asked (D17).
            out["missing"] = (
                "untrained"
                if curve.get("untrained")
                else curve.get("missing", "no_steps")
            )
    return out


def _trials(db, experiment_id, runs):
    """The trials going (a run of each waits or goes): what each aims at, the trial it is
    compared with, and how many of its runs ended of all (annotation's RunBar: done of total)."""
    out = []
    for number in sorted({r["trial"] for r in runs}):
        trial = trials.trial_row(db, experiment_id, number)
        base = trial["base_trial_id"] and trials.trial_by_id(db, trial["base_trial_id"])
        its = trials.runs_of(db, trial["id"])
        out.append(
            {
                "number": number,
                "aim": trial["aim"],
                "base": base["number"] if base else None,
                "runs": len(its),
                "ended": sum(1 for r in its if trials.run_end(db, r["id"])),
            }
        )
    return out


def _last_event(db, experiment_id):
    """When something last happened that changes whose turn it is: a decision, a box decided or
    declined, a run ended. None before any."""
    times = (
        decisions.last_at(db, experiment_id),
        proposals.last_decided_at(db, experiment_id),
        trials.last_end_at(db, experiment_id),
    )
    return max((t for t in times if t), default=None)


def now(db, var, experiment_id, ending=None):
    """The experiment now. ending: the job that is ending as this is read, no longer counted."""
    status = stops.status(db, var, experiment_id)
    codes = [r["code"] for r in status["reasons"]]
    jobs = [j for j in active_jobs(db, experiment_id) if j["id"] != ending]
    limit = read_settings(db)["run_seconds"]
    runs = sorted(
        (_run(db, var, j, limit) for j in jobs if j["kind"] == "run"),
        key=lambda r: (r["state"] != "running", r["trial"], r["run"]),
    )
    # Answers going or waiting here, and the library's reading this experiment.
    answering = {
        j["id"]: j
        for j in [*jobs, *bound_answers(db, experiment_id)]
        if j["kind"] in ANSWERS and j["id"] != ending
    }
    answers = [
        {"agent": j["agent"], "state": j["state"], "since": j["created_at"]}
        for j in answering.values()
    ]
    boxes = len(proposals.waiting_boxes(db, experiment_id))
    questions = sum(
        1
        for r in agent_chat.waiting_lines(db, experiment_id)
        if r["kind"] == "question"
    )
    last_event = _last_event(db, experiment_id)
    steward = worker_at(experiment_id)
    last_wake = agent_chat.last_note_at(db, experiment_id, steward, TURN)
    # A wake whose answer the app cut off (it stopped meanwhile) did not wake it.
    cut_off = agent_chat.last_cut_off_at(db, experiment_id, steward)
    failures, last_failed = agent_chat.answer_failures(
        db, experiment_id, steward, last_event
    )
    gave_up = failures > read_settings(db)["retry_count"]
    woken = bool(
        last_wake
        and (last_event is None or last_wake > last_event)
        and (cut_off is None or cut_off < last_wake)
        and (last_failed is None or last_failed < last_wake)
    )
    return {
        "turns": turns(
            "adopted" in codes,
            [c for c in codes if c != "adopted"],
            runs,
            answers,
            boxes,
            questions,
            failed=gave_up,
            woken=woken,
        ),
        "trials": _trials(db, experiment_id, runs),
        "runs": runs,
        "answers": answers,
        "person": {"boxes": boxes, "questions": questions},
        # The steward's answers that failed in a row since the last event, and whether the
        # app stopped waking it for them (the person's turn then).
        "steward_failures": {"count": failures, "gave_up": gave_up},
        "status": status,
        # Each item of the plan and the next to ask (annotation's plan_state).
        "plan": plans.state(db, experiment_id),
        # What the watch points of a run going are said by: the scoring's main metric, and the
        # plan's target drawn beside them.
        "watching": {
            "metric": scorings.of_experiment(db, experiment_id)["values"]["metric"],
            "target": plans.latest(db, experiment_id)["content"].get("target"),
        },
        # When whose turn it is last changed, and whether the steward was woken since.
        "last_event": last_event,
        "woken": woken,
    }


def wake(db, var, jobs, experiment_id, chat_id=None, ending=None, since=None):
    """The steward woken when it is its turn (definition 9): the experiment goes, nothing runs
    or answers and nothing waits for the person, and it was not woken since the last decision
    or run end. A line in its talk says so and its answer is asked for. Once per turn: an
    answer that leaves nothing is not followed by another until the next decision or run end.
    ending: the job ending as this is called; since: only when the last event came after it
    (an answer ending wakes only for a decision made while it answered). The app closing wakes
    nobody: it wakes on starting again (wake_all). The job id, or None."""
    if jobs.closing or not system.MODEL_EXECUTION:
        return None
    found = now(db, var, experiment_id, ending)
    if found["turns"] != ["steward"] or found["woken"]:
        return None
    if since is not None and (found["last_event"] or "") < since:
        return None
    return _woken(db, jobs, experiment_id, chat_id)


def _woken(db, jobs, experiment_id, chat_id=None):
    """A line in the steward's talk saying the server woke it, and its answer asked for."""
    agent = worker_at(experiment_id)
    event_id = agent_chat.add(
        db, experiment_id, agent, "note", TURN, chat_id=chat_id, data={"note": TURN}
    )
    return jobs.enqueue(experiment_id, agent, "answer_heavy", TURN, event_id)["id"]


def begin_plan(db, var, jobs, experiment_id, chat_id=None):
    """The plan stage begins when the person opens an experiment that has not started: the
    steward woken once to write and ask its plan, unless it started, something runs, answers or
    waits for the person, or the steward was woken since the last decision. The job id, or None."""
    if jobs.closing or not system.MODEL_EXECUTION:
        return None
    found = now(db, var, experiment_id)
    codes = [r["code"] for r in found["status"]["reasons"]]
    waits = found["person"]["boxes"] or found["person"]["questions"]
    if codes != ["not_started"] or found["runs"] or found["answers"] or waits:
        return None
    if found["woken"] or found["steward_failures"]["gave_up"]:
        return None
    return _woken(db, jobs, experiment_id, chat_id)


def run_ended(db, var, jobs, run):
    """A run ended, however it ended (scored, failed, stopped by a person, cut off by the
    server's stop): the steward woken when that makes it its turn, as annotation's note_run_end
    wakes the worker at a trial's end however it ended. Its job, still going while the run's end
    is written, is not counted. The job id, or None."""
    job = run_job(db, run["id"])
    return wake(db, var, jobs, run["experiment_id"], ending=job["id"] if job else None)


def job_ended(db, var, jobs, row, state):
    """An answer of the line ended, however it ended: woken only for a decision or a run end
    that came while it answered. A run's end wakes at the run's end (run_ended), not its job's:
    a run stopped while it waits ends with no job going."""
    if row["kind"] == "run" or not row["experiment_id"]:
        return None
    steward = worker_at(row["experiment_id"])
    _, last_failed = agent_chat.answer_failures(
        db, row["experiment_id"], steward, row["started_at"]
    )
    if row["agent"] == steward and last_failed:
        # This answer of the steward failed: woken again after the app's wait (settings
        # retry_wait_seconds; wake says whether it still is its turn, and gives up after
        # retry_count failures in a row).
        delay = read_settings(db)["retry_wait_seconds"]
        chat_id = agent_chat.event_chat(db, row["request_event_id"])
        if now(db, var, row["experiment_id"])["steward_failures"]["gave_up"]:
            return None
        agent_chat.retry_notice(db, row["id"], delay)
        jobs.loop.call_later(
            delay,
            lambda: wake_on_turn(db, var, jobs, row["experiment_id"], chat_id),
        )
        return None
    return wake(
        db, var, jobs, row["experiment_id"], ending=row["id"], since=row["started_at"]
    )


def wake_on_turn(db, var, jobs, experiment_id, chat_id=None):
    found = now(db, var, experiment_id)
    codes = [r["code"] for r in found["status"]["reasons"]]
    if codes == ["not_started"]:
        return begin_plan(db, var, jobs, experiment_id, chat_id)
    return wake(db, var, jobs, experiment_id, chat_id)


def wake_all(db, var, jobs):
    """When the server starts: each experiment whose turn is the steward's with the steward not
    woken is woken (the server stopped as a run ended, or as the steward answered its turn).
    The jobs asked for."""
    found = (wake(db, var, jobs, row["id"]) for row in experiments.experiment_rows(db))
    return [job_id for job_id in found if job_id]
