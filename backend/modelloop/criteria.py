"""Numeric conditions of a plan and a candidate (definition 37).

A descriptive comparison on the selection set. No inference from prose, no new
evaluation or decision. A trial's paired interval and the experiment's stopping
and adoption rules remain separate.
"""

import operator
from typing import Literal

from pydantic import Field, model_validator

from .errors import Model, invalid

OPS = {
    "gt": operator.gt,
    "ge": operator.ge,
    "le": operator.le,
    "lt": operator.lt,
    "eq": operator.eq,
}
COUNTS = ("missed", "extra")


class Check(Model):
    measure: Literal[
        "score", "paired_gain", "missed", "extra", "latency_ms", "memory_mb"
    ] = Field(
        description="score: mean of scored val_select runs. paired_gain: gain over the base for every matching seed, requiring all runs. missed and extra: counts at count_score for the representative run. Time and memory: maximum across scored runs."
    )
    op: Literal["gt", "ge", "lt", "le", "eq"] = Field(
        description="gt or ge for score and paired_gain, lt or le for counts or resource limits. Counts may also use eq."
    )
    value: float = Field(
        ge=0,
        strict=True,
        description="Explicit threshold in the measure's own unit, not an estimate.",
    )
    repeat_trial: int | None = Field(
        None,
        ge=1,
        strict=True,
        description="Only for paired_gain. A different trial repeating the base program "
        "with exactly the same seeds. For each seed, compare the gain to the larger of "
        "value and the absolute difference between these two baseline scores. "
        "This observed variation is not a confidence interval.",
    )

    @model_validator(mode="after")
    def meaningful(self):
        if self.repeat_trial is not None and self.measure != "paired_gain":
            raise ValueError("Only paired_gain can compare a repeated baseline.")
        if self.measure in ("score", "paired_gain"):
            if (
                self.op not in ("gt", "ge")
                or self.value > 1
                or (self.op == "gt" and self.value == 1)
            ):
                raise ValueError("Use gt or ge with a reachable score in [0,1].")
        elif self.measure in COUNTS:
            if (
                not self.value.is_integer()
                or self.op not in ("lt", "le", "eq")
                or (self.op == "lt" and self.value == 0)
            ):
                raise ValueError("Use lt, le or eq with a reachable whole count.")
        elif self.op not in ("lt", "le") or not self.value:
            raise ValueError("Use a positive upper limit with lt or le.")
        return self


def validate_scoring(checks, scoring):
    if any(c.measure in COUNTS for c in checks) and scoring.get("count_score") is None:
        raise invalid(
            "This scoring does not count misses or extra detections at a threshold."
        )


def _rules(plan, thought):
    if plan.get("target") is not None:
        yield {
            "source": "plan",
            "measure": "score",
            "op": "ge",
            "value": plan["target"],
        }
    for measure, value in (plan.get("limits") or {}).items():
        if value is not None:
            yield {"source": "plan", "measure": measure, "op": "le", "value": value}
    for check in ((thought or {}).get("candidate") or {}).get("checks", []):
        yield {"source": "candidate", **check}


def _measurements(r, trial):
    from . import facts

    if trial is None or any(run["status"] is None for run in trial["runs"]):
        return None
    runs = facts.scored_runs(trial, r.basis)
    if not runs:
        return {}
    chosen = facts.chosen_run(r, trial)
    data = {
        "score": facts._mean([facts._value(run, r.metric) for run in runs]),
        "run": chosen["number"],
        **(facts.counts_at_score(chosen) or {}),
    }
    for name in facts.MEASURED:
        values = [facts._usage(run)[name] for run in runs]
        if None not in values:
            data[name] = max(values)
    return data


def _complete(pairs):
    return bool(pairs) and all(
        p["difference"] is not None and p["status"] == p["base_status"] == "scored"
        for p in pairs
    )


def _variation(r, base, reference):
    """Compare the two controls by seed, using exactly the same scoring as the gain."""
    from . import facts

    if not base or reference == base["number"]:
        return {}
    repeat = next((t for t in r.trials() if t["number"] == reference), None)
    if not repeat or repeat["program"] != base["program"]:
        return {}
    rows = facts.seed_scores(r, base, base=repeat)
    return {p["seed"]: p for p in rows} if _complete(rows) else {}


def _gain(r, base, trial, rule):
    """Apply the lower bound to each seed. Never test a favourable subset."""
    from . import facts

    pairs = facts.seed_scores(r, trial, base=base)
    repeated = rule.get("repeat_trial")
    if repeated is not None:
        variation = _variation(r, base, repeated)
        for p in pairs:
            row = variation.get(p["seed"])
            if row is not None:
                drift = abs(row["difference"])
                p.update(
                    repeat_run=row["base_run"],
                    repeat_score=row["before"],
                    variation=drift,
                    threshold=max(rule["value"], drift),
                )
    actual = None
    if trial is None:
        state = "untried"
    elif any(run["status"] is None for t in (trial, base) if t for run in t["runs"]):
        state = "pending"
    elif not _complete(pairs) or (
        repeated is not None and any("variation" not in p for p in pairs)
    ):
        state = "unavailable"
    else:
        actual = min(p["difference"] for p in pairs)
        for p in pairs:
            p["met"] = OPS[rule["op"]](
                p["difference"], p.get("threshold", rule["value"])
            )
        met = [p["met"] for p in pairs]
        state = "met" if all(met) else "split" if any(met) else "outside"
    return {**rule, "before": None, "actual": actual, "state": state, "pairs": pairs}


def assess(r, plan, thought, base, trial):
    """Both the proposal and the resulting trial read this same set of conditions.
    Keep absent, unfinished and unscored separate. A mean never stands for an error count.
    """
    from . import facts

    rules = list(_rules(plan, thought))
    if not rules:
        return []
    absolute = any(rule["measure"] != "paired_gain" for rule in rules)
    before = (_measurements(r, base) or {}) if absolute else {}
    after = _measurements(r, trial) if absolute else None
    result = []
    for rule in rules:
        key = rule["measure"]
        if key == "paired_gain":
            result.append(_gain(r, base, trial, rule))
            continue
        actual = (after or {}).get(key)
        if trial is None:
            state = "untried"
        elif after is None:
            state = "pending"
        elif actual is None:
            state = "unavailable"
        else:
            if rule["source"] == "plan" and key in facts.MEASURED:
                met = facts._limits(plan, after)[key]["margin"] >= 0
            else:
                met = OPS[rule["op"]](actual, rule["value"])
            state = "met" if met else "outside"
        result.append(
            {
                **rule,
                "before": before.get(key),
                "actual": actual,
                "state": state,
                **(
                    {
                        "count_score": r.scoring["values"].get("count_score"),
                        "base_run": before.get("run"),
                        "run": (after or {}).get("run"),
                    }
                    if key in COUNTS
                    else {}
                ),
            }
        )
    return result
