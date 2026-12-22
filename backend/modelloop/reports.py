"""Reports are views of immutable steward answers and run / stop events.

A report cites trials. Its plan, time and visible results are bounded by the
event, never by the current best run or the latest write of the plan.
"""

from typing import Annotated, Literal

from pydantic import Field, StringConstraints, ValidationError

from . import decisions, facts, plans, trials
from .errors import Model

Sentence = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)
]


class Part(Model):
    area: Literal["input", "structure", "learning", "output"]
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=48)
    ]
    detail: Sentence


class Example(Model):
    image: str
    finding: Sentence


class Reading(Model):
    """The steward's interpretation at this point. All measurements, references
    to plans and links into the actual runs are resolved by the application."""

    question: Sentence
    method: list[Part] = Field(max_length=6)
    finding: Sentence
    limit: Sentence | None
    next: Sentence | None
    examples: list[Example] = Field(max_length=4)


def reading_schema():
    # Inline the two leaves so refs remain local when embedded in an answer.
    schema = Reading.model_json_schema()
    definitions = schema.pop("$defs")
    for field, name in (("method", "Part"), ("examples", "Example")):
        schema["properties"][field]["items"] = definitions[name]
    return schema


def checked_reading(db, var, experiment_id, subject, data):
    try:
        reading = Reading.model_validate(data)
    except ValidationError:
        return None
    if not subject and (reading.method or reading.examples):
        return None
    if reading.examples:
        ids = {item.image for item in reading.examples}
        if len(ids) != len(reading.examples):
            return None
        reader = facts.Reader(db, var, experiment_id)
        if not ids.issubset(reader.labels) or not facts.chosen_run(reader, subject):
            return None
    return reading.model_dump()


def check(db, experiment_id, report, *, var=None):
    """A worker can choose its own milestones, including a report without predictions."""
    known = {t["number"]: t for t in trials.list_trials(db, experiment_id)["trials"]}
    subject, against = report.get("trial"), report.get("against")
    cited = report.get("trials") or []
    if (
        not (report.get("title") or "").strip()
        or len(report["title"]) > 120
        or (against is not None and (not subject or subject == against))
        or any(n not in known for n in [*cited, subject, against] if n is not None)
        or any(
            not r["ended_at"] for n in (subject, against) if n for r in known[n]["runs"]
        )
    ):
        return None
    reading = None
    if report.get("reading") is not None:
        reading = checked_reading(
            db, var, experiment_id, known.get(subject), report["reading"]
        )
        if not reading:
            return None
    return {
        **({"reading": reading} if reading else {}),
        "title": report["title"].strip(),
        "trial": subject,
        "against": against,
        "trials": list(dict.fromkeys(cited)),
    }


def timeline(db, var, experiment_id, number=None):
    from . import agent_chat

    history = plans.history(db, experiment_id)
    by_number = {
        t["number"]: t for t in trials.list_trials(db, experiment_id)["trials"]
    }
    lines = list(agent_chat.reporting_lines(db, experiment_id))
    milestones = [
        d
        for d in decisions.experiment_decisions(db, experiment_id)
        if d["kind"] in ("stop", "adopt")
    ]
    items = [
        item
        for item in derive(
            history, by_number, with_decisions(lines, milestones, by_number)
        )
        if number is None or item["number"] == number
    ]
    if items:
        # Reapply the very same eligibility test as the measure at the historical
        # cutoff. The report's subject may itself be an unsuccessful trial.
        reader = facts.Reader(db, var, experiment_id)
        written = {w["id"]: w["content"] for w in history}
        for item in items:
            candidates = [by_number[n] for n in item["available"]]
            best = facts.best_of(
                reader, among=candidates, plan=written[item["plan_id"]]
            )
            item["best"] = best["number"] if best else None
    return items


