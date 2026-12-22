"""How a trial came about and where its findings went (definition 21).

Only explicit links within this experiment count. In particular an earlier trial can be
evidence against a change, while a different trial is the base of the next one. Neither
a trial number in prose nor the ordering of two events is evidence of that relationship.
"""

from collections import defaultdict

from . import criteria, decisions, facts, plans, program_view, thoughts


def _named(ground, run_trials):
    """Trial numbers named by a checked ground. An unfiltered set or a figure that
    defaults to today's best cannot tell us which trial the worker saw at the time."""
    kind, where, key = ground["type"], ground["where"], ground["id"]
    if not ground["count"]:
        return ()
    if kind in ("trial_changes", "gallery"):
        return (where.get("trial"), where.get("against"))
    if kind == "trial_compare":
        return (where["a"], where["b"])
    if kind == "trial":
        return (where.get("number") or (int(key) if key else None),)
    if kind in ("trial_card", "trial_path", "trial_facts", "experiment_adoption"):
        return (where.get("trial") or (int(key) if key else None),)
    if kind == "run":
        return (where.get("trial") or run_trials.get(key),)
    if kind == "run_evaluation":
        return (where.get("trial") or (int(key.split("-")[0]) if key else None),)
    if kind == "figure" and where["name"] == "trials_curve":
        return (where.get("trial"), where.get("against"))
    if kind == "figure" and where["name"].startswith("trial_"):
        return (where.get("trial"),)
    return ()


def _sources(box, before, run_trials):
    """One entry per trial, preserving both kinds of citation and their provenance."""
    named = defaultdict(list)
    for index, ground in enumerate(box["grounds"] if box else []):
        for n in set(_named(ground, run_trials)):
            if n is not None:
                named[n].append(index)
    read = set(before["trials"]) if before else set()
    return [
        {"trial": n, "grounds": named[n], "read_by_thought": n in read}
        for n in sorted(named.keys() | read)
    ]


def _proposal(box):
    # In particular do not copy programs, previews, the test result or arbitrary args.
    return {
        key: box[key]
        for key in (
            "id",
            "experiment_id",
            "agent",
            "chat_id",
            "tool",
            "state",
            "waiting",
            "title",
            "reason",
            "kind",
            "grounds",
            "expectation",
            "expected",
            "created_at",
            "decided_at",
            "decided_by",
        )
    } | {
        "base": box["args"].get("base"),
        "thought": box["args"].get("thought"),
        "candidate": (box.get("preview") or {}).get("candidate"),
        "target": box["args"].get("trial"),
        "changed_fields": sorted(box["changed"] or {}),
        "decline_reason": (box["outcome"] or {}).get("text")
        if box["state"] == "declined"
        else None,
    }


def _decision(d):
    return {k: d[k] for k in ("id", "kind", "decided_by", "requested_by", "decided_at")}


def _initial_groups(start):
    """The optimizer groups at the start, not a count of weights actually updated."""
    optimizers = (start or {}).get("optimizers")
    if optimizers is None:
        return None
    groups = []
    for optimizer in optimizers:
        if "groups" not in optimizer:
            return None
        for group in optimizer["groups"]:
            if "name" not in group or "params" not in group:
                return None
            groups.append({"name": group["name"], "params": group["params"]})
    return groups


def _predictions(r, matrix):
    if (
        not matrix
        or len(matrix) != len(r.classes)
        or any(len(row) != len(r.classes) for row in matrix)
    ):
        return None
    # Columns are predictions. A zero on the diagonal alone says
    # nothing about whether the model ever picked that class.
    counts = [sum(col) for col in zip(*matrix, strict=True)]
    used = [i for i, count in enumerate(counts) if count]
    summary = {"classes": len(used), "total": sum(counts)}
    if len(used) == 1:
        summary.update(only=r.names[used[0]], class_id=r.classes[used[0]])
    return summary


def _output_summary(r, run):
    if r.task.KIND == "classification":
        return _predictions(
            r, run["evaluations"]["val_select"]["form"].get("confusion")
        )
    return facts.counts_at_score(run)


def _measured(r, trial):
    """The same representative run and val_select score threshold as the figures."""
    run = facts.chosen_run(r, trial)
    if not run:
        return None
    usage = run["usage"] or {}
    output = _output_summary(r, run)
    scored = facts.scored_runs(trial, r.basis)
    return {
        "run": run["number"],
        "seed": run["seed"],
        "steps": usage.get("steps"),
        "initial_groups": _initial_groups(facts.start_of(r, trial, run)),
        "untrained": usage.get("untrained", False) if "steps" in usage else None,
        "counts": None if r.task.KIND == "classification" else output,
        "predictions": output if r.task.KIND == "classification" else None,
        # A statement about one trial is independent of which other
        # trial (if any) was selected. Include unpaired scored seeds.
        "same_output_summary": output is not None
        and all(_output_summary(r, other) == output for other in scored),
        "count_score": r.scoring["values"].get("count_score"),
    }


