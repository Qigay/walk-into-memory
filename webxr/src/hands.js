export const HAND_JOINTS = [
  "wrist",
  "thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip",
  "index-finger-metacarpal", "index-finger-phalanx-proximal", "index-finger-phalanx-intermediate", "index-finger-phalanx-distal", "index-finger-tip",
  "middle-finger-metacarpal", "middle-finger-phalanx-proximal", "middle-finger-phalanx-intermediate", "middle-finger-phalanx-distal", "middle-finger-tip",
  "ring-finger-metacarpal", "ring-finger-phalanx-proximal", "ring-finger-phalanx-intermediate", "ring-finger-phalanx-distal", "ring-finger-tip",
  "pinky-finger-metacarpal", "pinky-finger-phalanx-proximal", "pinky-finger-phalanx-intermediate", "pinky-finger-phalanx-distal", "pinky-finger-tip",
];

/** WebXR joint chains approximating the visionOS finger curl (tip-to-base ÷ bone length). */
const FINGERS = [
  ["index-finger-metacarpal", "index-finger-phalanx-proximal", "index-finger-phalanx-intermediate", "index-finger-tip"],
  ["middle-finger-metacarpal", "middle-finger-phalanx-proximal", "middle-finger-phalanx-intermediate", "middle-finger-tip"],
  ["ring-finger-metacarpal", "ring-finger-phalanx-proximal", "ring-finger-phalanx-intermediate", "ring-finger-tip"],
  ["pinky-finger-metacarpal", "pinky-finger-phalanx-proximal", "pinky-finger-phalanx-intermediate", "pinky-finger-tip"],
];

const FINGERS_NO_METACARPAL = [
  ["index-finger-phalanx-proximal", "index-finger-phalanx-intermediate", "index-finger-phalanx-distal", "index-finger-tip"],
  ["middle-finger-phalanx-proximal", "middle-finger-phalanx-intermediate", "middle-finger-phalanx-distal", "middle-finger-tip"],
  ["ring-finger-phalanx-proximal", "ring-finger-phalanx-intermediate", "ring-finger-phalanx-distal", "ring-finger-tip"],
  ["pinky-finger-phalanx-proximal", "pinky-finger-phalanx-intermediate", "pinky-finger-phalanx-distal", "pinky-finger-tip"],
];

export function distance(a, b) {
  const x = a.x - b.x;
  const y = a.y - b.y;
  const z = a.z - b.z;
  return Math.hypot(x, y, z);
}

function mid(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
}

function blend(knuckle, index, middle) {
  return {
    x: knuckle.x * 0.5 + index.x * 0.25 + middle.x * 0.25,
    y: knuckle.y * 0.5 + index.y * 0.25 + middle.y * 0.25,
    z: knuckle.z * 0.5 + index.z * 0.25 + middle.z * 0.25,
  };
}

/** Straightest finger, as a ratio. Open hand ≈ 0.95, fist ≈ 0.3–0.5. Null if the joints are missing. */
export function fingerCurl(joints) {
  const chains = joints["index-finger-metacarpal"] ? FINGERS : FINGERS_NO_METACARPAL;
  let worst = 0;
  for (const names of chains) {
    const points = names.map((name) => joints[name]);
    if (points.some((point) => !point)) return null;
    let chain = 0;
    for (let i = 0; i < points.length - 1; i++) chain += distance(points[i], points[i + 1]);
    if (chain <= 1e-4) return null;
    worst = Math.max(worst, distance(points[0], points[points.length - 1]) / chain);
  }
  return worst;
}

/**
 * Pinch and reach samples in the same space as `joints` (WebXR reference space).
 * Pinch position is the thumb/index midpoint. Reach is the middle knuckle blended
 * with the index and middle tips, matching the visionOS app.
 */
export function handFromJoints(joints) {
  if (!joints) return null;
  const thumb = joints["thumb-tip"];
  const index = joints["index-finger-tip"];
  if (!thumb || !index) return null;
  const middle = joints["middle-finger-tip"];
  const knuckle = joints["middle-finger-metacarpal"] || joints["middle-finger-phalanx-proximal"];
  const gap = distance(thumb, index);
  return {
    pinchGap: gap,
    pinchPosition: mid(thumb, index),
    curl: fingerCurl(joints),
    reachPosition: knuckle && middle ? blend(knuckle, index, middle) : mid(thumb, index),
    reachGap: gap,
  };
}

/** Controller fallback: a pressed trigger is a pinch. No curl, so fist and reach stay off. */
export function handFromController(position, pressed) {
  if (!position) return null;
  return {
    pinchGap: pressed ? 0.01 : 0.1,
    pinchPosition: { x: position.x, y: position.y, z: position.z },
    curl: null,
    reachPosition: null,
    reachGap: null,
  };
}
