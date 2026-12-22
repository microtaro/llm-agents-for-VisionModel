import json
import os
import signal
import subprocess
import sys
import time


def kill_tree(pid):
    tree = set()
    while True:
        found = _under(pid) - tree
        if not found:
            break
        for each in found:
            _signal(each, signal.SIGSTOP)
        # A signal is taken when the process next leaves the kernel: one making a child as it was
        # sent has made it once it is stopped, and a stopped process makes no more.
        for each in found:
            _wait_stopped(each)
        tree |= found
    for each in tree:
        _signal(each, signal.SIGKILL)


def _under(pid):
    """The process and every process under it now, by their parents in /proc."""
    children = {}
    for entry in os.listdir("/proc"):
        if entry.isdigit():
            try:
                with open(f"/proc/{entry}/stat") as f:
                    parent = int(f.read().rsplit(")", 1)[1].split()[1])
            except (OSError, ValueError, IndexError):
                continue
            children.setdefault(parent, []).append(int(entry))
    tree, todo = set(), [pid]
    while todo:
        found = todo.pop()
        tree.add(found)
        todo += children.get(found, [])
    return tree


def _wait_stopped(pid, seconds=2.0):
    """Until the process is stopped (T), a zombie or gone; at most seconds."""
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        try:
            with open(f"/proc/{pid}/stat") as f:
                state = f.read().rsplit(")", 1)[1].split()[0]
        except (OSError, IndexError):
            return
        if state in ("T", "t", "Z", "X"):
            return
        time.sleep(0.001)


def _signal(pid, sig):
    try:
        os.kill(pid, sig)
    except ProcessLookupError:
        pass


def main():
    with open(sys.argv[1]) as f:
        job = json.load(f)
    with open(job["stdout"], "w") as so, open(job["stderr"], "w") as se:
        proc = subprocess.Popen(
            job["argv"], stdout=so, stderr=se, start_new_session=True
        )

    def kill(*_):
        kill_tree(proc.pid)
        os._exit(137)

    for sig in (signal.SIGHUP, signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, kill)
    with open(job["pid"], "w") as f:
        f.write(str(os.getpid()))
    _, status, usage = os.wait4(proc.pid, 0)
    with open(job["result"], "w") as f:
        json.dump(
            {
                "exit": os.waitstatus_to_exitcode(status),
                "cpu": usage.ru_utime + usage.ru_stime,
                "peak_mb": usage.ru_maxrss / 1024,
            },
            f,
        )


if __name__ == "__main__":
    main()