def paired_effects(r, trial, base):
    """Selection counts from saved evaluations, with the same control for both
    the learning preview and its example. Keep missing pairs visible.
    """
    if not base or not (chosen := facts.chosen_run(r, trial)):
        return None
    old = {run["seed"]: run for run in facts.scored_runs(base, r.basis)}
    new = {run["seed"]: run for run in facts.scored_runs(trial, r.basis)}
    shared = old.keys() & new.keys()
    if not shared:
        return None
    seeds = sorted({run["seed"] for t in (base, trial) for run in t["runs"]})
    focus = chosen["seed"] if chosen["seed"] in shared else None
    prior = (old[focus].get("usage") or {}) if focus is not None else {}
    out = {
        "seeds": seeds,
        "seed": focus,
        "trial": trial["number"],
        "base": base["number"],
        "with_curve": bool(prior.get("steps") and not prior.get("untrained")),
        "rows": [],
    }
    # Only corresponding runs. Never use the best run in place of an absent seed.
    pairs = [(old[s], new[s]) if s in shared else None for s in seeds]
    if r.task.KIND == "classification":

        def matrix(run):
            return run["evaluations"]["val_select"]["form"].get("confusion")

        matrices = [tuple(map(matrix, pair)) if pair else None for pair in pairs]
        n = len(r.classes)
        if not n or any(
            not m or len(m) != n or any(len(row) != n for row in m)
            for p in matrices
            if p
            for m in p
        ):
            return out
        rows = []
        for i, (key, name) in enumerate(zip(r.classes, r.names, strict=True)):
            values = [[m[i][i] for m in p] if p else None for p in matrices]
            rows.append({"class_id": key, "name": name, "values": values})
        if len(rows) > 4:
            rows.sort(
                key=lambda row: -max(abs(v[1] - v[0]) for v in row["values"] if v)
            )

        out.update(
            kind="correct",
            classes=n,
            rows=rows[:4],
            predictions=[
                [_predictions(r, m) for m in p] if p else None for p in matrices
            ],
        )
    elif r.task.KIND in ("detection", "segmentation"):
        counts = [
            tuple(map(facts.counts_at_score, pair)) if pair else None for pair in pairs
        ]
        if any(not a or not b for a, b in (p for p in counts if p)):
            return out
        out.update(
            kind="errors",
            count_score=r.scoring["values"].get("count_score"),
            rows=[
                {
                    "measure": k,
                    "values": [[a[k] for a in p] if p else None for p in counts],
                }
                for k in ("missed", "extra")
            ],
        )
    return out


def _attempts(trials, history, decided, at_proposal):
    """Bound each verdict to the version tested by the trial (F116).

    A later trial testing a fresh version of the same hypothesis starts another
    check. Its conclusion does not replace an earlier hold or failed check.
    """
    by_thought = defaultdict(list)
    for n, trial in trials.items():
        number = trial["thought"]
        if number is None:
            continue
        d = decided.get(trial["decision_id"]) or {}
        proposal = d.get("proposal_id")
        before = (
            at_proposal[proposal]
            if proposal in at_proposal
            else thoughts.as_of(history.get(number, []), trial["created_at"])
        )
        if before:
            by_thought[number].append((n, before))
    result = {}
    for number, attempts in by_thought.items():
        writes = history[number]  # newest first
        for n, before in attempts:
            later = sorted((w["id"], i) for i, w in attempts if w["id"] > before["id"])
            cutoff, again = later[0] if later else (None, None)
            latest = next(
                (
                    w
                    for w in writes
                    if w["id"] >= before["id"]
                    and (cutoff is None or w["id"] < cutoff)
                    and w["written_at"] >= trials[n]["created_at"]
                    and w["state"] in thoughts.JUDGED
                ),
                before,
            )
            result[n] = (before, latest, again)
    return result


