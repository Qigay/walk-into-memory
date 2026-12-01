import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { SparkRenderer } from "@sparkjsdev/spark";
import { QUEST_SPLAT_BUDGET } from "./budget.js";
import { CFG } from "./cfg.js";
import {
  createMemoryModifier,
  createMemoryUniforms,
  syncMemoryUniforms,
} from "./effects.js";
import {
  createGestureState,
  createPlacement,
  immersionLevels,
  setEditing,
  setVisibility,
  stepGestures,
  visibilityProgress,
} from "./gestures.js";
import { HAND_JOINTS, handFromController, handFromJoints } from "./hands.js";
import { captureReveal } from "./reveal.js";
import { capToBudget, collectSamples, loadSplat, orientUpright } from "./scene.js";
import { parseSidecar } from "./sidecar.js";

const COPY = {
  en: {
    title: "Walk Into Memory",
    subtitle: "Quest 3 · Spark",
    lang: "中文",
    loading: "Loading the synthetic courtyard…",
    loaded: (kept, source) => source > kept
      ? `Showing ${kept.toLocaleString()} of ${source.toLocaleString()} splats (Quest budget ${QUEST_SPLAT_BUDGET.toLocaleString()}).`
      : `Loaded ${kept.toLocaleString()} splats.`,
    sidecarOn: " Sidecar found: camera height, edge, wind and reach dissolve are on.",
    sidecarOff: " No sidecar: the scene still renders. Reach dissolve, wind and the soft edge stay off.",
    flipped: " The file was y-down, so it was turned upright.",
    needSplat: "Choose a .spz, .ply or .splat file. Add the .json next to it if you have one.",
    failed: "Could not open that scene.",
    noXr: "This browser has no WebXR. The desktop view still works. On Quest, open the HTTPS address.",
    xrFailed: "The headset did not start the session.",
    enteredAr: "Mixed reality. Pinch with a hand in front of you. A palm pinch is the Quest system gesture and can leave the session.",
    enteredVr: "Full immersion.",
    enterAr: "Enter mixed reality",
    enterVr: "Enter full immersion",
    exit: "Exit",
    hide: "Hide scene",
    show: "Show scene",
    edit: "Edit placement",
    lock: "Lock placement",
    windOn: "Stop wind",
    windOff: "Start wind",
    file: "Open .spz / .ply / .splat",
    style: "Reveal",
    seconds: "Seconds",
    scale: "Scale",
    helpSummary: "Gestures and how to open this on Quest",
    credit: "Walk Into Memory by xibihe. Rendering by Spark (World Labs, MIT). Gestures follow the visionOS app.",
    help: `
      <ol>
        <li>Walk and look. On a computer, drag to orbit.</li>
        <li>Pinch once to hide or show the scene. The left hand acts immediately. The right hand waits 0.45 s so a second pinch can switch modes. Spread reveals front to back.</li>
        <li>Turn on Edit placement, then pinch with both hands to move, rotate and scale.</li>
        <li>Reach into the scene with an open hand and hold about 0.3 s. Nearby splats drift apart, then gather back. This needs a sidecar.</li>
        <li>Hold a fist about 0.3 s to start the wind. Greener, higher splats move more. The person box in the sidecar stays still. The wind eases off after about 14 s.</li>
        <li>Pinch twice with the right hand within 0.45 s to switch mixed reality and full immersion.</li>
      </ol>
      <p>Quest Browser needs HTTPS. From <code>webxr/</code> run <code>npm run dev:https</code>, then open the Network URL on the headset and continue past the certificate warning. Same Wi-Fi as the computer. If the headset refuses the certificate, run <code>npm run build</code> and host <code>dist/</code> on any HTTPS server.</p>
      <p>A double pinch has to ask the browser for a new session immediately, so the visionOS 1.5 s room fade cannot finish first. A black clear starts as the sessions change, and the soft edge keeps animating afterwards. If the pinch is not accepted as a user gesture, use the buttons above. Controllers can pinch and two-hand grab. Fist wind and reach dissolve need tracked hands. This page was not tested on a Quest 3.</p>
    `,
  },
  zh: {
    title: "走进回忆",
    subtitle: "Quest 3 · Spark",
    lang: "EN",
    loading: "正在载入合成庭院…",
    loaded: (kept, source) => source > kept
      ? `显示 ${kept.toLocaleString()} / ${source.toLocaleString()} 个高斯（Quest 上限 ${QUEST_SPLAT_BUDGET.toLocaleString()}）。`
      : `已载入 ${kept.toLocaleString()} 个高斯。`,
    sidecarOn: " 找到附带 JSON：相机高度、柔边、风和伸手消散已打开。",
    sidecarOff: " 没有附带 JSON：场景仍会显示，伸手消散、风和柔边关闭。",
    flipped: " 这个文件是 y 向下的，已翻转成正立。",
    needSplat: "请选一个 .spz、.ply 或 .splat，如果有同名 .json 可以一起选。",
    failed: "这个场景打不开。",
    noXr: "这个浏览器没有 WebXR。电脑上仍可预览。Quest 上请打开 HTTPS 地址。",
    xrFailed: "头显没有开始会话。",
    enteredAr: "混合现实。在身前捏合。对着掌心捏是 Quest 的系统手势，会退出会话。",
    enteredVr: "全沉浸。",
    enterAr: "进入混合现实",
    enterVr: "进入全沉浸",
    exit: "退出",
    hide: "隐藏场景",
    show: "显示场景",
    edit: "编辑摆放",
    lock: "锁定摆放",
    windOn: "停风",
    windOff: "起风",
    file: "打开 .spz / .ply / .splat",
    style: "浮现",
    seconds: "秒",
    scale: "缩放",
    helpSummary: "手势，以及如何在 Quest 上打开",
    credit: "走进回忆，作者 xibihe。渲染使用 Spark（World Labs，MIT）。手势沿用 visionOS 应用。",
    help: `
      <ol>
        <li>走动、张望。在电脑上拖动可以环视。</li>
        <li>捏一下显示或隐藏，带浮现动画。左手立刻生效。右手会等 0.45 秒，以便第二下用来切换模式。默认 Spread 由近到远浮现。</li>
        <li>打开「编辑摆放」，双手捏合可以移动、旋转、缩放。</li>
        <li>张开手伸进场景并停约 0.3 秒，附近的高斯像尘埃一样散开，收手后聚回。需要附带 JSON。</li>
        <li>握拳约 0.3 秒起风。越高、越绿的部分摆得越多。JSON 里的人物区域不动。大约 14 秒后自己停。</li>
        <li>右手 0.45 秒内捏两下，在混合现实和全沉浸之间切换。</li>
      </ol>
      <p>Quest 浏览器需要 HTTPS。在 <code>webxr/</code> 里运行 <code>npm run dev:https</code>，用头显打开终端里的 Network 地址，并继续通过证书警告。电脑和头显要在同一个 Wi-Fi。如果头显拒绝自签证书，运行 <code>npm run build</code>，把 <code>dist/</code> 放到任意 HTTPS 静态服务器。</p>
      <p>双捏必须立刻向浏览器申请新的会话，所以 visionOS 那种先花 1.5 秒把房间渐黑再切换，在这里做不到。切换时清屏会变黑，柔边会在新会话里继续变化。如果捏合没有被当成用户操作，就用上面的按钮。手柄可以捏合和双手抓取。握拳起风和伸手消散需要手部追踪。这次没有在 Quest 3 上实测。</p>
    `,
  },
};

