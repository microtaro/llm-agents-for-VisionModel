# <img src="frontend/public/favicon.svg" width="40" alt=""> llm-agents-for-VisionModel

[日本語](README.ja.md)

**Development preview v0.1.0 · Linux only**

Train and evaluate vision models on your own images. Describe the task to an AI agent, review its experiment plan and set a budget. Compare trials using learning curves, predictions, missed objects and false detections. The interface and the experiment data format may change.

## Run locally

You need Linux, [uv](https://docs.astral.sh/uv/) and Bubblewrap (`bwrap`) with permission to create user namespaces. This preview uses CPU builds of PyTorch and torchvision. The web interface is prebuilt.

Run this from the repository root.

```sh
sh start.sh
```

The first run downloads Python and the locked dependencies into a local environment. When the server starts, open [the library](http://127.0.0.1:3116/). Use the power button to quit. Only one instance can listen on port 3116 at a time.

To ask an agent to run experiments, install and sign in to Codex CLI or Claude Code on the same machine, then select a model you can access in **Settings**. AI requests may include images, prompts and document passages. Check what you can share with your provider before using private data. Model weights may require a separate download and agreement to the provider's terms.

## Try your data

After the first launch, open a second terminal in this folder. For object detection, use a COCO export with `annotations.json` and an `images/` folder. Replace the path below with your dataset.

```sh
backend/.venv/bin/python -I -m modelloop snapshot coco ./my-dataset \
  --val-select 8 --val-watch 6 --test 8 --seed 0
```

This reserves 8 images for model selection, 6 for monitoring training and 8 for the final test. The remaining images train the model. Adjust the counts for your dataset. Add `--masks` if every object has a segmentation mask.

Reload the library, open the dataset and choose **Use this dataset**. For example, ask the agent to compare two detectors on missed objects and false detections, with a budget of two runs. Review the proposed plan before starting.

## Research library

Open [Research library](http://127.0.0.1:3116/#/papers) to find eight recommended papers on arXiv. Opening a link does not add a paper. To let the agent consult a paper, use **Add document** with a PDF, text or Markdown file. Documents are shared across experiments.

## Files

Experiments, imported data, documents and downloaded weights live in `var/`. Back up that directory before upgrading. No datasets, papers, weights or previous experiments are bundled.

To rebuild the interface from source, run `npm ci` and `npm run build` at the repository root. The build includes [third-party notices](frontend/dist/third-party-licenses.md).
