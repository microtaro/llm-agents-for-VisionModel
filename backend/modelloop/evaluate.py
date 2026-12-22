"""The evaluator (design §8): scores a worker's predictions against labels it never saw.

Two levels: task metrics (comparable across annotation forms; a scoring's main and watched metrics
come only from here) and form metrics (diagnostics within the form). It takes a scoring's values
and holds none of its own (definition 16): for boxes the overlap a right box needs (iou) and the
score from which a box counts as given (count_score); the classes are the scoring's. Objects
overlap by their boxes, or for regions by their masks (the shape: BOX or MASK, definition 3).
Values read are matched within an image and a field, by their text alone (definition 18)."""

import hashlib
import math
import unicodedata
from pathlib import Path

from scipy.optimize import linear_sum_assignment

from . import masks


class EvalError(ValueError):
    """The predictions do not cover exactly the labelled images."""


def digest():
    """The evaluator's version: the SHA-256 of this file and of the regions' (masks.py)."""
    return hashlib.sha256(
        Path(__file__).read_bytes() + Path(masks.__file__).read_bytes()
    ).hexdigest()


def evaluate(predictions, labels, classes):
    """predictions: [{"sha256", "probs"}] with probs in classes' order; labels: {sha256:
    label_id}; classes: [label_id]. Returns {"task": {...}, "form": {...}}."""
    if not labels:
        raise EvalError("there are no labelled images to score")
    seen = [p["sha256"] for p in predictions]
    if len(seen) != len(set(seen)) or set(seen) != set(labels):
        missing = len(set(labels) - set(seen))
        extra = len(set(seen) - set(labels))
        raise EvalError(f"predictions: {missing} missing, {extra} extra or repeated")
    index = {c: i for i, c in enumerate(classes)}
    n = len(classes)
    confusion = [[0] * n for _ in range(n)]
    for p in predictions:
        if len(p["probs"]) != n:
            raise EvalError(f"a prediction has {len(p['probs'])} classes, expected {n}")
        guess = max(range(n), key=lambda i: p["probs"][i])
        confusion[index[labels[p["sha256"]]]][guess] += 1
    recall = {}
    for c, i in index.items():
        total = sum(confusion[i])
        if total:
            recall[c] = confusion[i][i] / total
    correct = sum(confusion[i][i] for i in range(n))
    return {
        "task": {
            "accuracy": correct / len(predictions),
            "macro_recall": sum(recall.values()) / len(recall),
            "min_class_recall": min(recall.values()),
        },
        "form": {"per_class_recall": recall, "confusion": confusion},
    }


def _iou(a, b):
    """Two boxes (x0, y0, x1, y1): their intersection over their union."""
    w = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    h = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = w * h
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


def _true_boxes(label):
    """A label's objects as (label_id, (x0, y0, x1, y1))."""
    return [
        (
            o["label_id"],
            (
                o["box"][0],
                o["box"][1],
                o["box"][0] + o["box"][2],
                o["box"][1] + o["box"][3],
            ),
        )
        for o in label["objects"]
    ]


# How objects overlap: by their boxes, or by their regions (definition 3).
BOX, MASK = "box", "mask"


def _box_image(p, label):
    truths = _true_boxes(label)
    detected = [(r, tuple(r[:4])) for r in p["boxes"] if r[4] > 0]
    return truths, detected, _iou


def _mask_image(p, label):
    objects = label["objects"]
    overlaps = masks.Overlaps(p["masks"], [o["mask"] for o in objects])
    truths = [(o["label_id"], i) for i, o in enumerate(objects)]
    detected = [(r, i) for i, r in enumerate(p["boxes"]) if r[4] > 0]
    return truths, detected, overlaps.iou


_IMAGE = {BOX: _box_image, MASK: _mask_image}


def image_objects(p, label, shape=BOX):
    """An image's objects to match: its true ones [(label_id, key)], the predicted ones with a
    score [(row, key)] (a row: x0, y0, x1, y1, score, class index) and overlap(predicted key, true
    key), their IoU by the shape."""
    return _IMAGE[shape](p, label)


def assigned(detections, truths, iou, overlap=_iou):
    """Greedy by score, as in VOC: each detection (score, key) takes the unmatched true object of
    its class it overlaps most, by iou or more. [(score, key, the true object's index or None,
    their overlap or None)] in score order. A detection's match depends only on those scored
    above it, so the matches of the detections from any score on are these, narrowed (the score
    from which objects count; the screen's slider, definition 10)."""
    used, out = set(), []
    for score, key in sorted(detections, key=lambda d: -d[0]):
        best, at = iou, None
        for i, t in enumerate(truths):
            if i not in used:
                overlap_i = overlap(key, t)
                if overlap_i >= best:
                    best, at = overlap_i, i
        if at is not None:
            used.add(at)
        out.append((score, key, at, best if at is not None else None))
    return out


