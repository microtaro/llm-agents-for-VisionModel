"""What is particular to finding boxes (definition 19): the box's data, the program's contract,
turning the exported model's boxes into scores, and where the score is lost. The names are the task
type's (definition 20, tasks.NAMES). Finding regions (segmentation.py) is this with each object's
region too: the functions take the shape objects overlap by (evaluate.BOX or MASK)."""

import hashlib
import json
from bisect import bisect_left
from pathlib import Path

import numpy
import torch
from PIL import Image

from . import evalset, evaluate, learning, masks, models, runner, shelf, snapshot
from .evaluate import BOX, MASK

FORM = snapshot.BOXES
KIND = "detection"
METRICS = ("map50", "min_class_ap50")
# Watched beside the main metric only: lower is better, so never the one trials are compared by.
WATCHED = ("count_error",)
# A scoring's own values for boxes and their defaults (scorings): a box is right when it overlaps a
# true box of its scoring class this much, and counts as given from this score on.
SCORING = {"iou": 0.5, "count_score": 0.5}
# The task's basic figures of the data and results tabs (figures.py makes them), what the classes
# figure counts, and the evaluation's value of each class with its axis (the by_class figure).
FIGURES = {
    "data": (
        "data_classes",
        "data_samples",
        "data_box_sizes",
        "data_box_aspects",
        "data_box_places",
        "data_same_look",
    ),
    "results": (
        "trials_map",
        "trials_usage",
        "trials_curve",
        "trials_training",
        "trial_fit",
        "trial_found",
        "trial_by_size",
        "trial_box_errors",
        "trial_overlaps",
        "trial_pr",
        "trial_by_class",
        "trials_by_class",
        "trial_mistakes",
    ),
}
COUNTED = "objects"
CLASS_AXIS = "class"  # what its classes are called on a figure's axis
PER_CLASS = ("per_class_ap50", "ap50")

MAX_BOXES = 300


def contract(db):
    """The task's contract, with the shelf as it is now (shelf.of_task)."""
    return f"""\
The problem is finding objects: each image holds zero or more objects, each a box (x0, y0, x1, y1
in the image's pixels) and a class. You write complete training programs, one per trial. The
server runs your program in a sandbox, takes the one model it exports, predicts held-out
validation images with that model, measures the model, and scores it: the average precision of
each class at IoU 0.5 (a box counts when it overlaps a true box of its class by half or more), their
mean (map50) and the lowest (min_class_ap50). Everything inside the program is your choice: the
architecture, pretrained weights or not, the training recipe, augmentation, synthetic images, and so
on. The server measures the model on one image on the machine the run is on: its GPU when it has
one, else its CPU with the app's training threads (latency_ms: the median of up to 20 runs after
3 to warm up, stopping after 10 s of them), and the memory it takes (memory_mb: on a GPU the
growth of its allocated memory, on a CPU of the process's peak RSS), with the machine's spec.
A model over a limit does not count, however good its metric.

The sandbox
- {models.PACKAGES}.
  No other packages and no internet. OMP_NUM_THREADS is set to the app's training threads.
- /data/train.pt: torch.load gives {{"images": [uint8 [3, H, W] RGB], "boxes": [float [n, 4] x0, y0,
  x1, y1 in pixels], "labels": [int64 [n] class index], "classes": [names]}}, one entry per image (n
  may be 0). There are no validation labels: to choose settings inside your program, split train.
- Pretrained weights are cached for these models (TORCH_HOME and HF_HOME are set; nothing is
  downloaded): the COCO detector to fine-tune as a whole (give it a box predictor for these
  classes), the others as backbones (ImageNet classifiers, and encoders learnt without labels as DINOv3:
  a ViT gives one map, so build the levels a detector needs from it).
{models.prompted("detector")} Each line gives
  the parameters and the weights' published number:
{models.weights_text(shelf.of_task(db, KIND))}
{models.LIMITS}

Every trial's program trains a model: its LightningModule with the weights the record keeps
(below). The server predicts each image alone with its predict_step(batch, batch_idx): batch is a
list of one image, float [3, H, W] = pixels / 255 (RGB) at its own size; return a list with one
dict for it, as torchvision's detection models give: {{"boxes": float [n, 4] x0, y0, x1, y1 in
the image's pixels, "scores": float [n] in [0, 1], "labels": int64 [n] class index as
/data/train.pt's classes}}, n as many boxes as it found (torchvision's detection models count
their labels from 1 with 0 the background: take 1 off). The server keeps the image's {MAX_BOXES}
best. Your program's own predictions are not used.

{models.TRAINING}
After the run, the server finds boxes with each
checkpoint in up to {FIT_IMAGES} of the training images used and {FIT_IMAGES} of those held out,
and in val_select (the map50 on the images used and those held out says learning too little from
too much), then deletes the checkpoints. A program
that does not import record is not run, and a model whose records are missing or broken ({models.RECORDS}) does not count, however good.

Past runs, read-only for any program: /runs/NN (NN = a trial's number, two digits) holds its
program.py and record/ (log.jsonl, one JSON object per line with its "type").
"""


