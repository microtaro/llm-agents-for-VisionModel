"""What changed on the same val_select images (definition 23). No test results.

A trial's headline metric can go up while more errors appear on some images.
Representative runs match the figures. A change of output alone has no verdict.
"""

from collections import Counter

from . import facts

ORDER = ("more", "fewer", "changed", "confidence", "same")
PAGE = 8

# Like facts._COMPARED, keyed by immutable scored runs and scoring basis. Keep
# counts and ids only. Never cache raw predictions or full-size masks across requests.
_COMPARED = {}


def _change(before, after):
    left, old = before
    right, new = after
    if left != right:
        return "more" if right > left else "fewer"
    if old == new:
        return "same"
    if [k for k, _ in old] != [k for k, _ in new]:
        return "changed"
    return "confidence"


def _rows(r, sides):
    key = (r.experiment_id, r.basis, *(run["id"] for _, run in sides))
    if key in _COMPARED:
        return _COMPARED[key]
    predictions = [r.validation(t, run) for t, run in sides]
    if any(p.keys() != r.labels.keys() for p in predictions):
        return None
    rows = []
    for sha, label in r.labels.items():
        summaries = [r.task.image_summary(p[sha], label, r.snap) for p in predictions]
        after = summaries[-1]
        before = summaries[0]
        rows.append(
            {
                "sha": sha,
                "before": before[0] if len(sides) > 1 else None,
                "after": after[0],
                "category": _change(before, after) if len(sides) > 1 else None,
            }
        )
    if len(sides) > 1:
        rows.sort(
            key=lambda row: (
                ORDER.index(row["category"]),
                -abs(row["after"] - row["before"]),
                -row["after"],
                row["sha"],
            )
        )
    if len(_COMPARED) >= 12:
        _COMPARED.pop(next(iter(_COMPARED)), None)
    _COMPARED[key] = rows
    return rows


def _expected(r, trial, against):
    from .proposals import box_of_decision, expected_images_of

    if trial["base"] != against or not trial["decision_id"]:
        return {}
    box = box_of_decision(r.db, trial["decision_id"])
    if not box:
        return {}
    images = expected_images_of(r.db, box["id"]) or []
    return {item["image"]: item["change"] for item in images}


def _detail(r, sides, sha, category):
    label = r.labels[sha]
    old, new = (r.validation(t, run)[sha] for t, run in sides)
    before, after = (r.task.draw_result(p, label, r.snap) for p in (old, new))
    detail = {"before": before, "after": after}
    if category == "confidence":
        # Only this category has identical keys on both sides. Pair duplicates by rank.
        left, right = (r.task.image_summary(p, label, r.snap)[1] for p in (old, new))
        detail["confidence"] = sorted(
            ([a, b] for (_, a), (_, b) in zip(left, right, strict=True) if a != b),
            key=lambda pair: -abs(pair[0] - pair[1]),
        )
    if hasattr(r.task, "region_changes"):
        detail["regions"] = r.task.region_changes(old, new, r.snap, after["size"])
    return detail


def compare(r, w):
    out = {"trial": w.trial, "against": w.against, "category": w.category}
    by_number = {t["number"]: t for t in r.trials()}
    if w.trial == w.against:
        return {**out, "missing": "same_trial"}
    if w.trial not in by_number or w.against not in by_number:
        return {**out, "missing": "no_trial"}
    if not hasattr(r.task, "image_summary"):
        return {**out, "missing": "unsupported"}
    pairs = facts.seed_scores(r, by_number[w.trial], base=by_number[w.against])
    out.update(
        seed=w.seed, choices=[p["seed"] for p in pairs if p["difference"] is not None]
    )
    sides = []
    for n in (w.against, w.trial):
        trial = by_number[n]
        run = facts.chosen_run(r, trial, seed=w.seed)
        if not run:
            return {**out, "missing": "no_scored_run"}
        sides.append((trial, run))
    rows = _rows(r, sides)
    if rows is None or not rows:
        return {**out, "missing": "incomplete_predictions"}
    expected = _expected(r, by_number[w.trial], w.against)
    counts = Counter(row["category"] for row in rows)
    selected = [
        row
        for row in rows
        if w.category in ("all", row["category"])
        or (w.category == "expected" and row["sha"] in expected)
    ]
    out.update(
        runs=[run["number"] for _, run in sides],
        seeds=[run["seed"] for _, run in sides],
        objects=[facts.counts_at_score(run) for _, run in sides],
        errors=[sum(row[k] for row in rows) for k in ("before", "after")],
        threshold=r.scoring["values"].get("count_score"),
        task=r.task.KIND,
        total=len(rows),
        count=len(selected),
        counts={**{k: counts[k] for k in ORDER}, "expected": len(expected)},
        outside_more=sum(
            row["category"] == "more" and row["sha"] not in expected for row in rows
        )
        if expected
        else None,
        examples=[],
    )
    at = 0
    if w.image:
        at = next((i for i, row in enumerate(selected) if row["sha"] == w.image), None)
        if at is None:
            return {**out, "missing": "no_image"}
        out["detail"] = _detail(r, sides, w.image, selected[at]["category"])
    if selected:
        names = image_names(r)
        start = at // PAGE * PAGE
        out.update(
            examples=[
                {**row, "name": names[row["sha"]], "expected": expected.get(row["sha"])}
                for row in selected[start : start + PAGE]
            ],
            at=at,
            previous=selected[at - 1]["sha"] if at else None,
            next=selected[at + 1]["sha"] if at + 1 < len(selected) else None,
        )
    return out


def image_names(r):
    return {
        row["sha256"]: (row.get("source") or {}).get("file_name") or f"#{i:04d}"
        for i, row in enumerate(r.raw.rows("val_select"), 1)
    }
