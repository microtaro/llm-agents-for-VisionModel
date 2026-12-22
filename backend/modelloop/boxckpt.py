"""The server's side in the box for a run's checkpoints (free-loop design §11): predicts every
training image and the validation images (no labels here) with each checkpoint the run's record
kept (the program's LightningModule and its weights then: boxmodel.py), by its predict_step in eval
mode, so that every run is measured the same way. A checkpoint that does not load or predict is
reported, not fatal. Standalone (torch, the standard library and the program's own imports).

python boxckpt.py CKPT_DIR TRAIN EVAL_IMAGES ROWS OUT_DIR THREADS CLASSES"""

import json
import sys
from pathlib import Path

import boxmodel
import torch


def _predict(model, x):
    return torch.cat(
        [
            boxmodel.predict(model, x[at : at + 500].float().div(255))
            for at in range(0, len(x), 500)
        ]
    )


def main():
    ckpt_dir, train_path, images_path, rows_path, out_dir, threads, classes = sys.argv[
        1:8
    ]
    torch.set_num_threads(int(threads))
    program = boxmodel.program()
    train = torch.load(train_path, weights_only=True)["x"]
    with open(rows_path) as f:
        rows = json.load(f)  # the validation images' positions in EVAL_IMAGES
    val = torch.load(images_path, weights_only=True)[rows]
    files, errors, by_train, by_val = [], {}, [], []
    for path in sorted(Path(ckpt_dir).glob("ckpt-*.pt")):
        try:
            model = boxmodel.load(path, program, boxmodel.BULK)
            t, v = _predict(model, train), _predict(model, val)
            if t.shape[1:] != (int(classes),) or not (
                torch.isfinite(t).all() and torch.isfinite(v).all()
            ):
                raise ValueError(f"outputs of shape {tuple(t.shape)} or not finite")
        except Exception as exc:  # noqa: BLE001  the program's model may raise anything; reported
            errors[path.name] = f"{type(exc).__name__}: {exc}"[:300]
            continue
        files.append(path.name)
        by_train.append(t.float())
        by_val.append(v.float())

    def stack(xs, n):
        return torch.stack(xs) if xs else torch.empty(0, n, int(classes))

    torch.save(
        {"files": files, "logits": stack(by_train, len(train))},
        f"{out_dir}/train_logits.pt",
    )
    torch.save(
        {"files": files, "rows": rows, "logits": stack(by_val, len(rows))},
        f"{out_dir}/val_logits.pt",
    )
    with open(f"{out_dir}/checkpoints.json", "w") as f:
        json.dump({"files": files, "errors": errors}, f)


if __name__ == "__main__":
    main()
