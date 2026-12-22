"""The box (free-loop design §2): runs a program under bwrap with no network, seeing only the
Python runtime and the directories it is given. Linux only. On another machine (definition 3:
the place of a run) the same box runs there (remote.py), its GPU passed in."""

import glob
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

from .boxremote import kill_tree

DEVICES_HERE = tuple(sorted(glob.glob("/dev/nvidia*")))

VENV = Path(sys.prefix)  # backend/.venv: torch, torchvision, numpy, Pillow
PYTHON_HOME = Path(sys.base_prefix)  # the interpreter the venv points to


class BoxError(RuntimeError):
    """The box itself cannot run here."""


def argv(
    command,
    ro=(),
    rw=(),
    env=None,
    exe=None,
    venv=VENV,
    python_home=PYTHON_HOME,
    devices=(),
):
    """bwrap's argv. ro and rw are (host path, path in the box) pairs. exe, venv, python_home:
    the machine's (this one's when not given); devices: its GPU's device files, passed in."""
    exe = exe or shutil.which("bwrap")
    if exe is None:
        raise BoxError("bwrap is not installed")
    out = [
        exe,
        "--unshare-all",  # no network, own pid/ipc/uts/user namespaces
        "--die-with-parent",
        # the command is the box's PID 1, so its CPU time and peak RSS reach run()'s wait4;
        # with bwrap's own reaper in between they did not (measured: 0.003 s for 2 s)
        "--as-pid-1",
        "--new-session",
        "--ro-bind", "/usr", "/usr",
        "--symlink", "usr/lib", "/lib",
        "--symlink", "usr/lib64", "/lib64",
        "--symlink", "usr/bin", "/bin",
        "--ro-bind", "/etc/ld.so.cache", "/etc/ld.so.cache",
        "--ro-bind", str(python_home), str(python_home),
        "--ro-bind", str(venv), "/venv",
        "--proc", "/proc",
        "--dev", "/dev",
        "--tmpfs", "/tmp",
        "--clearenv",
        "--setenv", "PATH", "/venv/bin:/usr/bin",
        "--setenv", "HOME", "/tmp",
    ]  # fmt: skip
    for device in devices:
        out += ["--dev-bind", device, device]
    for host, inside in ro:
        out += ["--ro-bind", str(host), inside]
    for host, inside in rw:
        out += ["--bind", str(host), inside]
    for key, value in (env or {}).items():
        out += ["--setenv", key, str(value)]
    return [*out, *command]


def run(command, out_dir, seconds, ro=(), rw=(), env=None, stop=None, machine=None):
    """Run in the box with stdout/stderr to out_dir; returns {"exit", "timeout", "stopped",
    "wall", "cpu", "peak_mb"}: the command's and its waited children's CPU seconds and the
    largest one's peak RSS. Past `seconds`, or once `stop` (a threading.Event) is set, the box and
    every process under it are killed (boxremote.kill_tree), and cpu and peak_mb are None (the killed command's use does not
    reach here). machine: another machine's (remote.machine), where the box then runs."""
    if machine is not None:
        from . import remote  # it builds its argv here

        return remote.run(machine, command, out_dir, seconds, ro, rw, env, stop)
    out_dir = Path(out_dir)
    started = time.time()
    with (
        open(out_dir / "stdout.log", "w") as so,
        open(out_dir / "stderr.log", "w") as se,
    ):
        proc = subprocess.Popen(
            argv(command, ro, rw, env, devices=DEVICES_HERE),
            stdout=so,
            stderr=se,
            start_new_session=True,
        )
    timeout = stopped = False
    while True:
        pid, status, usage = os.wait4(proc.pid, os.WNOHANG)
        if pid:
            break
        timeout = time.time() - started > seconds
        stopped = stop is not None and stop.is_set()
        if timeout or stopped:
            kill_tree(proc.pid)
            pid, status, usage = os.wait4(proc.pid, 0)
            break
        time.sleep(0.2)
    return {
        "exit": os.waitstatus_to_exitcode(status),
        "timeout": timeout,
        "limit": seconds,
        "stopped": stopped,
        "wall": time.time() - started,
        "cpu": None if timeout or stopped else usage.ru_utime + usage.ru_stime,
        "peak_mb": None if timeout or stopped else usage.ru_maxrss / 1024,
    }
