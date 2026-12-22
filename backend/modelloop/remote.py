import hashlib
import json
import logging
import shlex
import subprocess
import threading
import time
from pathlib import Path

from . import box

MACHINES_FILE = Path.home() / ".config" / "llm-agents-for-VisionModel" / "machines.json"
BOXREMOTE = Path(__file__).with_name("boxremote.py")
SYNC_SECONDS = 3
SSH = ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=5"]
REACHABLE_SECONDS = 30  # how long a reachability answer is kept
_reached = {}  # name: (when, answer)
_places = {}  # name: the machine's venv, python home, bwrap and GPU devices, read once
# One send of a path to a machine at a time: the one that waits finds it there (send_ahead).
_sending = {}  # (machine name, path): its lock
_sending_lock = threading.Lock()
logger = logging.getLogger("modelloop.remote")


class Unreachable(RuntimeError):
    """The machine does not answer over SSH."""


def machines():
    """The other machines a run may go to: {name: {host, root, gpu}}; none when not set."""
    if not MACHINES_FILE.is_file():
        return {}
    return json.loads(MACHINES_FILE.read_text(encoding="utf-8"))


def machine(name):
    """The machine of that name, or None for this one ("local", None)."""
    if name in (None, "local"):
        return None
    found = machines().get(name)
    if found is None:
        raise Unreachable(f"no machine {name!r} in {MACHINES_FILE}")
    return {"name": name, **found}


def _ssh(m, command, timeout=60):
    return subprocess.run(
        [*SSH, m["host"], command],
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,  # the answer is read by the caller
    )


def reachable(m):
    """Whether the machine answers over SSH now (kept REACHABLE_SECONDS)."""
    at, answer = _reached.get(m["name"], (0, None))
    if time.monotonic() - at < REACHABLE_SECONDS:
        return answer
    try:
        answer = _ssh(m, "true", timeout=10).returncode == 0
    except subprocess.TimeoutExpired:
        answer = False
    _reached[m["name"]] = (time.monotonic(), answer)
    return answer


def mirror(m, path):
    """Where this machine's path is on the other one."""
    return f"{m['root']}/mirror{Path(path).resolve()}"


# A run's models: they stay on the machine that made them (H6).
MODELS = ("/model.pt", "ckpt-*.pt", "epoch-*.pt")
# What stays of a run there when it ends: its last model and the program that reads it.
KEPT = ("work/model.pt", "work/program.py")


def _rsync(src, dst, *more):
    subprocess.run(
        ["rsync", "-a", "--mkpath", "-e", " ".join(SSH), *more, src, dst],
        check=True,
        capture_output=True,
        text=True,
    )


def send(m, path):
    """This machine's file or folder to its mirror there; a model that is not here was made there
    and stays there. One send of a path at a time: a second waits and finds it there."""
    path = Path(path).resolve()
    if not path.exists():
        return
    with _sending_lock:
        lock = _sending.setdefault((m["name"], str(path)), threading.Lock())
    with lock:
        if path.is_dir():
            _rsync(f"{path}/", f"{m['host']}:{mirror(m, path)}/")
        else:
            _rsync(str(path), f"{m['host']}:{mirror(m, path)}")


def send_ahead(m, path):

    def sending():
        try:
            send(m, path)
        except Exception:  # the box that needs it sends it again and says why
            logger.warning(
                "sending %s ahead to %s failed", path, m["name"], exc_info=True
            )

    thread = threading.Thread(target=sending, daemon=True)
    thread.start()
    return thread


def fetch(m, path):
    """The mirror there of this machine's folder back here, but its models."""
    path = Path(path).resolve()
    _rsync(
        f"{m['host']}:{mirror(m, path)}/",
        f"{path}/",
        *(f"--exclude={pattern}" for pattern in MODELS),
    )


def forget(m, out):
    """A run's dir there, once the run ended: all but its last model and its program (KEPT)."""
    there = shlex.quote(mirror(m, out))
    keep = " ".join(f"! -path ./{shlex.quote(k)}" for k in KEPT)
    _ssh(
        m,
        f"cd {there} 2>/dev/null && find . -type f {keep} -delete"
        " && find . -mindepth 1 -type d -empty -delete",
    )


class Here:
    """A run's files on this machine (a run that went nowhere else)."""

    machine = None

    def exists(self, path):
        return Path(path).is_file()

    def digest(self, path):
        """(sha256, bytes) of a file, None when it is not there."""
        path = Path(path)
        if not path.is_file():
            return None
        data = path.read_bytes()
        return hashlib.sha256(data).hexdigest(), len(data)

    def drop(self, folder, patterns):
        """The files of folder matching the patterns, removed."""
        for pattern in patterns:
            for f in Path(folder).glob(pattern):
                f.unlink()

    def where(self, path):
        """Where a model is: None, here."""
        return


