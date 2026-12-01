# Walk Into Memory（走进回忆）

[中文](#中文) · [English](#english)

<a id="中文"></a>

## 中文

把一张照片变成可以在 Apple Vision Pro 里走进去的 3D 高斯（Gaussian splat）场景，并用手势和它互动。

仓库**不含任何照片或场景数据**，请用你自己的照片（或下面的合成测试场景）。

### 流程

```
照片 ──► Apple ML Sharp ──► 摆正地面 ──► 精简 ──► SPZ ──► visionOS App
         （不在本仓库）      └──────── pipeline/（python -m wim run）────────┘   app/
                                                                  └► Quest 浏览器（webxr/）
```

同一份 `.spz`（和附带 JSON）也可以在 Meta Quest 浏览器里打开，见 [Quest 3 WebXR](#quest-3-webxr中文)。

| 步骤 | 做什么 | 数量 / 大小 | 代码 |
| --- | --- | --- | --- |
| 1. 照片 → 3D 高斯 | ML Sharp 从单张照片预测高斯，真实尺度，OpenCV 相机坐标（y 向下） | 每张固定 1,179,648 个高斯 | Apple ML Sharp（**未包含**，需自行安装） |
| 2. 清理 + 人物保护 | 去掉照片画框外的高斯；人物（遮罩 + 深度范围）上的高斯不删不改；缩短沿视线方向的细长高斯；人物身后补一层薄背景 | — | `pipeline/wim/pipeline.py`、`mask.py` |
| 3. 摆正地面 | 在画面下部用 RANSAC 找地面平面，把场景摆平，量出相机离地高度（可按人物身高缩放） | — | `pipeline/wim/level.py` |
| 4. 精简 | 从附近一圈视点在 CPU 上渲染，按每个高斯对画面的贡献排序，保留 `--target` 个；之后校准画框边缘的不透明度并限制过大的高斯 | 默认 560,000 | `pipeline/wim/pipeline.py`、`raster.py` |
| 5. 导出 SPZ | 写成开源的 SPZ 压缩格式 + 一个 JSON 附带文件（相机高度、画框、风区） | 56 万个高斯约 7–8 MB | `pipeline/wim/spz.py` |
| 6. 头显渲染 | visionOS App 基于开源 MetalSplatter，每帧在 GPU 上排序并绘制全部高斯，双眼立体；所有效果在顶点着色器里逐个高斯计算 | — | `app/` |

### 手势

| 手势 | 效果 | 实现 |
| --- | --- | --- |
| 双手捏合（编辑模式） | 移动、旋转、缩放场景 | `ArtworkRenderer.swift` |
| 单次捏合 | 显示 / 隐藏场景，带浮现动画（左手立即；右手等双捏判定窗口过后） | 着色器 `applyReveal`，改编自 Spark |
| 右手 0.45 秒内捏两下 | 进入沉浸：边缘变柔并轻轻呼吸，周围 1.5 秒渐黑，然后切换到全沉浸（Full）；再捏两下立刻回到混合现实 | `ArtworkState.swift`、着色器 `applyEdgeBreath` |
| 张开手伸进场景并停约 0.3 秒 | 手附近的高斯变透明、缩小，向外向上飘散，像尘埃一样；收手后聚回 | `updateTouch`、着色器 `applyTouchDissolve` |
| 握拳约 0.3 秒 | 起风：越高、越绿的部分摆得越多，人物区域不动；1.5 秒渐强，约 14 秒后自动停 | `updateWind`、着色器 `applyWind` |

握拳不会被当作捏合。浮现风格（Spread、Magic、Unroll、Twister）和时长在控制窗口里调。
头动超过 1 厘米才重新排序，减少不必要的排序开销。

### 需要什么

- **pipeline**：Python 3.10+，numpy、SciPy、plyfile、OpenCV、PyTorch（CPU 即可）；`--auto-mask` 还需要 torchvision。
- **ML Sharp**：按 Apple `apple/ml-sharp` 仓库的说明安装。**模型权重仅限非商业研究用途**（见下方“许可”）。
- **app**：Xcode 26（visionOS 26 SDK），Apple Vision Pro（模拟器没有手部追踪）。
- **webxr**：Node.js 18+。在 Meta Quest 3 浏览器里打开；电脑上的 Chrome / Quest 浏览器都要走 HTTPS（本机 `localhost` 除外）。

### 1. 照片 → 3D 高斯（ML Sharp）

```sh
sharp predict -i photos/ -o sharp_out/
```

### 2. 3D 高斯 → 场景文件（`pipeline/`）

```sh
cd pipeline
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt

python -m wim run ../sharp_out/garden.ply --photo ../photos/garden.jpg --auto-mask -o out/garden
python -m wim inspect out/garden.spz
```

输出 `out/garden.spz` 和 `out/garden.json`。人物遮罩三选一：`--mask person.png`（白色 = 人物）、`--auto-mask`（对 `--photo` 跑 Mask R-CNN）、`--no-person`（风景、室内）。
常用参数：`--target N`、`--edge hard|soft`、`--camera-height 米`、`--person-height 米`、`--still-box`（无风区）、`--water-box`（水面微光）。完整参数：`python -m wim run -h`。
精简在 CPU 上渲染，完整场景要很多分钟。

**没有照片也能试**：合成测试场景（一块地面、一面墙、一丛灌木和一个“人”，不含任何真实照片）：

```sh
python tests/make_synthetic.py demo/                       # demo/synthetic.ply + demo/synthetic_mask.png
python -m wim run demo/synthetic.ply --mask demo/synthetic_mask.png --target 30000 -o demo/synthetic
./tests/run_e2e.sh                                          # 端到端冒烟测试
```

### 一键：照片 → 场景（`pipeline/photo_to_splat.py`）

**路线 A：本地一键脚本。** 先检查电脑能不能跑 ML Sharp：

```bash
cd pipeline && pip install -r requirements.txt
python photo_to_splat.py --check
python photo_to_splat.py photo.jpg -o out/scene.spz --points 560000   # 有人物加 --auto-mask
```

ML Sharp 生成支持 CPU、NVIDIA CUDA 和 Apple Silicon（MPS），CPU 能跑但很慢；首次运行会下载约 300 MB 的模型。脚本会依次完成：ML Sharp 生成 → 去掉画框外的杂点 → 按贡献度精简到约 50–60 万点 → 摆正地面 → 输出 SPZ。

**路线 B：本地跑不了。** 推荐免费的 [PhotoSplat3D](https://photosplat3d.com/en/)（[源码](https://github.com/zlinoliver/PhotoSplat3D)），基于同一个 ML Sharp 模型，全程在设备上运行、不上传照片。Mac 版需要 Apple Silicon M2 及以上，也可以直接在 Vision Pro 上装 App Store 版（visionOS 26+）。它导出 `.ply`，可以直接导入本 App，或者用 `python photo_to_splat.py photo.jpg --ply 导出的.ply -o out/scene.spz` 再清理一遍。

**导入头显：** 把文件通过隔空投送或「文件」传到 Vision Pro，在 App 里导入。支持 spz / sog / ply / splat，超过 300 万点的文件会自动精简。

### 3. 编译到 Apple Vision Pro（`app/`）

```sh
python3 app/Tools/generate_project.py      # 可选：重新生成 app/WalkIntoMemory.xcodeproj
open app/WalkIntoMemory.xcodeproj
```

1. 选中 **WalkIntoMemory** 目标 → *Signing & Capabilities*，选你的团队，把 bundle id（`com.example.WalkIntoMemory`）改成你自己的。
2. 在设备上编译运行，Swift 包（`spz-swift`、`ZIPFoundation`）会自动解析。
   不签名只验证编译：`xcodebuild -project app/WalkIntoMemory.xcodeproj -scheme WalkIntoMemory -destination 'generic/platform=visionOS' CODE_SIGNING_ALLOWED=NO build`
3. 放场景：编译前把 `name.spz` + `name.json` 放进 `app/WalkIntoMemory/SceneAssets/`，或在 App 里点 **Import scene (.spz / .ply / .sog / .splat)** 同时选中场景文件和 JSON。
4. 点 **Open space**，双手摆放场景，点 **Finish editing · lock placement**，捏一下让它浮现。

没有 JSON 附带文件时，App 也能显示任意 `.spz/.ply/.splat/.sog`，但伸手消散、风、沉浸柔边和照片位姿会关闭。

<a id="quest-3-webxr中文"></a>

### 4. Quest 3 浏览器（`webxr/`）

用 [Spark](https://sparkjs.dev/)（`@sparkjsdev/spark`）在 Quest 浏览器里打开同一份高斯场景：`immersive-ar` 是彩色透视的混合现实，`immersive-vr` 是全沉浸。不改 pipeline，也不改 visionOS App。

不用在电脑上跑开发服务器。仓库的 Pages 打开之后，Quest Browser 的地址是：

**https://qigay.github.io/walk-into-memory/**

地址要带 `/walk-into-memory/`。这是 GitHub Pages 上的正式构建（HTTPS）。第一次打开会载入合成庭院，然后点「进入混合现实」或「进入全沉浸」。Pages 目前还没在仓库设置里打开（见 `webxr/README.md`）。在那之前这个地址会是 404。

要在本地改代码再看，用：

```sh
cd webxr
npm install
npm test
npm run dev:https
```

电脑先看效果可以用 `npm run dev`（HTTP）。Quest 上的 WebXR 需要 HTTPS，而且头显访问不到你电脑的 `localhost`：

1. 电脑和 Quest 连同一个 Wi-Fi，运行 `npm run dev:https`。
2. 终端里会打印 Network 地址，例如 `https://192.168.1.20:5173/`。在 Quest Browser 里打开它。
3. 证书是本机临时签发的。如果浏览器提示连接不受信任，继续访问（不同系统版本的按钮文字不一样）。
4. 点 **进入混合现实** 或 **进入全沉浸**，并允许手部追踪。对着掌心捏是 Quest 的系统手势，会退出会话；交互时手要放在身前。
5. 如果头显拒绝自签证书：`npm run build`，把 `webxr/dist/` 放到任意 HTTPS 静态服务器上再打开。

仓库里没有照片。第一次打开会载入 `webxr/public/samples/synthetic-courtyard.spz`（一块地、一面墙、一棵树、一丛灌木、一个“人”，由 `webxr/scripts/make_sample.py` 生成，可再跑一遍）。也可以同时选中你自己的 `.spz` / `.ply` / `.splat` 和旁边的 `.json`。超过约 56 万个高斯会按固定步长抽稀，不用 visionOS 的 300 万上限。渲染按 Quest 的建议：`antialias: false`，`maxStdDev = Math.sqrt(5)`。

手势和 visionOS 应用相同的顺序。做不到完全一样的地方：

| 手势 | Quest 上的做法 |
| --- | --- |
| 走动、张望 | `local-floor`，地面在 y = 0。有 JSON 时，进入后站在原来的相机位置。 |
| 捏一下显示 / 隐藏 | 左手立刻生效；右手等 0.45 秒，免得和双捏冲突。Spread / Magic / Unroll / Twister 在 Spark 的逐高斯修改器里。 |
| 双手捏合移动、旋转、缩放 | 先点「编辑摆放」。锁定之后捏合只负责显示 / 隐藏。 |
| 张开手伸进场景约 0.3 秒 | 需要附带 JSON。附近高斯变透明、缩小、往外往上飘，收手后聚回。 |
| 握拳约 0.3 秒 | 需要附带 JSON。用里面的风区；人物盒子里的高斯不动。1.5 秒渐强，约 14 秒后自己停。没有手部追踪时用面板上的「起风」。 |
| 右手 0.45 秒内捏两下 | 在混合现实和全沉浸之间切换。WebXR 必须结束当前会话再开一个，所以 visionOS 那种先用 1.5 秒把房间渐黑、再在同一个空间里切换，这里做不到。捏合若不被当成一次用户操作，用面板上的按钮。 |

没有在 Quest 3 上实测。电脑上的 Chrome 载入了合成场景，并确认显示 / 隐藏和浮现动画。更细的说明在 [`webxr/README.md`](webxr/README.md)。

**渲染器细节**
- 导入：`.spz` `.ply` `.sog` `.splat` 都已在 Info.plist 注册，文件选择器里不会变灰。
- 大场景：读取时超过 400 万点会边读边按视觉贡献精简，最终渲染上限 300 万点，不再报错。
- 入场（Spread）：按视线深度的分位数由近及远浮现，前景再密也不会一下涌出；每个点只从 12% 长到原尺寸、绝不变大，先淡入再轻轻飘回原位。默认 3 秒，可在 1.5–4 秒之间调。
- 浮现完成后场景保持不变，走动时不会消失或被裁切；只有带 JSON 的照片场景在伸手时才会消散。

### 谁做了什么

| 部分 | 来源 |
| --- | --- |
| 照片 → 3D 高斯 | Apple **ML Sharp**（不在本仓库） |
| `pipeline/` 全部（清理、人物保护、摆正地面、精简、SPZ 写入、CPU 渲染器、测试） | 由 AI 编程助手 Grok 编写 |
| visionOS App、柔边呼吸 / 伸手消散 / 握拳起风 / 双捏沉浸的着色器和手势逻辑、1 厘米排序阈值 | 由 AI 编程助手 Grok 编写，基于 MetalSplatter 修改 |
| 浮现动画 | 改编自 World Labs 的 **Spark**（MIT） |
| `webxr/` Quest 浏览器客户端 | 由 AI 编程助手 Grok 编写，高斯渲染使用 **Spark**（MIT） |
| 高斯渲染器 | Sean Cier 的 **MetalSplatter**（MIT），已内置并修改 |
| SPZ 格式 | Niantic Labs（MIT），Swift 版由 Sean Cier 移植 |

维护者：[@xibihe](https://github.com/xibihe)

### 许可

- 本项目代码：MIT，见 [LICENSE](LICENSE)。
- 第三方组件保留各自许可，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- **ML Sharp 的模型权重使用 Apple Machine Learning Research Model License，只允许非商业科研用途**，本仓库不包含、也不再分发它的代码或权重。用这些权重生成的场景可能同样受该许可约束，商用前请自行确认。

---

<a id="english"></a>

## English

Turn one photo into a 3D Gaussian-splat scene you can step into on Apple Vision Pro, and interact with it by hand.

The repository contains **no photos or scene data**. Use your own photo (or the synthetic test scene below).

### Pipeline

```
photo ──► Apple ML Sharp ──► level on floor ──► prune ──► SPZ ──► visionOS app
          (not included)     └──────── pipeline/ (python -m wim run) ────────┘   app/
                                                                   └► Quest Browser (webxr/)
```

The same `.spz` (and JSON sidecar) can also be opened in the Meta Quest Browser. See [Quest 3 WebXR](#quest-3-webxr).

| Step | What it does | Count / size | Code |
| --- | --- | --- | --- |
| 1. Photo → Gaussians | ML Sharp predicts Gaussians from a single photo, metric scale, OpenCV camera frame (y down) | always 1,179,648 Gaussians per photo | Apple ML Sharp (**not included**, install it yourself) |
| 2. Clean + protect the person | drop Gaussians outside the picture frame; Gaussians on the person (mask + depth band) are never pruned or edited; shorten needle-like Gaussians along the view ray; add a thin backplate behind the person | — | `pipeline/wim/pipeline.py`, `mask.py` |
| 3. Level on the floor | RANSAC floor plane in the lower part of the picture, level the scene, measure the camera height (optionally rescale to a person height) | — | `pipeline/wim/level.py` |
| 4. Prune | render from a ring of nearby viewpoints on the CPU, rank every Gaussian by its contribution, keep `--target`; then calibrate the picture-edge opacity and cap oversized Gaussians | 560,000 by default | `pipeline/wim/pipeline.py`, `raster.py` |
| 5. Write SPZ | open SPZ compressed format + a JSON sidecar (camera height, picture frame, wind areas) | about 7–8 MB for 560 k Gaussians | `pipeline/wim/spz.py` |
| 6. Render on the headset | visionOS app built on the open-source MetalSplatter renderer; sorts and draws every Gaussian on the GPU each frame, in stereo; all effects run per Gaussian in the vertex shader | — | `app/` |

### Gestures

| Gesture | Effect | Implementation |
| --- | --- | --- |
| Pinch with both hands (edit mode) | move, rotate and scale the scene | `ArtworkRenderer.swift` |
| Single pinch | show / hide the scene with a reveal animation (left hand: immediate; right hand: after the double-pinch window) | shader `applyReveal`, adapted from Spark |
| Right hand, two pinches within 0.45 s | enter immersion: soft breathing edges, the surroundings fade to black over 1.5 s, then the space switches to Full immersion; two pinches again return to mixed reality at once | `ArtworkState.swift`, shader `applyEdgeBreath` |
| Reach into the scene with an open hand and hold ~0.3 s | Gaussians near the hand fade, shrink and drift outwards and up like dust, then gather back when you withdraw | `updateTouch`, shader `applyTouchDissolve` |
| Hold a fist ~0.3 s | wind: higher and greener parts sway more, the person area stays still; ramps up over 1.5 s, stops by itself after ~14 s | `updateWind`, shader `applyWind` |

A fist never counts as a pinch. Reveal style (Spread, Magic, Unroll, Twister) and duration are in the control window.
The splats are re-sorted only after the head moves more than 1 cm.

### Requirements

- **pipeline**: Python 3.10+, numpy, SciPy, plyfile, OpenCV, PyTorch (CPU is enough); torchvision for `--auto-mask`.
- **ML Sharp**: install from Apple's `apple/ml-sharp` repository. **The model weights are for non-commercial research only** (see License).
- **app**: Xcode 26 with the visionOS 26 SDK and an Apple Vision Pro (hand tracking does not work in the simulator).
- **webxr**: Node.js 18+. Open it in the Meta Quest 3 Browser. Both desktop Chrome and the Quest Browser need HTTPS (except `localhost` on the same machine).

### 1. Photo → Gaussians (ML Sharp)

```sh
sharp predict -i photos/ -o sharp_out/
```

### 2. Gaussians → scene file (`pipeline/`)

```sh
cd pipeline
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt

python -m wim run ../sharp_out/garden.ply --photo ../photos/garden.jpg --auto-mask -o out/garden
python -m wim inspect out/garden.spz
```

Output: `out/garden.spz` and `out/garden.json`. Person mask, pick one: `--mask person.png` (white = person), `--auto-mask` (Mask R-CNN on `--photo`), or `--no-person` (landscapes, rooms).
Useful options: `--target N`, `--edge hard|soft`, `--camera-height M`, `--person-height M`, `--still-box` (wind-free area), `--water-box` (water shimmer). All options: `python -m wim run -h`.
Pruning renders on the CPU; a full-size scene takes many minutes.

**No photo yet?** A synthetic test scene (a floor, a wall, a bush and a "person"; no real photo involved):

```sh
python tests/make_synthetic.py demo/                       # demo/synthetic.ply + demo/synthetic_mask.png
python -m wim run demo/synthetic.ply --mask demo/synthetic_mask.png --target 30000 -o demo/synthetic
./tests/run_e2e.sh                                          # end-to-end smoke test
```

#### Sidecar format

```json
{ "format": "walk-into-memory.scene", "version": 1,
  "cameraHeight": 1.52, "imageSize": [1536, 2048], "edgeFrame": [/* 24 floats */],
  "wind": { "ground": 1.52, "up": -1.0, "stillBox": [x0, x1, y0, y1], "stillDepth": 3.1,
            "waterBox": [x0, x1, y0, y1] /* optional */ } }
```

### One command: photo → scene (`pipeline/photo_to_splat.py`)

**Path A: run locally.** Check your machine first:

```bash
cd pipeline && pip install -r requirements.txt
python photo_to_splat.py --check
python photo_to_splat.py photo.jpg -o out/scene.spz --points 560000   # add --auto-mask for people
```

ML Sharp prediction runs on CPU, NVIDIA CUDA or Apple Silicon (MPS); CPU works but is slow, and the first run downloads a ~300 MB checkpoint. The script runs ML Sharp → drops out-of-frame floaters → prunes by contribution to ~500–600k → levels the floor → writes SPZ.

**Path B: can't run locally.** Use the free [PhotoSplat3D](https://photosplat3d.com/en/) ([source](https://github.com/zlinoliver/PhotoSplat3D)). It uses the same ML Sharp model and runs fully on-device with no upload: Mac app on Apple Silicon M2 or later, or the Vision Pro App Store app (visionOS 26+). It exports `.ply`; import that straight into the app, or clean it with `python photo_to_splat.py photo.jpg --ply exported.ply -o out/scene.spz`.

**Into the headset:** AirDrop or Files the file to Vision Pro and import it in the app. spz / sog / ply / splat are supported; files over 3M points are trimmed automatically.

### 3. Build for Apple Vision Pro (`app/`)

```sh
python3 app/Tools/generate_project.py      # optional: regenerates app/WalkIntoMemory.xcodeproj
open app/WalkIntoMemory.xcodeproj
```

1. Select the **WalkIntoMemory** target → *Signing & Capabilities*, choose your team and change the bundle id (`com.example.WalkIntoMemory`).
2. Build and run on the device. Swift packages (`spz-swift`, `ZIPFoundation`) resolve automatically.
   Compile check without signing: `xcodebuild -project app/WalkIntoMemory.xcodeproj -scheme WalkIntoMemory -destination 'generic/platform=visionOS' CODE_SIGNING_ALLOWED=NO build`
3. Add a scene: drop `name.spz` + `name.json` into `app/WalkIntoMemory/SceneAssets/` before building, or use **Import scene (.spz / .ply / .sog / .splat)** in the app and select the scene file plus its JSON.
4. Tap **Open space**, place the scene with both hands, tap **Finish editing · lock placement**, then pinch once to make it appear.

Without a sidecar the app still renders any `.spz/.ply/.splat/.sog`, but reach dissolve, wind, immersion edges and photo placement are off.

<a id="quest-3-webxr"></a>

### 4. Quest 3 Browser (`webxr/`)

A [Spark](https://sparkjs.dev/) (`@sparkjsdev/spark`) client opens the same Gaussian scenes in the Quest Browser: `immersive-ar` is color passthrough (mixed reality), `immersive-vr` is full immersion. The pipeline and the visionOS app are unchanged.

No local server is required once GitHub Pages is on. In the Quest Browser open:

**https://qigay.github.io/walk-into-memory/**

Keep the `/walk-into-memory/` path. That is the GitHub Pages production build over HTTPS. The first visit loads the synthetic courtyard; then tap **Enter mixed reality** or **Enter full immersion**. Pages is not enabled in the repository settings yet (see `webxr/README.md`), so this address 404s until that switch is on.

To change the client locally:

```sh
cd webxr
npm install
npm test
npm run dev:https
```

`npm run dev` (HTTP) is enough for a desktop preview. WebXR on a Quest needs HTTPS, and the headset cannot open your computer's `localhost`:

1. Put the computer and the Quest on the same Wi-Fi and run `npm run dev:https`.
2. The terminal prints a Network URL such as `https://192.168.1.20:5173/`. Open that in the Quest Browser.
3. The certificate is generated on the machine for this session. If the browser warns that the connection is not trusted, continue anyway (the button label depends on the OS version).
4. Tap **Enter mixed reality** or **Enter full immersion** and allow hand tracking. A pinch while looking at your palm is the Quest system gesture and leaves the session; keep the hand in front of you.
5. If the headset refuses the self-signed certificate, run `npm run build` and host `webxr/dist/` on any HTTPS static server.

This repository has no photos. The first load is `webxr/public/samples/synthetic-courtyard.spz` (a floor, a wall, a tree, a bush and a "person", written by `webxr/scripts/make_sample.py`; run it again to regenerate). You can also select your own `.spz` / `.ply` / `.splat` together with its `.json`. Files above about 560,000 Gaussians are thinned with a uniform stride. This client does not use the visionOS 3M cap. Rendering follows the Quest guidance: `antialias: false`, `maxStdDev = Math.sqrt(5)`.

Gestures follow the visionOS app, in the same order. Where WebXR cannot match it:

| Gesture | What the Quest client does |
| --- | --- |
| Walk and look | `local-floor`, so the floor is y = 0. With a sidecar, entering XR stands you at the original camera position. |
| Pinch once to show / hide | Left hand acts immediately. The right hand waits 0.45 s so it is not also a double pinch. Spread, Magic, Unroll and Twister run in a Spark per-splat modifier. |
| Pinch with both hands to move, rotate and scale | Turn on **Edit placement** first. After you lock it, a pinch only shows or hides the scene. |
| Open hand in the scene for ~0.3 s | Needs a sidecar. Nearby splats fade, shrink and drift out and up, then gather back. |
| Fist for ~0.3 s | Needs a sidecar. Uses its wind areas; splats inside the person box stay still. Ramps up over 1.5 s and stops after about 14 s. The **Start wind** button is the fallback when hands are not tracked. |
| Right hand, two pinches within 0.45 s | Switches mixed reality and full immersion. WebXR has to end the session and start another, so the visionOS 1.5 s fade of the room inside one space is not possible. If the pinch is not accepted as a user gesture, use the buttons. |

No Quest 3 was used to test this client. Desktop Chrome loaded the synthetic scene and the show/hide reveal. More detail is in [`webxr/README.md`](webxr/README.md).

**Renderer notes**
- Import: `.spz`, `.ply`, `.sog` and `.splat` are all declared in Info.plist, so none are greyed out in the file picker.
- Large scenes: files above 4M Gaussians are trimmed by visual contribution while reading; the render cap is 3M. No more load errors.
- Intro (Spread): Gaussians appear front to back by view-depth quantile, so a dense foreground never floods in at once. Each one grows from 12% to its original size (never larger), fades in first and drifts a few centimetres into place. 3 s by default, adjustable 1.5–4 s.
- Once revealed the scene stays constant while you walk (no distance culling); only sidecar photo scenes dissolve, and only when you reach into them.

### Who made what

| Part | Source |
| --- | --- |
| Photo → Gaussians | Apple **ML Sharp** (not in this repository) |
| all of `pipeline/` (cleaning, person protection, floor levelling, pruning, SPZ writer, CPU rasterizer, tests) | written by the AI coding assistant Grok |
| visionOS app; shaders and gesture logic for breathing edges, reach dissolve, fist wind and double-pinch immersion; 1 cm re-sort threshold | written by the AI coding assistant Grok, on top of a modified MetalSplatter |
| Reveal animation | adapted from **Spark** by World Labs (MIT) |
| `webxr/` Quest Browser client | written by the AI coding assistant Grok; Gaussian rendering by **Spark** (MIT) |
| Gaussian renderer | **MetalSplatter** by Sean Cier (MIT), vendored and modified |
| SPZ format | Niantic Labs (MIT); Swift port by Sean Cier |

Maintainer: [@xibihe](https://github.com/xibihe)

### License

- Project code: MIT, see [LICENSE](LICENSE).
- Third-party components keep their own licences, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- **The ML Sharp model weights are under the Apple Machine Learning Research Model License, which allows non-commercial research use only.** This repository does not include or redistribute ML Sharp code or weights. Scenes generated with those weights may fall under the same terms; check before any commercial use.
