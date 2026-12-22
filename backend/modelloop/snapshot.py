"""Snapshots: images, labels and splits fixed by digest (design §4). Test labels go to their own
store (write_test_labels); the snapshot keeps only the test images and the labels' digest."""

import hashlib
import io
import json
import os
import random
import shutil
from dataclasses import dataclass
from pathlib import Path

import torch
from PIL import Image

from . import cifar, masks
from .sealed import write_test_labels

SPLITS = ("train", "val_select", "val_watch")
# The forms of a label (definition 3): one class per image, the boxes of the objects in it, their
# boxes and regions, or the values printed on them (definition 18).
IMAGE_CLASS = "image_class"
BOXES = "boxes"
MASKS = "masks"
VALUES = "values"


def _label(form, value):
    """A label of a form: a class's id, or the objects [{label_id, box: [x, y, w, h]}] (with
    masks, each also its region's RLE as `mask`: masks.py). Of values, each value read is one entry
    [{label_id: its field, text, object: which object of the image it is on}], so that a scoring's
    fields are put together as classes are (scorings.Scored)."""
    if form == IMAGE_CLASS:
        return {"form": form, "label_id": value}
    return {"form": form, "objects": value}


class DataError(ValueError):
    """A snapshot file is missing or does not match its digest."""


def _sha(data: bytes):
    return hashlib.sha256(data).hexdigest()


def _jsonl(rows):
    return "".join(
        json.dumps(r, sort_keys=True, ensure_ascii=False) + "\n" for r in rows
    ).encode()


