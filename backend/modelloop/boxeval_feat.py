"""The server's side in the box for the features task (definition 17): loads the run's model (the
program's LightningModule with the weights its record kept: boxmodel.py), takes the features of
the evaluation images and of the training images with its predict_step (no labels here: the
server gives the features classes outside the box), its reconstruction of the evaluation images
when it has one (reconstruct), and measures it as deployed on one image, as boxeval.py does.
Standalone (torch, the standard library and the program's own imports): modelloop is not in the
box.

python boxeval_feat.py MODEL IMAGES OUT_DIR THREADS TRAIN RECON_ROWS"""

import json
import os
import sys

import boxmodel
import torch
from boxstructure import flops_or_why, structure_or_why

MAX_WIDTH = 2048  # the most features an image may have
CHUNK = 500


def _features(model, images):
    """The features of the images, CHUNK at a time, as float16 (kept for every run)."""
    out = []
    with torch.inference_mode():
        for at in range(0, len(images), CHUNK):
            f = boxmodel.predict(model, images[at : at + CHUNK].float().div(255))
            if f.dim() != 2 or f.shape[1] > MAX_WIDTH or not torch.isfinite(f).all():
                raise SystemExit(
                    f"predict_step gave {tuple(f.shape)} or values not finite: features are"
                    f" [B, D] with D at most {MAX_WIDTH}"
                )
            out.append(f.float().cpu())
    return torch.cat(out).half()


def _reconstruction(model, images, keep):
    """Each image's mean squared error of the model's reconstruct (pixels in [0, 1]), and the
    inputs and outputs of the images at keep (uint8); None when the model has no reconstruct."""
    if not callable(getattr(model, "reconstruct", None)):
        return None
    mses, kept = [], {}
    with torch.inference_mode():
        for at in range(0, len(images), CHUNK):
            x = images[at : at + CHUNK].float().div(255).to(model.device)
            y = model.reconstruct(x)
            if not isinstance(y, torch.Tensor) or y.shape != x.shape:
                raise SystemExit(
                    f"reconstruct gave {getattr(y, 'shape', type(y).__name__)} for"
                    f" {tuple(x.shape)}: the same shape, pixels in [0, 1]"
                )
            y = y.float().clamp(0, 1)
            mses.append(((y - x) ** 2).flatten(1).mean(1).cpu())
            for i in range(len(x)):
                if at + i in keep:
                    kept[at + i] = (y[i] * 255).round().byte().cpu()
    return {
        "mse": torch.cat(mses),
        "rows": keep,
        "inputs": images[keep],
        "outputs": torch.stack([kept[r] for r in keep]) if keep else None,
    }


def main():
    model_path, images_path, out_dir, threads, train_path, rows_path = sys.argv[1:7]
    images = torch.load(images_path, weights_only=True)  # uint8 [M, 3, H, W]
    train = torch.load(train_path, weights_only=True)["x"]
    program = boxmodel.program()
    watch = os.environ.get("WATCH_ROWS")
    if watch:
        # An epoch's model during the training: the features of these images and of train.
        with open(watch) as f:
            rows = json.load(f)
        torch.set_num_threads(int(threads))
        model = boxmodel.load(model_path, program, boxmodel.BULK)
        torch.save(
            {"eval": _features(model, images[rows]), "train": _features(model, train)},
            f"{out_dir}/features.pt",
        )
        return
    one = images[:1].float().div(255)
    model, out, measured = boxmodel.measure(model_path, program, one, threads)
    if not isinstance(out, torch.Tensor) or out.dim() != 2 or len(out) != 1:
        raise SystemExit(
            f"predict_step returned {getattr(out, 'shape', type(out).__name__)} for one"
            " image, not a tensor (1, D)"
        )
    structure = {
        **structure_or_why(model, lambda: boxmodel.predict(model, one)),
        "flops": flops_or_why(lambda: boxmodel.predict(model, one)),
    }
    torch.set_num_threads(int(threads))
    model = model.to(boxmodel.BULK)
    torch.save(
        {"eval": _features(model, images), "train": _features(model, train)},
        f"{out_dir}/features.pt",
    )
    with open(rows_path) as f:
        keep = json.load(f)
    made = _reconstruction(model, images, keep)
    if made is not None:
        torch.save(made, f"{out_dir}/reconstruction.pt")
    with open(f"{out_dir}/probe.json", "w") as f:
        json.dump(
            {
                **measured,
                "batch_threads": int(threads),
                "bulk_device": boxmodel.BULK,
                "structure": structure,
            },
            f,
        )


if __name__ == "__main__":
    main()