def _matches(detections, truths, iou, overlap=_iou):
    """Each detection's (score, hit) in score order (assigned)."""
    return [
        (score, at is not None)
        for score, _key, at, _ in assigned(detections, truths, iou, overlap)
    ]


def _ap(hits, n_true):
    """Average precision, all points interpolated, of (score, hit) pairs against n_true boxes."""
    if n_true == 0:
        return None
    hits = sorted(hits, key=lambda h: -h[0])
    tp = fp = 0
    recalls, precisions = [], []
    for _, hit in hits:
        tp, fp = tp + hit, fp + (not hit)
        recalls.append(tp / n_true)
        precisions.append(tp / (tp + fp))
    for i in range(len(precisions) - 2, -1, -1):
        precisions[i] = max(precisions[i], precisions[i + 1])
    ap, recall_before = 0.0, 0.0
    for recall, precision in zip(recalls, precisions, strict=True):
        ap += (recall - recall_before) * precision
        recall_before = recall
    return ap


def _checked_boxes(predictions, labels, k, shape=BOX):
    seen = [p["sha256"] for p in predictions]
    if not labels:
        raise EvalError("there are no labelled images to score")
    if len(seen) != len(set(seen)) or set(seen) != set(labels):
        missing = len(set(labels) - set(seen))
        extra = len(set(seen) - set(labels))
        raise EvalError(f"predictions: {missing} missing, {extra} extra or repeated")
    for p in predictions:
        for row in p["boxes"]:
            if len(row) != 6 or not 0 <= int(row[5]) < k:
                raise EvalError(
                    f"a box is {row}, not (x0, y0, x1, y1, score, class < {k})"
                )
        if shape == MASK and len(p.get("masks", [])) != len(p["boxes"]):
            raise EvalError(
                f"{len(p['boxes'])} boxes but {len(p.get('masks', []))} regions in an image"
            )


def box_hits(predictions, labels, classes, iou, shape=BOX):
    """Each image's (score, hit) pairs and number of true objects by class: {sha256: {label_id:
    (hits, n_true)}}. An image is matched on its own, so the AP of any set of images, repeated or
    not, is made from these (box_aps) without matching again."""
    _checked_boxes(predictions, labels, len(classes), shape)
    out = {}
    for p in predictions:
        truths, detected, overlap = image_objects(p, labels[p["sha256"]], shape)
        out[p["sha256"]] = {
            c: (
                _matches(
                    [(r[4], key) for r, key in detected if int(r[5]) == c_index],
                    [t[1] for t in truths if t[0] == c],
                    iou,
                    overlap,
                ),
                sum(t[0] == c for t in truths),
            )
            for c_index, c in enumerate(classes)
        }
    return out


def box_aps(images, classes):
    """The AP of each class with a true box, over the images' hits given (box_hits)."""
    ap = {}
    for c in classes:
        hits = [h for one in images for h in one[c][0]]
        n_true = sum(one[c][1] for one in images)
        if n_true:
            ap[c] = _ap(hits, n_true)
    if not ap:
        raise EvalError("no image has a true box")
    return ap


def box_task(ap):
    """The task metrics of the classes' APs: their mean and lowest (definition 19)."""
    return {"map50": sum(ap.values()) / len(ap), "min_class_ap50": min(ap.values())}


