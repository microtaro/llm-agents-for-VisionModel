"""Browse val_select from one run or two. No evaluation jobs, no test examples."""

import json
from collections import Counter
from pathlib import Path
from typing import Literal

import torch
from pydantic import Field

from . import detection, evalset, facts, image_changes
from .errors import Model


class GalleryWhere(Model):
    trial: int = Field(ge=1)
    against: int | None = Field(None, ge=1)
    seed: int | None = None
    image: str | None = Field(None, pattern="^[a-f0-9]{64}$")
    points: str | None = Field(
        None,
        max_length=2048,
        pattern="^([0-9]+(,[0-9]+)*)?$",
        description="Selected zero-based frame indices in the complete recorded series.",
    )
    track: int | None = Field(
        None, ge=0, description="One-based candidate index, or 0 for error counts."
    )
    candidate: str | None = Field(
        None, pattern="^[a-f0-9]{20}$", description="A specific candidate in evidence."
    )
    bucket: int | None = Field(
        None, ge=0, le=4, description="Index of the selected 20% height bin."
    )
    group: Literal["added", "removed", "remain"] | None = None
    view: Literal["index", "grid", "evidence", "final"] = "index"
    category: Literal[
        "all", "more", "fewer", "changed", "confidence", "same", "equal"
    ] = "all"
    order: Literal["name", "errors"] = "name"
    offset: int = Field(0, ge=0)


PAGE = 30


def _coverage(rows, expected):
    """Error totals inside and outside the predeclared images. Image identity
    alone cannot tell us whether the intended object changed."""
    if not expected or not set(expected).issubset(row["sha"] for row in rows):
        return None
    if any(row["before"] is None or row["after"] is None for row in rows):
        return None
    out = {}
    for key in ("expected", "other"):
        subset = [
            row for row in rows if (row["sha"] in expected) == (key == "expected")
        ]
        out[key] = {
            "images": len(subset),
            **{side: sum(row[side] for row in subset) for side in ("before", "after")},
        }
    return out


def _index(r, sides, w):
    rows = image_changes._rows(r, sides)
    if not rows:
        return {"missing": "incomplete_predictions"}
    names = image_changes.image_names(r)
    ordered = sorted(
        rows,
        key=lambda row: (
            -row["after"] if w.order == "errors" else 0,
            names[row["sha"]],
            row["sha"],
        ),
    )
    selected = [
        row
        for row in ordered
        if w.category in ("all", row["category"])
        or (
            w.category == "equal"
            and row["category"] in ("changed", "confidence", "same")
        )
    ]
    counts = Counter(row["category"] for row in rows if row["category"])
    result = {
        "total": len(rows),
        "count": len(selected),
        "counts": dict(counts),
        "page_size": PAGE,
        "expected": image_changes._expected(r, sides[-1][0], w.against)
        if w.against
        else {},
    }
    result["coverage"] = _coverage(rows, result["expected"])
    if w.view != "grid":
        return {
            **result,
            "images": [{**row, "name": names[row["sha"]]} for row in selected],
        }
    chosen = selected[w.offset : w.offset + PAGE]
    after = r.validation(*sides[-1])
    return {
        **result,
        "images": [
            {
                **row,
                "name": names[row["sha"]],
                "result": r.task.draw_result(
                    after[row["sha"]], r.labels[row["sha"]], r.snap
                ),
            }
            for row in chosen
        ],
    }


def _extras(p, given, snap):
    return {
        detection.candidate_key(p, row, i)
        for row, i, kind, _ in given
        if kind != "hit" and detection._visible(row, snap)
    }


