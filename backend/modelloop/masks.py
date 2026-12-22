"""An object's region (definition 3) as COCO keeps it uncompressed: {"size": [height, width],
"counts": run lengths}, the pixels counted down each column from the left (column-major), the first
run the background's (0 when the region starts at the top left). The annotation app writes a mask
so (its dataset_export._rle) and an outline as a polygon, which taking in turns into this."""

import base64
import io

import numpy as np
from PIL import Image, ImageDraw


def decode(rle):
    """The region as bool [height, width]."""
    height, width = rle["size"]
    counts = np.asarray(rle["counts"], dtype=np.int64)
    if counts.ndim != 1:
        raise ValueError("a compressed RLE (a string of counts) is not read")
    on = np.zeros(len(counts), dtype=bool)
    on[1::2] = True
    flat = np.repeat(on, counts)
    if flat.size != height * width:
        raise ValueError(
            f"the counts add up to {flat.size}, not {height} x {width} pixels"
        )
    return flat.reshape(width, height).T


def encode(region):
    """bool [height, width] as the RLE."""
    region = np.asarray(region, dtype=bool)
    height, width = region.shape
    flat = region.T.reshape(-1)
    change = np.flatnonzero(flat[1:] != flat[:-1]) + 1
    counts = np.diff(np.concatenate([[0], change, [flat.size]])).tolist()
    if flat.size and flat[0]:
        counts = [0, *counts]
    return {"size": [int(height), int(width)], "counts": [int(c) for c in counts]}


def from_polygons(polygons, height, width):
    """COCO's outlines ([[x0, y0, x1, y1, ...]], one or more closed exteriors) filled, as the RLE."""
    image = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(image)
    for points in polygons:
        if len(points) < 6:
            raise ValueError(f"an outline has {len(points) // 2} points, not 3 or more")
        draw.polygon(
            [(points[i], points[i + 1]) for i in range(0, len(points), 2)], fill=1
        )
    return encode(np.array(image, dtype=bool))


def area(rle):
    return int(sum(int(c) for c in rle["counts"][1::2]))


def bbox(region):
    """The smallest box (x0, y0, x1, y1, ends excluded) round a decoded region, None when empty."""
    ys, xs = np.nonzero(region)
    if not len(xs):
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


class Overlaps:
    """The IoU of regions of one image, each decoded once and only when its box meets the other's:
    regions whose boxes do not meet overlap by 0."""

    def __init__(self, predicted, true):
        self.rles = {("p", i): r for i, r in enumerate(predicted)}
        self.rles.update({("t", i): r for i, r in enumerate(true)})
        self.decoded = {}

    def _get(self, key):
        if key not in self.decoded:
            region = decode(self.rles[key])
            self.decoded[key] = (region, bbox(region), int(region.sum()))
        return self.decoded[key]

    def iou(self, p, t):
        a, box_a, n_a = self._get(("p", p))
        b, box_b, n_b = self._get(("t", t))
        if box_a is None or box_b is None:
            return 0.0
        x0, y0 = max(box_a[0], box_b[0]), max(box_a[1], box_b[1])
        x1, y1 = min(box_a[2], box_b[2]), min(box_a[3], box_b[3])
        if x0 >= x1 or y0 >= y1:
            return 0.0
        inter = int((a[y0:y1, x0:x1] & b[y0:y1, x0:x1]).sum())
        return inter / (n_a + n_b - inter)


def picture(rle):
    """A region to draw over its image: its box (x0, y0, x1, y1) and a grey PNG of the box's part,
    white where the region is, as a data URL (the screen paints it in the mark's color)."""
    region = decode(rle)
    box = bbox(region)
    if box is None:
        return None
    x0, y0, x1, y1 = box
    out = io.BytesIO()
    Image.fromarray(region[y0:y1, x0:x1].astype(np.uint8) * 255, "L").save(
        out, format="PNG", optimize=True
    )
    return {
        "box": [x0, y0, x1, y1],
        "src": "data:image/png;base64," + base64.b64encode(out.getvalue()).decode(),
    }