const canvas = document.querySelector("#view");
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false,
  alpha: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType("local-floor");
renderer.xr.setFramebufferScaleFactor(1);
renderer.setClearColor(0x10141a, 1);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x10141a);
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 80);
camera.position.set(0, 1.55, 0.55);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 1.35, -1.6);
controls.enableDamping = true;
camera.lookAt(controls.target);

const spark = new SparkRenderer({
  renderer,
  maxStdDev: Math.sqrt(5),
});
scene.add(spark);

const grid = new THREE.GridHelper(8, 16, 0x6d6456, 0x2a3138);
grid.position.y = 0.001;
scene.add(grid);

const dotGeometry = new THREE.SphereGeometry(0.008, 8, 6);
const dotMaterial = new THREE.MeshBasicMaterial({ color: 0xffe7b0 });
const handDots = [];
for (let i = 0; i < 50; i++) {
  const dot = new THREE.Mesh(dotGeometry, dotMaterial);
  dot.visible = false;
  dot.frustumCulled = false;
  scene.add(dot);
  handDots.push(dot);
}

const uniforms = createMemoryUniforms();
const modifier = createMemoryModifier(uniforms);
const state = createGestureState();
state.transitionDuration = CFG.defaultRevealDuration;

let lang = localStorage.getItem("wim-lang") === "zh" ? "zh" : "en";
let sidecar = null;
let mesh = null;
let samples = [];
let appliedMode = null;
let sessionBusy = false;
let placeOnNextFrame = false;
let placedOnce = false;
const inverse = new THREE.Matrix4();
const scratch = new THREE.Vector3();
const scratchDir = new THREE.Vector3();
const clearColor = new THREE.Color();
let scaleDragging = false;
let statusDetail = null;