BOXEVAL = Path(__file__).with_name("boxeval_det.py")


def write_box_data(root, snap, seed, shape=BOX):
    """The box's data, once: the training images with their boxes (for MASK also each object's
    region, bool [n, H, W]), and the evaluation images of every split mixed in one order without
    labels (the order is kept outside the box). Each image is predicted at its own size
    (boxeval_det.py)."""
    root = Path(root)
    if evalset.written(root):
        return
    (root / "data" / "torch").mkdir(parents=True)  # the mount point of the weights
    (root / "eval").mkdir()
    index = {c["label_id"]: i for i, c in enumerate(snap.classes)}
    train = snap.rows("train")
    images, boxes, labels, regions = [], [], [], []
    for r in train:
        images.append(snapshot.picture(snap.dir, r["sha256"]))
        objects = r["label"]["objects"]
        boxes.append(
            torch.tensor(
                [[x, y, x + w, y + h] for x, y, w, h in (o["box"] for o in objects)],
                dtype=torch.float32,
            ).reshape(-1, 4)
        )
        labels.append(
            torch.tensor([index[o["label_id"]] for o in objects], dtype=torch.int64)
        )
        if shape == MASK:
            _, height, width = images[-1].shape
            regions.append(
                torch.from_numpy(
                    numpy.stack([masks.decode(o["mask"]) for o in objects])
                    if objects
                    else numpy.zeros((0, height, width), dtype=bool)
                )
            )
    torch.save(
        {
            "images": images,
            "boxes": boxes,
            "labels": labels,
            **({"masks": regions} if shape == MASK else {}),
            "classes": [c["name"] for c in snap.classes],
        },
        root / "data" / "train.pt",
    )
    items = evalset.order(snap, seed)
    torch.save(
        [snapshot.picture(snap.dir, sha) for _, sha in items],
        root / "eval" / "images.pt",
    )
    evalset.keep(root, items)


def eval_args(root, n_classes):
    """What boxeval_det.py is told beyond the model, the images, the out dir and the threads:
    the classes and the most boxes kept of an image."""
    return [str(n_classes), str(MAX_BOXES)]


def data_counts(rows, names):
    """A split's objects by class and its images with none, as the worker and the person see the
    data."""
    counts = {}
    for r in rows:
        for o in r["label"]["objects"]:
            counts[names[o["label_id"]]] = counts.get(names[o["label_id"]], 0) + 1
    return {
        "objects_by_class": counts,
        "images_without_objects": sum(not r["label"]["objects"] for r in rows),
    }


def labels_of(snap, split):
    return {r["sha256"]: r["label"] for r in snap.rows(split)}


def _found(folder, shas, shape):
    """The boxes the evaluation box wrote into folder (boxes.pt; for MASK also each box's region,
    masks.pt), the images in shas' order."""
    found = torch.load(Path(folder) / "boxes.pt", weights_only=True)
    if shape == BOX:
        return [
            {"sha256": sha, "boxes": boxes.tolist()}
            for sha, boxes in zip(shas, found, strict=True)
        ]
    regions = torch.load(Path(folder) / "masks.pt", weights_only=True)
    return [
        {"sha256": sha, "boxes": boxes.tolist(), "masks": mine}
        for sha, boxes, mine in zip(shas, found, regions, strict=True)
    ]


def predictions(out, items, snap, shape=BOX):
    """The run's boxes by split, from what the server measured in the box."""
    preds = {s: [] for s in evalset.SPLITS}
    found = _found(Path(out) / "eval" / "out", [sha for _, sha in items], shape)
    for (split, _), p in zip(items, found, strict=True):
        preds[split].append(p)
    return preds


def score(preds, labels, classes, scoring, shape=BOX):
    """The predictions scored by the scoring's values (scorings: iou, count_score)."""
    return evaluate.evaluate_boxes(
        preds, labels, classes, scoring["iou"], scoring["count_score"], shape
    )


def watched(out, shas, snap, shape=BOX):
    """An epoch's watch predictions (watch.py), the images in shas' order."""
    return _found(out, shas, shape)


def put_together(preds, to, k):
    """Boxes of the run's classes as another scoring's classes (to: the run's class index to the
    other's; k unused, the boxes keep their places and scores)."""
    return [
        {**p, "boxes": [[*b[:5], to[int(b[5])]] for b in p["boxes"]]} for p in preds
    ]


