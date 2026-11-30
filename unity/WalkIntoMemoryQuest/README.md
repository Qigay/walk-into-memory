# Walk Into Memory — Quest 3（Unity / OpenXR）

[中文](#中文) · [English](#english)

This folder is a Unity client for Meta Quest 3 and Quest 3S. It does not replace `pipeline/` or the visionOS app in `app/`.

The Android package was **not compiled in the environment that added this client**, and it has **not been run on a headset**. Open the project in Unity `6000.5.9f1` and build the APK yourself. Treat the steps below as the build procedure, not as a report of a successful install.

<a id="中文"></a>

## 中文

把本仓库流水线写出的高斯场景（`.spz` + `.json`，或 `.ply`）装进 Quest 3 / 3S，在透视混合现实里走动，并切到全沉浸。

### 为什么用 SplatXR

| 渲染器 | Quest 3 独立运行 | 这里的结论 |
| --- | --- | --- |
| [SplatXR](https://github.com/splatxr/splatxr)（MIT，Princeton PSI Lab） | 文档写明 **Fully supported**。排序在 CPU 上做，不走 Adreno 上容易出错的 GPU radix sort。 | **采用。** 提交 `59d7bca2c6797bbc63293f22d97268c7514b262e`。 |
| [UnityGaussianSplatting](https://github.com/aras-p/UnityGaussianSplatting) | [issue #112](https://github.com/aras-p/UnityGaussianSplatting/issues/112) 起，Quest / Adreno 上 `WaveGetLaneCount` 会把排序打乱，splat 越画越少。后续有补丁，但仍依赖 GPU 子组宽度。 | 不用。 |
| SplatBridge | 作者把 Quest 3 独立运行标成 **experimental**。 | 不用。 |

SplatXR 自带的 `BaseRendererSplatXR` 只吃编辑器里转好的 CSV `TextAsset`，不能在头显上直接读本仓库的 SPZ / JSON。本客户端因此：

- 用与 `pipeline/wim/spz.py` 相同的规则读 SPZ（y 向下、z 向前），并读二进制或 ASCII 的 3DGS PLY；
- 按 SplatXR 的网格布局上传（每个高斯 4 个顶点，中心和协方差放在 UV 通道）；
- 投影公式来自 SplatXR 的 `SplatXR/SplatShader`（其上游是 Mark Kellogg 的 GaussianSplats3D，MIT）；
- 在这个投影前面加上 visionOS 端已有的浮现、柔边、风和伸手消散。

SplatXR 包仍通过 Package Manager 装进工程（构建块、许可证、以及他们在 Quest 上验证过的投影）。CPU 排序、头移动超过 1 厘米才重排，和 visionOS 端一样，是为了躲开 Quest GPU 排序问题。

点数上限是流水线默认的 **560,000**，不是 Vision Pro 的 300 万。SplatXR 建议同屏大约 **200,000**。默认只画 200,000（按不透明度 × 尺寸挑），可切到 80,000 或全部 560,000。

### 版本和包

- Unity **6000.5.9f1**（`b57deb96f08d`），与 [matrix-room-quest](https://github.com/xibihe/matrix-room-quest) 相同。那个仓库只用来对齐 Quest 工程栈（OpenXR、Meta XR SDK、URP、Android），**没有**拿它的渲染代码。
- 模块：Android Build Support、Android SDK & NDK、OpenJDK。
- 图形：Linear、**Vulkan only**、IL2CPP、**ARM64**、Single Pass Instanced（OpenXR 的 Android Multiview）。
- 包（`Packages/manifest.json`）：
  - `com.psilab.splatxr` ← `https://github.com/splatxr/splatxr.git?path=/SplatXRToolkit#59d7bca2c6797bbc63293f22d97268c7514b262e`
  - `com.meta.xr.sdk.core` **205.0.0**
  - `com.unity.xr.openxr` **1.18.0**
  - `com.unity.xr.meta-openxr` **2.4.0**
  - `com.unity.xr.hands` **1.8.1**
  - `com.unity.xr.arfoundation` **6.5.0**
  - `com.unity.xr.core-utils` **2.6.0**
  - `com.unity.xr.management` **4.5.4**
  - `com.unity.render-pipelines.universal` **17.5.0**
  - `com.unity.inputsystem` **1.20.0**
- 包名：`com.example.WalkIntoMemoryQuest`。发布前改成你自己的。
- 目标设备：Quest 3 与 Quest 3S（`AndroidManifest` 的 `com.oculus.supportedDevices`）。

### 打开工程

1. 安装上面的 Unity 版本和 Android 模块。
2. Unity Hub → **Add** → 选择本目录 `unity/WalkIntoMemoryQuest`（不要选仓库根目录）。
3. 第一次打开需要联网，让 Package Manager 拉 SplatXR 和 Meta / OpenXR 包。
4. 若提示创建 URP Global Settings，选创建。
5. 菜单 **Walk Into Memory → Configure Quest 3 Android**。这会写入 IL2CPP / ARM64 / Vulkan，并尽量打开 OpenXR、Multiview、Meta Quest、手部追踪和透视相机功能。若菜单提示 XR 包还没好，等导入结束再跑一次。
6. 打开 `Assets/WalkIntoMemory/Scenes/WalkIntoMemoryQuest.unity`。

编辑器里按 Play 会用鼠标右键环视、WASD 走动（Q 下降，空格上升），用来看示例场景。这不是头显，也没有透视。

### 编译并侧载 APK

1. 头显：手机 Meta Quest 应用里打开 **开发者模式**。USB 连上电脑，头显里允许 USB 调试。
2. `adb devices` 能看到设备。
3. Unity：**File → Build Settings**，平台 Android，场景勾上 `WalkIntoMemoryQuest`。**Build**，或 **Build And Run**。
4. 只编译、稍后安装：

```sh
adb install -r WalkIntoMemoryQuest.apk
```

本环境没有 Unity 编辑器和 Android SDK，所以这里**没有**生成 APK，也**没有**在 Quest 上运行过。

### 换成你自己的场景

示例是合成的（地面、墙、灌木、一个方块人），约 5,925 个高斯，见 `Assets/StreamingAssets/Scenes/`。没有照片，也没有 ML Sharp 权重。重新生成：

```sh
python3 unity/WalkIntoMemoryQuest/Tools/make_sample_scene.py
```

流水线场景（默认约 56 万个高斯，比示例大很多）：

```sh
adb push garden.spz /sdcard/Android/data/com.example.WalkIntoMemoryQuest/files/Scenes/garden.spz
adb push garden.json /sdcard/Android/data/com.example.WalkIntoMemoryQuest/files/Scenes/garden.json
```

有多个文件时，用最后修改的那个。也可以在同一目录写 `scene.txt`，内容一行文件名。JSON 和场景主名相同才会打开柔边、风和伸手消散。没有 JSON 仍能显示 `.spz` / `.ply`。

`.sog` 和 `.splat` 会拒绝并提示改用流水线导出。SPZ 的球谐只使用 0 阶颜色。

### 操作

和 visionOS 同一套手势。拳头不算捏合。右手单击会等 0.45 秒，用来区分双击。

| 输入 | 效果 |
| --- | --- |
| 走动、转头 | 在场景里看。头移动超过 1 厘米才重新排序。 |
| 左手捏一下（或左扳机 / 编辑器左 Ctrl / V） | 显示或收起，Spread / Magic / Unroll / Twister 浮现，默认 3 秒。 |
| 右手 0.45 秒内捏两下（或右扳机连按两次 / I） | 混合现实 ↔ 全沉浸。进入时周围 1.5 秒变黑，柔边 2 秒；返回透视是立刻的。 |
| 编辑模式下双手捏住拖动（或两个扳机） | 移动、旋转、缩放。X 或 E 锁定。 |
| 张开手伸进场景停约 0.3 秒 | 手附近的高斯变淡、缩小、向上飘。需要 JSON，且需要手部追踪（手柄没有这个动作）。 |
| 握拳约 0.3 秒（或握持键 grip / F） | 起风。越高、越绿摆得越多，人物静区不动。1.5 秒渐强，约 14 秒后停。需要 JSON。 |
| B 或右手副键 | 绘制预算 8 万 / 20 万 / 56 万循环。 |
| 左手副键，或键盘 1–4 | 切换浮现风格。 |
| G | 绕 X 轴转 180°。流水线的 y 向下场景会自动翻成 Unity 的 y 向上；别的生成器若上下颠倒，用这个转正。 |

有 JSON 时，场景原点放在照片相机的高度上，地面落在 y = 0，你站在拍照的位置朝场景里看。

### 限制

- 没有在本环境打出 APK，也没有头显测试。透视是否出画、手势是否跟手，要以真机为准。
- 56 万个高斯在 Quest 3 上会很重（CPU 排序加大量透明填充）。先用 20 万。URP 资源 `Assets/Settings/Mobile_RPAsset.asset` 的 Render Scale 默认 0.85，MSAA 关闭。
- 伸手消散每帧最多看 4096 个采样点，是效果而不是物理碰撞。
- 全沉浸靠关掉 AR Foundation 透视相机并加黑罩。若配置菜单没打开 Meta Quest 的 Camera / Passthrough 功能，混合现实会是深灰或全黑，场景本身仍应画出来。

### 来源

原项目与 visionOS 客户端见仓库根目录 README。高斯投影改编自 SplatXR / GaussianSplats3D。浮现改编自 Spark（经本仓库 visionOS 着色器）。SPZ 格式为 Niantic（MIT）。Meta XR SDK、OpenXR、URP 由 Unity Package Manager 单独下载，不包含在本仓库里。

<a id="english"></a>

## English

A Meta Quest 3 / Quest 3S client for scenes written by this repo's pipeline (`.spz` + `.json`, or `.ply`). You walk around the splat in passthrough mixed reality and can switch to full immersion.

### Why SplatXR

| Renderer | Quest 3 standalone | Choice here |
| --- | --- | --- |
| [SplatXR](https://github.com/splatxr/splatxr) (MIT, Princeton PSI Lab) | Documented as **fully supported**. Sorting runs on the CPU, so it does not use the Adreno GPU radix sort. | **Used.** Pinned at `59d7bca2c6797bbc63293f22d97268c7514b262e`. |
| [UnityGaussianSplatting](https://github.com/aras-p/UnityGaussianSplatting) | Since [issue #112](https://github.com/aras-p/UnityGaussianSplatting/issues/112), `WaveGetLaneCount` on Quest / Adreno corrupts the sort and splats disappear. Later patches exist, but they still depend on subgroup width. | Not used. |
| SplatBridge | The author marks Quest 3 standalone **experimental**. | Not used. |

SplatXR's `BaseRendererSplatXR` only accepts a CSV `TextAsset` baked in the editor. It cannot read this repo's SPZ or JSON on the headset. This client therefore:

- reads SPZ with the same rules as `pipeline/wim/spz.py` (y-down, z-forward) and reads binary or ASCII 3DGS PLY;
- uploads SplatXR's mesh layout (4 vertices per Gaussian, center and covariance in UV channels);
- uses the projection from SplatXR's `SplatXR/SplatShader`, itself adapted from Mark Kellogg's GaussianSplats3D (MIT);
- runs the visionOS reveal, soft edge, wind and reach-dissolve effects in front of that projection.

The SplatXR package is still installed (building blocks, licence, and the projection they validated on Quest). Sorting stays on the CPU and runs again only after the head moves more than 1 cm, matching the visionOS app and avoiding the Quest GPU-sort failure.

The cap is the pipeline default of **560,000** Gaussians, not the Vision Pro cap of 3 million. SplatXR suggests about **200,000** on screen. The default draw budget is 200,000 (highest opacity × size). You can switch to 80,000 or the full 560,000.

### Version and packages

- Unity **6000.5.9f1** (`b57deb96f08d`), the same editor as [matrix-room-quest](https://github.com/xibihe/matrix-room-quest). That project is only the Quest stack reference (OpenXR, Meta XR SDK, URP, Android). None of its rendering code is used here.
- Modules: Android Build Support, Android SDK & NDK, OpenJDK.
- Graphics: Linear, **Vulkan only**, IL2CPP, **ARM64**, Single Pass Instanced (OpenXR Android Multiview).
- Packages (`Packages/manifest.json`):
  - `com.psilab.splatxr` from `https://github.com/splatxr/splatxr.git?path=/SplatXRToolkit#59d7bca2c6797bbc63293f22d97268c7514b262e`
  - `com.meta.xr.sdk.core` **205.0.0**
  - `com.unity.xr.openxr` **1.18.0**
  - `com.unity.xr.meta-openxr` **2.4.0**
  - `com.unity.xr.hands` **1.8.1**
  - `com.unity.xr.arfoundation` **6.5.0**
  - `com.unity.xr.core-utils` **2.6.0**
  - `com.unity.xr.management` **4.5.4**
  - `com.unity.render-pipelines.universal` **17.5.0**
  - `com.unity.inputsystem` **1.20.0**
- Application id: `com.example.WalkIntoMemoryQuest`. Change it before you publish.
- Devices: Quest 3 and Quest 3S (`com.oculus.supportedDevices` in the manifest).

### Open the project

1. Install the Unity version and Android modules above.
2. Unity Hub → **Add** → this folder, `unity/WalkIntoMemoryQuest` (not the repository root).
3. The first open needs a network connection so Package Manager can fetch SplatXR and the Meta / OpenXR packages.
4. If Unity asks to create URP Global Settings, create them.
5. Run **Walk Into Memory → Configure Quest 3 Android**. It writes IL2CPP / ARM64 / Vulkan and tries to enable OpenXR, Multiview, Meta Quest support, hand tracking and the passthrough camera. If it says the XR packages are not imported yet, run it again after import finishes.
6. Open `Assets/WalkIntoMemory/Scenes/WalkIntoMemoryQuest.unity`.

Press Play in the editor for a fly camera: hold the right mouse button to look, WASD to move, Q down, Space up. That view is not a headset and has no passthrough.

### Build and sideload

1. On the headset, enable **Developer Mode** from the Meta Quest phone app. Connect USB and accept the debugging prompt inside the headset.
2. `adb devices` lists the headset.
3. In Unity, **File → Build Settings**, platform Android, scene `WalkIntoMemoryQuest` checked. **Build**, or **Build And Run**.
4. Install an APK you already built:

```sh
adb install -r WalkIntoMemoryQuest.apk
```

This environment has no Unity Editor and no Android SDK, so **no APK was produced here and nothing was run on a Quest**.

### Use your own scene

The checked-in sample is synthetic (a floor, a wall, a bush, a blocky person; about 5,925 Gaussians) under `Assets/StreamingAssets/Scenes/`. No photograph and no ML Sharp weights. Regenerate it with:

```sh
python3 unity/WalkIntoMemoryQuest/Tools/make_sample_scene.py
```

A pipeline scene (about 560k Gaussians by default, much heavier than the sample):

```sh
adb push garden.spz /sdcard/Android/data/com.example.WalkIntoMemoryQuest/files/Scenes/garden.spz
adb push garden.json /sdcard/Android/data/com.example.WalkIntoMemoryQuest/files/Scenes/garden.json
```

If several files are there, the newest `.spz` or `.ply` wins. A one-line `scene.txt` in that folder names a file explicitly. The soft edge, wind and reach dissolve turn on only when the JSON sidecar sits beside the scene and shares its name. Without JSON the `.spz` / `.ply` still draws.

`.sog` and `.splat` are refused, with a message to export through the pipeline. SPZ spherical harmonics above degree 0 are ignored; the base color is used.

### Controls

Same gestures as the visionOS app. A fist is never a pinch. A single right-hand pinch waits 0.45 s so it can be told apart from a double pinch.

| Input | Effect |
| --- | --- |
| Walk, look | Move through the scene. Splats re-sort only after the head moves more than 1 cm. |
| Left pinch (or left trigger / editor Left Ctrl / V) | Show or hide, with Spread, Magic, Unroll or Twister. 3 seconds. |
| Two right pinches within 0.45 s (or a double right-trigger / I) | Mixed reality ↔ full immersion. Entering fades the room to black over 1.5 s and softens the photo edge over 2 s. Leaving passthrough is immediate. |
| Both hands pinched while editing (or both triggers) | Move, rotate, scale. X or E locks placement. |
| Open hand held in the scene for ~0.3 s | Gaussians near the hand fade, shrink and drift up. Needs the JSON sidecar and hand tracking. Controllers do not emulate the reach. |
| Fist for ~0.3 s (or grip / F) | Wind. Higher and greener parts move more; the person box stays still. Ramps up over 1.5 s and stops after about 14 s. Needs JSON. |
| B, or the right secondary button | Cycle the draw budget: 80k / 200k / 560k. |
| Left secondary button, or keys 1–4 | Cycle the reveal style. |
| G | Rotate 180° around X. Pipeline y-down scenes are flipped to Unity y-up automatically. Use this when some other generator is upside down. |

With a sidecar, the scene origin is placed at the photo's camera height so the floor sits at y = 0 and you stand where the photo was taken.

### Limitations

- No APK was built in the environment that added this project, and no headset run was done. Passthrough and hand tracking still have to be confirmed on a Quest 3 or 3S.
- 560k Gaussians are a heavy load on Quest 3 (CPU sort plus transparent fill). Start at 200k. `Assets/Settings/Mobile_RPAsset.asset` uses render scale 0.85 and MSAA off.
- Reach dissolve tests at most 4,096 sample points per frame. It is a visual effect, not a collision query.
- Full immersion disables the AR Foundation passthrough camera and draws a black shell. If the configure menu could not enable the Meta Quest camera / passthrough feature, mixed reality stays a dark clear color. The splats should still draw.

### Credits

The original project and the visionOS client are credited in the repository root README. Gaussian projection is adapted from SplatXR / GaussianSplats3D. The reveal is adapted from Spark via this repo's visionOS shaders. SPZ is Niantic's format (MIT). The Meta XR SDK, OpenXR and URP are downloaded by Package Manager and are not vendored here.
