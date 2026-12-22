"""The layers of a run's model, read in the prediction boxes beside boxeval.py and boxeval_det.py
while the model predicts one image (definition 3: derived from the model the run kept; the server
never loads a program's model itself). Standalone (torch and the standard library only): modelloop
is not in the box."""

import torch


def structure(model, run):
    """Every module without modules inside that the prediction (run) goes through, in the order it
    first does: its path, its class, its own parameters and the shape it gives out (the first
    dimension, the batch, as "N"). Parameters of no such module are counted apart (other). Totals
    of parameters and of buffers."""
    names = {m: name for name, m in model.named_modules() if name}
    layers = {}

    def seen(module, _args, out):
        path = names[module]
        layer = layers.setdefault(
            path,
            {
                "path": path,
                "kind": type(module).__name__,
                "params": sum(p.numel() for p in module.parameters(recurse=False)),
            },
        )
        if isinstance(out, torch.Tensor) and out.dim() and "out" not in layer:
            layer["out"] = ["N", *out.shape[1:]]

    hooks = [
        m.register_forward_hook(seen) for m in names if next(m.children(), None) is None
    ]
    try:
        run()
    finally:
        for hook in hooks:
            hook.remove()
    params = sum(p.numel() for p in model.parameters())
    return {
        "layers": list(layers.values()),
        "params": params,
        "other_params": params - sum(layer["params"] for layer in layers.values()),
        "buffers": sum(b.numel() for b in model.buffers()),
    }


def flops_or_why(run):
    from torch.utils.flop_counter import FlopCounterMode

    try:
        with FlopCounterMode(display=False) as counter:
            run()
        return counter.get_total_flops()
    except Exception as exc:  # noqa: BLE001 - any failure is said as the count's
        return {
            "missing": "flops_failed",
            "error": f"{type(exc).__name__}: {exc}"[:300],
        }


def structure_or_why(model, run):
    """The structure, or why it could not be read (said, not left out; the scores do not need
    it)."""
    try:
        return structure(model, run)
    except Exception as exc:  # noqa: BLE001 - any failure is said as the structure's
        return {
            "missing": "structure_failed",
            "error": f"{type(exc).__name__}: {exc}"[:300],
        }
