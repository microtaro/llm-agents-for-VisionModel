"""How a run's checkpoints did (facts.trial_facts' fit): the server computes it from the run's
materials, where only it has val_select's labels, and returns aggregates only; val_watch and test
are never used."""

import json
from dataclasses import dataclass
from pathlib import Path

import torch


@dataclass(frozen=True)
class Context:
    root: Path  # the experiment's dir
    items: list  # [(split, sha256)] in the order of the evaluation images
    labels: dict  # val_select's {sha256: label_id}
    classes: list  # [label_id]
    names: list  # the classes' names, in the same order
    metric: str
    train_y: list  # the training labels as class indices, in /data/train.pt's order


def _select(ctx, positions):
    """Of the evaluation images at `positions`, which are val_select and their class indices."""
    index = {c: i for i, c in enumerate(ctx.classes)}
    keep = [k for k, p in enumerate(positions) if ctx.items[p][0] == "val_select"]
    y = torch.tensor([index[ctx.labels[ctx.items[positions[k]][1]]] for k in keep])
    return keep, y


def _score(logits, y, metric):
    guess = logits.argmax(1)
    if metric == "accuracy":
        return round((guess == y).double().mean().item(), 4)
    recalls = [(guess[y == c] == c).double().mean().item() for c in y.unique()]
    return round(sum(recalls) / len(recalls), 4)


def checkpoints(h, ctx):
    """For each checkpoint: the accuracy and loss on the used training images, the accuracy on
    the held-out ones and the metric on val_select, with how many images each is of (as
    detection.checkpoint_fit)."""
    if h.get("records"):
        raise LookupError(f"trial {h['number']} has no whole records")
    run = Path(h["out_dir"])
    train = torch.load(run / "checkpoints/out/train_logits.pt", weights_only=True)
    val = torch.load(run / "checkpoints/out/val_logits.pt", weights_only=True)
    log = [
        json.loads(line)
        for line in (run / "work/record/log.jsonl").read_text().splitlines()
    ]
    start = next(r for r in log if r["type"] == "start")
    after = {r["file"]: r["after_steps"] for r in log if r["type"] == "checkpoint"}
    y = torch.tensor(ctx.train_y)
    used = torch.tensor(start["used"], dtype=torch.long)
    held = torch.tensor(start["holdout"], dtype=torch.long)
    keep, vy = _select(ctx, val["rows"])
    rows = []
    for k, name in enumerate(train["files"]):
        t = train["logits"][k]
        rows.append(
            {
                "checkpoint": name,
                "after_steps": after.get(name),
                "train_used": _score(t[used], y[used], "accuracy"),
                "train_used_loss": round(
                    torch.nn.functional.cross_entropy(t[used], y[used]).item(), 4
                ),
                "train_holdout": (
                    _score(t[held], y[held], "accuracy") if len(held) else None
                ),
                "val_select": {
                    ctx.metric: _score(val["logits"][k][keep], vy, ctx.metric)
                },
            }
        )
    return {
        "images": {"used": len(used), "holdout": len(held), "val_select": len(vy)},
        "checkpoints": rows,
    }