def guesses(out, items, snap, shape=BOX):
    """val_select's boxes of a run by image, for comparing runs image by image."""
    return {p["sha256"]: p for p in predictions(out, items, snap, shape)["val_select"]}


def _ranked(hits, shas, classes):
    """The objects given over the images, by class, the most sure first, as arrays for resampling
    (paired): the image each is of, whether it is a hit (evaluate.box_hits' matching), and each
    image's true objects."""
    out = {}
    for c in classes:
        image, score, hit = [], [], []
        n_true = numpy.zeros(len(shas))
        for i, sha in enumerate(shas):
            pairs, n = hits[sha][c]
            n_true[i] = n
            for s, h in pairs:
                image.append(i)
                score.append(s)
                hit.append(h)
        order = numpy.argsort(-numpy.asarray(score, dtype=float), kind="stable")
        out[c] = (
            numpy.asarray(image, dtype=numpy.int64)[order],
            numpy.asarray(hit, dtype=float)[order],
            n_true,
        )
    return out


def _taken_ap(image, hit, n_true, times):
    total = float(times @ n_true)
    if total == 0:
        return None
    weight = times[image]
    kept = weight > 0
    weight, hit = weight[kept], hit[kept]
    if not len(weight):
        return 0.0
    tp = numpy.cumsum(weight * hit)
    fp = numpy.cumsum(weight * (1.0 - hit))
    recall = tp / total
    precision = tp / (tp + fp)
    best_after = numpy.maximum.accumulate(precision[::-1])[::-1]
    return float(numpy.sum(numpy.diff(recall, prepend=0.0) * best_after))


def paired(a, b, labels, classes, metric, scoring, reps=300, shape=BOX):
    shas = sorted(labels)
    hits_a = [
        evaluate.box_hits(
            [run[sha] for sha in shas], labels, classes, scoring["iou"], shape
        )
        for run in a
    ]
    hits_b = [
        evaluate.box_hits(
            [run[sha] for sha in shas], labels, classes, scoring["iou"], shape
        )
        for run in b
    ]

    def value(hits, chosen):
        try:
            return evaluate.box_task(
                evaluate.box_aps([hits[s] for s in chosen], classes)
            )[metric]
        except evaluate.EvalError:  # a resample with no true box of any class
            return None

    def taken(ranked, times):
        aps = {
            c: ap for c in classes if (ap := _taken_ap(*ranked[c], times)) is not None
        }
        return evaluate.box_task(aps)[metric] if aps else None

    def mean(values):
        return None if None in values else sum(values) / len(values)

    # The difference itself by the evaluator, exactly as the runs were scored.
    whole = mean([value(h, shas) for h in hits_a]) - mean(
        [value(h, shas) for h in hits_b]
    )
    ranked_a = [_ranked(h, shas, classes) for h in hits_a]
    ranked_b = [_ranked(h, shas, classes) for h in hits_b]
    rng = numpy.random.default_rng(0)
    diffs = []
    for _ in range(reps):
        times = numpy.bincount(
            rng.integers(0, len(shas), len(shas)), minlength=len(shas)
        ).astype(float)
        runs_a = rng.integers(0, len(ranked_a), len(ranked_a))
        runs_b = rng.integers(0, len(ranked_b), len(ranked_b))
        va = mean([taken(ranked_a[k], times) for k in runs_a])
        vb = mean([taken(ranked_b[k], times) for k in runs_b])
        if va is not None and vb is not None:
            diffs.append(va - vb)
    diffs.sort()
    lo, hi = diffs[int(0.025 * len(diffs))], diffs[int(0.975 * len(diffs)) - 1]
    return {
        "diff": round(whole, 4),
        "interval95": [round(lo, 4), round(hi, 4)],
        "beyond_error": lo > 0 or hi < 0,
        "runs": [len(a), len(b)],
    }