const GESTURE_ZH = {
  "Pinch once to show or hide the scene.": "捏一下显示或隐藏场景。",
  "Edit placement · pinch with both hands to move, rotate and scale.": "编辑摆放 · 双手捏合可以移动、旋转、缩放。",
  "Placement locked · pinch once to show or hide the scene.": "摆放已锁定 · 捏一下显示或隐藏。",
  "The wind picks up.": "起风了。",
  "The wind settles.": "风停了。",
  "Move your hands a little further apart, then pinch.": "两只手再分开一点，然后捏合。",
  "Viewing · pinch once to gather the scene away.": "观看 · 捏一下把场景收起来。",
  "Viewing · pinch once to bring the scene in.": "观看 · 捏一下让场景浮现。",
  "Holding · move, rotate and scale with both hands; release to place.": "抓着 · 双手移动、旋转、缩放，松开就放下。",
  "Scene is here.": "场景在这里。",
  "Scene is gathered away.": "场景已收起。",
  "Immersion · switching to full VR. The edge softens.": "沉浸 · 正在切到全沉浸，边缘变柔。",
  "Back to mixed reality.": "回到混合现实。",
  "Scene appearing…": "场景正在浮现…",
  "Scene gathering away…": "场景正在收起…",
};

const $ = (id) => document.getElementById(id);
function text() { return COPY[lang]; }
function tr(message) {
  if (!message) return "";
  return lang === "zh" ? (GESTURE_ZH[message] || message) : message;
}

function setStatus(message) {
  const el = $("status");
  if (el.textContent !== message) el.textContent = message;
}

function renderLoadStatus() {
  if (!statusDetail) return;
  const copy = text();
  const bits = [copy.loaded(statusDetail.kept, statusDetail.source)];
  bits.push(statusDetail.sidecar ? copy.sidecarOn : copy.sidecarOff);
  if (statusDetail.flipped) bits.push(copy.flipped);
  setStatus(bits.join(""));
}

function applyLanguage() {
  const copy = text();
  document.documentElement.lang = lang === "zh" ? "zh" : "en";
  $("title").textContent = copy.title;
  $("subtitle").textContent = copy.subtitle;
  $("lang").textContent = copy.lang;
  $("enter-ar").textContent = copy.enterAr;
  $("enter-vr").textContent = copy.enterVr;
  $("exit-xr").textContent = copy.exit;
  $("file-label").textContent = copy.file;
  $("style-label").textContent = copy.style;
  $("duration-label").textContent = copy.seconds;
  $("scale-label").textContent = copy.scale;
  $("help-summary").textContent = copy.helpSummary;
  $("help").innerHTML = copy.help;
  $("credit").textContent = copy.credit;
  localStorage.setItem("wim-lang", lang);
}

function activeCamera() {
  return renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
}

function headPose() {
  const cam = activeCamera();
  cam.getWorldPosition(scratch);
  const position = { x: scratch.x, y: scratch.y, z: scratch.z };
  cam.getWorldDirection(scratchDir);
  return {
    position,
    forward: { x: scratchDir.x, y: scratchDir.y, z: scratchDir.z },
  };
}

function toLocal(v) {
  scratch.set(v.x, v.y, v.z).applyMatrix4(inverse);
  return { x: scratch.x, y: scratch.y, z: scratch.z };
}

