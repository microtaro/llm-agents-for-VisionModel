"""What is particular to the features task (definition 17): an encoder learnt without labels
(an autoencoder's reconstruction, a U-Net, any way the program chooses) whose features the server
gives classes outside the box by the scoring's probe, fitted on the training images' features and
labels. From the probe's classes on, it is the image-class problem (classification.py): the
metrics, the confusions, the mistakes and the comparison. An autoencoder's reconstruction error is
kept beside them. The names are the task type's (tasks.NAMES)."""

import json
import os
from pathlib import Path

import torch

from . import classification, evalset, evaluate, models, runner, shelf, snapshot

FORM = snapshot.IMAGE_CLASS
KIND = "features"
METRICS = classification.METRICS
WATCHED = ("recon_psnr",)
SCORING = {"probe": "knn"}
FIGURES = {
    "data": ("data_classes", "data_samples", "data_same_look"),
    "results": (
        "trials_map",
        "trials_usage",
        "trials_curve",
        "trials_training",
        "trial_fit",
        "trial_confusion",
        "trial_by_class",
        "trials_by_class",
        "trial_mistakes",
        "trial_reconstructions",
    ),
}
COUNTED = classification.COUNTED
CLASS_AXIS = classification.CLASS_AXIS
PER_CLASS = classification.PER_CLASS
FIT_METRIC = (
    "accuracy"  # a checkpoint's: kNN with the images it learnt from as the bank
)
BOXEVAL = Path(__file__).with_name("boxeval_feat.py")
RECONSTRUCTIONS = (
    16  # val_select's first images whose reconstructions are kept for a person
)


def contract(db):
    """The task's contract, with the shelf as it is now (shelf.of_task)."""
    return f"""\
The problem is learning features of images without their labels (an encoder). You write complete
training programs, one per trial. The server runs your program in a sandbox, takes the one model
it exports, and takes the features of the training images and of held-out validation images with
that model. Outside the sandbox it gives the features classes by the scoring's probe, fitted on the
training images' features and their labels, which the program never sees: knn (the {evaluate.KNN_K}
nearest by cosine similarity, each voting exp(similarity / {evaluate.KNN_T})) or linear (a logistic
regression on the features standardised). The metric is the probe's accuracy on the validation
images, so features where images of a class lie together score well. When the model has
reconstruct(x), the server also keeps its reconstruction error (MSE and PSNR of pixels in [0, 1])
beside the metric; it is watched, not the metric: a lower error does not make better features (an
autoencoder that copies its input reconstructs well and learns nothing). Everything inside the
program is your choice: an autoencoder (plain, denoising, masked, variational), a U-Net, any other
self-supervised way, pretrained weights or not, the training recipe and augmentation. The server
measures the model on one image on the machine the run is on: its GPU when it has one, else its
CPU with the app's training threads (latency_ms: the median of up to 20 runs after 3 to warm up,
stopping after 10 s of them), and the memory it takes (memory_mb: on a GPU the growth of its
allocated memory, on a CPU of the process's peak RSS), with the machine's spec. A model over a
limit does not count, however good its metric.

The sandbox
- {models.PACKAGES}.
  No other packages and no internet. OMP_NUM_THREADS is set to the app's training threads.
- /data/train.pt: torch.load gives {{"x": uint8 tensor [N, 3, H, W] RGB}}: the images alone, no
  labels and no class names.
- Pretrained weights are cached for these models (TORCH_HOME and HF_HOME are set; nothing is
  downloaded). No other weights exist. Each line gives the parameters and the weights' published
  number:
{models.weights_text(shelf.of_task(db, KIND))}
  A U-Net's skip connections carry the input to the output: trained to reconstruct as it is, it
  copies and its features learn little; corrupt the input (noise, masks) or take the features
  where nothing skips.
- segmentation_models_pytorch builds a U-Net (or Unet++, FPN...) on a timm encoder of the shelf:
  smp.Unet(encoder_name="tu-<its timm name above>", encoder_weights="imagenet" for its cached
  weights or None, classes=3); model.encoder(x) gives its stages, the deepest last.
- lightly gives self-supervised losses, heads and views (lightly.loss: NegativeCosineSimilarity
  for BYOL, NTXentLoss for SimCLR, LeJEPALoss; lightly.models.modules: BYOLProjectionHead,
  BYOLPredictionHead, SimCLRProjectionHead...; lightly.transforms); its examples' dataset
  downloads do not work here.
- A diffusers autoencoder above encodes and decodes in its own range and shape (its card): the
  Qwen-Image VAE takes [B, 3, T, H, W] in [-1, 1] (T = 1 for an image, x.unsqueeze(2)),
  vae.encode(x).latent_dist.mode() is [B, 16, 1, H/8, W/8], vae.decode(z).sample comes back the
  same way.
{models.LIMITS}

Every trial's program trains a model: its LightningModule with the weights the record keeps
(below). The server takes features with its predict_step(batch, batch_idx): batch is float [B, 3,
H, W] = pixels / 255 (RGB) at the images' size; return float [B, D] features, D at most 2048 (the
same D for every image). An autoencoder also defines reconstruct(self, x): x as predict_step's
batch, it returns float [B, 3, H, W], the reconstruction with pixels in [0, 1]. Put any
normalisation or resizing inside them. Your program's own predictions are not used.

{models.TRAINING}
After the run, the server takes the features of every training image and of the validation images
with each checkpoint and measures each by kNN with the training images it learnt from as the bank
(leaving each image's own vote out), then deletes the checkpoints. A program that does not import
record is not run, and a model whose records are missing or broken ({models.RECORDS}) does not count, however good.

Past runs, read-only for any program: /runs/NN (NN = a trial's number, two digits) holds its
program.py and record/ (log.jsonl, one JSON object per line with its "type"; seen.pt, if kept).
"""


