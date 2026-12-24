**English**　｜　[**日本語の説明と操作動画**](README.ja.md)

<p align="center"><img src="docs/media/visionmodel.png" width="88" height="88" alt=""></p>

<h1 align="center">LLM Agents for VisionModel</h1>

**Train, evaluate and improve existing vision models on your own images with AI agents.**

**Review and plan on Windows · Run models on Linux · v0.1.6 preview** · [Run locally](#run-locally) · [Video](#video) · [Use your own images](#use-your-own-images)

This early preview may contain bugs. We’re continuing to fix issues and improve features.

You set the goal and run budget. Within those limits, the LLM is free to form hypotheses and choose what to try next.

The **experiment ontology** links plans, hypotheses, trials, evaluations and decisions so you can follow the work at the level of detail you need. Read a report for the findings or open a trial to see what changed and how the agent measured it.

**Choose from 78 pretrained models and components.** The app downloads weights as needed. [Full catalog](docs/models.md)

| Task | Examples |
| --- | --- |
| [Classification](docs/models.md#classification) | ResNet-50, MobileNetV3 |
| [Object detection](docs/models.md#object-detection) | Faster R-CNN, RT-DETRv2 |
| [Segmentation](docs/models.md#instance-segmentation) | Mask R-CNN, SAM 3 |
| [Feature extraction](docs/models.md#feature-extractors) | DINOv3, SigLIP 2 |
| [OCR](docs/models.md#reading-text) | PP-OCRv6, GLM-OCR |

## Example 1 · Segment individual pedestrians

We compared two pretrained models on the same AI-generated street scene **without fine-tuning**. From left to right, the app shows the reference boxes, SAM 3 (trial 1) and RF-DETR-Seg XXLarge (trial 2).

[![Screenshot of the app comparing the pedestrian masks from SAM 3 and RF-DETR-Seg XXLarge](docs/media/pedestrians.en.png)](docs/media/pedestrians.en.png)

Both models found all four pedestrians in this image. Look at the black backpack in the foreground. The green mask from RF-DETR-Seg covers more of it than the mask from SAM 3.

## Example 2 · Classify indicator lights by color

In a separate experiment, we **fine-tuned MobileNetV3 Small** to classify synthetic images of indicator lights as red, green or blue. One trial trained only the new output layer. The other also trained the last feature extraction block.

| Model layers and a prediction | Learning curves for both trials |
| --- | --- |
| [![Model layers and predictions for a green indicator light](docs/media/mobilenet-v3-small-model.en.png)](docs/media/mobilenet-v3-small-model.en.png) | [![Accuracy over time on the same 30 indicator light images](docs/media/mobilenet-v3-small-curve.en.png)](docs/media/mobilenet-v3-small-curve.en.png) |

On the same 30 evaluation images, the first trial finished with 28 correct predictions. The second peaked at 29 at step 9 and finished with 27. [Training setup and results by step](docs/models.md#fine-tuning-on-indicator-lights)

## What can I test?

> Example goal · “Can we reduce inference time per image on this PC without losing accuracy?”

Suppose the agent tries smaller input images. From the report, open that trial to compare inference time and accuracy with the original. You can inspect the same images the agent used to see which predictions changed.

The agent studies learning curves and misclassified images, then **tests changes to the model architecture or training method on the same evaluation images**. Review each proposal or let the agent run trials within the limits you set. You decide which model to keep.

| Example goal | What to try | How to judge the change |
| --- | --- | --- |
| Speed up inference | Compare MobileNetV3 Small and ResNet-18. Try a smaller input size. | Compare accuracy and inference time per image on the same PC. |
| Shorten training | Reuse pretrained weights and vary which layers you retrain. | Check which runs meet your accuracy target and compare their training times. |
| Miss fewer small objects | Start with a detector such as Faster R-CNN. Change how you sample training images or modify the layers that predict box locations. | Check the same images for both missed objects and false detections. |

You can also try adding a layer to the model. Compare each change against the original to see whether it improves speed or accuracy.

[Choose a model and try a prompt](docs/models.md#choosing-a-model) · [Try the sample images](#try-the-example)

## Video

**Which predictions changed during training?** This video shows a separate experiment that trains a small classifier from scratch on the same indicator light images as Example 2. Track the dim blue light it initially calls red, then ask the agent whether the model is ready for real photos.

[![Watch the full English walkthrough of the training curve, predictions and agent report](docs/demo.en.gif)](docs/demo.en.mp4?raw=true)

[Download the English MP4](docs/demo.en.mp4?raw=true) · 1 min 02 s · Captions, no audio · [日本語の動画](README.ja.md#操作動画)

| Time | What to look for |
|---|---|
| 0:00 | Inspect the synthetic training images. Brightness and background vary. |
| 0:04 | Check the plan. The target is 90% accuracy on the selection set, with a budget of one run. |
| 0:08 | Inspect the model. It averages each RGB channel and learns 12 parameters. |
| 0:12 | Follow the training and evaluation steps. The program uses 66 images for training and holds out 6. |
| 0:24 | On 30 separate selection images, accuracy rises from 33.33% to 100% by step 4. |
| 0:33 | Open the third image in the gallery and compare its predictions at steps 0, 4 and 24. |
| 0:47 | Read the agent’s answer about deployment and open the evidence behind it. |

This recording shows a completed run. A script set up the trial and trained this small classifier from scratch on CPU. The AI agent inspected the results and training examples, then answered the deployment question. The English recording uses the English interface with the saved Japanese experiment text and conversation translated for the video. The measurements are unchanged.

For a chapter menu, open `docs/index.html` from the extracted repository. Switch between **English** and **日本語** at the same point in the video.

## What changed during training?

| [![Goal and run budget](docs/media/plan.en.jpg)](docs/media/plan.en.jpg) | [![Accuracy curve with checkpoint values](docs/media/curve.en.jpg)](docs/media/curve.en.jpg) |
|---|---|
| **Plan** · Review the objective and run limit. | **Learning curve** · Check when the score first reached the target. |
| [![The dim blue light at three checkpoints](docs/media/before-after.en.jpg)](docs/media/before-after.en.jpg) | [![The agent's assessment and training examples](docs/media/evidence.en.jpg)](docs/media/evidence.en.jpg) |
| **Predictions** · The same image changes from red to blue. | **Report** · Inspect the evidence before accepting a model. |

The probability assigned to blue on that dim image rose from **0.135** before training to **0.373** at step 4 and **0.476** at step 24. The model already ranked blue first at step 4. Its probability continued to rise after overall accuracy stopped changing.

All 30 selection images were synthetic. The 15 final test images were left untouched. The agent recommended measuring errors for each color on real photos with different backgrounds and lighting. The score says nothing yet about accuracy on site.

## Run locally

On Windows x64, compare saved learning curves and predictions, discuss results with an agent, and save plans and proposals without WSL or containers. Look for **Review, chat and plan** in the header. You can select candidates for a plan. Training, inference, model benchmarks and checking new weights require Linux. On Windows, even delegated trials stay pending.

### First launch

Install [Git](https://git-scm.com/) and [uv](https://docs.astral.sh/uv/). In a writable directory, run the following commands. The interface is prebuilt.

```sh
git clone https://github.com/microtaro/llm-agents-for-VisionModel.git
cd llm-agents-for-VisionModel
```

**Windows x64** uses the Windows version of uv. In PowerShell, run

```powershell
.\start.cmd
```

**Linux** requires [Bubblewrap](https://github.com/containers/bubblewrap) (`bwrap`) and permission to create user namespaces. This preview uses CPU builds of PyTorch and torchvision.

```sh
sh start.sh
```

The first launch downloads Python and the locked dependencies. Open the [library](http://127.0.0.1:3116/) after startup. Only one instance can listen on port 3116. Use the power button to quit. You can review records without an AI account. For a first plan, [try the sample images](#try-the-example).

### Open records on another PC

Quit both apps. Use a fresh copy of the same public version and copy the entire `var/` directory into it, including images and trial outputs. When copying from Linux to Windows, copy the actual files and directories behind symbolic links. Start the app on the destination PC. The same process brings plans and pending proposals back to Linux. Work on one copy at a time and keep existing records separate. Copies do not sync or merge.

The interface opens in English. In **Settings → Language**, choose **日本語** to switch immediately. The browser remembers your choice. [Watch the language switch](docs/media/language.gif).

To work with an agent, install and sign in to Codex CLI or Claude Code on the same machine. Choose the agent’s language model in **Settings**. Choose the vision model to train in the experiment’s **Plan**. Requests can include images, prompts and document excerpts. Check what you can share with your provider. Model weights may require separate downloads and acceptance of the provider’s terms.

In **Settings**, you can select [Claude Opus 5.6](https://platform.claude.com/docs/en/models/opus-5-6/overview) or [Claude Sonnet 5.6](https://platform.claude.com/docs/en/models/sonnet-5-6/overview) with Claude Code. The cost estimate uses standard API rates for input, output, cache reads and cache writes. Your subscription charges may differ.

### Update

Wait for active jobs to finish, quit the app and back up `var/`. Run these commands in the `llm-agents-for-VisionModel` directory you cloned.

```sh
git pull --ff-only
```

Restart with `.\start.cmd` on Windows or `sh start.sh` on Linux.

If your old folder has no `.git` directory, clone the repository in a new location. To keep your records, copy the old `var/` directory into the root of the new clone before the first launch.

## Try the example

After startup, open another terminal in the same folder. [The sample script](examples/indicator_lights.py) creates the 135 synthetic images used in the video. It runs locally without calling an AI service or starting a training run.

```sh
backend/.venv/bin/python -I examples/indicator_lights.py
```

In Windows PowerShell, use

```powershell
.\backend\.venv\Scripts\python.exe -I -X utf8 examples\indicator_lights.py
```

Reload the library, open **Indicator lights** and choose **Use this dataset**. The split contains 72 training images, 30 for model selection, 18 for monitoring and 15 for the final test.

Give the experiment a name and a goal. On Windows, ask the agent to suggest which models and training settings to compare. The following training examples run on Linux. To start from pretrained weights, try the [MobileNetV3 prompt](docs/models.md#choosing-a-model). To try the experiment in the video, ask the agent the following.

> Classify each light as red, green or blue. Aim for at least 90% accuracy on the selection set. Use one CPU run. Start with a linear classifier on the average RGB values. Show me a dim light before and after training. Leave the final test untouched.

Review the plan before starting. The script recreates the inputs. A new agent run can choose different training details and produce different results.

### Choosing proposals in chat

Each chat has one active question or set of proposals. Click a button or send its number. With two proposals, choose **1** for A, **2** for B, **3** for both, or **4** for neither. After choosing A, B keeps number **2**. The group buttons then apply only to the remaining proposals. Both ways use your edited values and show the same confirmations.

## Use your own images

For object detection, prepare a COCO export containing `annotations.json` and an `images/` directory. Replace the example path with your folder.

```sh
backend/.venv/bin/python -I -m modelloop snapshot coco ./my-dataset \
  --val-select 8 --val-watch 6 --test 8 --seed 0
```

In Windows PowerShell, use

```powershell
.\backend\.venv\Scripts\python.exe -I -X utf8 -m modelloop snapshot coco .\my-dataset --val-select 8 --val-watch 6 --test 8 --seed 0
```

This reserves 8 images for selection, 6 for monitoring and 8 for the final test. The rest train the model. Adjust these counts to leave enough training data. Add `--masks` if every object has a segmentation mask.

Reload the library and choose **Use this dataset**. For example, ask the agent to compare two [object detectors](docs/models.md#object-detection).

> Fine-tune `fasterrcnn_resnet50_fpn_v2` and `rtdetr_v2_r18vd` from pretrained weights on my labels. Allow one run each, two in total. Compare missed objects and false detections on the same images.

## Research and storage

- [Research library](http://127.0.0.1:3116/#/papers) links to eight recommended papers on arXiv. Opening a link leaves the library unchanged. Use **Add document** to share a PDF, text or Markdown file with the agent across experiments.
- Back up `var/` before upgrading. It stores your imported data, experiments, documents and downloaded weights. The interface and record format may change during the preview. The repository includes the sample generator and walkthrough media. It excludes prior experiment databases, model weights and paper contents.
- To rebuild the interface, run `npm ci` and `npm run build` at the repository root. The build includes [third-party notices](frontend/dist/third-party-licenses.md).
