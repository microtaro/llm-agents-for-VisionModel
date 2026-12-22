import argparse
import sys

from . import actors, image_facts, snapshot
from .config import VAR
from .db import Database
from .snapshot import DataError, import_cifar10, import_coco, import_values


def _snapshot(args, argv):
    if args.cmd == "facts":
        made = args.snapshot_id
    elif args.cmd == "coco":
        counts = {
            "val_select": args.val_select,
            "val_watch": args.val_watch,
            "test": args.test,
        }
        made = import_coco(VAR, args.folder, counts, args.seed, regions=args.masks)
    elif args.cmd == "values":
        counts = {
            "val_select": args.val_select,
            "val_watch": args.val_watch,
            "test": args.test,
        }
        made = import_values(VAR, args.folders, counts, args.seed)
    else:
        counts = {
            "train": args.train,
            "val_select": args.val_select,
            "val_watch": args.val_watch,
            "test": args.test,
        }
        made = import_cifar10(VAR, counts, args.seed)
    taken = snapshot.load(VAR, made)
    image_facts.facts_of(VAR, taken)
    if args.cmd != "facts":
        snapshot.record_import(
            Database(), made, taken.meta["source"], list(argv), actors.OUTSIDE
        )
    print(made)


def _parser():
    parser = argparse.ArgumentParser(prog="modelloop")
    sub = parser.add_subparsers(dest="group", required=True)
    snap = sub.add_parser("snapshot").add_subparsers(dest="cmd", required=True)
    imp = snap.add_parser("import", help="import a dataset as a snapshot")
    imp.add_argument("dataset", choices=["cifar10"])
    for name in ("train", "val-select", "val-watch", "test"):
        imp.add_argument(f"--{name}", type=int, required=True)
    imp.add_argument("--seed", type=int, default=0)
    coco = snap.add_parser(
        "coco",
        help="the boxes of a COCO folder, as the annotation app writes a dataset out",
    )
    coco.add_argument("folder", help="the folder with annotations.json and images/")
    for name in ("val-select", "val-watch", "test"):
        coco.add_argument(f"--{name}", type=int, required=True)
    coco.add_argument("--seed", type=int, default=0)
    coco.add_argument(
        "--masks",
        action="store_true",
        help="keep each object's region too (its outline or mask), for finding regions",
    )
    values = snap.add_parser(
        "values",
        help="the values printed on the objects of images (truth.json and images/, as the"
        " annotation images' logistics scenes keep them), for reading text",
    )
    values.add_argument("folders", nargs="+", help="the scenes' folders")
    for name in ("val-select", "val-watch", "test"):
        values.add_argument(f"--{name}", type=int, required=True)
    values.add_argument("--seed", type=int, default=0)
    facts = snap.add_parser(
        "facts",
        help="make a snapshot's images' facts now (taken in before they were made)",
    )
    facts.add_argument("snapshot_id")
    return parser


def main(argv):
    args = _parser().parse_args(argv)
    try:
        _snapshot(args, argv)
    except DataError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0