def train_y(snap):
    """The training images' class indices, in /data/train.pt's order (the server's, for the
    probe: never in the box)."""
    index = {c["label_id"]: i for i, c in enumerate(snap.classes)}
    return [index[r["label"]["label_id"]] for r in snap.rows("train")]


def write_box_data(root, snap, seed):
    """The box's data, once: the training images without their labels (in the box at /data and,
    for the server's features of them, at /eval), the evaluation images of every split mixed in
    one order without labels, and which of them keep their reconstruction."""
    root = Path(root)
    if evalset.written(root):
        return
    (root / "data" / "torch").mkdir(parents=True)  # the mount point of the weights
    (root / "eval").mkdir()
    train = snap.rows("train")
    torch.save(
        {"x": snapshot.images(snap.dir, [r["sha256"] for r in train])},
        root / "data" / "train.pt",
    )
    os.link(root / "data" / "train.pt", root / "eval" / "train.pt")
    items = evalset.order(snap, seed)
    torch.save(
        snapshot.images(snap.dir, [sha for _, sha in items]),
        root / "eval" / "images.pt",
    )
    keep = [i for i, (s, _) in enumerate(items) if s == "val_select"][:RECONSTRUCTIONS]
    (root / "eval" / "reconstruct.json").write_text(json.dumps(keep))
    evalset.keep(root, items)


def eval_args(root, n_classes):
    """What boxeval_feat.py is told beyond the model, the images, the out dir and the threads:
    the training images and the rows whose reconstruction is kept."""
    return ["/eval/train.pt", "/eval/reconstruct.json"]


data_counts = classification.data_counts
labels_of = classification.labels_of
image_summary = classification.image_summary
draw_result = classification.draw_result
samples = classification.samples
truth_image = classification.truth_image
put_together = classification.put_together
paired = classification.paired
loss_facts = classification.loss_facts
where_lost = classification.where_lost


def _classes_of(features, snap):
    """The probe's class probabilities of the kept features' evaluation images (definition 17)."""
    return evaluate.probe(
        snap.scoring["probe"],
        features["train"].float(),
        train_y(snap),
        features["eval"].float(),
        len(snap.classes),
    )


def predictions(out, items, snap):
    """The run's predictions by split: the probe's classes of its features, with each image's
    reconstruction error when the model reconstructs."""
    kept = Path(out) / "eval" / "out"
    probs = _classes_of(torch.load(kept / "features.pt", weights_only=True), snap)
    made = kept / "reconstruction.pt"
    mse = (
        torch.load(made, weights_only=True)["mse"].tolist() if made.is_file() else None
    )
    preds = {s: [] for s in evalset.SPLITS}
    for i, ((split, sha), p) in enumerate(zip(items, probs.tolist(), strict=True)):
        preds[split].append(
            {"sha256": sha, "probs": p, **({"recon_mse": mse[i]} if mse else {})}
        )
    return preds


def score(preds, labels, classes, scoring):
    """The probe's classes scored as classes, with the split's reconstruction beside them."""
    out = evaluate.evaluate(preds, labels, classes)
    mses = [p["recon_mse"] for p in preds if "recon_mse" in p]
    out["task"] |= evaluate.reconstruction(mses)
    return out


def watched(out, shas, snap):
    """An epoch's watch predictions (watch.py), the images in shas' order."""
    probs = _classes_of(torch.load(Path(out) / "features.pt", weights_only=True), snap)
    return [
        {"sha256": sha, "probs": p} for sha, p in zip(shas, probs.tolist(), strict=True)
    ]


def guesses(out, items, snap):
    """val_select's {sha256: guessed label_id} of a run, for comparing runs image by image."""
    return classification.guesses_of(predictions(out, items, snap), snap.class_ids)


def mistaken(out, items, snap, limit=24, start=0, label=None):
    """val_select's images the probe gives another class, the most confident first."""
    return classification.mistaken_of(
        predictions(out, items, snap), snap, limit, start, label
    )


