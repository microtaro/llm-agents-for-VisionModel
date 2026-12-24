**English**　｜　[日本語](models.ja.md) · [Setup and video](../README.md) · [Choose a model](#choosing-a-model) · [Fine-tuning example](#fine-tuning-on-indicator-lights)

# Choosing, training and improving pretrained models

The model shelf in preview v0.1.6 starts with **78 vision models and components**. Pick a task to find the model IDs and weights you can use in a plan.

| What should the model do? | Models and components | Examples |
| --- | --- | --- |
| Assign a class to an image | [32 classifiers](#classification) | MobileNetV3, ResNet, ConvNeXt |
| Draw a box around each object | [17 detectors](#object-detection) plus [SAM 3](#boxes-and-masks), [40 backbones](#feature-extractors) | Faster R-CNN, RT-DETRv2, D-FINE |
| Outline individual objects | [6 segmenters](#instance-segmentation) plus [SAM 3](#boxes-and-masks), [40 backbones](#feature-extractors) | Mask R-CNN, RF-DETR Seg |
| Extract image features | [47 encoders and 1 autoencoder](#feature-extractors) | DINOv2, DINOv3, SigLIP, Qwen-Image VAE |
| Read text | [6 OCR entries](#reading-text) | PP-OCRv6, GOT-OCR2, GLM-OCR |

Some models serve several tasks. For example, 18 of the 58 entries under Detection can predict boxes. The other 40 extract features from the image. Pair one of these backbones with a detection head to predict boxes.

**What can I change?** Modify the architecture by replacing the classifier to match your labels or by adding a layer. You can also keep the architecture fixed and vary which weights are updated, the input size or the learning rate. If the original outputs match your task, you can evaluate the model without training it.

For example, to test whether you can speed up inference while preserving accuracy, compare accuracy and inference time per image on the same PC before and after the change. The [indicator light experiment](#fine-tuning-on-indicator-lights) below measures how the choice of layers to train affects accuracy.

## Choosing a model

On Windows, explore the catalog and save candidates in your plan. Use Linux to run models, benchmark them or check new additions to the shelf.

1. [Start the app](../README.md#run-locally). Go to **Library → Models → [Model shelf](http://127.0.0.1:3116/#/shelf)**. Browse by task or search by name. Open a model and expand **Sources, license and shelf management** to check where its weights come from.
2. Create an experiment with your dataset. In **Plan → Models, responsibilities and run settings → Models used**, click **Choose** (or **Correct** if a choice is already there). Pick one model to experiment with its architecture or training, or two to six to compare first and continue with the best one.
3. Tell the **Steward** which parts to keep and which to change. Review each proposal yourself or let the agent run trials within the changes and budget you allow. Choose the agent’s language model in **Settings**.

[![The model shelf shows five tasks and separates detectors from backbones](media/shelf.en.png)](media/shelf.en.png)

[![The plan with mobilenet_v3_small selected](media/choice.en.png)](media/choice.en.png)

After [creating the sample images](../README.md#try-the-example), try this request.

> Classify the indicator lights as red, green or blue. Start with pretrained `mobilenet_v3_small` and replace its classifier with a three-class layer. Train only the new layer in the first trial. In the second, fine-tune the last feature block as well. Start both from the same weights and use the same images, seed and four epochs. Limit this to two CPU runs. Show me each proposal before running it. Compare accuracy during training and show me the mistakes. Leave the final test unscored.

**Getting the weights** · The app downloads weights separately to `var/torch/`. Narrow the candidates in the plan and ask the agent to prepare only the weights it needs. Access requirements and memory needs vary. The catalog lists the initial entries. Only the model in the example below was tested for this guide. To request another model, ask the **Guide** in the library. Once you approve a proposed addition, the app fetches its weights and checks that it can load them offline.

## Fine-tuning on indicator lights

We kept the pretrained layers of **MobileNetV3 Small** that extract features such as colors and shapes. We replaced its classifier with one layer that outputs three scores for red, green and blue. Each trial started from the same pretrained weights. Only the set of layers allowed to learn changed.

| Layers trained | Trainable parameters | Start | Step 3 | Step 6 | Step 9 | Step 12 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| New output layer only | 1,731 | 10 | 20 | 25 | 28 | **28** |
| Output layer and last feature block | 58,179 | 10 | 19 | 28 | **29** | 27 |

Each score counts correct predictions on the same 30 selection images. Fine-tuning the last block got 29 right at step 9 and 27 at the end. **Looking only at the final scores would hide the strongest checkpoint.**

<details>
<summary>See the code change between trials</summary>

These lines come from the training program. Here `n` is 3. The first trial froze all existing weights before creating the new classifier.

```python
self.m = mobilenet_v3_small(weights="IMAGENET1K_V1")
self.m.requires_grad_(False)
self.m.classifier = torch.nn.Linear(self.m.classifier[0].in_features, n)
```

The second trial added one line so the last feature block could learn too.

```python
self.m.features[-1].requires_grad_(True)
```

Both trials kept the stored batch normalization statistics in the feature extractor. AdamW received only the trainable parameters. We compared the weights before and after training to check which ones changed.

</details>

**Run details** · A script submitted both trials to the preview app for CPU training and scoring. The runs did not call an AI agent. The prompt above illustrates how to ask one. Of 72 synthetic training images, 66 were used and 6 held out. Both trials used 128×128 inputs, no augmentation, a batch size of 22, AdamW at 0.003, seed 17 and four epochs. The 15 final test images remain unscored. Performance on real photos is unknown. The [video](../README.md#video) shows a separate run that trains a tiny classifier from scratch on the same dataset.

## Catalog details

Each ID in the [initial shelf](../backend/modelloop/shelf_seed.json) appears once in the tables below. Parameter counts are approximate totals in millions for the original models. For `timm`, the suffix of the model ID identifies the weights.

## Classification

All 32 classifiers can take a new classification head for your labels. They can also extract features or serve as backbones for detection and segmentation.

| Model ID | Library and weights | Params (M) |
| --- | --- | ---: |
| `resnet18` | torchvision · `IMAGENET1K_V1` | 11.7 |
| `mobilenet_v3_small` | torchvision · `IMAGENET1K_V1` | 2.5 |
| `mobilenet_v3_large` | torchvision · `IMAGENET1K_V2` | 5.5 |
| `mobilenetv4_conv_small.e2400_r224_in1k` | timm | 3.8 |
| `mobilenetv4_conv_small_050.e3000_r224_in1k` | timm | 2.2 |
| `mobilenetv4_conv_medium.e500_r224_in1k` | timm | 9.72 |
| `mobilenetv4_conv_large.e600_r384_in1k` | timm | 32.59 |
| `mobilenetv4_hybrid_medium.ix_e550_r256_in1k` | timm | 11.07 |
| `mobilenetv4_hybrid_large.ix_e600_r384_in1k` | timm | 37.76 |
| `repvit_m0_9.dist_450e_in1k` | timm | 5.5 |
| `eva02_tiny_patch14_336.mim_in22k_ft_in1k` | timm | 5.8 |
| `iformer_s.in1k` | timm | 6.5 |
| `iformer_l2_distilled.in1k` | timm | 25 |
| `repvit_m2_3.dist_450e_in1k` | timm | 23.69 |
| `tf_efficientnet_b0.aa_in1k` | timm | 5.29 |
| `tf_efficientnet_b4.aa_in1k` | timm | 19.34 |
| `tf_efficientnetv2_m.in1k` | timm | 54.14 |
| `tf_efficientnetv2_l.in1k` | timm | 118.52 |
| `mambaout_tiny.in1k` | timm | 26.55 |
| `convnext_large.fb_in1k` | timm | 197.77 |
| `swinv2_tiny_window16_256.ms_in1k` | timm | 28.35 |
| `swinv2_large_window12to24_192to384.ms_in22k_ft_in1k` | timm | 196.74 |
| `beitv2_large_patch16_224.in1k_ft_in1k` | timm | 304.43 |
| `eva02_small_patch14_336.mim_in22k_ft_in1k` | timm | 22.13 |
| `eva02_base_patch14_448.mim_in22k_ft_in22k_in1k` | timm | 87.12 |
| `efficientvit_b2.r224_in1k` | timm | 24.33 |
| `resnet50` | torchvision · `IMAGENET1K_V2` | 25.6 |
| `resnet152` | torchvision · `IMAGENET1K_V2` | 60.2 |
| `convnext_tiny` | torchvision · `IMAGENET1K_V1` | 28.6 |
| `efficientnet_v2_s` | torchvision · `IMAGENET1K_V1` | 21.5 |
| `vit_b_16` | torchvision · `IMAGENET1K_V1` | 86.6 |
| `vit_l_16` | torchvision · `IMAGENET1K_V1` | 304.3 |

## Object detection

These 17 detectors predict boxes. The shelf also counts [SAM 3](#boxes-and-masks), which takes a text prompt, for a total of 18.

| Model ID | Library and weights | Params (M) |
| --- | --- | ---: |
| `fasterrcnn_mobilenet_v3_large_fpn` | torchvision · `COCO_V1` | 19.4 |
| `rtdetr_v2_r18vd` | transformers · `PekingU/rtdetr_v2_r18vd` | 20 |
| `rtdetr_v2_r50vd` | transformers · `PekingU/rtdetr_v2_r50vd` | 42 |
| `rtdetr_v2_r101vd` | transformers · `PekingU/rtdetr_v2_r101vd` | 76.8 |
| `dfine_nano_coco` | transformers · `ustc-community/dfine-nano-coco` | 3.8 |
| `dfine_small_coco` | transformers · `ustc-community/dfine-small-coco` | 10.4 |
| `dfine_medium_coco` | transformers · `ustc-community/dfine-medium-coco` | 19.6 |
| `dfine_large_coco` | transformers · `ustc-community/dfine-large-coco` | 31.4 |
| `dfine_xlarge_coco` | transformers · `ustc-community/dfine-xlarge-coco` | 62.9 |
| `rf_detr_nano` | transformers · `Roboflow/rf-detr-nano` | 30.5 |
| `rf_detr_small` | transformers · `Roboflow/rf-detr-small` | 32.1 |
| `rf_detr_large` | transformers · `Roboflow/rf-detr-large` | 33.9 |
| `fasterrcnn_resnet50_fpn_v2` | torchvision · `COCO_V1` | 43.7 |
| `retinanet_resnet50_fpn_v2` | torchvision · `COCO_V1` | 38.2 |
| `fcos_resnet50_fpn` | torchvision · `COCO_V1` | 32.3 |
| `detr_resnet50` | transformers · `facebook/detr-resnet-50` | 41.6 |
| `deformable_detr_r50` | transformers · `SenseTime/deformable-detr` | 40.2 |

## Instance segmentation

These six models predict a mask for each object. Including [SAM 3](#boxes-and-masks) brings the total to seven.

| Model ID | Library and weights | Params (M) |
| --- | --- | ---: |
| `maskrcnn_resnet50_fpn_v2` | torchvision · `COCO_V1` | 46.4 |
| `rf_detr_seg_nano` | transformers · `Roboflow/rf-detr-seg-nano` | 33.6 |
| `rf_detr_seg_medium` | transformers · `Roboflow/rf-detr-seg-medium` | 35.7 |
| `rf_detr_seg_large` | transformers · `Roboflow/rf-detr-seg-large` | 36.2 |
| `rf_detr_seg_xxlarge` | transformers · `Roboflow/rf-detr-seg-xxlarge` | 38.6 |
| `eomt_large_640_coco_instance` | transformers · `tue-mps/coco_instance_eomt_large_640` | 316.6 |

## Boxes and masks

SAM 3 can return boxes and masks for objects named in a text prompt. One option is to evaluate it without additional training.

| Model ID | Library and weights | Params (M) |
| --- | --- | ---: |
| `sam3` | transformers · `facebook/sam3` | 840.4 |

## Feature extractors

The [32 classifiers](#classification) and the **eight DINOv3 entries** below make up the 40 backbones for detection and segmentation. Feature experiments can use these 40 plus the seven encoders in the next table.

| Model ID | Library and weights | Params (M) |
| --- | --- | ---: |
| `vit_small_patch16_dinov3.lvd1689m` | timm | 21.6 |
| `vit_base_patch16_dinov3.lvd1689m` | timm | 85.6 |
| `vit_large_patch16_dinov3.lvd1689m` | timm | 303.1 |
| `vit_huge_plus_patch16_dinov3.lvd1689m` | timm | 840.5 |
| `convnext_tiny.dinov3_lvd1689m` | timm | 27.8 |
| `convnext_small.dinov3_lvd1689m` | timm | 49.5 |
| `convnext_base.dinov3_lvd1689m` | timm | 87.6 |
| `convnext_large.dinov3_lvd1689m` | timm | 196.2 |

## Additional encoders

The shelf lists these seven DINOv2 and SigLIP entries for feature extraction.

| Model ID | Library and weights | Params (M) |
| --- | --- | ---: |
| `vit_small_patch14_dinov2.lvd142m` | timm | 22.1 |
| `vit_base_patch14_dinov2.lvd142m` | timm | 86.6 |
| `vit_large_patch14_dinov2.lvd142m` | timm | 304.4 |
| `vit_giant_patch14_dinov2.lvd142m` | timm | 1136.5 |
| `vit_base_patch16_siglip_224.v2_webli` | timm | 92.9 |
| `vit_large_patch16_siglip_256.v2_webli` | timm | 316 |
| `vit_so400m_patch14_siglip_224.v2_webli` | timm | 427.7 |

## Autoencoder

This entry loads the VAE from Qwen-Image. It can encode images and reconstruct them from their features.

| Model ID | Library and weights | Params (M) |
| --- | --- | ---: |
| `qwen_image_vae` | diffusers · `Qwen/Qwen-Image/vae` | 126.9 |

## Reading text

For PP-OCRv6, `det` locates text lines and `rec` reads a cropped line. The two components can work together.

| Model ID | Library and weights | Params (M) |
| --- | --- | ---: |
| `pp_ocrv6_small_det` | transformers · `PaddlePaddle/PP-OCRv6_small_det_safetensors` | 2.5 |
| `pp_ocrv6_small_rec` | transformers · `PaddlePaddle/PP-OCRv6_small_rec_safetensors` | 5.3 |
| `got_ocr2` | transformers · `stepfun-ai/GOT-OCR-2.0-hf` | 560.5 |
| `glm_ocr` | transformers · `zai-org/GLM-OCR` | 1107.4 |
| `lightonocr3_1b` | transformers · `lightonai/LightOnOCR-3-1B` | 1005.6 |
| `lightonocr3_4b` | transformers · `lightonai/LightOnOCR-3-4B` | 4539.3 |

[Back to model selection](#choosing-a-model) · [Setup and video](../README.md)
