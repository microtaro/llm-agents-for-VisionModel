[English](models.md)　｜　**日本語**　·　[起動手順と動画](../README.ja.md)　·　[モデルの選び方](#モデルの選び方)　·　[微調整の実測例](#表示灯での微調整)

# 学習済みモデル一覧と訓練・改良の方法

開発版 v0.1.6 の「モデルの棚」には、画像モデルとその部品が **78件** 登録されています。下の表から、目的に合うモデル名と重みを探せます。

| やりたいこと | 選べるモデル・部品 | 代表例 |
| --- | --- | --- |
| 画像をクラスに分ける | [分類器 32件](#画像分類) | MobileNetV3、ResNet、ConvNeXt |
| 物体を枠で囲む | [検出器 17件](#物体検出) と [SAM 3](#枠と領域の両方)、[特徴抽出器 40件](#特徴抽出器の使い分け) | Faster R-CNN、RT-DETRv2、D-FINE |
| 物体ごとに領域を塗る | [領域モデル 6件](#領域の検出) と [SAM 3](#枠と領域の両方)、[特徴抽出器 40件](#特徴抽出器の使い分け) | Mask R-CNN、RF-DETR Seg |
| 画像の特徴を取り出す | [エンコーダー 47件とオートエンコーダー 1件](#特徴抽出器の使い分け) | DINOv2、DINOv3、SigLIP、Qwen-Image VAE |
| 文字を読み取る | [OCR関連 6件](#文字の読み取り) | PP-OCRv6、GOT-OCR2、GLM-OCR |

同じモデルが複数の用途に使えます。例えば、枠の検出で表示される58件のうち、枠を出せるのは18件です。残る40件は画像から特徴を取り出す部分で、枠を予測する層と組み合わせて使います。

**何を変えて試せる？**　学習済みモデルの分類部分を手元のラベルに合わせて交換したり、層を追加したりできます。構造を保ったまま、重みを更新する範囲、入力サイズ、学習率を変えることもできます。元の出力が目的に合う場合は、追加学習せずに評価できます。

例えば、精度を保って推論時間を短くしたい場合、同じPCで変更前後の正解率と画像1枚あたりの推論時間を比べます。下の[表示灯の実測例](#表示灯での微調整)で比較したのは、学習する範囲と正解率の関係です。

## モデルの選び方

Windows ではモデルの情報を調べ、計画に候補を保存できます。モデルの実行と性能測定、棚に追加するモデルの動作確認は Linux で行います。

1. [起動後](../README.ja.md#起動する)、**ライブラリ → モデル → [モデルの棚](http://127.0.0.1:3116/#/shelf)** で用途を選ぶか、モデル名で検索します。各モデルの「出典・ライセンスと棚の管理」で重みの出所を確認できます。
2. 使いたいデータで実験を作り、**計画 → モデル・担当の範囲・実行条件 → 使うモデル** を開きます。「選ぶ」（案がある場合は「直す」）で候補に印を付けます。1件ならそのモデルで構造や学習方法の変更を試し、2〜6件なら先に比較し、成績のよいモデルで続けます。
3. 「担当」に、残したい部分と変えたい部分を伝えます。試行ごとに自分で判断するか、変更できる項目と予算を決めて任せるかを計画で指定できます。担当の言語モデルは「設定」で選びます。

[![5つの用途と、検出器と特徴抽出器の内訳を示すモデルの棚](media/shelf.ja.png)](media/shelf.ja.png)

[![実験の計画で mobilenet_v3_small を選んだ状態](media/choice.ja.png)](media/choice.ja.png)

[表示灯のサンプル画像を用意](../README.ja.md#動画の画像で試す)したら、例えばこう依頼できます。

> 表示灯を赤・緑・青の3色に分けたい。学習済みの `mobilenet_v3_small` を使い、分類部分を3クラス用の層に置き換えて。最初は新しい層だけを学習し、次は特徴抽出の最後のブロックも微調整して。どちらも同じ初期重み、同じ画像と乱数シードで4エポックずつ。CPUで合計2回まで。各試行の前に提案を見せて。学習途中の正解率と、間違えた画像を比べて。最終テストは採点しないで。

**重みの準備**　アプリが重みを別途取得して `var/torch/` に保存します。計画で候補を絞り、必要な重みだけを準備するように頼んでください。利用条件や必要メモリはモデルごとに異なります。一覧は初期登録の内容で、全件の取得・学習を確認したものではありません。棚にないモデルは、ライブラリ左側の「受付」に追加を相談できます。提案を承認すると、アプリが重みを取得し、オフラインで読めるか確認します。

## 表示灯での微調整

学習済みの **MobileNetV3 Small** で、画像から色や形の特徴を抽出する部分を再利用しました。元の分類部分は、赤・緑・青の3つの値を出す層に交換しました。試行ごとに同じ学習済みの重みから始め、学習対象だけを変えました。

| 学習した部分 | 学習対象のパラメーター数 | 学習前 | 3ステップ | 6ステップ | 9ステップ | 12ステップ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 新しい出力層だけ | 1,731 | 10 | 20 | 25 | 28 | **28** |
| 出力層と特徴抽出の最後のブロック | 58,179 | 10 | 19 | 28 | **29** | 27 |

数値は同じ選定用30枚のうち正解した枚数です。最後のブロックまで学習すると、9ステップ目には29枚正解しましたが、終了時には27枚に下がりました。**終了時の成績だけでは、9ステップ目がいちばん良かったことに気づけません。**

<details>
<summary>2つの試行で変えたコードを見る</summary>

学習プログラムの抜粋です。`n` はクラス数の3です。最初の試行では、読み込んだ重みをすべて固定してから、新しい分類層を作ります。

```python
self.m = mobilenet_v3_small(weights="IMAGENET1K_V1")
self.m.requires_grad_(False)
self.m.classifier = torch.nn.Linear(self.m.classifier[0].in_features, n)
```

2つ目の試行ではこの1行を追加し、最後の特徴抽出ブロックの重みも更新しました。

```python
self.m.features[-1].requires_grad_(True)
```

両方の試行で、特徴抽出部のバッチ正規化には保存済みの統計量を使いました。学習対象だけを AdamW に渡し、学習前後に値の変わった重みを照合しました。

</details>

**測定条件**　スクリプトで2つの試行を配布版アプリに登録し、CPUで実行しました。この測定ではAIを呼び出していません。上の依頼文は操作例です。表示灯の合成画像72枚のうち66枚で学習し、6枚を取り置きました。画像は128×128に拡大、データ拡張なし、バッチサイズ22、AdamWの学習率0.003、シード17、各4エポックです。最終テスト15枚は採点していません。実写での精度は未確認です。[動画](../README.ja.md#操作動画)は同じ画像で小さな分類器を一から学習した別の実験です。

## 登録モデルの詳細

[配布版の初期一覧](../backend/modelloop/shelf_seed.json)にあるモデル名を各1回掲載しています。表のパラメーター数は登録時のモデル全体の概算で、単位は百万です。`timm` の重みはモデル名の末尾で区別します。

## 画像分類

32件すべてを分類器として使えます。分類部分を用途に合わせて交換できます。画像の特徴抽出や、検出・領域モデルの一部にも使えます。

| モデル名 | ライブラリと重み | パラメーター数（百万） |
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

## 物体検出

この17件は枠を出す検出器です。言葉で対象を指定する [SAM 3](#枠と領域の両方) も含めると18件です。

| モデル名 | ライブラリと重み | パラメーター数（百万） |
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

## 領域の検出

この6件は物体ごとの領域を出します。[SAM 3](#枠と領域の両方) を含めると7件です。

| モデル名 | ライブラリと重み | パラメーター数（百万） |
| --- | --- | ---: |
| `maskrcnn_resnet50_fpn_v2` | torchvision · `COCO_V1` | 46.4 |
| `rf_detr_seg_nano` | transformers · `Roboflow/rf-detr-seg-nano` | 33.6 |
| `rf_detr_seg_medium` | transformers · `Roboflow/rf-detr-seg-medium` | 35.7 |
| `rf_detr_seg_large` | transformers · `Roboflow/rf-detr-seg-large` | 36.2 |
| `rf_detr_seg_xxlarge` | transformers · `Roboflow/rf-detr-seg-xxlarge` | 38.6 |
| `eomt_large_640_coco_instance` | transformers · `tue-mps/coco_instance_eomt_large_640` | 316.6 |

## 枠と領域の両方

SAM 3 は言葉で指定した対象の枠と領域を出します。追加学習なしで評価する使い方があります。

| モデル名 | ライブラリと重み | パラメーター数（百万） |
| --- | --- | ---: |
| `sam3` | transformers · `facebook/sam3` | 840.4 |

## 特徴抽出器の使い分け

[分類器32件](#画像分類) と次の **DINOv3 8件** は、検出・領域モデルに組み込める40件の特徴抽出器です。画像の特徴量を比べる実験では、この40件と下の7件をエンコーダーとして使えます。

| モデル名 | ライブラリと重み | パラメーター数（百万） |
| --- | --- | ---: |
| `vit_small_patch16_dinov3.lvd1689m` | timm | 21.6 |
| `vit_base_patch16_dinov3.lvd1689m` | timm | 85.6 |
| `vit_large_patch16_dinov3.lvd1689m` | timm | 303.1 |
| `vit_huge_plus_patch16_dinov3.lvd1689m` | timm | 840.5 |
| `convnext_tiny.dinov3_lvd1689m` | timm | 27.8 |
| `convnext_small.dinov3_lvd1689m` | timm | 49.5 |
| `convnext_base.dinov3_lvd1689m` | timm | 87.6 |
| `convnext_large.dinov3_lvd1689m` | timm | 196.2 |

## 特徴量の抽出に使うエンコーダー

DINOv2 と SigLIP の7件は、棚では特徴量を取り出す用途に登録されています。

| モデル名 | ライブラリと重み | パラメーター数（百万） |
| --- | --- | ---: |
| `vit_small_patch14_dinov2.lvd142m` | timm | 22.1 |
| `vit_base_patch14_dinov2.lvd142m` | timm | 86.6 |
| `vit_large_patch14_dinov2.lvd142m` | timm | 304.4 |
| `vit_giant_patch14_dinov2.lvd142m` | timm | 1136.5 |
| `vit_base_patch16_siglip_224.v2_webli` | timm | 92.9 |
| `vit_large_patch16_siglip_256.v2_webli` | timm | 316 |
| `vit_so400m_patch14_siglip_224.v2_webli` | timm | 427.7 |

## オートエンコーダー

Qwen-Image のうち、特徴量から画像を復元できる VAE を使います。

| モデル名 | ライブラリと重み | パラメーター数（百万） |
| --- | --- | ---: |
| `qwen_image_vae` | diffusers · `Qwen/Qwen-Image/vae` | 126.9 |

## 文字の読み取り

PP-OCRv6 の `det` は文字のある場所を探し、`rec` は切り出した行を読みます。両方を組み合わせて使えます。

| モデル名 | ライブラリと重み | パラメーター数（百万） |
| --- | --- | ---: |
| `pp_ocrv6_small_det` | transformers · `PaddlePaddle/PP-OCRv6_small_det_safetensors` | 2.5 |
| `pp_ocrv6_small_rec` | transformers · `PaddlePaddle/PP-OCRv6_small_rec_safetensors` | 5.3 |
| `got_ocr2` | transformers · `stepfun-ai/GOT-OCR-2.0-hf` | 560.5 |
| `glm_ocr` | transformers · `zai-org/GLM-OCR` | 1107.4 |
| `lightonocr3_1b` | transformers · `lightonai/LightOnOCR-3-1B` | 1005.6 |
| `lightonocr3_4b` | transformers · `lightonai/LightOnOCR-3-4B` | 4539.3 |

[モデルの選び方に戻る](#モデルの選び方) · [起動手順と動画](../README.ja.md)