class There(Here):
    """A run's files when it ran on the machine m: what came back is here, its models there."""

    def __init__(self, m):
        self.machine = m

    def exists(self, path):
        if super().exists(path):
            return True
        return (
            _ssh(
                self.machine, f"test -f {shlex.quote(mirror(self.machine, path))}"
            ).returncode
            == 0
        )

    def digest(self, path):
        found = super().digest(path)
        if found is not None:
            return found
        there = shlex.quote(mirror(self.machine, path))
        read = _ssh(
            self.machine, f"sha256sum {there} && stat -c %s {there}", timeout=600
        )
        if read.returncode != 0:
            return None
        sha, _, size = read.stdout.split()[:3]
        return sha, int(size)

    def drop(self, folder, patterns):
        super().drop(folder, patterns)
        there = shlex.quote(mirror(self.machine, folder))
        names = " ".join(shlex.quote(p) for p in patterns)
        _ssh(
            self.machine,
            f"cd {there} 2>/dev/null && for p in {names}; do rm -f $p; done",
        )

    def where(self, path):
        return {"machine": self.machine["name"], "path": mirror(self.machine, path)}


def files(m):
    """Where a run's files are: this machine's (None), or what came back here and the models
    on m."""
    return Here() if m is None else There(m)


def place(m):
    """The machine's Python for the box (its venv and the interpreter it points to), its bwrap
    and its GPU devices; read once."""
    if m["name"] not in _places:
        read = _ssh(
            m,
            f"{shlex.quote(m['root'])}/venv/bin/python -c"
            " 'import sys; print(sys.prefix); print(sys.base_prefix)';"
            " command -v bwrap; ls /dev/nvidia* 2>/dev/null",
        )
        if read.returncode != 0:
            raise Unreachable(
                read.stderr.strip()[-300:] or "the machine's Python is not set"
            )
        venv, home, bwrap, *devices = read.stdout.split()
        _places[m["name"]] = {
            "venv": venv,
            "python_home": home,
            "bwrap": bwrap,
            "devices": devices if m.get("gpu") else [],
        }
    return _places[m["name"]]


def run(m, command, out_dir, seconds, ro=(), rw=(), env=None, stop=None):
    """box.run on the machine m: the same answer ({"exit", "timeout", "stopped", "wall", "cpu",
    "peak_mb"}), stdout.log and stderr.log in out_dir, what the box writes in its rw folders here.
    Raises Unreachable when the machine does not answer."""
    if not reachable(m):
        raise Unreachable(f"{m['name']} ({m['host']}) does not answer over SSH")
    at = place(m)
    out_dir = Path(out_dir).resolve()
    for host, _ in (*ro, *rw):
        send(m, host)
    send(m, BOXREMOTE)
    there = mirror(m, out_dir)
    job_file = f"{there}/box-job.json"
    job = {
        "argv": box.argv(
            command,
            [(mirror(m, h), inside) for h, inside in ro],
            [(mirror(m, h), inside) for h, inside in rw],
            env,
            exe=at["bwrap"],
            venv=at["venv"],
            python_home=at["python_home"],
            devices=at["devices"],
        ),
        "stdout": f"{there}/stdout.log",
        "stderr": f"{there}/stderr.log",
        "result": f"{there}/box-result.json",
        "pid": f"{there}/box-pid",
    }
    (out_dir / "box-job.json").write_text(json.dumps(job))
    send(m, out_dir / "box-job.json")
    started = time.time()
    with open(out_dir / "ssh.log", "w") as log:
        proc = subprocess.Popen(
            [
                *SSH,
                "-tt",
                m["host"],
                f"python3 {shlex.quote(mirror(m, BOXREMOTE))} {shlex.quote(job_file)}",
            ],
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
    timeout = stopped = False
    synced = time.monotonic()
    while proc.poll() is None:
        timeout = time.time() - started > seconds
        stopped = stop is not None and stop.is_set()
        if timeout or stopped:
            _ssh(
                m,
                f"kill -TERM $(cat {shlex.quote(job['pid'])}) 2>/dev/null",
                timeout=20,
            )
            proc.kill()
            proc.wait()
            break
        if time.monotonic() - synced > SYNC_SECONDS:
            _bring_back(m, out_dir, rw)
            synced = time.monotonic()
        time.sleep(0.5)
    _bring_back(m, out_dir, rw)
    result = out_dir / "box-result.json"
    done = (
        json.loads(result.read_text())
        if result.is_file() and not (timeout or stopped)
        else {}
    )
    return {
        "exit": done.get("exit", proc.returncode),
        "timeout": timeout,
        "limit": seconds,
        "stopped": stopped,
        "wall": time.time() - started,
        "cpu": done.get("cpu"),
        "peak_mb": done.get("peak_mb"),
    }


def _bring_back(m, out_dir, rw):
    """What the box wrote so far: its rw folders and the logs in out_dir. A copy that fails while
    the box writes is tried again at the next."""
    for host, _ in rw:
        try:
            fetch(m, host)
        except subprocess.CalledProcessError:
            pass
    for name in ("stdout.log", "stderr.log", "box-result.json"):
        try:
            _rsync(f"{m['host']}:{mirror(m, out_dir)}/{name}", str(out_dir / name))
        except subprocess.CalledProcessError:
            pass
