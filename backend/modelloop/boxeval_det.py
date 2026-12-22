"""The server's side in the box for boxes (definition 19), as boxeval.py for classes: loads the
run's model (the program's LightningModule with the weights its record kept: boxmodel.py),
predicts the evaluation images one at a time at their own size with its predict_step (no labels
here), and measures it as deployed: one image on one thread (median ms) and the peak RSS growth
from making and running it (MB). predict_step gives each image's boxes as torchvision's detection
models do ({"boxes", "scores", "labels"}, as many as it found); the best MAX_BOXES are kept. With
"masks" after them (finding regions), each box's region too, as torchvision's Mask R-CNN gives it
("masks": [n, 1, H, W] or [n, H, W] at the image's size, over 0.5 the region), kept beside the
boxes as COCO's uncompressed RLE (masks.pt). Standalone (torch, the standard library and the
program's own imports): modelloop is not in the box.

python boxeval_det.py MODEL IMAGES OUT_DIR THREADS CLASSES MAX_BOXES [masks]"""

import json
import os
import sys
from pathlib import Path

import boxmodel
import torch
from boxstructure import flops_or_why, structure_or_why


def _rle(region):
    """bool [H, W] as COCO's uncompressed RLE: run lengths down the columns, background first."""
    height, width = region.shape
    flat = region.t().reshape(-1)
    change = torch.nonzero(flat[1:] != flat[:-1]).flatten() + 1
    edges = torch.cat(
        [torch.zeros(1, dtype=torch.long), change, torch.tensor([flat.numel()])]
    )
    counts = (edges[1:] - edges[:-1]).tolist()
    if flat.numel() and bool(flat[0]):
        counts = [0, *counts]
    return {"size": [height, width], "counts": counts}


def _regions(out, size, n):
    """The image's regions as bool [n, H, W]; a wrong form is the program's error."""
    if "masks" not in out:
        raise SystemExit(
            "predict_step must give each image's masks too (finding regions)"
        )
    found = out["masks"].detach().cpu()
    if found.dim() == 4 and found.shape[1] == 1:
        found = found[:, 0]
    if found.dim() != 3 or found.shape[0] != n or tuple(found.shape[1:]) != size:
        raise SystemExit(
            f"an image's masks are {list(found.shape)}, not [{n}, 1, {size[0]}, {size[1]}]"
            " (one for each box, at the image's size)"
        )
    return found > 0.5 if found.is_floating_point() else found.bool()


def _boxes(out, classes, max_boxes, size=None):
    """One image's boxes as rows (x0, y0, x1, y1, score, class), the best max_boxes with a score;
    with size (finding regions: the image's height and width), (rows, each row's region's RLE).
    A wrong form is the program's error."""
    if not isinstance(out, dict) or not {"boxes", "scores", "labels"} <= set(out):
        raise SystemExit(
            "predict_step must give each image a dict of boxes, scores and labels, not"
            f" {type(out).__name__}"
        )
    boxes, scores, labels = (
        out["boxes"].float().reshape(-1, 4),
        out["scores"].float().reshape(-1),
        out["labels"].reshape(-1),
    )
    if not len(boxes) == len(scores) == len(labels):
        raise SystemExit(
            f"an image's boxes, scores and labels differ in number: {len(boxes)},"
            f" {len(scores)}, {len(labels)}"
        )
    rows = torch.cat([boxes, scores[:, None], labels[:, None].float()], 1).cpu()
    if not torch.isfinite(rows).all():
        raise SystemExit("the model's outputs are not finite")
    kept = torch.nonzero(rows[:, 4] > 0).flatten()
    kept = kept[rows[kept, 4].argsort(descending=True)[:max_boxes]]
    rows = rows[kept].clone()
    if ((rows[:, 5] < 0) | (rows[:, 5] >= classes)).any():
        raise SystemExit(f"a box's class is outside 0..{classes - 1}")
    if size is None:
        return rows
    regions = _regions(out, size, len(boxes))
    return rows, [_rle(regions[i]) for i in kept.tolist()]


def _one(model, image, classes, max_boxes, regions=False):
    out = boxmodel.predict(model, [image.float().div(255)])
    if not isinstance(out, (list, tuple)) or len(out) != 1:
        raise SystemExit(
            "predict_step must give a list with one entry an image, not"
            f" {type(out).__name__}"
        )
    return _boxes(
        out[0], classes, max_boxes, tuple(image.shape[1:]) if regions else None
    )