function toDir(v) {
  scratchDir.set(v.x, v.y, v.z).transformDirection(inverse);
  return { x: scratchDir.x, y: scratchDir.y, z: scratchDir.z };
}

function applyPlacement() {
  if (!mesh) return;
  const placement = state.placement;
  mesh.position.set(placement.position.x, placement.position.y, placement.position.z);
  mesh.quaternion.set(placement.quaternion.x, placement.quaternion.y, placement.quaternion.z, placement.quaternion.w);
  mesh.scale.setScalar(placement.scale);
  if (!scaleDragging) $("scale").value = String(Math.min(4, Math.max(0.1, placement.scale)));
}

function placeAtViewer() {
  const head = headPose();
  const dir = { ...head.forward, y: 0 };
  const len = Math.hypot(dir.x, dir.z);
  if (len < 1e-4) {
    dir.x = 0;
    dir.z = -1;
  } else {
    dir.x /= len;
    dir.z /= len;
  }
  const height = sidecar?.cameraHeight ?? state.placement.position.y;
  state.placement.position.x = head.position.x;
  state.placement.position.y = height;
  state.placement.position.z = head.position.z;
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(dir.x, 0, dir.z),
  );
  state.placement.quaternion = { x: q.x, y: q.y, z: q.z, w: q.w };
  state.twoHandGrab = null;
  applyPlacement();
}

function recapture() {
  if (!samples.length || !mesh) return;
  mesh.updateMatrixWorld(true);
  inverse.copy(mesh.matrixWorld).invert();
  const head = headPose();
  state.revealFrame = captureReveal(
    samples,
    toLocal(head.position),
    toDir(head.forward),
    toDir({ x: 0, y: 1, z: 0 }),
    state.placement.scale,
  );
}

function readInput(frame) {
  const out = { left: null, right: null, joints: [], hands: false };
  const session = renderer.xr.getSession();
  const reference = renderer.xr.getReferenceSpace();
  if (!session || !frame || !reference) return out;
  for (const source of session.inputSources) {
    const side = source.handedness;
    if (side !== "left" && side !== "right") continue;
    if (source.hand && frame.getJointPose) {
      const joints = {};
      for (const name of HAND_JOINTS) {
        const space = source.hand.get(name);
        if (!space) continue;
        const pose = frame.getJointPose(space, reference);
        if (!pose) continue;
        const p = pose.transform.position;
        const point = { x: p.x, y: p.y, z: p.z };
        joints[name] = point;
        out.joints.push(point);
      }
      const sample = handFromJoints(joints);
      if (sample) {
        out[side] = sample;
        out.hands = true;
        continue;
      }
    }
    const space = source.gripSpace || source.targetRaySpace;
    if (!space || !frame.getPose) continue;
    const pose = frame.getPose(space, reference);
    if (!pose) continue;
    const p = pose.transform.position;
    const pressed = Boolean(source.gamepad?.buttons?.[0]?.pressed);
    out[side] = handFromController({ x: p.x, y: p.y, z: p.z }, pressed);
  }
  return out;
}

function updateDots(joints) {
  for (let i = 0; i < handDots.length; i++) {
    const point = joints[i];
    handDots[i].visible = Boolean(point);
    if (point) handDots[i].position.set(point.x, point.y, point.z);
  }
}

function applyClear(levels) {
  const presenting = renderer.xr.isPresenting;
  if (!presenting) {
    scene.background = clearColor.set(0x10141a);
    renderer.setClearColor(clearColor, 1);
    return;
  }
  if (appliedMode === "immersive-ar") {
    scene.background = null;
    renderer.setClearColor(0x000000, levels.surround);
    return;
  }
  const dim = 1 - levels.surround;
  clearColor.setRGB(0.012 * dim, 0.018 * dim, 0.025 * dim);
  scene.background = clearColor;
  renderer.setClearColor(clearColor, 1);
}

