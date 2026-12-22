"""CIFAR-10, binary version (design §4.2): download, check the md5 and read the records."""

import hashlib
import tarfile
import urllib.request
from pathlib import Path

URL = "https://www.cs.toronto.edu/~kriz/cifar-10-binary.tar.gz"
MD5 = "c32a1d4ab5d03f1284b67883e8d87530"
TRAIN = [f"cifar-10-batches-bin/data_batch_{i}.bin" for i in range(1, 6)]
TEST = ["cifar-10-batches-bin/test_batch.bin"]
NAMES = "cifar-10-batches-bin/batches.meta.txt"
RECORD = 1 + 3072  # label byte, then 1024 red, 1024 green, 1024 blue (row-major)


def _md5(path):
    digest = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download(downloads: Path):
    """The archive under downloads/, fetched once and checked against MD5."""
    path = downloads / Path(URL).name
    if path.exists() and _md5(path) == MD5:
        return path
    downloads.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".part")
    urllib.request.urlretrieve(URL, part)
    if _md5(part) != MD5:
        part.unlink()
        raise ValueError("CIFAR-10 download does not match the published md5")
    part.rename(path)
    return path


def read(archive: Path):
    """(class names, train records, test records); a record is (label, RGB bytes HWC)."""
    with tarfile.open(archive, "r:gz") as tar:
        names = tar.extractfile(NAMES).read().decode().split()

        def records(members):
            out = []
            for member in members:
                data = tar.extractfile(member).read()
                if len(data) % RECORD:
                    raise ValueError(f"{member} is not a whole number of records")
                for i in range(0, len(data), RECORD):
                    planes = data[i + 1 : i + RECORD]
                    hwc = bytearray(3072)
                    hwc[0::3], hwc[1::3], hwc[2::3] = (
                        planes[0:1024],
                        planes[1024:2048],
                        planes[2048:3072],
                    )
                    out.append((data[i], bytes(hwc)))
            return out

        return names, records(TRAIN), records(TEST)