def _evidence(r, sides):
    """Height of each prediction, relative to that image. No invented matches across models."""
    if r.task.KIND not in ("detection", "segmentation"):
        return {"missing": "unsupported"}
    shape = detection.MASK if r.task.KIND == "segmentation" else detection.BOX
    before = r.validation(*sides[0])
    if before.keys() != r.labels.keys():
        return {"missing": "incomplete_predictions"}
    after = r.validation(*sides[1]) if len(sides) == 2 else None
    if after is not None and after.keys() != r.labels.keys():
        return {"missing": "incomplete_predictions"}
    groups = {"removed": [], "remain": [], "added": []} if after else None
    bins = [{"hit": 0, "wrong": 0, "examples": []} for _ in range(5)]
    for sha, label in r.labels.items():
        p = before[sha]
        width, height = detection._size(r.snap, sha)
        _, given = detection.judged(p, label, r.classes, r.snap.scoring["iou"], shape)
        if groups is not None:
            other = after[sha]
            _, latest = detection.judged(
                other, label, r.classes, r.snap.scoring["iou"], shape
            )
            left, right = _extras(p, given, r.snap), _extras(other, latest, r.snap)
            # Changing a backbone can change every mask. Only describe transitions
            # between candidates which actually exist once on each side.
            matches = [
                Counter(
                    detection.candidate_key(side, row, k)
                    for k, row in enumerate(side["boxes"])
                )
                for side in (p, other)
            ]
            if any(m[key] != 1 for key in left | right for m in matches):
                groups = None
            else:
                scores = [
                    {
                        detection.candidate_key(side, row, k): row[4]
                        for k, row in enumerate(side["boxes"])
                    }
                    for side in (p, other)
                ]
                for name, keys in (
                    ("removed", left - right),
                    ("remain", left & right),
                    ("added", right - left),
                ):
                    groups[name].extend(
                        {
                            "sha": sha,
                            "candidate": detection.candidate_token(k),
                            "box": list(k[1:5]),
                            "size": [width, height],
                            "before": scores[0][k],
                            "score": scores[1][k],
                        }
                        for k in sorted(keys)
                    )
        seen = set()
        for row, i, kind, _ in given:
            if not detection._visible(row, r.snap):
                continue
            bucket = min(4, max(0, int((row[3] - row[1]) * 5 / height)))
            item = bins[bucket]
            mark = "hit" if kind == "hit" else "wrong"
            item[mark] += 1
            if (bucket, mark) not in seen and len(item["examples"]) < 60:
                item["examples"].append(
                    {
                        "sha": sha,
                        "mark": mark,
                        "box": row[:4],
                        "size": [width, height],
                        "score": row[4],
                        "candidate": detection.candidate_token(
                            detection.candidate_key(p, row, i)
                        ),
                    }
                )
                seen.add((bucket, mark))
    return {"bins": bins, "groups": groups}


def _checkpoints(r, trial, run, sha):
    """Use only this image's recorded checkpoint rows, with the recorded step number."""
    folder = Path(r.run_rows(trial["id"])[run["id"]]["out_dir"])
    classes = r.task.KIND == "classification"
    if not classes and r.task.KIND not in ("detection", "segmentation"):
        return []
    file = (
        folder / "checkpoints/out" / ("val_logits.pt" if classes else "ckpt_boxes.pt")
    )
    log = folder / "work/record/log.jsonl"
    if not file.exists() or not log.exists():
        return []
    position = evalset.items(r.root).index(["val_select", sha])
    saved = torch.load(file, map_location="cpu", weights_only=True)
    if position not in saved["rows"]:
        return []
    index = saved["rows"].index(position)
    records = [json.loads(line) for line in log.read_text().splitlines()]
    steps = {
        line["file"]: line["after_steps"]
        for line in records
        if line["type"] == "checkpoint"
    }
    points = []
    for row, key in enumerate(saved["files"]):
        if key not in steps:
            continue
        p = {"sha256": sha}
        if classes:
            p["probs"] = saved["logits"][row][index].softmax(dim=0).tolist()
        else:
            p["boxes"] = saved["val"][row][index].tolist()
            if saved.get("val_masks") is not None:
                p["masks"] = saved["val_masks"][row][index]
        points.append((steps[key], p))
    return sorted(points, key=lambda pair: pair[0])


