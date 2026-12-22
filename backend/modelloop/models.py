import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
from importlib.metadata import version
from pathlib import Path


def load_line(m):
    """How a program in the box loads the model."""
    if m["library"] == "transformers":
        return f'transformers.{m["class_name"]}.from_pretrained("{m["repo"]}")'
    if m["library"] == "diffusers":
        folder = f', subfolder="{m["subfolder"]}"' if m.get("subfolder") else ""
        return f'diffusers.{m["class_name"]}.from_pretrained("{m["repo"]}"{folder})'
    if m["library"] == "torchvision":
        whole = {"detector", "segmenter"} & set(m["uses"].values())
        where = "detection." if whole else ""
        return f'torchvision.models.{where}{m["name"]}(weights="{m["weights"]}")'
    return f'timm.create_model("{m["name"]}", pretrained=True)'


def predict_line(m):
    """How a box predicts a batch x ([B, 3, px, px] in [0, 1]) with the model load_line gave, to
    time it (estimates.py); None for a reader: it reads characters one by one as its program
    decides, so one forward does not say its time. The Qwen-Image VAE takes [B, 3, T, H, W] in
    [-1, 1] (features.py)."""
    uses = set(m["uses"].values())
    if "reader" in uses:
        return None
    if m["library"] == "diffusers":
        return "model.decode(model.encode(x.unsqueeze(2) * 2 - 1).latent_dist.mode())"
    if m["library"] == "transformers":
        return "model(pixel_values=x)"
    if {"detector", "segmenter"} & uses:
        return "model(list(x))"
    return "model(x)"


# What the box has and the weights it loads, as every task's contract says them. The versions are
# read from what is installed ("2.14.1+cpu" is torch's CPU build).
PACKAGES = (
    f"Python {sys.version_info.major}.{sys.version_info.minor}, torch {version('torch').split('+')[0]} "
    "(with a GPU when the run's machine has one: env ACCELERATOR is gpu, else cpu), "
    + ", ".join(
        f"{n} {version(n).split('+')[0]}"
        for n in (
            "torchvision",
            "timm",
            "transformers",
            "diffusers",
            "segmentation-models-pytorch",
            "lightly",
            "lightning",
            "numpy",
            "scipy",
            "Pillow",
        )
    )
)
LIMITS = """\
- Write only to /work and /tmp. The run is killed after TIME_LIMIT_SECONDS (an environment
  variable: the app's run_seconds) of wall time, and a killed run gives nothing; the record stops
  the training before it to leave time to export. The server's predictions with your model after
  it (the evaluation, each epoch's watch, the checkpoints) each have the same limit, and an
  evaluation cut there gives the run no score. What you print is kept with the run (stdout.log,
  stderr.log)."""


def prompted(role):
    return (
        f"  A {role} that finds what a text names (Sam3Model) takes /data/train.pt's class names as"
        " its\n  prompts, with the processor its model card loads (transformers.Sam3Processor"
        ".from_pretrained of\n  the same repo; AutoProcessor gives SAM 3's video processor, which takes"
        " no text); it can be\n  measured as it is, untrained (max_epochs=0, below)."
    )