def reconstructions(out, items):
    """The reconstructions kept of val_select's first images: [{sha, input, output}] with uint8
    tensors, or None when the model has no reconstruct."""
    made = Path(out) / "eval" / "out" / "reconstruction.pt"
    if not made.is_file():
        return None
    kept = torch.load(made, weights_only=True)
    return [
        {
            "sha": items[row][1],
            "mse": float(kept["mse"][row]),
            "input": kept["inputs"][k],
            "output": kept["outputs"][k],
        }
        for k, row in enumerate(kept["rows"])
    ]


def predict_checkpoints(
    var, root, record, ck, rows, threads, seconds, snap, stop=None, machine=None
):
    """The features of every training image and of the evaluation images at rows with a run's
    checkpoints (boxckpt.py, told the model's width), reduced at once to each checkpoint's kNN
    guesses with the images the program learnt from as the bank (the features themselves are
    deleted: they are many). ck/out/knn.pt: {files, rows, used, holdout, used_guess,
    holdout_guess, val_guess}."""
    ck = Path(ck)
    width = torch.load(ck.parent / "eval" / "out" / "features.pt", weights_only=True)[
        "eval"
    ].shape[1]
    done = runner.predict_checkpoints(
        var, root, record, ck, rows, threads, seconds, width, stop=stop, machine=machine
    )
    if done["stopped"] or done["timeout"] or done["exit"] != 0:
        return done
    out = ck / "out"
    train = torch.load(out / "train_logits.pt", weights_only=True)
    val = torch.load(out / "val_logits.pt", weights_only=True)
    start = next(
        r
        for r in map(json.loads, (Path(record) / "log.jsonl").read_text().splitlines())
        if r["type"] == "start"
    )
    used = torch.tensor(start["used"], dtype=torch.long)
    held = torch.tensor(start["holdout"], dtype=torch.long)
    y = torch.tensor(train_y(snap))
    guessed = {"used_guess": [], "holdout_guess": [], "val_guess": []}
    for k in range(len(train["files"])):
        bank = train["logits"][k][used]

        def knn(query, leave_out=False, bank=bank):
            return evaluate.probe(
                "knn", bank, y[used], query, len(snap.classes), leave_out
            ).argmax(1)

        guessed["used_guess"].append(knn(bank, leave_out=True))
        guessed["holdout_guess"].append(
            knn(train["logits"][k][held]) if len(held) else torch.empty(0)
        )
        guessed["val_guess"].append(knn(val["logits"][k]))
    torch.save(
        {
            "files": train["files"],
            "rows": val["rows"],
            "used": used,
            "holdout": held,
            **{k: torch.stack(v) if v else torch.empty(0) for k, v in guessed.items()},
        },
        out / "knn.pt",
    )
    (out / "train_logits.pt").unlink()
    (out / "val_logits.pt").unlink()
    return done


def checkpoint_fit(root, run_dir, snap, metric, scoring):
    """Each checkpoint's kNN accuracy on the training images it learnt from (each left out of its
    own vote) and on those it held out, and the metric on val_select, with how many images each is
    of (as analyses.checkpoints)."""
    run_dir = Path(run_dir)
    kept = torch.load(run_dir / "checkpoints/out/knn.pt", weights_only=True)
    y = torch.tensor(train_y(snap))
    labels = labels_of(snap, "val_select")
    index = {c: i for i, c in enumerate(snap.class_ids)}
    items = evalset.items(root)
    keep = [k for k, p in enumerate(kept["rows"]) if items[p][0] == "val_select"]
    vy = torch.tensor([index[labels[items[kept["rows"][k]][1]]] for k in keep])
    log = [
        json.loads(line)
        for line in (run_dir / "work/record/log.jsonl").read_text().splitlines()
    ]
    after = {r["file"]: r["after_steps"] for r in log if r["type"] == "checkpoint"}

    def right(guess, truth):
        return round((guess == truth).double().mean().item(), 4) if len(truth) else None

    rows = [
        {
            "checkpoint": name,
            "after_steps": after.get(name),
            "train_used": right(kept["used_guess"][k], y[kept["used"]]),
            "train_holdout": right(kept["holdout_guess"][k], y[kept["holdout"]]),
            "val_select": {metric: _metric(kept["val_guess"][k][keep], vy, metric)},
        }
        for k, name in enumerate(kept["files"])
    ]
    return {
        "images": {
            "used": len(kept["used"]),
            "holdout": len(kept["holdout"]),
            "val_select": len(vy),
        },
        "checkpoints": rows,
    }


def _metric(guess, y, metric):
    """A checkpoint's metric on val_select from its guesses (accuracy, the mean or the least of
    the classes' recalls)."""
    if metric == "accuracy":
        return round((guess == y).double().mean().item(), 4)
    recalls = [(guess[y == c] == c).double().mean().item() for c in y.unique()]
    value = sum(recalls) / len(recalls) if metric == "macro_recall" else min(recalls)
    return round(value, 4)


def final_score(labels, predictions, classes, scoring):
    """test's score from the labels final_eval.py reads: the evaluator takes class ids."""
    return score(
        predictions,
        {sha: label["label_id"] for sha, label in labels.items()},
        classes,
        scoring,
    )
