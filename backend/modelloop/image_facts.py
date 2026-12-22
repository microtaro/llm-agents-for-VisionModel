"""The images' facts of a snapshot (definition 3: the data's facts and the image type; improvements
D7, D8): each image's size and brightness, and the images that look the same: a 64-bit
difference hash of each, two images near when at most NEAR of its bits differ, grouped within a
split and across splits. A test image is counted, never shown (its labels are sealed and test is
not looked at). A snapshot never changes, so its facts are derived once and kept in var/cache by
its id; the file is derived, never a record.
"""

import json
from pathlib import Path
from statistics import median

from PIL import Image

NEAR = 7
# the same airplane in CIFAR's val_select differed by 6, D8)
PARTS = 8  # the hash cut into 8 parts of 8 bits: two hashes NEAR apart share one part
SPLITS = ("train", "val_select", "val_watch", "test")


def _look(path):
    """An image's width, height, mean brightness (0-255) and difference hash."""
    with Image.open(path) as image:
        width, height = image.size
        gray = image.convert("L")
        brightness = sum(gray.resize((32, 32)).get_flattened_data()) / 1024
        small = list(gray.resize((9, 8), Image.Resampling.LANCZOS).get_flattened_data())
    bits = 0
    for row in range(8):
        for col in range(8):
            bits = bits << 1 | (small[row * 9 + col] > small[row * 9 + col + 1])
    return {"w": width, "h": height, "brightness": round(brightness, 1), "hash": bits}


def _groups(looks, near):
    """The images whose hashes differ by at most near bits, as groups of two or more (a group
    joins every image near another of it). Candidates share one of the hash's PARTS parts: two
    hashes at most PARTS - 1 bits apart always share one, so no near pair is missed."""
    assert near < PARTS
    shas = list(looks)
    parent = {sha: sha for sha in shas}

    def root(sha):
        while parent[sha] != sha:
            parent[sha] = parent[parent[sha]]
            sha = parent[sha]
        return sha

    buckets = {}
    for sha in shas:
        h = looks[sha]["hash"]
        for part in range(PARTS):
            buckets.setdefault((part, h >> (8 * part) & 0xFF), []).append(sha)
    for members in buckets.values():
        for i, a in enumerate(members):
            for b in members[i + 1 :]:
                if (looks[a]["hash"] ^ looks[b]["hash"]).bit_count() <= near:
                    parent[root(a)] = root(b)
    grouped = {}
    for sha in shas:
        grouped.setdefault(root(sha), []).append(sha)
    return [sorted(g) for g in grouped.values() if len(g) > 1]


def facts_of(var, snap):
    """The snapshot's images' facts: {"images": {sha: {w, h, brightness}}, "groups": [[(split,
    sha)]] of the rows that look the same, "near": NEAR}. Read from the cache when kept."""
    kept = Path(var) / "cache" / "images" / f"{snap.id}.json"
    if kept.is_file():
        return json.loads(kept.read_text())
    rows = [(split, row["sha256"]) for split in SPLITS for row in snap.rows(split)]
    looks = {
        sha: _look(Path(snap.dir) / "images" / f"{sha}.png")
        for sha in {s for _, s in rows}
    }
    where = {}
    for split, sha in rows:
        where.setdefault(sha, []).append(split)
    groups = []
    # The same file in two rows looks the same too: each of its rows is in the group.
    for group in _groups(looks, NEAR) + [[s] for s, at in where.items() if len(at) > 1]:
        members = [[split, sha] for sha in group for split in where[sha]]
        if len(members) > 1 and members not in groups:
            groups.append(members)
    out = {
        "near": NEAR,
        "images": {
            sha: {k: v for k, v in look.items() if k != "hash"}
            for sha, look in looks.items()
        },
        "groups": groups,
    }
    kept.parent.mkdir(parents=True, exist_ok=True)
    kept.write_text(json.dumps(out))
    return out


def summary(var, snap):
    """What the data's facts say of the images: the sizes and brightness of the images a person
    may look at (not test's), and how many groups look the same within a split and across two."""
    found = facts_of(var, snap)
    shown = {row["sha256"] for split in SPLITS[:3] for row in snap.rows(split)}
    looks = [found["images"][sha] for sha in shown]

    def spread(key):
        values = [look[key] for look in looks]
        return {"min": min(values), "median": median(values), "max": max(values)}

    within, across = {}, {}
    for group in found["groups"]:
        splits = sorted({split for split, _ in group}, key=SPLITS.index)
        if len(splits) == 1:
            within[splits[0]] = within.get(splits[0], 0) + 1
        for i, a in enumerate(splits):
            for b in splits[i + 1 :]:
                across[f"{a}-{b}"] = across.get(f"{a}-{b}", 0) + 1
    return {
        "width": spread("w"),
        "height": spread("h"),
        "brightness": spread("brightness"),
        "same_look": {"near": found["near"], "within": within, "across": across},
    }
