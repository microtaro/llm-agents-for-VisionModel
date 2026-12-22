"""An experiment's trial proposal and the measurements behind it (definition 36).

The source is the saved answer to read(trial_facts). No re-evaluation of today's
weights or replacement of a missing point with a neighbouring measurement.
"""

from . import agent_calls, criteria, decisions, facts, learning, plans, thoughts
from .errors import invalid


def _read(db, experiment_id, call, kind="trial_facts"):
    record = agent_calls.given(db, call, experiment_id)
    if (
        not record
        or not record["ok"]
        or record["tool"] != "read"
        or (
            record["arguments"].get("type") != kind
            and not (kind == "trial_facts" and _curve_where(record["arguments"]))
        )
    ):
        return None
    answer = record.get("given", {}).get("data") or {}
    items = answer.get("items", [answer])
    if len(items) != 1:
        return None
    data = items[0]
    if not data.get("metric") or (kind == "trial_facts" and not data.get("trial")):
        return None
    if _curve_where(record["arguments"]):
        obs = data.get("observation") or {}
        if data.get("name") != "trials_curve" or not obs.get("series"):
            return None
        trace = next((s for s in obs["sources"] if s["trial"] == data["trial"]), None)
        if trace is None:
            return None
        return {"trial": data["trial"], "observation": obs, "trace": trace}
    return data


def _curve_where(args):
    w = args.get("where") or {}
    return (
        args.get("type") == "figure"
        and w.get("name") == "trials_curve"
        and w.get("trial") is not None
    )


def _number(record):
    args = record["arguments"]
    if record["tool"] == "read" and (
        args.get("type") == "trial_facts" or _curve_where(args)
    ):
        value = (args.get("where") or {}).get("trial") or args.get("id")
        if str(value).isdecimal():
            return int(value)
    return None


def _for_trial(data, trial):
    """Address either trace by the trial it actually describes, never by its position."""
    if not data or data["trial"] == trial:
        return data
    for trace in (data.get("observation") or {}).get("sources", []):
        if trace["trial"] == trial:
            return {**data, "trial": trial, "trace": trace}
    return None


def _candidates(db, experiment_id, job, span):
    if span.call is not None:
        yield span.call
    elif job:
        for item in agent_calls.calls(db, experiment_id, job, "read"):
            if not item["ok"]:
                continue
            args = item["arguments"]
            if _number(item) == span.trial or (
                _curve_where(args)
                and str(args["where"].get("against")) == str(span.trial)
            ):
                yield item["id"]


def cited_call(db, experiment_id, job, span):
    """Use the named read, or this turn's most recent read containing both measurements."""
    for call in _candidates(db, experiment_id, job, span):
        source = _for_trial(_read(db, experiment_id, call), span.trial)
        if source and (
            span.seed is None or learning.measured_seed(source) == span.seed
        ):
            steps = {p[0] for p in learning.series_of(source).get(span.series, [])}
            if span.start_step in steps and span.end_step in steps:
                return call
    raise invalid(
        "Read trial_facts or figure trials_curve for this trial and cite two recorded steps of the same series and seed."
    )


def cited_facts(db, experiment_id, job, trials, basis):
    """Bind a hypothesis to an answer already returned before this write."""
    if basis:
        sources = [(basis.trial, basis.call)]
    elif job:
        sources = [
            (_number(c), c["id"])
            for c in agent_calls.calls(db, experiment_id, job, "read")
            if c["ok"]
            and c["arguments"].get("type") == "trial_facts"
            and _number(c) in trials
        ]
    else:
        sources = []
    for trial, call in sources:
        data = _read(db, experiment_id, call)
        if data and "trace" not in data and data["trial"] == trial:
            return {"trial": trial, "call": call}
    raise invalid(
        "Read trial_facts for a cited trial before writing the hypothesis, or cite an archived trial_facts read in candidate.basis."
    )


