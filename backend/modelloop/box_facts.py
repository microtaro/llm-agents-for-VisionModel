"""What a proposal shows and stands on, per decision (annotation's agent_app/box_facts.py, its step
24 design 3.6). preview: what applying does, by name, with the state now, for the person and the
judging worker alike. premise: a fingerprint of what the decision stood on, compared when it is
applied, so a decision made before the records changed is withdrawn saying what changed.
"""

from . import plans, program_view, runner, scorings, thoughts, trials
from .actions import DECISIONS
from .config import VAR
from .experiments import experiment_row, snapshot_of
from .facts import remarked_by


def _create_facts(db, _experiment_id, args):
    """An experiment made: its name and snapshot, and how its runs will be scored (the values as
    checked, their id and the scoring classes' names: the person decides seeing the values,
    definition 16); a variation also the one it comes from and the plan it starts with, which it
    stands on (that plan written again is another start), and keeps that one's scoring."""
    origin = args.get("from_experiment_id")
    if origin is None:
        snap = snapshot_of(args.get("snapshot_id"))
        body = args.get("scoring")
        values, names = scorings.values_of(
            snap, scorings.ScoringInput.model_validate(body) if body else None
        )
        preview = {
            "name": args.get("name"),
            "snapshot": {
                "id": snap.id,
                "form": snap.form,
                "counts": snap.meta["counts"],
                "classes": [c["name"] for c in snap.classes],
                "class_ids": snap.class_ids,
            },
            "scoring": {
                "key": scorings.key_of(values),
                "values": values,
                "names": names,
                "axes": scorings.axes_of(values),
            },
        }
        # The models already on this snapshot re-marked by this scoring: whether training again
        # is worth it is decided here (definition 16).
        preview["remarked"] = remarked_by(db, VAR, snap.id, preview["scoring"])
        return preview, {}
    row = experiment_row(db, origin)
    plan = plans.latest(db, origin)
    snap = snapshot_of(row["snapshot_id"])
    preview = {
        "name": args.get("name"),
        "from": {"id": row["id"], "number": row["number"], "name": row["name"]},
        "snapshot": {
            "id": row["snapshot_id"],
            "classes": [c["name"] for c in snap.classes],
            "class_ids": snap.class_ids,
        },
        "plan": plan["content"],
        "scoring": scorings.scoring_out(scorings.scoring_row(db, row["scoring_key"])),
    }
    return preview, {"from_plan": plan["id"]}


def _plan_facts(db, experiment_id, args):
    """The plan's items changed: each item given, as it is now and as it will be. It stands on
    the plan as written now."""
    plan = plans.latest(db, experiment_id)
    now = plan["content"]
    given = {k: v for k, v in args.items() if k != "experiment_id" and v is not None}
    preview = {
        "plan_id": plan["id"],
        "changes": {k: [now.get(k), v] for k, v in given.items() if now.get(k) != v},
    }
    return preview, {"plan": plan["id"]}


# A preview keeps the head of a program's diff (the program figure shows all of it).
PREVIEW_DIFF_LINES = 120


def _head(changes):
    return {**changes, "lines": changes["lines"][:PREVIEW_DIFF_LINES]}


def trial_scope(plan, candidate, before, after):
    """Who should decide this one proposal, independent of the budget and stop rules."""
    declared = candidate.get("changes") or []
    changed = before is not None and before != after
    detected = program_view.change_kinds(before, after) if changed else {}
    kinds = list(dict.fromkeys([*declared, *(detected or {})]))
    delegated = (plan.get("scope") or {}).get("way") == "delegated"
    outside = (
        plans.outside(plan, kinds, (detected or {}).get("backbone"))
        if delegated
        else []
    )
    consult = candidate.get("consult")
    if before is None:
        reason = "first"
    elif not delegated:
        reason = "consult"
    elif outside:
        reason = "outside"
    elif consult:
        reason = "requested"
    elif changed and (not declared or detected is None):
        reason = "unspecified"
    else:
        reason = "delegated"
    return {
        "reason": reason,
        "changes": kinds,
        "outside": outside,
        "consult": consult,
    }


def _trial_facts(db, experiment_id, args):
    """A trial run: the trial it is compared with and how its program differs from that one's,
    the aim, the seeds. The first trial starts the experiment and fixes its plan: the plan it
    fixes is shown (the items no one decided with their defaults) and it stands on that plan
    (definition 4, 計画書の段). A new proposal also stands on the current plan and the
    exact write when a thought specifies a candidate change."""
    base = args.get("base")
    original = trials.trial_row(db, experiment_id, base) if base else None
    against = original["program"] if original else None
    program = args.get("program") or ""
    preview = {
        "base": base,
        "aim": args.get("aim"),
        "seeds": args.get("seeds"),
        "program_lines": len(program.splitlines()),
        "changes": _head(runner.changes(against, program))
        if against is not None
        else None,
    }
    plan = plans.latest(db, experiment_id)
    premise = {"plan": plan["id"]}
    if (names := args.get("prepare_models")) is not None:
        trials.check_preparation(db, experiment_id, plan["content"], names)
        preview["prepare_models"] = names
    if not plans.started(db, experiment_id):
        preview["starts"] = {"plan": {**plans.DEFAULTS, **plan["content"]}}
    candidate = {}
    if number := args.get("thought"):
        writing = next(iter(thoughts.history(db, experiment_id, number)), None)
        if not writing:
            from .errors import invalid

            raise invalid("Name a thought of this experiment.", thought=number)
        if writing.get("candidate"):
            candidate = writing["candidate"]
            if trials.check_pairing(db, original, candidate, args["seeds"]):
                preview["paired_seeds"] = True
            premise["write"] = writing["id"]
            preview["candidate"] = {
                "write": writing["id"],
                "plan": writing["candidate_plan"],
                "state": writing["state"],
            }
    scope = trial_scope(plan["content"], candidate, against, program)
    if scope["reason"] == "delegated":
        from .proposals import prior_decline

        if declined := prior_decline(db, experiment_id, plan["id"], base, program):
            scope.update(reason="revisit", declined=declined)
    preview["scope"] = scope
    if candidate.get("changes") or candidate.get("consult"):
        source = candidate.get("curve") or candidate.get("basis")
        preview["candidate"]["source"] = (
            {"trial": source["trial"], "call": source["call"]} if source else None
        )
    return preview, premise