# What a run's records must have to count, as every task's contract says it (runner.check_records).
RECORDS = (
    "the record given to the Trainer with valid indices, at least one batch trained, training_step"
    " returning the loss, at least two checkpoints; or, for a model measured untrained, the"
    " Trainer's max_epochs=0 and nothing trained"
)
TRAINING = """\
How to train: with Lightning's Trainer (import lightning as L). Write a LightningModule (the
model, training_step returning the loss, predict_step giving the task's predictions (above),
configure_optimizers with the optimizer and its learning-rate schedule), a DataLoader or a
LightningDataModule, and callbacks for what changes as it trains (Lightning's own, as
BackboneFinetuning, or yours). With self.automatic_optimization = False you write each update
yourself in training_step (then step the schedule yourself). There is no other way to train
here: a loop of your own is not recorded.

The model is your LightningModule with the weights the record keeps. The server loads your
program without training it, in a box with the evaluation images and no labels, makes the module
again from what it saved and calls its predict_step. The record keeps the weights that learn at
some time in the run (requires_grad) and the buffers; those frozen all through are not kept, and
the server's module has them as its __init__ makes them: load them there (the pretrained weights)
and change no frozen weight by hand. A large pretrained model kept frozen keeps the models small.
To measure a pretrained model as it is, untrained (its licence may forbid changing it, or as the
baseline the trained trials are compared with), give the Trainer max_epochs=0 and fit as usual
(record.Record's used may then be []): the record keeps the model as its __init__ made it, and
the run has no loss curve and no checkpoints. A fit that trains nothing without saying so fails.
So the program is laid out like this:
    import lightning as L
    import record
    class Model(L.LightningModule):  # at the top level, so the server finds it by its name
        def __init__(self, n_classes):
            super().__init__()
            self.save_hyperparameters()  # plain values (numbers, text, lists, dicts) only
            ...
        def training_step(self, batch, batch_idx): ...  # returns the loss
        def predict_step(self, batch, batch_idx): ...   # the task's form (above)
        def configure_optimizers(self): ...
    if __name__ == "__main__":  # reading the data and training: only when run to train
        ...
        trainer = L.Trainer(max_epochs=EPOCHS, accelerator=os.environ["ACCELERATOR"], devices=1,
                            logger=False,
                            enable_checkpointing=False, enable_progress_bar=False,
                            callbacks=[..., record.Record(seed=SEED, used=IDS, holdout=HELD,
                                backbone="...", input_size=PX, augmentation="...")])
        trainer.fit(Model(len(classes)), ...)
Only definitions (imports, classes, functions, constants) are at the top level: the server's box
has no /data/train.pt. Pretrained weights load there as they do here (TORCH_HOME, HF_HOME). The
server predicts on the CPU: keep predict_step free of a device of its own.
ACCELERATOR (env) is gpu when the run goes to a machine with a GPU (the plan's machine), else cpu:
give it to the Trainer as it is, and size the batches and the image size for it.
SEED = int(os.environ["SEED"]) (seed your generators with it: a trial's runs differ only by
it); IDS, the indices into /data/train.pt the model learns from; HELD, those you hold out. What
the model is, as the plan's changeable items name it: backbone, the shelf model's name it starts
from (or a short name of one you build), input_size, the pixels the model resizes the input to,
and the augmentation in a few words. max_epochs is the passes over IDS you plan in all (set it
even when the clock may stop you sooner: the person sees how far the run is against it and
decides by it whether to stop it). Do not set min_epochs or min_steps: the record stops the
training before TIME_LIMIT_SECONDS to leave time to keep the model.
From Lightning the record writes the optimizer and its schedule, each param group's learning
rate (give a group a "name", as {"params": ..., "lr": ..., "name": "backbone"}, or it is pg1,
pg2...), the loss training_step returns, the images seen, and each change it finds before a
batch: layers frozen or unfrozen (by the LightningModule's top-level modules: keep the backbone
and the head as separate attributes), param groups added, the optimizer or the schedule
replaced, the training images replaced (by a dataset's size, and which images for a Subset or a
dataset with an `ids` attribute). The person sees each change marked where it happened on the
run's charts. Say any other change, when it happens:
    record.change(kind="augmentation", target="train transform", before="flip",
                  after="flip+crop", why="...")
        # kind: augmentation, sampling (how images are drawn), training_images (a change the
        # record cannot see), other; why is optional
    record.seen(ids, logits, aug="...")  # optional: the outputs for a minibatch's training images
The record keeps checkpoints (before the first update, then spread over the epochs, at most 8;
when a person stops the run, the last one kept after an update is scored as its model) and the
model when training ends.
Hold out part of the training images when you can: without them the server cannot tell
learning too little from learning too much.
"""
# What a published number is, as a contract says it.
SCORE_OF = {
    "imagenet_top1": "ImageNet-1K top-1 {score}% at {px} px",
    "coco_box_ap": "COCO val2017 box AP {score} (shorter side {px} px)",
    "coco_mask_ap": "COCO val2017 mask AP {score} (shorter side {px} px)",
    # A model that finds what a text names (SAM 3), measured with no training on the data.
    "lvis_mask_ap_zero_shot": "LVIS mask AP {score} zero-shot, each class name given as text"
    " ({px} px)",
    # Definition 17: an encoder's features and an autoencoder's reconstruction.
    "imagenet_linear": "ImageNet-1K linear probe top-1 {score}% at {px} px",
    # ImageNet-ReaL: the same validation images with their labels made again (DINOv3 gives these).
    "imagenet_real_linear": "ImageNet-ReaL linear probe top-1 {score}% at {px} px",
    "imagenet_zero_shot": "ImageNet-1K zero-shot top-1 {score}% at {px} px",
    "imagenet_psnr": "ImageNet val reconstruction PSNR {score} dB at {px} px",
    # Definition 18: readers of text. Each is measured its own way (a document's whole parse, a
    # page's tests, a line's reading), so they are compared on the experiment's own data.
    "ppocr_v6_det_hmean": "PP-OCRv6's multi-scene text-line detection H-mean {score}% (the"
    " shorter side at least {px} px)",
    "ppocr_v6_rec_accuracy": "PP-OCRv6's multi-scene text-line recognition accuracy {score}%"
    " (lines {px} px high)",
    "got_document_f1": "dense English document OCR F1 {score} (GOT's paper, Table 1; pages at"
    " {px}x{px} px)",
    "omnidocbench_v15": "OmniDocBench v1.5 overall {score} (with a layout model; at most about"
    " {px}x{px} pixels a page)",
    "olmocr_bench": "olmOCR-Bench overall {score}% (pages {px} px on the longer side)",
}