def with_decisions(lines, milestones, trials):
    """Manual stops are decisions, not budget notes. Wait for already running
    seeds to settle. Adoption cites the chosen trial, never its test results."""
    for decision in milestones:
        at = decision["decided_at"]
        if decision["kind"] == "stop":
            runs = [
                r for t in trials.values() if t["created_at"] <= at for r in t["runs"]
            ]
            if any(not r["ended_at"] for r in runs):
                continue
            at = max([at, *(r["ended_at"] for r in runs)])
            numbers = {n for n, t in trials.items() if t["created_at"] <= at}
            # Run-end notes follow the run end itself within the transaction.
            at = max(
                [
                    at,
                    *(
                        time
                        for _, time, _, text, data in lines
                        if text == "run_ended" and data.get("trial") in numbers
                    ),
                ]
            )
        chosen = decision["content"].get("trial")
        lines.append(
            (
                None,
                at,
                "note",
                "experiment_stopped",
                {
                    "decision": decision["id"],
                    "chosen": chosen,
                    "reasons": ["adopted" if chosen else "stopped"],
                },
            )
        )
    return sorted(lines, key=lambda row: row[1])


def derive(history, by_number, lines):
    reports = []
    pending = []
    stopped = []
    finished = set()
    attach = False
    last = None
    for event, at, kind, text, data in lines:
        plan = next((w for w in history if w["written_at"] <= at), None)
        if not plan:
            continue
        mode = (plan["content"].get("scope") or {}).get("reporting", "auto")
        if kind == "human":
            attach = False
            continue
        note = kind == "note"
        declared = data.get("report")
        if note and text == "run_ended":
            attach = False
            trial = by_number.get(data.get("trial"))
            if not trial or not all(
                r["ended_at"] and r["ended_at"] <= at for r in trial["runs"]
            ):
                continue
            n = trial["number"]
            if n in finished:
                continue
            finished.add(n)
            pending.append(n)
            last = n
            # A stopped or failed trial may never get an answer. Keep it
            # visible even if the server was interrupted before the next turn.
            incomplete = any(run["status"] != "scored" for run in trial["runs"])
            if mode != "trial" and not (mode == "auto" and incomplete):
                continue
        elif note:
            # A stop applies to a settled batch, never to an individual seed.
            if any(
                t["created_at"] <= at
                and any(
                    not run["ended_at"] or run["ended_at"] > at for run in t["runs"]
                )
                for t in by_number.values()
            ):
                continue
            stopped = data.get("reasons") or []
            if attach and reports[-1]["trial"] == last and not data.get("chosen"):
                reports[-1]["reasons"] = list(
                    dict.fromkeys([*reports[-1]["reasons"], *stopped])
                )
                stopped = []
                continue
        elif attach and (not declared or declared["trial"] == last):
            item = reports[-1]
            item.update(message=text, shown=data.get("show"), answer=event)
            if declared:
                item.update(
                    title=declared["title"],
                    against=declared["against"],
                    reading=declared.get("reading"),
                )
                item["trials"] = list(
                    dict.fromkeys(
                        x
                        for x in [
                            *item["trials"],
                            *declared["trials"],
                            declared["against"],
                        ]
                        if x is not None
                    )
                )
            attach = False
            continue
        elif mode == "stop":
            continue
        elif not declared:
            # A saved answer explaining measured results is a natural boundary
            # even when the worker did not give the report a separate heading.
            if not pending or mode != "auto" or not data.get("show"):
                continue

        focus = declared["trial"] if declared else data.get("chosen") or last
        base = (
            declared["against"]
            if declared
            else (by_number[focus]["base"] if focus else None)
        )
        cited = list(
            dict.fromkeys(
                x
                for x in [
                    *pending,
                    *((declared or {}).get("trials") or []),
                    base,
                    focus,
                ]
                if x is not None
            )
        )
        reports.append(
            {
                "number": len(reports) + 1,
                "event": event,
                "decision": data.get("decision"),
                "answer": None if note else event,
                "at": at,
                "plan_id": plan["id"],
                "title": (declared or {}).get("title"),
                "reading": (declared or {}).get("reading"),
                "message": None if note else text,
                "trial": focus,
                "against": base,
                "trials": cited,
                "available": sorted(finished),
                "shown": data.get("show"),
                "reasons": stopped,
            }
        )
        stopped = []
        pending = []
        attach = note and not data.get("decision")
    return reports