def loss_facts(task, form, classes, names, metric, scoring):
    """Where the metric is lost, as facts: (key, item, text, objects, values), the largest first.
    `gain` is the most the metric comes back if that class's AP were 1."""
    ap = form["per_class_ap50"]
    with_boxes = [c for c in classes if c in ap]
    lost = 1 - task[metric]
    out = []
    for c in sorted(with_boxes, key=lambda c: ap[c]):
        name = names[classes.index(c)]
        counts = form["at_score"][c]
        if metric == "map50":
            gain = (1 - ap[c]) / len(with_boxes)
        else:  # min_class_ap50: only the lowest class moves it
            gain = (1 - ap[c]) if ap[c] == task[metric] else 0.0
        out.append(
            (
                f"class.{name}",
                f"{name} の失点",
                (
                    f"{name} AP {ap[c]:.4f}（物 {form['true_boxes'][c]} 個、点数 {scoring['count_score']} 以上で"
                    f"見逃し {counts['missed']}、余計な検出 {counts['extra']}）。AP が 1 になると最大 +{gain:.4f}"
                ),
                form["true_boxes"][c],
                {
                    "class": name,
                    "ap50": ap[c],
                    "recall": counts["found"] / form["true_boxes"][c],
                    "wrong": counts["missed"],
                    "extra": counts["extra"],
                    "gain": gain,
                    "share": gain / lost if lost > 0 else 0.0,
                },
            )
        )
    out.sort(key=lambda f: -f[4]["gain"])
    for c in form["confused"]:
        true, predicted = (names[classes.index(c[k])] for k in ("true", "predicted"))
        out.append(
            (
                f"confuse.{true}.{predicted}",
                "取り違え",
                f"{true} の物を位置は合うが {predicted} と検出 {c['boxes']} 個",
                c["boxes"],
                {"boxes_wrong": c["boxes"]},
            )
        )
    return out


def _true(label, names, shape=BOX):
    """A label's boxes to draw: (x0, y0, x1, y1) in the image's pixels, with the class's name (for
    MASK, with its region to paint: masks.picture)."""
    return [
        {
            "box": [
                o["box"][0],
                o["box"][1],
                o["box"][0] + o["box"][2],
                o["box"][1] + o["box"][3],
            ],
            "label": names[o["label_id"]],
            "kind": "true",
            **({"mask": masks.picture(o["mask"])} if shape == MASK else {}),
        }
        for o in label["objects"]
    ]


def _size(snap, sha):
    with Image.open(Path(snap.dir) / "images" / f"{sha}.png") as image:
        return list(image.size)


def samples(snap, label, per_class, shape=BOX):
    """Training images holding each class (one class when named), class by class, with their true
    boxes drawn (truth_image); an image is shown once, under the first class it is chosen for."""
    names = {c["label_id"]: c["name"] for c in snap.classes}
    shown, images, taken = {}, [], set()
    for name in [c["name"] for c in snap.classes]:
        if label not in (None, name):
            continue
        for row in snap.rows("train"):
            held = {names[o["label_id"]] for o in row["label"]["objects"]}
            if (
                name not in held
                or row["sha256"] in taken
                or shown.get(name, 0) >= per_class
            ):
                continue
            shown[name] = shown.get(name, 0) + 1
            taken.add(row["sha256"])
            images.append(truth_image(snap, row, shape))
    return images


def truth_image(snap, row, shape=BOX):
    names = {c["label_id"]: c["name"] for c in snap.classes}
    return {
        "sha": row["sha256"],
        "caption": {
            "actual": _tally(names[o["label_id"]] for o in row["label"]["objects"])
        },
        "size": _size(snap, row["sha256"]),
        "boxes": _true(row["label"], names, shape),
    }


# The size bands of a true box, by its area in the image's pixels (COCO's: small under 32 x 32,
# large over 96 x 96).
SIZES = {"small": (0, 32**2), "medium": (32**2, 96**2), "large": (96**2, float("inf"))}


def size_of(obj):
    """The size band of a true object (box [x, y, w, h])."""
    area = obj["box"][2] * obj["box"][3]
    return next(band for band, (lo, hi) in SIZES.items() if lo <= area < hi)


def by_size(preds, labels, classes, scoring, shape=BOX):
    """The true boxes of each size band, found and missed at the score: each band's true boxes
    alone scored by the evaluator (a box of another band is left out, as COCO's area ranges
    leave it out), so the matching is the evaluator's own. A band with no true box says 0."""
    out = {}
    for band in SIZES:
        kept = {
            sha: {"objects": [o for o in label["objects"] if size_of(o) == band]}
            for sha, label in labels.items()
        }
        true = sum(len(label["objects"]) for label in kept.values())
        if not true:
            out[band] = {"true": 0, "found": 0, "missed": 0}
            continue
        counts = score(preds, kept, classes, scoring, shape)["form"][
            "at_score"
        ].values()
        out[band] = {
            "true": true,
            "found": sum(c["found"] for c in counts),
            "missed": sum(c["missed"] for c in counts),
        }
    return out


# The true boxes' sizes (the square root of the area, px) and shapes (width over height), in bins
# that hold COCO's size bands' bounds (32, 96).
SIDE_BINS = (16, 32, 64, 96, 128, 256)
ASPECT_BINS = (0.25, 0.5, 1, 2, 4)
PLACE_BINS = 8  # the image cut into 8 x 8 for where the boxes' centers are


def _bin(value, bounds):
    return next((i for i, b in enumerate(bounds) if value < b), len(bounds))