def _status_facts(db, experiment_id, _args):
    """Starting or stopping: why the experiment does not go now, and its runs not ended. It
    stands on nothing that changes."""
    from . import stops
    from .config import VAR

    now = stops.status(db, VAR, experiment_id)
    return {
        "reasons": [r["code"] for r in now["reasons"]],
        "budget": now["budget"],
        "active_runs": len(stops.active_runs(db, experiment_id)),
    }, {}


def _adopt_facts(db, experiment_id, args):
    """Adopting: the trial, the run whose test would be scored and its val_select value. It
    stands on nothing that changes (runs end once, and a later run of the trial is its own)."""
    from . import adoption
    from .config import VAR

    trial, run, metric = adoption.chosen_run(db, VAR, experiment_id, args["trial"])
    return {
        "trial": trial["number"],
        "run": run["number"],
        "seed": run["seed"],
        "metric": metric,
        "val_select": run["evaluations"]["val_select"]["task"][metric],
    }, {}


def _trial_stop_facts(db, experiment_id, args):
    """Stopping a trial: which, what it aims at, and its runs waiting or going now. It stands
    on the trial going (a run of it waiting or going): once it ended there is nothing to stop."""
    from . import stops, trials

    trial = trials.trial_row(db, experiment_id, args["trial"])
    active = stops.active_runs(db, experiment_id, trial["id"])
    return {
        "trial": trial["number"],
        "aim": trial["aim"],
        "active_runs": len(active),
    }, {"going": bool(active)}


def _shelf_add_facts(db, _experiment_id, args):
    """A model to add: what the shelf says of it now (none when it is not on it) beside the entry
    proposed, its licence and how each task would use it."""
    from . import shelf  # the shelf reads the decisions

    on = next((m for m in shelf.entries(db) if m["name"] == args.get("name")), None)
    return {
        "name": args.get("name"),
        "library": args.get("library"),
        "uses": args.get("uses"),
        "license": args.get("license"),
        "source": args.get("source"),
        "on_shelf": on and on["state"],
    }, {"on_shelf": bool(on)}


def _shelf_retire_facts(db, _experiment_id, args):
    """A model to take off: its state now and how the tasks use it."""
    from . import shelf

    on = shelf.entry(db, args.get("name"))
    return {"name": on["name"], "state": on["state"], "uses": on["uses"]}, {
        "state": on["state"]
    }


FACTS = {
    "experiment_create": _create_facts,
    "plan_set": _plan_facts,
    "trial_run": _trial_facts,
    "experiment_start": _status_facts,
    "experiment_stop": _status_facts,
    "trial_stop": _trial_stop_facts,
    "trial_adopt": _adopt_facts,
    "shelf_add": _shelf_add_facts,
    "shelf_retire": _shelf_retire_facts,
}


def _plan_changed(_db, _experiment_id, _args, _before, after):
    return {"kind": "plan", "plan_id": after.get("plan") or after.get("from_plan")}


def _trial_changed(db, experiment_id, args, before, after):
    if before.get("plan") != after.get("plan"):
        return _plan_changed(db, experiment_id, args, before, after)
    return {"kind": "thought", "number": args["thought"], "write": after.get("write")}


def _trial_ended(_db, _experiment_id, args, _before, _after):
    return {"kind": "trial_ended", "trial": args["trial"]}


# What changed between a decision's premise and now, next to the premise each type stands on.
CHANGED = {
    "experiment_create": _plan_changed,
    "plan_set": _plan_changed,
    "trial_run": _trial_changed,
    "experiment_start": None,
    "experiment_stop": None,
    "trial_stop": _trial_ended,
    "trial_adopt": None,
    "shelf_add": None,
    "shelf_retire": None,
}
assert set(FACTS) == set(CHANGED) == set(DECISIONS), "Every decision has its facts"


def what_changed(db, experiment_id, tool, args, before, after):
    """What changed under a waiting decision, by name."""
    return CHANGED[tool](db, experiment_id, args, before, after)


def facts(db, experiment_id, tool, args):
    """(preview, premise) of a decision."""
    return FACTS[tool](db, experiment_id, args)
