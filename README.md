**English**　｜　[**日本語の説明と操作動画**](README.ja.md)

<p align="center"><img src="docs/media/visionmodel.png" width="88" height="88" alt=""></p>

<h1 align="center">LLM Agents for VisionModel</h1>

**Fine-tune pretrained vision models on your own images with AI agents.** Describe what you want to recognize. The agent proposes a plan and writes or revises the training code for each trial. You choose the models, set a run budget and compare learning curves and predictions before deciding what to keep.

**Linux only · Development preview v0.1.0** · [Run locally](#run-locally) · [Video](#video) · [Try the example](#try-the-example) · [Use your own images](#use-your-own-images)

## Which models can I use?

[**Browse all 78 models and components**](docs/models.md) · Start with MobileNetV3 or ResNet for classification, Faster R-CNN or RT-DETRv2 for detection, or Mask R-CNN for segmentation. The catalog also includes feature extractors such as DINOv3 and components for OCR.

To recognize red, green and blue indicator lights, ask the agent to **replace the classifier in a pretrained MobileNetV3 Small with a three-class output layer**. Train just that layer, then see what changes if you also fine-tune the last feature block on the same images.

[Choose a model and try a prompt](docs/models.md#choosing-a-model) · [Compare the two training runs](docs/models.md#fine-tuning-on-indicator-lights)

## Video

**All 30 images correct. Would you deploy the model?** This video uses the same lights to train a tiny classifier from scratch on CPU. Look for the dim blue light the model initially calls red.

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

This recording shows a completed run. A script set up the trial and trained the classifier. The AI agent inspected the results and training examples, then answered the deployment question. The English recording uses the English interface with the saved Japanese experiment text and conversation translated for the video. The measurements are unchanged.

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

1. Use Linux with [uv](https://docs.astral.sh/uv/) and [Bubblewrap](https://github.com/containers/bubblewrap) (`bwrap`). Your account must be able to create user namespaces. This preview uses CPU builds of PyTorch and torchvision. The interface is prebuilt.
2. Choose **Code → Download ZIP** on GitHub. Extract the whole archive into a writable folder. From the repository root, run

   ```sh
   sh start.sh
   ```

3. The first launch downloads Python and the locked dependencies. Open the [library](http://127.0.0.1:3116/) after startup. Only one instance can listen on port 3116. Use the power button to quit.

The interface opens in English. In **Settings → Language**, choose **日本語** to switch immediately. The browser remembers your choice. [Watch the language switch](docs/media/language.gif).

To work with an agent, install and sign in to Codex CLI or Claude Code on the same machine. Choose the agent’s language model in **Settings**. Choose the vision model to train in the experiment’s **Plan**. Requests can include images, prompts and document excerpts. Check what you can share with your provider. Model weights may require separate downloads and acceptance of the provider’s terms.

## Try the example

After startup, open another terminal in the same folder. [The sample script](examples/indicator_lights.py) creates the 135 synthetic images used in the video. It runs locally without calling an AI service or starting a training run.

```sh
backend/.venv/bin/python -I examples/indicator_lights.py
```

Reload the library, open **Indicator lights** and choose **Use this dataset**. The split contains 72 training images, 30 for model selection, 18 for monitoring and 15 for the final test.

Give the experiment a name and a goal. To start from pretrained weights, try the [MobileNetV3 prompt](docs/models.md#choosing-a-model). To try the experiment in the video, ask the agent the following.

> Classify each light as red, green or blue. Aim for at least 90% accuracy on the selection set. Use one CPU run. Start with a linear classifier on the average RGB values. Show me a dim light before and after training. Leave the final test untouched.

Review the plan before starting. The script recreates the inputs. A new agent run can choose different training details and produce different results.

## Use your own images

For object detection, prepare a COCO export containing `annotations.json` and an `images/` directory. Replace the example path with your folder.

```sh
backend/.venv/bin/python -I -m modelloop snapshot coco ./my-dataset \
  --val-select 8 --val-watch 6 --test 8 --seed 0
```

This reserves 8 images for selection, 6 for monitoring and 8 for the final test. The rest train the model. Adjust these counts to leave enough training data. Add `--masks` if every object has a segmentation mask.

Reload the library and choose **Use this dataset**. For example, ask the agent to compare two [object detectors](docs/models.md#object-detection).

> Fine-tune `fasterrcnn_resnet50_fpn_v2` and `rtdetr_v2_r18vd` from pretrained weights on my labels. Allow one run each, two in total. Compare missed objects and false detections on the same images.

## Research and storage

- [Research library](http://127.0.0.1:3116/#/papers) links to eight recommended papers on arXiv. Opening a link leaves the library unchanged. Use **Add document** to share a PDF, text or Markdown file with the agent across experiments.
- Back up `var/` before upgrading. It stores your imported data, experiments, documents and downloaded weights. The interface and record format may change during the preview. The repository includes the sample generator and walkthrough media. It excludes prior experiment databases, model weights and paper contents.
- To rebuild the interface, run `npm ci` and `npm run build` at the repository root. The build includes [third-party notices](frontend/dist/third-party-licenses.md).