def box_shapes(snap, sizes, splits=("train", "val_select")):
    """The true boxes of each split: how many in each size bin and aspect bin, and where their
    centers are on an 8 x 8 grid of the image (train and val_select together; sizes: each
    image's (width, height) by its sha). The data's own view of the boxes (D3)."""
    side = {s: [0] * (len(SIDE_BINS) + 1) for s in splits}
    aspect = {s: [0] * (len(ASPECT_BINS) + 1) for s in splits}
    places = [[0] * PLACE_BINS for _ in range(PLACE_BINS)]
    for split in splits:
        for row in snap.rows(split):
            width, height = sizes[row["sha256"]]
            for obj in row["label"]["objects"]:
                x, y, w, h = obj["box"]
                side[split][_bin((w * h) ** 0.5, SIDE_BINS)] += 1
                if h > 0:
                    aspect[split][_bin(w / h, ASPECT_BINS)] += 1
                cx = min(PLACE_BINS - 1, int((x + w / 2) / width * PLACE_BINS))
                cy = min(PLACE_BINS - 1, int((y + h / 2) / height * PLACE_BINS))
                places[max(cy, 0)][max(cx, 0)] += 1
    return {"side": side, "aspect": aspect, "places": places}


def threshold_counts(
    preds,
    labels,
    classes,
    iou,
    thresholds,
    shape=BOX,
    *,
    max_missed=None,
    max_extra=None,
):
    """Selection counts for alternative score cutoffs. Match once, as in the
    scorer. A lower-scored prediction cannot change an earlier assignment.
    For a limit, use all scores, including ties, even between displayed points.
    Only counts and the bounds leave this function.
    """
    hits = evaluate.box_hits(preds, labels, classes, iou, shape)
    right, wrong = [], []
    truth = 0
    for image in hits.values():
        for matches, count in image.values():
            truth += count
            for score, hit in matches:
                (right if hit else wrong).append(score)
    right.sort()
    wrong.sort()
    values = []
    for cutoff in thresholds:
        found = len(right) - bisect_left(right, cutoff)
        extra = len(wrong) - bisect_left(wrong, cutoff)
        values.append(
            {"cutoff": cutoff, "found": found, "missed": truth - found, "extra": extra}
        )
    out = {"points": values}
    if max_missed is not None or max_extra is not None:
        # A score equal to the cutoff is included. Keep the last required
        # hit (inclusive) and exclude the first excess false positive.
        need = truth - max_missed if max_missed is not None else 0
        upper = 1.0 if need <= 0 else right[-need] if need <= len(right) else None
        lower = (
            wrong[-1 - max_extra]
            if max_extra is not None and len(wrong) > max_extra
            else None
        )
        out["bounds"] = {"gt": lower, "le": upper}
    return out


def pr_curves(preds, labels, classes, scoring, shape=BOX):
    """Each class's precision at each recall on val_select, the evaluator's own matching
    (evaluate.box_hits) taken in score order: the curve whose area is the class's AP."""
    hits = evaluate.box_hits(preds, labels, classes, scoring["iou"], shape)
    out = {}
    for c in classes:
        pairs = sorted(
            (h for one in hits.values() for h in one[c][0]), key=lambda h: -h[0]
        )
        n_true = sum(one[c][1] for one in hits.values())
        if not n_true:
            continue
        tp = fp = 0
        points = []
        for _, hit in pairs:
            tp, fp = tp + hit, fp + (not hit)
            points.append((tp / n_true, tp / (tp + fp)))
        out[c] = points
    return out


ERROR_KINDS = (
    "classification",
    "localization",
    "both",
    "duplicate",
    "background",
    "missed",
)
NEAR_IOU = 0.1  # TIDE's background threshold: a box under it touches no true box


def judged(p, label, classes, iou, shape=BOX):
    """One image's objects as the evaluator assigned them (evaluate.assigned, class by class).
    Each true object: the score from which an object given finds it (None: none does) and their
    overlap. Each object given, as image_objects gives them (row, key): hit, or why not as TIDE
    sorts it (over the iou with a true object of its class found already by one scored higher:
    duplicate; with one of another class: classification; of its class under the iou and over
    NEAR_IOU: localization; of another class so: both; touching none: background), with the
    overlap it is judged by. An object's match depends only on those scored above it, so the
    objects from any score on are these, narrowed (error_kinds, overlaps and the screen's slider
    count from here)."""
    truths, detected, overlap = evaluate.image_objects(p, label, shape)
    found = [{"at": None, "overlap": None} for _ in truths]
    given = {}
    for c_index, c in enumerate(classes):
        mine = [i for i, t in enumerate(truths) if t[0] == c]
        ranked = [
            (r[4], k) for k, (r, _) in enumerate(detected) if int(r[5]) == c_index
        ]
        for score, k, at, value in evaluate.assigned(
            ranked,
            [truths[i][1] for i in mine],
            iou,
            lambda k, t: overlap(detected[k][1], t),
        ):
            if at is not None:
                found[mine[at]] = {"at": score, "overlap": value}
                given[k] = ("hit", value)
    out = []
    for k, (r, key) in enumerate(detected):
        if k not in given:
            its = classes[int(r[5])]
            values = [(overlap(key, t[1]), t[0] == its) for t in truths]
            same = max((v for v, mine in values if mine), default=0.0)
            any_ = max((v for v, _ in values), default=0.0)
            if same >= iou:
                given[k] = ("duplicate", same)
            elif any_ >= iou:
                given[k] = ("classification", any_)
            elif same >= NEAR_IOU:
                given[k] = ("localization", same)
            elif any_ >= NEAR_IOU:
                given[k] = ("both", any_)
            else:
                given[k] = ("background", any_)
        out.append((r, key, *given[k]))
    return found, out