def _scores(predictions, snap):
    """Track only unique identical candidates. Never equate boxes by detection rank."""
    visible = {}
    values = []
    duplicates = set()
    for p in predictions:
        scores = {}
        for i, b in enumerate(p.get("boxes", [])):
            key = detection.candidate_key(p, b, i)
            if key in scores:
                duplicates.add(key)
            scores[key] = b[4]
            if detection._visible(b, snap):
                visible.setdefault(key, b[:4])
        values.append(scores)
    tracks = []
    for key, box in visible.items():
        sequence = [scores.get(key) for scores in values]
        if key in duplicates or sum(v is not None for v in sequence) < 2:
            continue
        tracks.append(
            {
                "box": box,
                "scores": sequence,
                "label": key[0],
                "candidate": detection.candidate_token(key),
            }
        )
    return tracks


def _detail(r, sides, sha, *, final_only=False):
    if sha not in r.labels:
        return {"missing": "no_image"}
    predictions = [r.validation(*side).get(sha) for side in sides]
    if not all(predictions):
        return {"missing": "incomplete_predictions"}
    target = sides[-1]
    label = r.labels[sha]
    # A side-by-side comparison consists of the final predictions of each run.
    # Intermediate outputs are observations of the target run alone.
    points = [] if final_only else _checkpoints(r, *target, sha)
    frames = []
    if len(sides) == 2:
        # Only fold the reference into step zero if the actual parent is
        # selected and the recorded output for this image is identical.
        here = (
            points
            and points[0][0] == 0
            and target[0]["base"] == sides[0][0]["number"]
            and points[0][1] == predictions[0]
        )
        frames.append(("before", points[0][0] if here else None, predictions[0]))
        if here:
            points = points[1:]
    frames.extend(("step", step, p) for step, p in points)
    final_step = (target[1].get("usage") or {}).get("steps")
    if points and points[-1][0] == final_step and points[-1][1] == predictions[-1]:
        frames[-1] = ("after", points[-1][0], predictions[-1])
    else:
        frames.append(("after", None, predictions[-1]))
    boxes = r.task.KIND in ("segmentation", "detection")
    options = {"matched_scores": True} if boxes else {}
    drawn = []
    for kind, step, p in frames:
        result = r.task.draw_result(p, label, r.snap, **options)
        if "probs" in p:
            result["true_score"] = p["probs"][r.classes.index(label)]
        drawn.append({"kind": kind, "step": step, "result": result})
    tracks = _scores([p for _, _, p in frames], r.snap)
    if boxes:
        # When a model changes the boxes we can still compare detections of
        # one labelled object. They need not be the same predicted candidate.
        for i, obj in enumerate(label["objects"]):
            targets = [f["result"]["boxes"][i] for f in drawn]
            scores = [t["found_at"] for t in targets]
            if (
                not any(v is not None for v in scores)
                and targets[-1]["mark"] != "missed"
            ):
                continue
            tracks.append(
                {
                    "truth": i + 1,
                    "box": targets[0]["box"],
                    "scores": scores,
                    "label": r.classes.index(obj["label_id"]),
                    "candidate": "truth-" + str(i + 1),
                }
            )
    return {"frames": drawn, "tracks": tracks}


def read(r, w):
    out = {
        "trial": w.trial,
        "against": w.against,
        "task": r.task.KIND,
        "threshold": r.snap.scoring.get("count_score"),
    }
    by_number = {t["number"]: t for t in r.trials()}
    if w.trial == w.against:
        return {**out, "missing": "same_trial"}
    sides = []
    for n in [w.against, w.trial] if w.against else [w.trial]:
        if n not in by_number:
            return {**out, "missing": "no_trial"}
        t = by_number[n]
        run = facts.chosen_run(r, t, seed=w.seed)
        if not run:
            return {
                **out,
                "missing": "no_scored_run",
                "unavailable": n,
                "states": [row["status"] for row in t["runs"]],
            }
        sides.append((t, run))
    out["seeds"] = [run["seed"] for _, run in sides]
    out["choices"] = sorted(
        set.intersection(
            *[{run["seed"] for run in facts.scored_runs(t, r.basis)} for t, _ in sides]
        )
    )
    try:
        if w.image:
            result = _detail(r, sides, w.image, final_only=w.view == "final")
        elif w.view == "evidence":
            result = _evidence(r, sides)
        else:
            result = _index(r, sides, w)
    except FileNotFoundError:
        result = {"missing": "incomplete_predictions"}
    return {**out, **result}