def _predict(model, images, classes, max_boxes, regions=False):
    """Each image's boxes (the final evaluation's and the watch's); with regions, (boxes, their
    regions) for each."""
    return [_one(model, image, classes, max_boxes, regions) for image in images]


def _save(found, out_dir, regions):
    """boxes.pt, and with regions masks.pt beside it."""
    if not regions:
        torch.save(found, f"{out_dir}/boxes.pt")
        return
    torch.save([rows for rows, _ in found], f"{out_dir}/boxes.pt")
    torch.save([rles for _, rles in found], f"{out_dir}/masks.pt")


def _spread(found, at, n):
    full = [None] * n
    for i, one in zip(at, found, strict=True):
        full[i] = one
    return full


def _checkpoints(images, out_dir, threads, classes, max_boxes, regions):
    with open(os.environ["WATCH_ROWS"]) as f:
        rows = json.load(f)
    with open(os.environ["TRAIN_ROWS"]) as f:
        train_rows = json.load(f)
    # Only the images measured are read (a COCO train.pt is 10 GB).
    images_of = torch.load(os.environ["TRAIN"], weights_only=True, mmap=True)["images"]
    train = [images_of[i] for i in train_rows]
    torch.set_num_threads(int(threads))
    program = boxmodel.program()
    files, errors, by_train, by_val = [], {}, [], []
    for path in sorted(Path(os.environ["CHECKPOINTS"]).glob("ckpt-*.pt")):
        try:
            model = boxmodel.load(path, program, boxmodel.BULK)
            t = _predict(model, train, classes, max_boxes, regions)
            v = _predict(model, [images[i] for i in rows], classes, max_boxes, regions)
        except (Exception, SystemExit) as exc:  # noqa: BLE001  the program's model may raise anything
            errors[path.name] = f"{type(exc).__name__}: {exc}"[:300]
            continue
        files.append(path.name)
        by_train.append(t)
        by_val.append(v)
    kept, n = {"files": files, "rows": rows}, len(images_of)
    if regions:
        kept |= {
            "train": [_spread([b for b, _ in one], train_rows, n) for one in by_train],
            "val": [[b for b, _ in one] for one in by_val],
            "train_masks": [
                _spread([m for _, m in one], train_rows, n) for one in by_train
            ],
            "val_masks": [[m for _, m in one] for one in by_val],
        }
    else:
        kept |= {
            "train": [_spread(one, train_rows, n) for one in by_train],
            "val": by_val,
        }
    torch.save(kept, f"{out_dir}/ckpt_boxes.pt")
    with open(f"{out_dir}/checkpoints.json", "w") as f:
        json.dump({"files": files, "errors": errors}, f)


def main():
    model_path, images_path, out_dir, threads, classes, max_boxes = sys.argv[1:7]
    classes, max_boxes = int(classes), int(max_boxes)
    regions = sys.argv[7:8] == ["masks"]
    images = torch.load(images_path, weights_only=True)  # [uint8 [3, H, W]]
    if os.environ.get("CHECKPOINTS"):
        _checkpoints(images, out_dir, threads, classes, max_boxes, regions)
        return
    # The program's definitions and imports, before the baseline, so they are not counted.
    program = boxmodel.program()
    watch = os.environ.get("WATCH_ROWS")
    if watch:
        # An epoch's model during the training: only these images, nothing measured.
        with open(watch) as f:
            rows = json.load(f)
        torch.set_num_threads(int(threads))
        _save(
            _predict(
                boxmodel.load(model_path, program, boxmodel.BULK),
                [images[i] for i in rows],
                classes,
                max_boxes,
                regions,
            ),
            out_dir,
            regions,
        )
        return
    one = [images[0].float().div(255)]
    model, _, measured = boxmodel.measure(model_path, program, one, threads)
    _one(model, images[0], classes, max_boxes, regions)  # the form, before the rest
    structure = {
        # Read after the memory: running it again must not raise the peak.
        **structure_or_why(model, lambda: boxmodel.predict(model, one)),
        "flops": flops_or_why(lambda: boxmodel.predict(model, one)),
    }
    torch.set_num_threads(int(threads))
    model = model.to(boxmodel.BULK)
    _save(_predict(model, images, classes, max_boxes, regions), out_dir, regions)
    with open(f"{out_dir}/probe.json", "w") as f:
        json.dump(
            {
                **measured,
                "batch_threads": int(threads),
                "input": list(images[0].shape[1:]),
                "bulk_device": boxmodel.BULK,
                "structure": structure,
            },
            f,
        )


if __name__ == "__main__":
    main()