def error_kinds(preds, labels, classes, scoring, shape=BOX):
    """The objects given at the score by kind of error (judged; the hits are not counted), and
    the true objects none of them finds (missed)."""
    count = {k: 0 for k in ERROR_KINDS}
    for p in preds:
        found, given = judged(p, labels[p["sha256"]], classes, scoring["iou"], shape)
        for r, _key, kind, _ in given:
            if kind != "hit" and r[4] >= scoring["count_score"]:
                count[kind] += 1
        count["missed"] += sum(
            f["at"] is None or f["at"] < scoring["count_score"] for f in found
        )
    return count


OVERLAP_STEP = 0.05  # the overlaps figure's bins


def overlaps(preds, labels, classes, scoring, shape=BOX):
    """How well the objects given at the score are placed (judged): the overlap of each hit with
    the true object it found, and of each localization error (of its class, too poorly placed to
    count) with its true object, counted in bins OVERLAP_STEP wide from NEAR_IOU on: {kind: {the
    bin's lower end: objects}}."""
    lows = [
        round(k * OVERLAP_STEP, 2)
        for k in range(round(NEAR_IOU / OVERLAP_STEP), round(1 / OVERLAP_STEP))
    ]
    count = {kind: dict.fromkeys(lows, 0) for kind in ("hit", "localization")}
    for p in preds:
        _, given = judged(p, labels[p["sha256"]], classes, scoring["iou"], shape)
        for r, _key, kind, value in given:
            if kind in count and r[4] >= scoring["count_score"]:
                count[kind][max(v for v in lows if v <= value + 1e-9)] += 1
    return count


def _visible(b, snap):
    return b[4] > 0 and b[4] >= snap.scoring["count_score"]


def _errors(p, label, snap, shape):
    """One image's boxes missed and extra at the score (the scoring's count_score)."""
    if not label["objects"]:
        # AP is undefined on a background-only image. All detections count as extra.
        return sum(_visible(b, snap) for b in p["boxes"])
    one = score([p], {p["sha256"]: label}, snap.class_ids, snap.scoring, shape)
    return sum(c["missed"] + c["extra"] for c in one["form"]["at_score"].values())


def candidate_key(p, b, k):
    """Only identical geometry and class identify a candidate. A judgement
    carries a mask index for regions but just the coordinates for boxes."""
    key = (int(b[5]), *map(float, b[:4]))
    if "masks" in p:
        rle = p["masks"][k]
        key += (tuple(rle["size"]), tuple(rle["counts"]))
    return key


def candidate_token(key):
    """Opaque key for one geometry, class and mask within an image."""
    return hashlib.sha256(repr(key).encode()).hexdigest()[:20]


def image_summary(p, label, snap, shape=BOX):
    """The same boxes as in the image. Keep each score with its object when sorting."""
    outputs = []
    for k, b in enumerate(p["boxes"]):
        if not _visible(b, snap):
            continue
        outputs.append((candidate_key(p, b, k), b[4]))
    return _errors(p, label, snap, shape), sorted(outputs)


def draw_result(p, label, snap, shape=BOX, *, matched_scores=False):
    """A visible prediction's judgement must be taken before rounding its score."""
    found, given = judged(p, label, snap.class_ids, snap.scoring["iou"], shape)
    truth = [
        "missed"
        if f["at"] is None or f["at"] < snap.scoring["count_score"]
        else "found"
        for f in found
    ]
    guesses = [(row, i, kind) for row, i, kind, _ in given if _visible(row, snap)]
    errors = truth.count("missed") + sum(kind != "hit" for _, _, kind in guesses)
    result = _drawn(p, label, snap, shape, errors)
    for box, mark, match in zip(
        result["boxes"][: len(truth)], truth, found, strict=True
    ):
        box["mark"] = mark
        if matched_scores:
            box["found_at"] = match["at"]
    for box, (row, i, kind) in zip(result["boxes"][len(truth) :], guesses, strict=True):
        box["mark"] = "hit" if kind == "hit" else "wrong"
        box["judged"] = kind
        box["score"] = row[4]
        if matched_scores:
            box["candidate"] = candidate_token(candidate_key(p, row, i))
    return result