def _pair(where):
    values = (where.get("a"), where.get("b"))
    return tuple(map(int, values)) if all(str(v).isdecimal() for v in values) else None


def _saved_pairs(db, experiment_id, grounds, inputs):
    """Keep the order of a cited comparison, including archives before 'numbers' existed."""
    wanted = {
        _pair(g["where"])
        for g in grounds
        if g["count"] and g["type"] == "trial_compare"
    }
    wanted.discard(None)
    pairs = []
    for record in reversed(inputs):
        if not wanted:
            break
        args = record["arguments"]
        if record["tool"] != "read" or args.get("type") != "trial_compare":
            continue
        pair = _pair(args.get("where") or {})
        if pair not in wanted:
            continue
        wanted.remove(pair)
        data = _read(db, experiment_id, record["id"], "trial_compare")
        if not data or data.get("numbers", list(pair)) != list(pair):
            continue
        sides = [
            {"trial": trial, "mean": (data.get(key) or {}).get("mean")}
            for key, trial in zip(("a", "b"), pair, strict=True)
        ]
        if all(side["mean"] is not None for side in sides):
            pairs.append(
                {"call": record["id"], "metric": data["metric"], "sides": sides}
            )
    return pairs


def _sources(db, experiment_id, proposal, grounds, span):
    # Only the latest successful read per cited trial from this very answer.
    wanted = {
        int(g["where"].get("trial") or g["id"])
        for g in grounds
        if g["type"] == "trial_facts"
        and g["count"]
        and (g["where"].get("trial") or g["id"])
    }
    figure_grounds = [g["where"] for g in grounds if g["count"] and _curve_where(g)]
    selected = {}
    inputs = (
        agent_calls.inputs(db, experiment_id, proposal)
        if wanted
        or figure_grounds
        or any(g["type"] == "trial_compare" for g in grounds)
        else []
    )
    for call in inputs:
        args = call["arguments"]
        number = _number(call)
        if number in wanted and args.get("type") == "trial_facts":
            selected[number] = call["id"]
        if (
            number is not None
            and _curve_where(args)
            and any(
                all(
                    str(args["where"].get(key)) == str(value)
                    for key, value in w.items()
                )
                for w in figure_grounds
            )
        ):
            selected[number] = call["id"]
    wanted.update(int(w["trial"]) for w in figure_grounds)
    if span:
        selected[span["trial"]] = span["call"]
    result = []
    for trial, call in sorted(selected.items()):
        data = _for_trial(_read(db, experiment_id, call), trial)
        if not data:
            continue
        result.append((data, call))
        for trace in (data.get("observation") or {}).get("sources", []):
            if trace["trial"] not in selected and all(
                trace["trial"] != entry["trial"] for entry, _ in result
            ):
                result.append(({**data, "trial": trace["trial"], "trace": trace}, call))
    missing = (wanted | set(selected)) - {data["trial"] for data, _ in result}
    return result, sorted(missing), _saved_pairs(db, experiment_id, grounds, inputs)


def curves(db, experiment_id, span, where, proposal=None, grounds=(), basis=None):
    """The same measured points for a standalone idea and a trial proposal."""
    records, unavailable, comparisons = _sources(
        db, experiment_id, proposal, grounds, span or basis
    )
    return {
        **learning.observe(records, where, span),
        "comparisons": comparisons,
        "unavailable": unavailable,
    }


