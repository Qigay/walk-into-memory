import { CFG } from "./cfg.js";

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scale(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function length(a) {
  return Math.hypot(a.x, a.y, a.z);
}

function normalize(a) {
  const len = length(a);
  if (len < 1e-8) return { x: 0, y: 1, z: 0 };
  return scale(a, 1 / len);
}

/** Evenly spaced splat indices, same selection as the visionOS loader. */
export function sampleIndices(count, sampleCount = CFG.revealSampleCount) {
  const n = Math.min(count, sampleCount);
  const indices = [];
  if (n <= 0) return indices;
  for (let i = 0; i < n; i++) indices.push(Math.floor((i * count + Math.floor(count / 2)) / n));
  return indices;
}

/**
 * Freeze the reveal frame (origin, direction, depth quantiles) the way
 * `RenderState.captureRevealDirection` does. `samples` are object-space centers.
 */
export function captureReveal(samples, origin, direction, up, sceneScale = 1) {
  const forward = normalize(direction);
  const vertical = normalize(up);
  const minimumSpan = 0.25 / Math.max(sceneScale, 1e-3);
  const depths = samples
    .map((point) => dot(sub(point, origin), forward))
    .filter((depth) => Number.isFinite(depth) && depth >= 0)
    .sort((a, b) => a - b);
  let quantiles = [];
  let near = 0;
  let far = 10 / Math.max(sceneScale, 1e-3);
  if (depths.length) {
    quantiles = [];
    for (let i = 0; i <= 16; i++) quantiles.push(depths[Math.floor((depths.length - 1) * i / 16)]);
    for (let i = 1; i < 17; i++) quantiles[i] = Math.max(quantiles[i], quantiles[i - 1] + 0.0005);
    near = depths[Math.floor((depths.length - 1) * 0.02)];
    far = Math.max(near + minimumSpan, depths[Math.floor((depths.length - 1) * 0.98)]);
  }
  const heights = samples.map((point) => dot(sub(point, origin), vertical)).sort((a, b) => a - b);
  let low = -1;
  let high = 1;
  if (heights.length) {
    low = heights[Math.floor((heights.length - 1) * 0.02)];
    high = Math.max(low + minimumSpan, heights[Math.floor((heights.length - 1) * 0.98)]);
  }
  const center = add(add(origin, scale(forward, (near + far) * 0.5)), scale(vertical, (low + high) * 0.5));
  const radii = samples.map((point) => {
    const q = sub(point, center);
    const axial = scale(vertical, dot(q, vertical));
    return length(sub(q, axial));
  }).sort((a, b) => a - b);
  let radius = 5;
  if (radii.length) radius = Math.max(minimumSpan, radii[Math.floor((radii.length - 1) * 0.98)]);
  return { origin: { ...origin }, direction: forward, up: vertical, near, far, quantiles, low, high, radius };
}

export function visibilityProgress(state, now) {
  if (!Number.isFinite(state.visibilityStart)) return state.sceneRevealed ? 1 : 0;
  const elapsed = Math.min(1, Math.max(0, (now - state.visibilityStart) / state.transitionDuration));
  const eased = elapsed * elapsed * (3 - 2 * elapsed);
  return state.visibilityFrom + ((state.sceneRevealed ? 1 : 0) - state.visibilityFrom) * eased;
}

export function smootherstep(x) {
  const s = Math.max(0, Math.min(1, x));
  return s * s * s * (s * (s * 6 - 15) + 10);
}

/** (surround darkness, edge softness), continuing from the current value if reversed. */
export function immersionLevels(state, now) {
  const target = state.immersive ? 1 : 0;
  if (!Number.isFinite(state.immersionStart)) return { surround: target, edge: target };
  const dt = now - state.immersionStart;
  return {
    surround: state.immersionFromSurround + (target - state.immersionFromSurround) * smootherstep(dt / CFG.immersionSurroundDuration),
    edge: state.immersionFromEdge + (target - state.immersionFromEdge) * smootherstep(dt / CFG.immersionEdgeDuration),
  };
}
