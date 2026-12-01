# Quest 3 WebXR client

[中文](#中文) · [English](#english)

Walk Into Memory 的 Quest 浏览器客户端。高斯渲染使用 [Spark](https://sparkjs.dev/)（`@sparkjsdev/spark`，MIT，World Labs）。场景文件仍由 `pipeline/` 生成，visionOS 应用在 `app/`，这里都不改。

<a id="中文"></a>

## 中文

### 运行

Pages 打开后，Quest Browser 直接打开（HTTPS，不用本地服务器）：

**https://qigay.github.io/walk-into-memory/**

路径必须包含 `/walk-into-memory/`。GitHub Actions（`.github/workflows/webxr-pages.yml`）会在 `main` 和当前 WebXR 分支上重新构建并发布。

仓库设置里还没有打开 Pages，所以这个地址目前是 404。打开方式（二选一）：

1. **GitHub Actions（以后会自动更新）**：Settings → Pages → Build and deployment → Source 选 **GitHub Actions**。然后重跑 [Deploy Quest WebXR](https://github.com/Qigay/walk-into-memory/actions/workflows/webxr-pages.yml)。工作流里的 `GITHUB_TOKEN` 不能自己创建 Pages 站点。
2. **马上用已经建好的站点**：Settings → Pages → Source 选 **Deploy from a branch**，分支 `gh-pages`，文件夹 `/ (root)`。`gh-pages` 上已经是带 `/walk-into-memory/` 前缀的正式构建。

本地开发：

```sh
cd webxr
npm install
npm test                 # 手势状态机、附带 JSON、合成场景
npm run dev              # 电脑预览，http://localhost:5173
npm run dev:https        # 局域网自签 HTTPS
npm run build            # 输出 dist/。Pages 构建会设置 VITE_BASE=/walk-into-memory/
```

`npm run sample` 会重写 `public/samples/synthetic-courtyard.spz` 和旁边的 JSON（没有照片，种子固定）。

### 在 Quest 3 上打开

WebXR 需要安全上下文。头显访问不到电脑的 `localhost`，所以要用局域网 HTTPS：

1. 电脑和 Quest 连同一个 Wi-Fi。
2. `npm run dev:https`。Vite 会临时代签一张证书。
3. 用 Quest Browser 打开终端里的 Network 地址，例如 `https://192.168.1.20:5173/`。
4. 如果提示证书不受信任，继续访问。按钮文字随系统版本不同。
5. 点「进入混合现实」（彩色透视）或「进入全沉浸」。允许手部追踪。
6. 头显拒绝自签证书时，`npm run build`，把 `dist/` 部署到带正规证书的 HTTPS 站点。

对着掌心捏是 Quest 的系统手势（会打开菜单并离开会话）。交互时把手放在身前。

### 场景

第一次打开载入合成庭院：地面、墙、树、灌木和一个“人”。界面默认简体中文。换场景时点「选择场景文件」和「选择附带 JSON」（文件窗口列出全部文件，不按扩展名隐藏 .spz），或把文件拖进来。Quest 的系统文件窗口打不开时，用「从网址打开」，或在地址后加 `?scene=` 和 `?sidecar=`。

有附带 JSON 时：

- 场景按 pipeline 的相机高度摆到地面上（SPZ 已是 y 向上；若 JSON 对得上、文件仍是 y 向下，会先翻转）。
- 进入 XR 后，人站在原来拍照的位置，朝向和视线一致。
- 柔边、风和伸手消散使用 JSON 里的 `edgeFrame` 和 `wind`。风不会吹 `stillBox` 里、并且比 `stillDepth` 更近的高斯（通常是人物）。

没有 JSON 时场景仍会显示，柔边、风和伸手消散关闭。点的数量超过 56 万时按固定步长保留大约 56 万，不是 visionOS 的 300 万上限，也不是按视觉贡献精简。

渲染：`antialias: false`，`SparkRenderer` 的 `maxStdDev = Math.sqrt(5)`。

### 手势

| 顺序 | 做法 | 和 visionOS 的差别 |
| --- | --- | --- |
| 走动、张望 | 参考空间 `local-floor` | 排序由 Spark 自己决定，没有「头移动超过 1 厘米才重排」 |
| 捏一下显示 / 隐藏 | 左手立刻；右手等 0.45 秒。Spread 等四种浮现 | 效果在 Spark 修改器里，每一帧重新生成高斯纹理，而不是在顶点着色器里 |
| 双手捏合 | 先打开「编辑摆放」，再移动、旋转、缩放 | visionOS 用控制窗口进出编辑模式；这里用面板按钮。锁定后不会自动把场景藏起来 |
| 张开手约 0.3 秒 | 伸进场景，附近高斯散开再聚回 | 关节名字和 ARKit 不完全一样，阈值沿用米制距离，真机上可能要微调。需要手部追踪和 JSON |
| 握拳约 0.3 秒 | 起风，人物区域不动，约 14 秒后停 | 没有手时用「起风」按钮。手柄没有握拳 |
| 右手双捏 | 混合现实 ↔ 全沉浸 | 必须关掉当前 WebXR 会话再开另一个。做不到先花 1.5 秒把真实房间渐黑再在同一个空间里切换。捏合如果没有用户激活，用面板按钮 |

手柄的扳机可以当作捏合，两只手柄可以抓取。握拳和伸手消散只在有手部关节时生效。

这次没有在 Quest 3 上测试。桌面 Chrome 载入了合成场景，隐藏时能看到由近到远收成粒子再消失。

<a id="english"></a>

## English

### Run

After Pages is enabled, open this in the Quest Browser (HTTPS, no local server):

**https://qigay.github.io/walk-into-memory/**

The path must include `/walk-into-memory/`. GitHub Actions (`.github/workflows/webxr-pages.yml`) rebuilds and republishes from `main` and from the WebXR branch.

Pages is not enabled on the repository yet, so that URL 404s. Turn it on one of these ways:

1. **GitHub Actions (republishes later pushes):** Settings → Pages → Build and deployment → Source: **GitHub Actions**. Then re-run [Deploy Quest WebXR](https://github.com/Qigay/walk-into-memory/actions/workflows/webxr-pages.yml). The workflow `GITHUB_TOKEN` is not allowed to create the Pages site itself.
2. **Serve the build that is already pushed:** Settings → Pages → Source: **Deploy from a branch**, branch `gh-pages`, folder `/ (root)`. That branch is the production build with the `/walk-into-memory/` prefix.

Local development:

```sh
cd webxr
npm install
npm test                 # gesture state machine, sidecar, synthetic scene
npm run dev              # desktop preview, http://localhost:5173
npm run dev:https        # LAN self-signed HTTPS
npm run build            # writes dist/. The Pages build sets VITE_BASE=/walk-into-memory/
```

`npm run sample` rewrites `public/samples/synthetic-courtyard.spz` and its JSON (no photo, fixed seed).

### Open it on a Quest 3

WebXR needs a secure context. The headset cannot open the computer's `localhost`, so use HTTPS on the LAN:

1. Put the computer and the Quest on the same Wi-Fi.
2. Run `npm run dev:https`. Vite creates a temporary certificate.
3. In the Quest Browser, open the Network URL from the terminal, for example `https://192.168.1.20:5173/`.
4. If the certificate is not trusted, continue. The button label depends on the OS version.
5. Tap **Enter mixed reality** (color passthrough) or **Enter full immersion**. Allow hand tracking.
6. If the headset refuses the self-signed certificate, run `npm run build` and host `dist/` on an HTTPS site with a normal certificate.

A pinch while looking at your palm is the Quest system gesture (it opens the menu and leaves the session). Keep the hand in front of you.

### Scenes

The first load is a synthetic courtyard: floor, wall, tree, bush and a "person". The interface defaults to Simplified Chinese. Choose scene file and Choose sidecar JSON list every file, so `.spz` is not hidden by an extension filter. You can also drop files, or use Open from URL / `?scene=` and `?sidecar=` when the Quest system file window does not open.

With a sidecar:

- The scene is placed on the floor using the pipeline camera height. SPZ files are already y-up. A y-down file whose floor matches the sidecar height is turned upright first.
- Entering XR stands you where the photo was taken, facing the same way you are looking.
- The soft edge, wind and reach dissolve use `edgeFrame` and `wind` from the JSON. Wind does not move splats inside `stillBox` that are closer than `stillDepth` (usually the person).

Without a sidecar the scene still renders, and the edge, wind and reach dissolve stay off. Above about 560,000 Gaussians the client keeps roughly that many with a uniform stride. It does not use the visionOS 3M cap, and it does not prune by visual contribution.

Rendering: `antialias: false`, and `maxStdDev = Math.sqrt(5)` on `SparkRenderer`.

### Gestures

| Order | What it does | Difference from visionOS |
| --- | --- | --- |
| Walk and look | Reference space `local-floor` | Spark decides when to re-sort. There is no "only after the head moves 1 cm" threshold. |
| Pinch once to show / hide | Left hand immediately; right hand waits 0.45 s. Spread, Magic, Unroll, Twister | The effect runs in a Spark modifier. Spark bakes splats into a texture, so the client regenerates that texture each frame instead of editing Gaussians in the vertex shader. |
| Pinch with both hands | Turn on **Edit placement**, then move, rotate and scale | visionOS uses its control window for edit mode. Locking placement here does not hide the scene. |
| Open hand for ~0.3 s | Reach in; nearby splats drift apart and gather back | WebXR joint names are not ARKit's. The metre thresholds are the same and may need a small tweak on a real headset. Needs tracked hands and a sidecar. |
| Fist for ~0.3 s | Wind starts, the person region stays still, and it stops after about 14 s | **Start wind** is the fallback. Controllers have no fist. |
| Right-hand double pinch | Mixed reality ↔ full immersion | WebXR must end the session and start the other one. The visionOS 1.5 s fade of the real room inside a single space cannot be done. If the pinch is not a user activation, use the buttons. |

A controller trigger counts as a pinch, and two controllers can grab the scene. Fist wind and reach dissolve need hand joints.

This client was not tested on a Quest 3. Desktop Chrome loaded the synthetic scene; hiding it gathers the splats into particles and then removes them.

### Credit

Walk Into Memory by [@xibihe](https://github.com/xibihe). The visionOS gestures and the pipeline sidecar live in the rest of this repository. Gaussian rendering in this folder is [Spark](https://sparkjs.dev/) by World Labs (MIT). three.js is MIT. See the repository `LICENSE` and `THIRD_PARTY_NOTICES.md`.