def evaluate_boxes(predictions, labels, classes, iou, count_score, shape=BOX):
    """predictions: [{"sha256", "boxes": [[x0, y0, x1, y1, score, class index]]}] (for MASK, also
    "masks": each box's region's RLE); labels: {sha256: {"objects": [{label_id, box: [x, y, w, h]}
    (mask)]}}; classes: [label_id]. The AP at iou of each class with a true object, their mean and
    lowest; at count_score, the mean of each image's |objects given - true objects| (count_error,
    lower is better), each class's found, missed and extra objects and those found in place but
    with another class (definition 16, 19). The overlap is the shape's."""
    hits = box_hits(predictions, labels, classes, iou, shape)
    ap = box_aps(list(hits.values()), classes)
    n_true = {c: sum(one[c][1] for one in hits.values()) for c in classes}
    counts = {c: {"found": 0, "missed": 0, "extra": 0} for c in classes}
    confused = {}  # (true label_id, predicted label_id): boxes in place with the other class
    count_errors = []
    for p in predictions:
        truths, detected, overlap = image_objects(p, labels[p["sha256"]], shape)
        count_errors.append(
            abs(sum(r[4] >= count_score for r, _ in detected) - len(truths))
        )
        for c_index, c in enumerate(classes):
            mine = [t[1] for t in truths if t[0] == c]
            ranked = [(r[4], key) for r, key in detected if int(r[5]) == c_index]
            sure = [(s, key) for s, key in ranked if s >= count_score]
            found = sum(hit for _, hit in _matches(sure, mine, iou, overlap))
            counts[c]["found"] += found
            counts[c]["missed"] += len(mine) - found
            counts[c]["extra"] += len(sure) - found
        sure_all = [(r, key) for r, key in detected if r[4] >= count_score]
        for true_c, t in truths:
            for r, key in sure_all:
                other = classes[int(r[5])]
                if other != true_c and overlap(key, t) >= iou:
                    confused[(true_c, other)] = confused.get((true_c, other), 0) + 1
                    break
    return {
        "task": {**box_task(ap), "count_error": sum(count_errors) / len(count_errors)},
        "form": {
            "per_class_ap50": ap,
            "true_boxes": n_true,
            "at_score": counts,
            "confused": [
                {"true": t, "predicted": p, "boxes": n}
                for (t, p), n in sorted(confused.items())
            ],
        },
    }


# The probe of the features task (definition 17): how the server gives classes to features. In the
# evaluator, so a change of it is a new evaluator version (digest) and runs are not compared across.
KNN_K = 20
KNN_T = 0.07
LINEAR_STEPS = 200
LINEAR_DECAY = 1e-4


def probe(kind, bank, bank_y, query, n_classes, leave_out=False):
    """The class probabilities of the query features, from the bank's features and their class
    indices (definition 17). knn: the KNN_K nearest by cosine similarity, each voting
    exp(similarity / KNN_T) (DINO's weighted kNN); leave_out: the query is the bank itself, and an
    image's own vote is left out. linear: a logistic regression on the features standardised by
    the bank's mean and spread, fitted by L-BFGS from zero. Float tensors [N, D], [N], [M, D]."""
    import torch

    bank, query = bank.double(), query.double()
    y = torch.as_tensor(bank_y, dtype=torch.long)
    if kind == "knn":
        bank_n = torch.nn.functional.normalize(bank, dim=1)
        query_n = torch.nn.functional.normalize(query, dim=1)
        k = min(KNN_K, len(bank) - (1 if leave_out else 0))
        out = []
        for at in range(0, len(query_n), 1000):
            sim = query_n[at : at + 1000] @ bank_n.T
            if leave_out:
                sim[torch.arange(len(sim)), torch.arange(at, at + len(sim))] = -2.0
            top, which = sim.topk(k, dim=1)
            votes = torch.zeros(len(sim), n_classes, dtype=torch.float64)
            votes.scatter_add_(1, y[which], (top / KNN_T).exp())
            out.append(votes / votes.sum(1, keepdim=True))
        return torch.cat(out).float()
    if kind != "linear":
        raise EvalError(f"no probe {kind!r}")
    mean, spread = bank.mean(0), bank.std(0).clamp_min(1e-6)
    x, q = (bank - mean) / spread, (query - mean) / spread
    w = torch.zeros(x.shape[1], n_classes, dtype=torch.float64, requires_grad=True)
    b = torch.zeros(n_classes, dtype=torch.float64, requires_grad=True)
    fit = torch.optim.LBFGS(
        [w, b], max_iter=LINEAR_STEPS, line_search_fn="strong_wolfe"
    )

    def loss():
        fit.zero_grad()
        value = torch.nn.functional.cross_entropy(x @ w + b, y)
        value = value + LINEAR_DECAY * (w**2).sum()
        value.backward()
        return value

    fit.step(loss)
    with torch.no_grad():
        return (q @ w + b).softmax(1).float()


def reconstruction(mses):
    """A split's reconstruction (definition 17), from each image's mean squared error with pixels
    in [0, 1]: their mean, and the mean of each image's PSNR (dB); None without them."""
    if not mses:
        return {"recon_mse": None, "recon_psnr": None}
    psnr = [10 * math.log10(1 / max(m, 1e-10)) for m in mses]
    return {
        "recon_mse": sum(mses) / len(mses),
        "recon_psnr": sum(psnr) / len(psnr),
    }


