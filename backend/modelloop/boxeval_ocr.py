"""The server's side in the box for reading values (definition 18), as boxeval_det.py for boxes:
loads the run's model (the program's LightningModule with the weights its record kept:
boxmodel.py), reads the evaluation images one at a time at their own size with its predict_step
(no labels here), and measures it as deployed. predict_step gives each image its objects, each a
dict of the values read by field name ({field: text}); they are kept as rows [field index, text,
object] with the number of objects (values.json). Standalone (torch, the standard library and the
program's own imports): modelloop is not in the box.

python boxeval_ocr.py MODEL IMAGES OUT_DIR THREADS FIELDS"""

import json
import os
import sys
from pathlib import Path

import boxmodel
import torch
from boxstructure import flops_or_why, structure_or_why


def _values(out, fields):
    """One image's objects as {"values": [[field index, text, object]], "objects": n}; a wrong
    form is the program's error."""
    if not isinstance(out, (list, tuple)):
        raise SystemExit(
            "predict_step must give each image a list of its objects, not"
            f" {type(out).__name__}"
        )
    index = {name: i for i, name in enumerate(fields)}
    rows = []
    for k, one in enumerate(out):
        if not isinstance(one, dict):
            raise SystemExit(
                f"an object must be a dict of values by field, not {type(one).__name__}"
            )
        for name, text in one.items():
            if name not in index:
                raise SystemExit(
                    f"{name!r} is not a field of the data ({', '.join(fields)})"
                )
            if not isinstance(text, str):
                raise SystemExit(
                    f"the value of {name} is {type(text).__name__}, not a string"
                )
            rows.append([index[name], text, k])
    return {"values": rows, "objects": len(out)}


def _one(model, image, fields):
    out = boxmodel.predict(model, [image.float().div(255)])
    if not isinstance(out, (list, tuple)) or len(out) != 1:
        raise SystemExit(
            "predict_step must give a list with one entry an image, not"
            f" {type(out).__name__}"
        )
    return _values(out[0], fields)


def _read(model, images, fields):
    """Each image's values (the final evaluation's and the watch's)."""
    return [_one(model, image, fields) for image in images]


def _save(found, path):
    with open(path, "w") as f:
        json.dump(found, f, ensure_ascii=False)


def _checkpoints(images, out_dir, threads, fields):
    """The run's checkpoints (CHECKPOINTS, the record dir): each one's values of the training
    images (TRAIN) at train_rows (TRAIN_ROWS), at each training image's place and None for those
    not read, and of the evaluation images at rows (WATCH_ROWS), as boxeval_det.py does for boxes.
    A checkpoint that does not load or read is reported, not fatal."""
    with open(os.environ["WATCH_ROWS"]) as f:
        rows = json.load(f)
    with open(os.environ["TRAIN_ROWS"]) as f:
        train_rows = json.load(f)
    images_of = torch.load(os.environ["TRAIN"], weights_only=True, mmap=True)["images"]
    train = [images_of[i] for i in train_rows]
    torch.set_num_threads(int(threads))
    program = boxmodel.program()
    files, errors, by_train, by_val = [], {}, [], []
    for path in sorted(Path(os.environ["CHECKPOINTS"]).glob("ckpt-*.pt")):
        try:
            model = boxmodel.load(path, program, boxmodel.BULK)
            t = _read(model, train, fields)
            v = _read(model, [images[i] for i in rows], fields)
        except (Exception, SystemExit) as exc:  # noqa: BLE001  the program's model may raise anything
            errors[path.name] = f"{type(exc).__name__}: {exc}"[:300]
            continue
        files.append(path.name)
        full = [None] * len(images_of)
        for i, one in zip(train_rows, t, strict=True):
            full[i] = one
        by_train.append(full)
        by_val.append(v)
    _save(
        {"files": files, "rows": rows, "train": by_train, "val": by_val},
        f"{out_dir}/ckpt_values.json",
    )
    with open(f"{out_dir}/checkpoints.json", "w") as f:
        json.dump({"files": files, "errors": errors}, f)


def main():
    model_path, images_path, out_dir, threads, fields_path = sys.argv[1:6]
    with open(fields_path) as f:
        fields = json.load(f)
    images = torch.load(images_path, weights_only=True)  # [uint8 [3, H, W]]
    if os.environ.get("CHECKPOINTS"):
        _checkpoints(images, out_dir, threads, fields)
        return
    # The program's definitions and imports, before the baseline, so they are not counted.
    program = boxmodel.program()
    watch = os.environ.get("WATCH_ROWS")
    if watch:
        # An epoch's model during the training: only these images, nothing measured.
        with open(watch) as f:
            rows = json.load(f)
        torch.set_num_threads(int(threads))
        model = boxmodel.load(model_path, program, boxmodel.BULK)
        _save(_read(model, [images[i] for i in rows], fields), f"{out_dir}/values.json")
        return
    one = [images[0].float().div(255)]
    model, _, measured = boxmodel.measure(model_path, program, one, threads)
    _one(model, images[0], fields)  # the form, before the rest
    structure = {
        # Read after the memory: running it again must not raise the peak.
        **structure_or_why(model, lambda: boxmodel.predict(model, one)),
        "flops": flops_or_why(lambda: boxmodel.predict(model, one)),
    }
    torch.set_num_threads(int(threads))
    model = model.to(boxmodel.BULK)
    _save(_read(model, images, fields), f"{out_dir}/values.json")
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