async function requestMode(mode) {
  const copy = text();
  if (!navigator.xr) {
    setStatus(copy.noXr);
    return;
  }
  if (sessionBusy || (appliedMode === mode && renderer.xr.isPresenting)) return;
  sessionBusy = true;
  try {
    const current = renderer.xr.getSession();
    if (current) await current.end();
    const session = await navigator.xr.requestSession(mode, {
      requiredFeatures: ["local-floor"],
      optionalFeatures: ["hand-tracking", "dom-overlay"],
      domOverlay: { root: $("hud") },
    });
    renderer.xr.setReferenceSpaceType("local-floor");
    renderer.xr.setFramebufferScaleFactor(1);
    await renderer.xr.setSession(session);
    appliedMode = mode;
    state.immersive = mode === "immersive-vr";
    if (!placedOnce) placeOnNextFrame = true;
    session.addEventListener("end", () => {
      if (appliedMode === mode) appliedMode = null;
      refreshButtons();
    });
    setStatus(mode === "immersive-ar" ? copy.enteredAr : copy.enteredVr);
  } catch (error) {
    console.error(error);
    setStatus(`${copy.xrFailed} ${error?.message || ""}`.trim());
  } finally {
    sessionBusy = false;
    refreshButtons();
  }
}

function refreshButtons() {
  const copy = text();
  const presenting = renderer.xr.isPresenting;
  $("exit-xr").hidden = !presenting;
  $("toggle-scene").disabled = state.editing;
  $("toggle-scene").textContent = state.sceneRevealed ? copy.hide : copy.show;
  $("toggle-edit").textContent = state.editing ? copy.lock : copy.edit;
  $("toggle-wind").textContent = state.windOn ? copy.windOn : copy.windOff;
  $("toggle-wind").disabled = !state.hasSidecar;
  const gesture = $("gesture");
  const line = [tr(state.gestureMessage), tr(state.message)].filter(Boolean).join(" ");
  if (gesture.textContent !== line) gesture.textContent = line;
}

async function openScene(source) {
  const copy = text();
  setStatus(copy.loading);
  const loaded = await loadSplat(source);
  const capped = await capToBudget(loaded);
  const next = capped.mesh;
  const nextSamples = collectSamples(next);
  const flipped = orientUpright(next, nextSamples, sidecar?.cameraHeight ?? null);
  if (mesh) {
    scene.remove(mesh);
    mesh.dispose();
  }
  mesh = next;
  samples = nextSamples;
  mesh.objectModifiers = [modifier];
  mesh.updateGenerator();
  scene.add(mesh);
  state.pointCount = capped.kept;
  state.hasSidecar = Boolean(sidecar?.edgeFrame);
  state.placement = createPlacement();
  if (sidecar?.cameraHeight != null) state.placement.position.y = sidecar.cameraHeight;
  else {
    const box = mesh.getBoundingBox(true);
    state.placement.position.y = Number.isFinite(box.min.y) ? -box.min.y : 0;
  }
  state.placement.scale = 1;
  applyPlacement();
  recapture();
  statusDetail = { kept: capped.kept, source: capped.sourceCount, sidecar: state.hasSidecar, flipped };
  renderLoadStatus();
  refreshButtons();
}

function publicAsset(path) {
  const base = import.meta.env.BASE_URL || "/";
  return `${base}${String(path).replace(/^\//, "")}`;
}

async function loadDefault() {
  const response = await fetch(publicAsset("samples/synthetic-courtyard.json"));
  sidecar = parseSidecar(await response.text());
  await openScene({
    url: publicAsset("samples/synthetic-courtyard.spz"),
    fileName: "synthetic-courtyard.spz",
  });
}

async function onFiles(fileList) {
  const files = [...fileList];
  const splat = files.find((file) => /\.(spz|ply|splat|sog)$/i.test(file.name));
  const json = files.find((file) => /\.json$/i.test(file.name));
  if (!splat) {
    setStatus(text().needSplat);
    return;
  }
  sidecar = json ? parseSidecar(await json.text()) : null;
  const bytes = new Uint8Array(await splat.arrayBuffer());
  try {
    await openScene({ bytes, fileName: splat.name });
  } catch (error) {
    console.error(error);
    setStatus(`${text().failed} ${error?.message || ""}`.trim());
  }
}

