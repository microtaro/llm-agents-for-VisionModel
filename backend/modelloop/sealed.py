"""The one place that knows where test labels live (design §6, §9). The snapshot import writes
them; only final_eval reads them. Tests check that no other module names this place."""

import json
import os
from pathlib import Path


def _dir(var: Path, snapshot_id):
    return var / "sealed" / snapshot_id


def write_test_labels(var: Path, snapshot_id, data: bytes):
    """Write the test labels (jsonl bytes) atomically; an existing copy must be identical."""
    final = _dir(var, snapshot_id) / "test_labels.jsonl"
    if final.exists():
        if final.read_bytes() != data:
            raise ValueError(
                f"test labels for snapshot {snapshot_id} differ from the stored ones"
            )
        return
    final.parent.mkdir(parents=True, exist_ok=True)
    part = final.with_suffix(".part")
    part.write_bytes(data)
    os.replace(part, final)


def read_test_labels(var: Path, snapshot_id):
    """{sha256: label} for the snapshot's test images, each label of the snapshot's form."""
    lines = (_dir(var, snapshot_id) / "test_labels.jsonl").read_text().splitlines()
    return {row["sha256"]: row["label"] for row in map(json.loads, lines)}