def _drawn(p, label, snap, shape, errors):
    """One image of a run as a person sees it: the classes there and those given at the score, by
    name, the most sure box's score, its errors (_errors), and the true boxes and those given at
    the score to draw."""
    names = {c["label_id"]: c["name"] for c in snap.classes}
    order = snap.class_ids
    sure = [(b, k) for k, b in enumerate(p["boxes"]) if _visible(b, snap)]
    return {
        "sha": p["sha256"],
        "actual": _tally(names[o["label_id"]] for o in label["objects"]),
        "predicted": _tally(names[order[int(b[5])]] for b, _ in sure),
        "confidence": max((b[4] for b in p["boxes"]), default=0.0),
        "errors": errors,
        "size": _size(snap, p["sha256"]),
        "boxes": _true(label, names, shape)
        + [
            {
                "box": b[:4],
                "label": names[order[int(b[5])]],
                "kind": "predicted",
                "score": round(b[4], 3),
                **({"mask": masks.picture(p["masks"][k])} if shape == MASK else {}),
            }
            for b, k in sure
        ],
    }


def image_result(out, items, snap, sha, shape=BOX):
    labels = labels_of(snap, "val_select")
    if sha not in labels:
        return None
    p = next(
        p
        for p in predictions(out, items, snap, shape)["val_select"]
        if p["sha256"] == sha
    )
    return draw_result(p, labels[sha], snap, shape)


def one_image(out, items, snap, sha, shape=BOX):
    """One val_select image of a run, for a person to look at (the figure image): its true
    objects, each with the score from which it is found; every object given (score over 0), the
    most sure first, with how it is judged (judged). None when the image is not val_select's."""
    labels = labels_of(snap, "val_select")
    if sha not in labels:
        return None
    names = {c["label_id"]: c["name"] for c in snap.classes}
    order = snap.class_ids
    p = next(
        p
        for p in predictions(out, items, snap, shape)["val_select"]
        if p["sha256"] == sha
    )
    found, given = judged(p, labels[sha], order, snap.scoring["iou"], shape)

    def sure(value):
        return None if value is None else round(value, 3)

    return {
        "sha": sha,
        "size": _size(snap, sha),
        "truths": [
            {**drawn, "found_at": sure(f["at"]), "overlap": sure(f["overlap"])}
            for drawn, f in zip(_true(labels[sha], names, shape), found, strict=True)
        ],
        "given": [
            {
                "box": r[:4],
                "label": names[order[int(r[5])]],
                "kind": "predicted",
                "score": sure(r[4]),
                "judged": kind,
                "overlap": sure(value),
                **({"mask": masks.picture(p["masks"][key])} if shape == MASK else {}),
            }
            for r, key, kind, value in sorted(given, key=lambda g: -g[0][4])
        ],
    }


def mistaken(out, items, snap, limit=24, start=0, label=None, size=None, shape=BOX):
    """val_select's images with the most boxes missed or extra at the score, for a person only,
    from the start-th on (of the images with a true box of one class, or of one size band, when
    named): the classes there are and those found, by name, and the most sure box's score; with
    the true boxes and the predicted ones at the score to draw (_drawn). total: how many there
    are."""
    names = {c["label_id"]: c["name"] for c in snap.classes}
    labels = labels_of(snap, "val_select")
    wrong = []
    for p in predictions(out, items, snap, shape)["val_select"]:
        errors = _errors(p, labels[p["sha256"]], snap, shape)
        if errors:
            wrong.append((errors, p))
    wrong.sort(key=lambda x: -x[0])
    if label is not None or size is not None:
        wrong = [
            (errors, p)
            for errors, p in wrong
            if any(
                (label is None or names[o["label_id"]] == label)
                and (size is None or size_of(o) == size)
                for o in labels[p["sha256"]]["objects"]
            )
        ]
    return {
        "total": len(wrong),
        "examples": [
            draw_result(p, labels[p["sha256"]], snap, shape)
            for _, p in wrong[start : start + limit]
        ],
        "order": "errors",
    }


def _tally(found):
    counted = {}
    for name in found:
        counted[name] = counted.get(name, 0) + 1
    return " ".join(f"{name}×{n}" for name, n in sorted(counted.items())) or "-"