def weights_text(found):
    """A task's shelf as its contract lists it (shelf.of_task): how to load each, its size, its
    published number and how the task uses it."""
    return "\n".join(
        f"    {load_line(m)}  # {m['params_m']}M, "
        f"{SCORE_OF[m['score_of']].format(**m)}; as a {m['as']}"
        for m in found
    )


QUIET_SECONDS = 180
LOOK_SECONDS = 2


class WeightsStopped(Exception):
    """The fetch ended because the run waiting on it was stopped."""


def fetch_weights(var, found, on_model=None, stop=None):
    """The weights of the shelf's models found (shelf entries), downloaded into var/torch if
    missing: {name: SHA-256 of the file}. The box sees var/torch as TORCH_HOME, and var/torch/hf as
    HF_HOME with no network. Each model is fetched apart (_fetched); on_model(name, index, count)
    is told before each; stop (an Event), once set, ends it (WeightsStopped)."""
    home = Path(var) / "torch"
    home.mkdir(parents=True, exist_ok=True)
    digests = {}
    for index, m in enumerate(found):
        if on_model is not None:
            on_model(m["name"], index, len(found))
        path = _fetched(home, m, stop)
        with path.open("rb") as f:  # a reader's weights are gigabytes: not read whole
            digests[m["name"]] = hashlib.file_digest(f, "sha256").hexdigest()
    return digests


def _child(home, m):
    """The command that fetches one model's files and prints its weights' path (this module run
    as a program)."""
    return [sys.executable, "-m", "modelloop.models", str(home), json.dumps(m)]


def _size(home):
    """The bytes under home now (a fetch's files grow there; one may go while it is read)."""
    total = 0
    for folder, _, names in os.walk(home):
        for name in names:
            try:
                total += os.lstat(os.path.join(folder, name)).st_size
            except FileNotFoundError:
                pass
    return total


