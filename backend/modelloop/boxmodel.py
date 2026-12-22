import importlib.util
import os
import statistics
import sys
import time

import torch

PROGRAM = "/program.py"
BULK = "cuda" if os.environ.get("ACCELERATOR") == "gpu" else "cpu"


def program():
    """The program's definitions (and its imports), as the module `program`."""
    spec = importlib.util.spec_from_file_location("program", PROGRAM)
    module = importlib.util.module_from_spec(spec)
    sys.modules["program"] = module
    spec.loader.exec_module(module)
    return module


def load(path, module, device="cpu"):
    """The LightningModule the record kept at path, in eval mode on the device."""
    kept = torch.load(path, map_location="cpu", weights_only=True)
    kind = getattr(module, kept["class"], None)
    if kind is None:
        raise SystemExit(
            f"the program has no class {kept['class']} at its top (the LightningModule)"
        )
    model = kind(**kept["hparams"])
    missing, unexpected = model.load_state_dict(kept["state_dict"], strict=False)
    params = {n for n, _ in model.named_parameters(remove_duplicate=False)}
    buffers = [k for k in missing if k not in params]
    if unexpected or buffers:
        raise SystemExit(
            f"the kept weights do not fit the program's {kept['class']}:"
            f" names it does not have {unexpected[:5]}, buffers not kept {buffers[:5]}"
        )
    return model.eval().to(device)


def _to(value, device):
    """Tensors, and those in lists, tuples and dicts, on the device."""
    if isinstance(value, torch.Tensor):
        return value.to(device)
    if isinstance(value, (list, tuple)):
        return type(value)(_to(v, device) for v in value)
    if isinstance(value, dict):
        return {k: _to(v, device) for k, v in value.items()}
    return value


def predict(model, batch):
    """The model's predict_step on one batch, as Lightning's predict calls it: the batch on the
    model's device, what it gives back on the CPU."""
    with torch.inference_mode():
        return _to(model.predict_step(_to(batch, model.device), 0), "cpu")


WARMUP, RUNS = 3, 20
# The measuring stops after RUNS, or once the runs after the warm-up took this long (C11: a Mask
# R-CNN on one CPU thread took 4-5 s an image, and 23 calls most of its scoring).
MEASURE_SECONDS = 10.0


def _status_mb(key):
    with open("/proc/self/status") as f:
        for line in f:
            if line.startswith(key + ":"):
                return int(line.split()[1]) / 1024  # kB
    raise RuntimeError(f"{key} is not in /proc/self/status")


def spec():
    """The machine the box runs on, as the box sees it: its CPU and how many, its memory, its GPU
    and the GPU's memory, CUDA and the driver, torch."""
    with open("/proc/cpuinfo") as f:
        cpu = next(
            (
                line.split(":", 1)[1].strip()
                for line in f
                if line.startswith("model name")
            ),
            None,
        )
    with open("/proc/meminfo") as f:
        memory = next(
            int(line.split()[1]) // 1024 for line in f if line.startswith("MemTotal:")
        )
    gpu = None
    if torch.cuda.is_available():
        props = torch.cuda.get_device_properties(0)
        gpu = {"name": props.name, "memory_mb": props.total_memory // 2**20}
    driver = None
    if os.path.exists("/proc/driver/nvidia/version"):
        with open("/proc/driver/nvidia/version") as f:
            driver = f.readline().strip()
    return {
        "cpu": cpu,
        "cpu_count": os.cpu_count(),
        "memory_mb": memory,
        "gpu": gpu,
        "cuda": torch.version.cuda,
        "driver": driver,
        "torch": torch.__version__,
    }


def measure(path, module, one, threads):
    """The deployed speed and memory of the model at path on one image, on the machine the box
    runs on: its GPU when it has one, else its CPU with the app's threads. (the model, its last
    output, the measurements with where they were made and the machine's spec)."""
    on_gpu = BULK == "cuda"
    if on_gpu:
        torch.cuda.reset_peak_memory_stats()
        before = torch.cuda.memory_allocated()
    else:
        torch.set_num_threads(int(threads))
        before = _status_mb("VmRSS")
        with open("/proc/self/clear_refs", "w") as f:
            f.write("5")  # the peak RSS starts again from the current RSS
    model = load(path, module, BULK)
    times, out = [], None
    for at in range(WARMUP + RUNS):
        start = time.perf_counter()
        out = predict(model, one)
        if on_gpu:
            torch.cuda.synchronize()
        times.append(time.perf_counter() - start)
        if at >= WARMUP and sum(times[WARMUP:]) >= MEASURE_SECONDS:
            break
    memory = (
        (torch.cuda.max_memory_allocated() - before) / 2**20
        if on_gpu
        else _status_mb("VmHWM") - before
    )
    return (
        model,
        out,
        {
            "latency_ms": statistics.median(times[WARMUP:]) * 1000,
            "memory_mb": memory,
            "times_ms": [
                t * 1000 for t in times
            ],  # every call; the first WARMUP warm up
            "measured_on": {
                "device": BULK,
                "gpu": torch.cuda.get_device_name(0) if on_gpu else None,
                "threads": None if on_gpu else int(threads),
            },
            "spec": spec(),
        },
    )