$("lang").addEventListener("click", () => {
  lang = lang === "en" ? "zh" : "en";
  applyLanguage();
  renderLoadStatus();
  refreshButtons();
});
$("enter-ar").addEventListener("click", () => requestMode("immersive-ar"));
$("enter-vr").addEventListener("click", () => requestMode("immersive-vr"));
$("exit-xr").addEventListener("click", () => renderer.xr.getSession()?.end());
$("toggle-scene").addEventListener("click", () => {
  if (state.editing) return;
  setVisibility(state, !state.sceneRevealed, performance.now() / 1000);
  state.message = state.sceneRevealed ? "Scene appearing…" : "Scene gathering away…";
  refreshButtons();
});
$("toggle-edit").addEventListener("click", () => {
  setEditing(state, !state.editing, performance.now() / 1000);
  refreshButtons();
});
$("toggle-wind").addEventListener("click", () => {
  state.windRequest += 1;
});
$("style").addEventListener("change", () => {
  state.revealRecapture = true;
});
$("duration").addEventListener("input", () => {
  state.transitionDuration = Number($("duration").value);
});
$("scale").addEventListener("pointerdown", () => { scaleDragging = true; });
$("scale").addEventListener("pointerup", () => { scaleDragging = false; });
$("scale").addEventListener("input", () => {
  state.placement.scale = Number($("scale").value);
  state.twoHandGrab = null;
});
$("file").addEventListener("change", (event) => {
  onFiles(event.target.files);
  event.target.value = "";
});
window.addEventListener("dragover", (event) => event.preventDefault());
window.addEventListener("drop", (event) => {
  event.preventDefault();
  if (event.dataTransfer?.files?.length) onFiles(event.dataTransfer.files);
});
window.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  const now = performance.now() / 1000;
  if (event.key === "h" && !state.editing) setVisibility(state, !state.sceneRevealed, now);
  if (event.key === "e") setEditing(state, !state.editing, now);
  if (event.key === "w") state.windRequest += 1;
});
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

applyLanguage();
refreshButtons();
if (!navigator.xr) setStatus(text().noXr);

loadDefault().catch((error) => {
  console.error(error);
  setStatus(`${text().failed} ${error?.message || ""}`.trim());
});

renderer.setAnimationLoop((time, frame) => {
  const now = performance.now() / 1000;
  if (!renderer.xr.isPresenting) controls.update();
  grid.visible = !renderer.xr.isPresenting;
  if (placeOnNextFrame && renderer.xr.isPresenting) {
    placeAtViewer();
    placeOnNextFrame = false;
    placedOnce = true;
  }
  const input = readInput(frame);
  updateDots(input.joints);
  if (mesh) {
    mesh.updateMatrixWorld(true);
    inverse.copy(mesh.matrixWorld).invert();
  }
  stepGestures(state, {
    now,
    left: input.left,
    right: input.right,
    touch: mesh ? {
      samples,
      scale: state.placement.scale,
      head: headPose(),
      worldUp: { x: 0, y: 1, z: 0 },
      worldToLocal: toLocal,
      directionToLocal: toDir,
    } : null,
  });
  if (state.revealRecapture) {
    state.revealRecapture = false;
    recapture();
  }
  if (state.modeSwitch && renderer.xr.isPresenting) requestMode(state.modeSwitch);
  applyPlacement();
  const levels = immersionLevels(state, now);
  applyClear(levels);
  syncMemoryUniforms(uniforms, {
    progress: visibilityProgress(state, now),
    style: Number($("style").value),
    scale: state.placement.scale,
    reveal: state.revealFrame,
    time: now % 3600,
    edgeFrame: sidecar?.edgeFrame ?? null,
    edgeMix: sidecar?.edgeFrame ? levels.edge : 0,
    windConfig: sidecar?.windConfig ?? null,
    windLevel: state.windLevel,
    windShimmer: sidecar?.hasWater ? 0.08 : 0,
    touchA: state.touchA,
    touchB: state.touchB,
    touchAmount: state.touchAmount,
    touchUp: state.touchUp,
    touchDrift: state.touchDrift,
  });
  refreshButtons();
  // Spark bakes modifier output into a texture. Animated reveal, wind,
  // edge and dissolve have to bump the version or the GPU keeps the first frame.
  if (mesh) mesh.updateVersion();
  renderer.render(scene, camera);
});