def _fetched(home, m, stop=None):
    """One model's files fetched in a process of its own, ended when nothing comes for
    QUIET_SECONDS or when stop is set: a download that hangs cannot be ended in this process."""
    with tempfile.TemporaryFile() as said:
        child = subprocess.Popen(
            _child(home, m),
            stdout=said,
            stderr=subprocess.STDOUT,
            env={**os.environ, "HF_HUB_DISABLE_PROGRESS_BARS": "1"},
        )
        size, since = _size(home), time.monotonic()
        try:
            while child.poll() is None:
                if stop is not None and stop.wait(LOOK_SECONDS):
                    raise WeightsStopped(m["name"])
                if stop is None:
                    time.sleep(LOOK_SECONDS)
                grown = _size(home)
                if grown != size:
                    size, since = grown, time.monotonic()
                elif time.monotonic() - since > QUIET_SECONDS:
                    raise RuntimeError(
                        f"The weights of {m['name']} stopped coming: nothing for"
                        f" {QUIET_SECONDS} s"
                    )
        finally:
            if child.poll() is None:
                child.kill()
                child.wait()
        said.seek(0)
        lines = said.read().decode(errors="replace").strip().splitlines()
    if child.returncode != 0 or not lines:
        raise RuntimeError(
            f"The weights of {m['name']} could not be fetched: "
            + (lines[-1] if lines else f"exit {child.returncode}")
        )
    return Path(lines[-1])


def _torchvision(home, m):
    import torch
    from torchvision.models import get_model_weights

    os.environ["TORCH_HOME"] = str(home)
    weights = getattr(get_model_weights(m["name"]), m["weights"])
    weights.get_state_dict(progress=False)
    return Path(torch.hub.get_dir()) / "checkpoints" / Path(weights.url).name


def _timm(home, m):
    from huggingface_hub import hf_hub_download
    from timm.models import get_pretrained_cfg

    repo = get_pretrained_cfg(m["name"]).hf_hub_id
    return Path(
        hf_hub_download(repo, "model.safetensors", cache_dir=home / "hf" / "hub")
    )


# A transformers model's files besides its weights, those its repo has: its config, its
# preprocessing and, for a reader of text (definition 18), its tokenizer and chat template.
HUB_FILES = (
    "config.json",
    "generation_config.json",
    "preprocessor_config.json",
    "processor_config.json",
    "tokenizer.json",
    "tokenizer_config.json",
    "tokenizer.model",
    "special_tokens_map.json",
    "added_tokens.json",
    "vocab.json",
    "merges.txt",
    "chat_template.jinja",
    "chat_template.json",
)


def _hub(home, m):
    """A transformers model's files from Hugging Face: its weights and those of HUB_FILES its repo
    has (a repo without a file the model needs fails when the box loads it)."""
    from huggingface_hub import hf_hub_download, list_repo_files

    there = set(list_repo_files(m["repo"]))
    for name in HUB_FILES:
        if name in there:
            hf_hub_download(m["repo"], name, cache_dir=home / "hf" / "hub")
    return Path(
        hf_hub_download(m["repo"], "model.safetensors", cache_dir=home / "hf" / "hub")
    )


def _diffusers(home, m):
    """A diffusers model's folder alone (its config and weights), not the rest of its repo (a VAE
    of a 20B-parameter image model is 254 MB of it)."""
    from huggingface_hub import hf_hub_download

    def got(name):
        return hf_hub_download(
            m["repo"], name, subfolder=m.get("subfolder"), cache_dir=home / "hf" / "hub"
        )

    got("config.json")
    return Path(got("diffusion_pytorch_model.safetensors"))


FETCHERS = {
    "torchvision": _torchvision,
    "timm": _timm,
    "transformers": _hub,
    "diffusers": _diffusers,
}


if __name__ == "__main__":
    # One model's files fetched (fetch_weights runs this apart): its weights' path, last.
    print(
        FETCHERS[json.loads(sys.argv[2])["library"]](
            Path(sys.argv[1]), json.loads(sys.argv[2])
        )
    )