def write(var: Path, source, classes, splits, test, form=IMAGE_CLASS):
    """Write a snapshot; splits = {split: [(png bytes, value, source?)]}, test = [(png bytes,
    value, source?)], a value being the label of the form (_label) and source where the image came
    from, for asking its source about it (a COCO image's id and file_name: definition 21). Fails if
    one image is in two splits. Returns the snapshot id (an existing equal snapshot is kept as it
    is)."""
    seen = {}
    for name, items in (*splits.items(), ("test", test)):
        for png, *_ in items:
            sha = _sha(png)
            if sha in seen:
                raise ValueError(
                    f"image {sha[:12]} is in more than one place ({seen[sha]}, {name})"
                )
            seen[sha] = name
    files, images = {}, {}
    for name, items in splits.items():
        rows = []
        for png, label, *origin in items:
            sha = _sha(png)
            images[sha] = png
            rows.append(
                {
                    "sha256": sha,
                    "group": sha,
                    "label": _label(form, label),
                    **({"source": origin[0]} if origin else {}),
                }
            )
        files[f"{name}.jsonl"] = _jsonl(sorted(rows, key=lambda r: r["sha256"]))
    test_rows = sorted(
        ({"sha256": _sha(p), "group": _sha(p)} for p, *_ in test),
        key=lambda r: r["sha256"],
    )
    files["test_images.jsonl"] = _jsonl(test_rows)
    for png, *_ in test:
        images[_sha(png)] = png
    labels = _jsonl(
        sorted(
            ({"sha256": _sha(p), "label": _label(form, lab)} for p, lab, *_ in test),
            key=lambda r: r["sha256"],
        )
    )
    files["classes.json"] = json.dumps(classes, ensure_ascii=False, indent=1).encode()
    digests = {name: _sha(data) for name, data in sorted(files.items())}
    digests["test_labels"] = _sha(labels)
    snapshot_id = _sha(
        "".join(f"{k}={v}\n" for k, v in sorted(digests.items())).encode()
    )[:12]
    meta = {
        "id": snapshot_id,
        "source": source,
        "form": form,
        "digests": digests,
        "counts": {**{n: len(i) for n, i in splits.items()}, "test": len(test)},
        "unchecked": ["near-duplicate images"],
    }
    final = var / "snapshots" / snapshot_id
    write_test_labels(var, snapshot_id, labels)
    if final.exists():
        load(var, snapshot_id)  # verifies it is the same snapshot
        return snapshot_id
    tmp = var / "snapshots" / f".{snapshot_id}.tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    (tmp / "images").mkdir(parents=True)
    for sha, png in images.items():
        (tmp / "images" / f"{sha}.png").write_bytes(png)
    for name, data in files.items():
        (tmp / name).write_bytes(data)
    (tmp / "snapshot.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    os.replace(tmp, final)
    return snapshot_id


def _png(hwc: bytes):
    out = io.BytesIO()
    Image.frombytes("RGB", (32, 32), hwc).save(out, format="PNG")
    return out.getvalue()


def import_cifar10(var: Path, counts, seed):
    """A CIFAR-10 snapshot: train/val_select/val_watch from the official train set, test from
    the official test set, chosen with seed. Exact duplicate images are left out first."""
    names, train_records, test_records = cifar.read(cifar.download(var / "downloads"))

    def unique(records):
        out, shas = [], set()
        for label, hwc in records:
            png = _png(hwc)
            sha = _sha(png)
            if sha not in shas:
                shas.add(sha)
                out.append((png, f"c{label}"))
        return out, shas

    pool, train_shas = unique(train_records)
    test_pool, _ = unique(test_records)
    test_pool = [(p, lab) for p, lab in test_pool if _sha(p) not in train_shas]
    excluded = len(train_records) - len(pool) + len(test_records) - len(test_pool)
    rng = random.Random(seed)
    need = counts["train"] + counts["val_select"] + counts["val_watch"]
    chosen = rng.sample(pool, need)
    splits, at = {}, 0
    for name in SPLITS:
        splits[name] = chosen[at : at + counts[name]]
        at += counts[name]
    test = rng.sample(test_pool, counts["test"])
    classes = [{"label_id": f"c{i}", "name": n} for i, n in enumerate(names)]
    source = {
        "dataset": "cifar10-binary",
        "md5": cifar.MD5,
        "seed": seed,
        "counts": counts,
        "excluded_duplicates": excluded,
    }
    return write(var, source, classes, splits, test)


def _region(a, height, width):
    """An annotation's region as the RLE of its image's size: COCO's outlines filled, or its
    uncompressed RLE as it is (the annotation app writes both)."""
    seg = a.get("segmentation")
    if isinstance(seg, list) and seg:
        return masks.from_polygons(seg, height, width)
    if isinstance(seg, dict):
        if list(seg.get("size", [])) != [height, width]:
            raise DataError(
                f"annotation {a['id']}: its mask is {seg.get('size')}, not the image's"
                f" {[height, width]}"
            )
        if isinstance(seg.get("counts"), str):
            raise DataError(
                f"annotation {a['id']}: a compressed RLE is not read (write it uncompressed)"
            )
        return {"size": [height, width], "counts": [int(c) for c in seg["counts"]]}
    raise DataError(f"annotation {a['id']} has no outline or mask to take as a region")


def import_coco(var: Path, folder: Path, counts, seed, regions=False):
    """A snapshot of the boxes in a COCO folder (annotations.json and images/), as the annotation
    app writes a dataset out (definition 18 of its own; our stage 5): val_select, val_watch and
    test take counts' numbers of images chosen with seed, train the rest. An image with no object
    is kept: COCO says it was looked at and found empty. Images are kept as PNG (a JPEG is
    converted; the count is in the source). With regions (the form MASKS), each object keeps its
    region too, and an object without one is an error (definition 3)."""
    form = MASKS if regions else BOXES
    folder = Path(folder)
    coco = json.loads((folder / "annotations.json").read_text())
    by_image = {}
    for a in coco["annotations"]:
        if a.get("bbox"):
            by_image.setdefault(a["image_id"], []).append(a)
    converted, items = 0, []
    for image in sorted(coco["images"], key=lambda i: i["file_name"]):
        data = (folder / "images" / image["file_name"]).read_bytes()
        with Image.open(io.BytesIO(data)) as opened:
            width, height = opened.size
            if not data.startswith(b"\x89PNG"):
                out = io.BytesIO()
                opened.convert("RGB").save(out, format="PNG")
                data, converted = out.getvalue(), converted + 1
        objects = [
            {
                "label_id": f"c{a['category_id']}",
                "box": [float(v) for v in a["bbox"]],
                **({"mask": _region(a, height, width)} if form == MASKS else {}),
            }
            for a in by_image.get(image["id"], [])
        ]
        origin = {"coco_image_id": image["id"], "file_name": image["file_name"]}
        items.append((data, objects, origin))
    splits, test = _split(items, counts, seed)
    classes = [
        {"label_id": f"c{c['id']}", "name": c["name"]}
        for c in sorted(coco["categories"], key=lambda c: c["id"])
    ]
    source = {
        "dataset": "coco",
        "info": coco.get("info", {}),
        "seed": seed,
        "counts": {**counts, "train": len(splits["train"])},
        "converted_to_png": converted,
    }
    return write(var, source, classes, splits, test, form=form)


def _split(items, counts, seed):
    """val_select, val_watch and test take counts' numbers of the items chosen with seed, train the
    rest: (splits, test)."""
    items = list(items)
    random.Random(seed).shuffle(items)
    taken = [counts["val_select"], counts["val_watch"], counts["test"]]
    if sum(taken) >= len(items):
        raise ValueError(f"{len(items)} images leave none to train on")
    splits = {
        "train": items[sum(taken) :],
        "val_select": items[: taken[0]],
        "val_watch": items[taken[0] : sum(taken[:2])],
    }
    return splits, items[sum(taken[:2]) : sum(taken)]


def import_values(var: Path, folders, counts, seed):
    """A snapshot of the values printed on the objects in images (definition 18), from folders
    as the annotation images' logistics scenes keep them (truth.json and images/): each image's
    objects with their values by field, no place. An image with an object nobody checked by eye
    (verified false) is left out whole: its other values would be scored against a truth that
    misses one. Splits as import_coco's."""
    fields, items, left_out = [], [], 0
    for folder in map(Path, folders):
        truth = json.loads((folder / "truth.json").read_text())
        for image in truth["images"]:
            if not all(o.get("verified") for o in image["objects"]):
                left_out += 1
                continue
            values = []
            for k, o in enumerate(image["objects"]):
                for name, text in o["values"].items():
                    if name not in fields:
                        fields.append(name)
                    values.append({"label_id": name, "text": text, "object": k})
            data = (folder / image["file"]).read_bytes()
            if not data.startswith(b"\x89PNG"):
                raise DataError(f"{folder.name}/{image['file']} is not a PNG")
            items.append((data, values, {"scene": folder.name, "file": image["file"]}))
    splits, test = _split(items, counts, seed)
    source = {
        "dataset": "values",
        "scenes": [Path(f).name for f in folders],
        "seed": seed,
        "counts": {**counts, "train": len(splits["train"])},
        "left_out_unverified": left_out,
    }
    classes = [{"label_id": name, "name": name} for name in fields]
    return write(var, source, classes, splits, test, form=VALUES)


@dataclass
class Snapshot:
    id: str
    dir: Path
    meta: dict
    classes: list

    @property
    def form(self):
        return self.meta["form"]

    @property
    def task(self):
        """The task it is learnt as: none chosen here (its form's own, tasks.of); a scoring's
        view chooses (scorings.Scored)."""
        return None

    @property
    def class_ids(self):
        """The classes' label ids in their order: a model's class number is its place here."""
        return [c["label_id"] for c in self.classes]

    def rows(self, split):
        """Rows of train/val_select/val_watch (with labels) or test (images only)."""
        name = "test_images.jsonl" if split == "test" else f"{split}.jsonl"
        return [json.loads(line) for line in (self.dir / name).read_text().splitlines()]


def record_import(db, snapshot_id, source, command, by):
    from .db import now

    with db.transaction():
        db.execute(
            "INSERT INTO snapshot_imports(snapshot_id, source_json, command_json,"
            " imported_by, imported_at) VALUES(?,?,?,?,?)",
            (
                snapshot_id,
                json.dumps(source, ensure_ascii=False),
                json.dumps(command, ensure_ascii=False),
                by,
                now(),
            ),
        )


def imports_of(db, snapshot_id):
    """How a snapshot was taken in, the first first: each time's command, who and when."""
    return [
        {
            "source": json.loads(r["source_json"]),
            "command": json.loads(r["command_json"]),
            "by": r["imported_by"],
            "at": r["imported_at"],
        }
        for r in db.execute(
            "SELECT * FROM snapshot_imports WHERE snapshot_id=? ORDER BY id",
            (snapshot_id,),
        )
    ]


def ids(var: Path):
    """The snapshots there are, by id."""
    root = Path(var) / "snapshots"
    return sorted(p.name for p in root.iterdir()) if root.is_dir() else []


def load(var: Path, snapshot_id):
    """The snapshot, after checking every file against its digest."""
    root = var / "snapshots" / snapshot_id
    try:
        meta = json.loads((root / "snapshot.json").read_text())
        for name, digest in meta["digests"].items():
            if name != "test_labels" and _sha((root / name).read_bytes()) != digest:
                raise DataError(
                    f"snapshot {snapshot_id}: {name} does not match its digest"
                )
    except (OSError, KeyError, ValueError) as exc:
        if isinstance(exc, DataError):
            raise
        raise DataError(f"snapshot {snapshot_id} cannot be read: {exc}") from exc
    return Snapshot(
        snapshot_id, root, meta, json.loads((root / "classes.json").read_text())
    )


def picture(snapshot_dir: Path, sha):
    """uint8 [3, H, W] of one image of any size, checked against its SHA-256."""
    data = (Path(snapshot_dir) / "images" / f"{sha}.png").read_bytes()
    if _sha(data) != sha:
        raise DataError(f"image {sha[:12]} does not match its SHA-256")
    img = Image.open(io.BytesIO(data)).convert("RGB")
    width, height = img.size
    return (
        torch.frombuffer(bytearray(img.tobytes()), dtype=torch.uint8)
        .view(height, width, 3)
        .permute(2, 0, 1)
        .contiguous()
    )


def images(snapshot_dir: Path, shas):
    """uint8 tensor N x 3 x 32 x 32 of the images, each checked against its SHA-256."""
    out = torch.empty((len(shas), 3, 32, 32), dtype=torch.uint8)
    for i, sha in enumerate(shas):
        data = (snapshot_dir / "images" / f"{sha}.png").read_bytes()
        if _sha(data) != sha:
            raise DataError(f"image {sha[:12]} does not match its SHA-256")
        img = Image.open(io.BytesIO(data)).convert("RGB")
        out[i] = (
            torch.frombuffer(bytearray(img.tobytes()), dtype=torch.uint8)
            .view(32, 32, 3)
            .permute(2, 0, 1)
        )
    return out