def reopen(db, experiment_id, observation):
    """Return canonical figure references, separately from the agent's explicit citations."""
    from . import proposals

    if not (point := observation["point"]):
        return {}
    trial = point["trial"]
    start = observation["from_point"]
    citations = {
        w["id"]: w.get("candidate") or {} for w in thoughts.history(db, experiment_id)
    }
    targets = {}
    for (proposal, writing), grounds in proposals.learning_grounds(
        db, experiment_id
    ).items():
        candidate = citations.get(writing, {})
        span = candidate.get("curve") or candidate.get("basis")
        if not (span and span["trial"] == trial) and not any(
            str(trial)
            in (str(g["where"].get("trial") or g["id"]), str(g["where"].get("against")))
            for g in grounds
        ):
            continue
        records, _, _ = _sources(db, experiment_id, proposal, grounds, span)
        for data, call in records:
            if learning.same_selection(data, observation):
                targets[proposal] = {
                    "name": "trial_program",
                    "proposal": proposal,
                    "curve_trial": trial,
                    "curve_call": call,
                    "series": observation["series"],
                    "step": point["step"],
                    **({"from_step": start["step"]} if start else {}),
                }
                break
    return targets


def cited_writes(db, experiment_id, observation):
    """Backlinks from a live interval to exact thought writes that used this measurement.
    A matching trial number, text or a pair of coincident scores is insufficient.
    """
    start, end = observation["from_point"], observation["point"]
    if start is None or end is None:
        return []
    trial = end["trial"]
    series = observation["series"]
    expected = {
        "trial": trial,
        "series": series,
        "start_step": start["step"],
        "end_step": end["step"],
    }
    verified = {}
    linked = []
    for w in thoughts.history(db, experiment_id):
        span = (w.get("candidate") or {}).get("curve")
        if not span or not all(span[k] == v for k, v in expected.items()):
            continue
        call = span["call"]
        if call not in verified:
            data = _for_trial(_read(db, experiment_id, call), trial)
            verified[call] = learning.same_selection(data, observation)
        if verified[call]:
            linked.append(
                {
                    "write": w["id"],
                    "thought": w["number"],
                    "call": call,
                    "plan": w["candidate_plan"],
                }
            )
    return linked


def same_interval(ideas, span):
    """Two observations must agree on archived read, trial, measurements and series."""
    return [
        v["id"]
        for v in ideas
        if span and (v.get("candidate") or {}).get("curve") == span
    ]


def review(r, box, trial, grounds, where):
    """Plan and thought versions in force before the proposal, plus a distinct later result."""
    from .proposals import candidate_of, scope_of

    at = box["created_at"]
    reference = candidate_of(box)
    plan = (
        plans.write_of(r.db, r.experiment_id, reference["plan"])
        if reference
        else next(
            (p for p in plans.history(r.db, r.experiment_id) if p["written_at"] <= at),
            None,
        )
    )
    versions = thoughts.by_number(r.db, r.experiment_id)
    number = trial.get("thought")
    chosen = thoughts.as_of(versions.get(number, []), at, reference)
    candidate = (chosen or {}).get("candidate") or {}
    span = candidate.get("curve")
    sources = set((chosen or {}).get("trials", [])) | {trial.get("base")}
    content = plan["content"] if plan else {}
    trials = {t["number"]: t for t in r.trials()}
    decision = decisions.of_box(r.db, box["id"])
    made = next(
        (t for t in trials.values() if decision and t["decision_id"] == decision["id"]),
        None,
    )
    related = [
        v
        for n, writes in versions.items()
        if n != number
        and (v := thoughts.as_of(writes, at))
        and sources.intersection(v["trials"])
        and (not plan or v["written_at"] >= plan["written_at"])
    ]
    return {
        "plan": plan["id"] if plan else None,
        "goal": content.get("goal"),
        "target": content.get("target"),
        "limits": content.get("limits"),
        "metric": r.metric,
        "thought": chosen,
        "scope": scope_of(box),
        "reason": box["reason"],
        "expectation": box["expectation"],
        "expected": box["expected"],
        "later": facts.measured_change(r, made, trials),
        "checks": criteria.assess(
            r, content, chosen, trials.get(trial.get("base")), made
        ),
        "related": sorted(related, key=lambda w: -w["id"]),
        "same_interval": same_interval(related, span),
        **curves(
            r.db,
            r.experiment_id,
            span,
            where,
            box["id"],
            grounds,
            candidate.get("basis"),
        ),
    }