FIT_METRIC = "map50"  # what a checkpoint is measured by on the training images
FIT_IMAGES = 500


def _start(record):
    """The records' start: the training images the program used and those it held out."""
    log = (Path(record) / "log.jsonl").read_text().splitlines()
    return next(r for r in map(json.loads, log) if r["type"] == "start")


def fit_rows(start):

    def first(ids):
        ranked = sorted(ids, key=lambda i: hashlib.sha256(str(i).encode()).digest())
        return ranked[:FIT_IMAGES]

    return sorted(first(start["used"]) + first(start["holdout"]))


def predict_checkpoints(
    var,
    root,
    record,
    ck,
    rows,
    threads,
    seconds,
    snap,
    stop=None,
    machine=None,
    args=None,
):
    return runner.predict_checkpoint_boxes(
        var,
        root,
        record,
        ck,
        rows,
        fit_rows(_start(record)),
        threads,
        seconds,
        BOXEVAL,
        args or eval_args(root, len(snap.class_ids)),
        stop=stop,
        machine=machine,
    )


def _map50(found, labels, classes, scoring, shape=BOX):
    """The map50 of the objects found ({key: prediction}) against labels, None when no image of
    them has a true object."""
    preds = [{**p, "sha256": key} for key, p in found.items()]
    try:
        hits = evaluate.box_hits(preds, labels, classes, scoring["iou"], shape)
        return round(
            evaluate.box_task(evaluate.box_aps(list(hits.values()), classes))["map50"],
            4,
        )
    except evaluate.EvalError:
        return None


def checkpoint_fit(root, run_dir, snap, metric, scoring, shape=BOX):
    labels, classes = labels_of(snap, "val_select"), snap.class_ids
    run_dir = Path(run_dir)
    kept = torch.load(run_dir / "checkpoints/out/ckpt_boxes.pt", weights_only=True)
    # Only the images measured are read (a COCO train.pt is 10 GB).
    train = torch.load(Path(root) / "data" / "train.pt", weights_only=True, mmap=True)
    log = [
        json.loads(line)
        for line in (run_dir / "work/record/log.jsonl").read_text().splitlines()
    ]
    start = next(r for r in log if r["type"] == "start")
    after = {r["file"]: r["after_steps"] for r in log if r["type"] == "checkpoint"}
    measured = set(fit_rows(start))
    used = [i for i in start["used"] if i in measured]
    held = [i for i in start["holdout"] if i in measured]
    truth = {
        i: {
            "objects": [
                {
                    "label_id": classes[int(c)],
                    "box": [x0, y0, x1 - x0, y1 - y0],
                    **(
                        {"mask": masks.encode(train["masks"][i][j].numpy())}
                        if shape == MASK
                        else {}
                    ),
                }
                for j, ((x0, y0, x1, y1), c) in enumerate(
                    zip(
                        train["boxes"][i].tolist(),
                        train["labels"][i].tolist(),
                        strict=True,
                    )
                )
            ]
        }
        for i in measured
    }
    items = evalset.items(root)
    keep = [k for k, p in enumerate(kept["rows"]) if items[p][0] == "val_select"]
    shas = [items[kept["rows"][k]][1] for k in keep]
    rows = []

    def one(found, regions, i):
        return {
            "boxes": found[i].tolist(),
            **({"masks": regions[i]} if shape == MASK else {}),
        }

    def part(found, regions, ids):
        return _map50(
            {f"t{i}": one(found, regions, i) for i in ids},
            {f"t{i}": truth[i] for i in ids},
            classes,
            scoring,
            shape,
        )

    regions = (
        (kept["train_masks"], kept["val_masks"])
        if shape == MASK
        else ([None] * len(kept["files"]),) * 2
    )
    for name, by_train, by_val, train_regions, val_regions in zip(
        kept["files"], kept["train"], kept["val"], *regions, strict=True
    ):
        val = [
            {"sha256": sha, **one(by_val, val_regions, k)}
            for sha, k in zip(shas, keep, strict=True)
        ]
        selected = score(val, {s: labels[s] for s in shas}, classes, scoring, shape)
        rows.append(
            {
                "checkpoint": name,
                "after_steps": after.get(name),
                "train_used": part(by_train, train_regions, used),
                "train_holdout": (
                    part(by_train, train_regions, held) if held else None
                ),
                "val_select": {
                    metric: round(selected["task"][metric], 4),
                    "counts": learning.detection_counts(selected["form"]),
                },
            }
        )
    return {
        "images": {"used": len(used), "holdout": len(held), "val_select": len(shas)},
        "checkpoints": rows,
    }


def final_score(labels, predictions, classes, scoring, shape=BOX):
    """test's score from the labels final_eval.py reads."""
    return score(predictions, labels, classes, scoring, shape)
