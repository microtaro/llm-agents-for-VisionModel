import json
import os
import sys

import boxmodel
import torch
from boxstructure import flops_or_why, structure_or_why


def _predict(model, images):
    """The probabilities of the images, 500 at a time (the final evaluation's and the watch's)."""
    chunks = []
    with torch.inference_mode():
        for at in range(0, len(images), 500):
            chunks.append(
                boxmodel.predict(model, images[at : at + 500].float().div(255))
            )
    logits = torch.cat(chunks)
    probs = logits.softmax(1)
    if not torch.isfinite(probs).all():
        raise SystemExit("the model's outputs are not finite")
    return logits, probs


def main():
    model_path, images_path, out_dir, threads, classes = sys.argv[1:6]
    images = torch.load(images_path, weights_only=True)  # uint8 [M, 3, 32, 32]
    # The program's definitions and imports, before the baseline, so they are not counted.
    program = boxmodel.program()
    watch = os.environ.get("WATCH_ROWS")
    if watch:
        # An epoch's model during the training: only these images, nothing measured.
        with open(watch) as f:
            rows = json.load(f)
        torch.set_num_threads(int(threads))
        _, probs = _predict(
            boxmodel.load(model_path, program, boxmodel.BULK), images[rows]
        )
        torch.save(probs, f"{out_dir}/probs.pt")
        return
    one = images[:1].float().div(255)
    model, out, measured = boxmodel.measure(model_path, program, one, threads)
    if not isinstance(out, torch.Tensor) or tuple(out.shape) != (1, int(classes)):
        raise SystemExit(
            f"predict_step returned {getattr(out, 'shape', type(out).__name__)} for one"
            f" image, not a tensor (1, {classes})"
        )
    structure = {
        # Read after the memory: running it again must not raise the peak.
        **structure_or_why(model, lambda: boxmodel.predict(model, one)),
        "flops": flops_or_why(lambda: boxmodel.predict(model, one)),
    }
    torch.set_num_threads(int(threads))
    logits, probs = _predict(model.to(boxmodel.BULK), images)
    torch.save(logits, f"{out_dir}/logits.pt")
    torch.save(probs, f"{out_dir}/probs.pt")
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