def paths(r, number=None):
    from . import proposals  # its tools use the registry of types

    trials = {t["number"]: t for t in r.trials()}
    if not trials or (number is not None and number not in trials):
        return []
    run_trials = {run["id"]: n for n, t in trials.items() for run in t["runs"]}
    history = thoughts.by_number(r.db, r.experiment_id)
    readers = defaultdict(dict)
    for versions in history.values():
        for write in versions:
            for n in write["trials"]:
                # Last version that actually cites n, even if a later one dropped it.
                readers[n].setdefault(write["number"], write)

    decided = {
        d["id"]: d for d in decisions.experiment_decisions(r.db, r.experiment_id)
    }
    boxes = {}
    programs = {}
    at_proposal = {}
    for p in proposals.history(r.db, r.experiment_id):
        boxes[p["id"]] = _proposal(p)
        if p["tool"] == "trial_run":
            writing = thoughts.as_of(
                history.get(boxes[p["id"]]["thought"], []),
                p["created_at"],
                boxes[p["id"]]["candidate"],
            )
            boxes[p["id"]]["write"] = writing["id"] if writing else None
            at_proposal[p["id"]] = writing
            programs[p["id"]] = p["args"]["program"]
    uses = defaultdict(list)

    def link(sources, base, target, box, trial=None, decision=None, card=None):
        # A single proposal can cite the same trial in several places.
        read = [s["trial"] for s in sources]
        highlights = None
        effect = None
        for n in set(read) | {base, target}:
            if n not in trials or n == trial or (number is not None and n != number):
                continue
            if highlights is None and box and box["id"] in programs and base in trials:
                highlights = program_view.highlights(
                    trials[base]["program"], programs[box["id"]]
                )
            if card and effect is None:
                effect = facts.measured_change(r, trials[trial], trials, card)
            uses[n].append(
                {
                    "trial": trial,
                    "base": base,
                    "target": target,
                    "sources": read,
                    "highlights": highlights or [],
                    "effect": effect,
                    "proposal": box,
                    "decision": _decision(decision) if decision else None,
                }
            )

    attempts = _attempts(trials, history, decided, at_proposal)
    made = set()
    written = {
        item["id"]: item["content"] for item in plans.history(r.db, r.experiment_id)
    }
    out = []
    for card in facts.cards_of(r)["cards"]:
        n = card["trial"]
        trial = trials[n]
        d = decided.get(trial["decision_id"])
        box = boxes.get(d["proposal_id"]) if d else None
        if box:
            made.add(box["id"])
        thought = trial["thought"]
        before, latest, again = attempts.get(n, (None, None, None))
        sources = _sources(box, before, run_trials)
        link(sources, trial["base"], None, box, n, d, card)
        if number is not None and n != number:
            continue
        model = facts.model_of(r, trial)
        out.append(
            {
                "trial": n,
                "metric": r.metric,
                "task": r.task.KIND,
                "figures": list(r.task.FIGURES["results"]),
                "card": card,
                "model": model["backbone"] if model else None,
                "measured": _measured(r, trial),
                "paired_effects": paired_effects(r, trial, trials.get(trial["base"])),
                "plan_id": trial["plan_id"],
                "checks": criteria.assess(
                    r,
                    written[trial["plan_id"]],
                    before,
                    trials.get(trial["base"]),
                    trial,
                ),
                "decision": _decision(d) if d else None,
                "proposal": box,
                "before": before,
                "latest": latest,
                "next_check": again,
                "sources": sources,
                "read_by": sorted(
                    (
                        w
                        for k, w in readers[n].items()
                        if k != thought
                        or (w.get("candidate") and before and w["id"] != before["id"])
                    ),
                    key=lambda w: -w["id"],
                ),
                "uses": uses[n],
            }
        )

    for d in decided.values():
        if d["kind"] in ("adopt", "trial_stop"):
            box = boxes.get(d["proposal_id"])
            if box:
                made.add(box["id"])
            link(
                _sources(box, None, run_trials),
                None,
                d["content"]["trial"],
                box,
                decision=d,
            )
    # Pending and discarded proposals have no trial. Keep their real state.
    for key, box in boxes.items():
        if key not in made:
            before = at_proposal.get(key)
            link(_sources(box, before, run_trials), box["base"], box["target"], box)
    for row in out:
        row["options"] = options(row["uses"], row["read_by"])
    return out


def options(uses, read_by):
    """Ordered references into the trial's links. Don't duplicate a proposal's own write."""
    boxes = sorted(
        (
            use["proposal"]
            for use in uses
            if use["proposal"] and use["proposal"]["tool"] == "trial_run"
        ),
        key=lambda box: (box["waiting"], box["created_at"]),
        reverse=True,
    )
    linked = {box["write"] for box in boxes}
    tested = {box["thought"] for box in boxes}
    return {
        "proposals": [box["id"] for box in boxes],
        "ideas": [
            w["id"]
            for w in read_by
            if w["id"] not in linked
            and (
                w.get("candidate")
                or (
                    w["number"] not in tested
                    and w["state"] in ("open", "held", "testing")
                )
            )
        ],
    }
