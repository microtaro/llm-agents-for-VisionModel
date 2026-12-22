"""The evaluation images every task gives the box the same way (definition 20): the images of every
split mixed in one order, without labels. The order is kept outside the box; the scores are made
from it."""

import json
import random
from pathlib import Path

SPLITS = ("val_select", "val_watch", "test")
INDEX = "eval_index.json"


def written(root):
    return (Path(root) / INDEX).exists()


def order(snap, seed):
    """[(split, sha256)] of every split, mixed by the seed."""
    items = [(s, r["sha256"]) for s in SPLITS for r in snap.rows(s)]
    random.Random(seed).shuffle(items)
    return items


def keep(root, items):
    (Path(root) / INDEX).write_text(json.dumps(items))


def items(root):
    return json.loads((Path(root) / INDEX).read_text())