def normal(text):
    """A value as it is scored (definition 18): Unicode NFKC (full and half width alike), no
    white space, letters in upper case."""
    return "".join(unicodedata.normalize("NFKC", text).split()).upper()


def _edits(a, b):
    """The characters to change, take out or put in to make a into b (Levenshtein)."""
    row = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        before, row[0] = row[0], i
        for j, cb in enumerate(b, 1):
            before, row[j] = (
                row[j],
                min(row[j] + 1, row[j - 1] + 1, before + (ca != cb)),
            )
    return row[-1]


FIELD_COUNTS = ("right", "read", "true", "char_errors", "chars")


def _field(read, true):
    """One image's values of one field, read and true (normal), counted as FIELD_COUNTS: the
    values in both (as many times as in both), those read, those true; the character errors of the
    read values paired with the true ones at the fewest edits, a value left unpaired with all its
    characters wrong; the true characters."""
    right = sum(min(read.count(v), true.count(v)) for v in set(true))
    errors = sum(map(len, read)) + sum(map(len, true))
    if read and true:
        # What pairing saves against leaving both unpaired; never positive, so as many pairs as
        # can be made are made.
        saving = [[_edits(t, r) - len(t) - len(r) for r in read] for t in true]
        rows, cols = linear_sum_assignment(saving)
        errors += sum(saving[i][j] for i, j in zip(rows, cols, strict=True))
    return [right, len(read), len(true), errors, sum(map(len, true))]


def _checked_values(predictions, labels, k):
    seen = [p["sha256"] for p in predictions]
    if not labels:
        raise EvalError("there are no labelled images to score")
    if len(seen) != len(set(seen)) or set(seen) != set(labels):
        missing = len(set(labels) - set(seen))
        extra = len(set(seen) - set(labels))
        raise EvalError(f"predictions: {missing} missing, {extra} extra or repeated")
    for p in predictions:
        for row in p["values"]:
            if len(row) != 3 or not 0 <= int(row[0]) < k or not isinstance(row[1], str):
                raise EvalError(f"a value is {row}, not (field < {k}, text, object)")


def value_hits(predictions, labels, classes):
    """Each image's counts by field (_field) and |objects read - true objects|: {sha256:
    {"fields": {label_id: counts}, "count_error": n}}. An image is scored on its own, so any set of
    images, repeated or not, is scored from these (values_task) without matching again.
    predictions: [{"sha256", "values": [[field index, text, object]], "objects": n}]; labels:
    {sha256: {"objects": [{label_id, text, object}]}} (one entry a value)."""
    _checked_values(predictions, labels, len(classes))
    out = {}
    for p in predictions:
        true = labels[p["sha256"]]["objects"]
        out[p["sha256"]] = {
            "fields": {
                c: _field(
                    [normal(t) for i, t, _ in p["values"] if classes[int(i)] == c],
                    [normal(o["text"]) for o in true if o["label_id"] == c],
                )
                for c in classes
            },
            "count_error": abs(p["objects"] - len({o["object"] for o in true})),
        }
    return out


def values_task(images, classes):
    """The task metrics of images' counts (value_hits' values; definition 18) and each field's
    sums: value_f1 (2 x right / (read + true), over every field), min_field_f1 (the lowest of the
    fields with a true value), cer (character errors / true characters) and count_error (the mean
    of the images'). (task, {label_id: F1}, {label_id: sums})."""
    sums = {
        c: [sum(one["fields"][c][k] for one in images) for k in range(5)]
        for c in classes
    }
    right, read, true, errors, chars = (
        sum(s[k] for s in sums.values()) for k in range(5)
    )
    if not true:
        raise EvalError("no image has a true value")
    f1 = {c: 2 * s[0] / (s[1] + s[2]) for c, s in sums.items() if s[2]}
    task = {
        "value_f1": 2 * right / (read + true),
        "min_field_f1": min(f1.values()),
        "cer": errors / chars,
        "count_error": sum(one["count_error"] for one in images) / len(images),
    }
    return task, f1, sums


def evaluate_values(predictions, labels, classes):
    """The values read scored against the true ones (value_hits, values_task): the task metrics,
    each field's F1 and counts."""
    hits = value_hits(predictions, labels, classes)
    task, f1, sums = values_task(list(hits.values()), classes)
    return {
        "task": task,
        "form": {
            "per_field_f1": f1,
            "fields": {
                c: dict(zip(FIELD_COUNTS, s, strict=True)) for c, s in sums.items()
            },
        },
    }
