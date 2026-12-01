import { CFG } from "./cfg.js";
import { immersionLevels, visibilityProgress } from "./reveal.js";

export { CFG } from "./cfg.js";
export { immersionLevels, visibilityProgress };

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function mul(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a, b) {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function length(a) {
  return Math.hypot(a.x, a.y, a.z);
}

function normalize(a) {
  const len = length(a);
  if (len < 1e-8) return { x: 0, y: 0, z: 0 };
  return mul(a, 1 / len);
}

function distance(a, b) {
  return length(sub(a, b));
}

export function quatIdentity() {
  return { x: 0, y: 0, z: 0, w: 1 };
}

export function quatConjugate(q) {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

/** Rotate a vector by a unit quaternion. */
export function quatRotate(q, v) {
  const qv = { x: q.x, y: q.y, z: q.z };
  const uv = cross(qv, v);
  const uuv = cross(qv, uv);
  return add(v, add(mul(uv, 2 * q.w), mul(uuv, 2)));
}

export function quatNormalize(q) {
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (len < 1e-8) return quatIdentity();
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

export function quatMul(a, b) {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** Shortest rotation taking unit vector `from` onto unit vector `to`. */
export function quatFromUnitVectors(from, to) {
  const r = dot(from, to) + 1;
  if (r < 1e-6) {
    if (Math.abs(from.x) > Math.abs(from.z)) return quatNormalize({ x: -from.y, y: from.x, z: 0, w: 0 });
    return quatNormalize({ x: 0, y: -from.z, z: from.y, w: 0 });
  }
  return quatNormalize({
    x: from.y * to.z - from.z * to.y,
    y: from.z * to.x - from.x * to.z,
    z: from.x * to.y - from.y * to.x,
    w: r,
  });
}

export function quatSlerp(a, b, t) {
  let bx = b.x;
  let by = b.y;
  let bz = b.z;
  let bw = b.w;
  let cos = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (cos < 0) {
    bx = -bx; by = -by; bz = -bz; bw = -bw; cos = -cos;
  }
  if (cos > 0.9995) return quatNormalize({
    x: a.x + (bx - a.x) * t,
    y: a.y + (by - a.y) * t,
    z: a.z + (bz - a.z) * t,
    w: a.w + (bw - a.w) * t,
  });
  const theta = Math.acos(Math.min(1, cos));
  const sin = Math.sin(theta);
  const wa = Math.sin((1 - t) * theta) / sin;
  const wb = Math.sin(t * theta) / sin;
  return { x: a.x * wa + bx * wb, y: a.y * wa + by * wb, z: a.z * wa + bz * wb, w: a.w * wa + bw * wb };
}

export function createPlacement(position = { x: 0, y: 0, z: 0 }) {
  return { position: { ...position }, quaternion: quatIdentity(), scale: 1 };
}

export function createGestureState() {
  return {
    editing: false,
    sceneRevealed: true,
    visibilityStart: -Infinity,
    visibilityFrom: 1,
    transitionDuration: CFG.defaultRevealDuration,
    revealRecapture: false,
    immersive: false,
    immersionStart: -Infinity,
    immersionFromSurround: 0,
    immersionFromEdge: 0,
    modeSwitch: null,
    hasSidecar: false,
    windEnabled: true,
    windRequest: 0,
    windOn: false,
    windLevel: 0,
    touchEnabled: true,
    touchA: { x: 0, y: 0, z: 0, r: 0 },
    touchB: { x: 0, y: 0, z: 0, r: 0 },
    touchAmount: { x: 0, y: 0 },
    touchUp: { x: 0, y: 1, z: 0 },
    touchDrift: 0.05,
    pointCount: 0,
    placement: createPlacement(),
    message: "",
    gestureMessage: "Pinch once to show or hide the scene.",
    leftPinching: false,
    rightPinching: false,
    pinchArmed: true,
    rightTapDown: false,
    rightTapFirst: null,
    rightSinglePending: false,
    twoHandGrab: null,
    fistHeld: [false, false],
    fistHold: [0, 0],
    fistArmed: [true, true],
    windOnSince: 0,
    windProgress: 0,
    windClock: null,
    lastWindRequest: 0,
    touchClock: null,
    touchCenter: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }],
    touchAmountValue: [0, 0],
    touchGrowth: [0, 0],
    touchRadius: [0, 0],
    touchHold: [0, 0],
    touchLastPinch: [-Infinity, -Infinity],
  };
}

export function setVisibility(state, visible, now) {
  state.visibilityFrom = visibilityProgress(state, now);
  state.revealRecapture = state.visibilityFrom <= 0.0001 || state.visibilityFrom >= 0.9999;
  state.visibilityStart = now;
  state.sceneRevealed = visible;
}

export function toggleImmersion(state, now) {
  const current = immersionLevels(state, now);
  state.immersionFromSurround = current.surround;
  state.immersionFromEdge = current.edge;
  state.immersive = !state.immersive;
  state.immersionStart = now;
  state.modeSwitch = state.immersive ? "immersive-vr" : "immersive-ar";
}

export function setEditing(state, editing, now) {
  if (state.editing === editing) return;
  state.editing = editing;
  state.twoHandGrab = null;
  state.pinchArmed = false;
  if (editing) {
    state.sceneRevealed = true;
    state.visibilityStart = -Infinity;
    state.visibilityFrom = 1;
    state.message = "Edit placement · pinch with both hands to move, rotate and scale.";
  } else {
    state.message = "Placement locked · pinch once to show or hide the scene.";
  }
  void now;
}

function pinchActive(hand, held) {
  if (!hand) return false;
  return hand.pinchGap < (held ? CFG.pinchRelease : CFG.pinchEngage);
}

/** A fist is never a pinch. Missing curl (a controller) is treated as an open hand. */
function pinchSample(hand) {
  if (!hand) return null;
  const curl = hand.curl ?? 1;
  if (curl < CFG.openHandCurl) return null;
  return hand;
}

function updateWind(state, curls, now) {
  const dt = Math.max(0, Math.min(0.1, now - (state.windClock ?? now)));
  state.windClock = now;
  const available = state.hasSidecar;
  let toggle = false;
  if (state.windRequest !== state.lastWindRequest) {
    state.lastWindRequest = state.windRequest;
    if (available) toggle = true;
  }
  for (let i = 0; i < 2; i++) {
    const curl = curls[i];
    if (curl == null) {
      state.fistHeld[i] = false;
      state.fistHold[i] = 0;
      continue;
    }
    state.fistHeld[i] = curl < (state.fistHeld[i] ? CFG.fistRelease : CFG.fistEngage);
    if (state.fistHeld[i]) {
      state.fistHold[i] += dt;
      if (state.fistArmed[i] && state.fistHold[i] >= CFG.fistHoldSeconds && available &&
          state.windEnabled && state.sceneRevealed) {
        state.fistArmed[i] = false;
        toggle = true;
      }
    } else {
      state.fistHold[i] = 0;
      state.fistArmed[i] = true;
    }
  }
  if (!available) {
    state.windOn = false;
    state.windProgress = 0;
  }
  if (toggle) {
    state.windOn = !state.windOn;
    if (state.windOn) state.windOnSince = now;
    state.message = state.windOn ? "The wind picks up." : "The wind settles.";
  }
  if (state.windOn && now - state.windOnSince > CFG.windHoldSeconds) state.windOn = false;
  state.windProgress = state.windOn
    ? Math.min(1, state.windProgress + dt / 1.5)
    : Math.max(0, state.windProgress - dt / 3);
  const p = state.windProgress;
  let level = p * p * (3 - 2 * p);
  if (state.windOn) {
    const x = (now - state.windOnSince - 1.2) / 0.6;
    level *= 1 + 0.35 * Math.exp(-x * x);
  }
  state.windLevel = level;
}

function updateTouch(state, hands, touch, now) {
  const dt = Math.max(0, Math.min(0.1, now - (state.touchClock ?? now)));
  state.touchClock = now;
  const active = state.touchEnabled && state.hasSidecar && state.sceneRevealed &&
    touch && touch.samples && touch.samples.length > 0 && touch.head;
  const scale = Math.max(touch?.scale ?? 1, 1e-3);
  for (let i = 0; i < 2; i++) {
    const hand = hands[i];
    let target = null;
    let depth = 0;
    const curl = hand?.curl ?? 1;
    if (active && hand?.reachPosition && curl > CFG.openHandCurl) {
      if (hand.reachGap < 0.045) state.touchLastPinch[i] = now;
      const headPos = touch.head.position;
      const forward = normalize(touch.head.forward);
      const toHand = sub(hand.reachPosition, headPos);
      const along = dot(toHand, forward);
      const pinchedRecently = now - state.touchLastPinch[i] < 0.8;
      if (hand.reachGap > 0.06 && along > 0.33 && !pinchedRecently) {
        const local = touch.worldToLocal(hand.reachPosition);
        const dir = normalize(touch.directionToLocal(normalize(toHand)));
        const headLocal = touch.worldToLocal(headPos);
        const near = 0.3 / scale;
        let bestT = Infinity;
        let touching = false;
        for (const sample of touch.samples) {
          const v = sub(sample, local);
          if (dot(v, v) < near * near) {
            touching = true;
            break;
          }
          const t = dot(v, dir);
          if (t > 0 && t < bestT && length(sub(v, mul(dir, t))) < 0.08 * t + 0.05 / scale) bestT = t;
        }
        if (touching) target = local;
        else if (Number.isFinite(bestT)) target = add(local, mul(dir, bestT));
        if (target) depth = distance(headLocal, target);
      }
    }
    if (target) {
      state.touchHold[i] += dt;
      if (state.touchAmountValue[i] < 0.003) state.touchCenter[i] = target;
      else {
        const follow = 1 - Math.exp(-dt / 0.25);
        state.touchCenter[i] = add(state.touchCenter[i], mul(sub(target, state.touchCenter[i]), follow));
      }
      if (state.touchHold[i] > CFG.touchHoldSeconds) {
        state.touchAmountValue[i] += (1 - state.touchAmountValue[i]) * (1 - Math.exp(-dt / 1));
        state.touchGrowth[i] = Math.min(1, state.touchGrowth[i] + dt / 6);
      }
      const g = state.touchGrowth[i];
      state.touchRadius[i] = Math.max((0.15 + 0.2 * g) / scale, depth * (0.04 + 0.08 * g));
    } else {
      state.touchHold[i] = 0;
      state.touchAmountValue[i] *= Math.exp(-dt / 1);
      state.touchGrowth[i] *= Math.exp(-dt / 2);
      if (state.touchAmountValue[i] < 0.003) {
        state.touchAmountValue[i] = 0;
        state.touchGrowth[i] = 0;
      }
    }
  }
  const a = state.touchCenter[0];
  const b = state.touchCenter[1];
  state.touchA = { x: a.x, y: a.y, z: a.z, r: state.touchRadius[0] };
  state.touchB = { x: b.x, y: b.y, z: b.z, r: state.touchRadius[1] };
  state.touchAmount = { x: state.touchAmountValue[0], y: state.touchAmountValue[1] };
  if (touch?.worldUp) state.touchUp = normalize(touch.directionToLocal(touch.worldUp));
  state.touchDrift = 0.05 / scale;
}

function updateTwoHand(state, left, right, now) {
  if (!(state.editing && state.pointCount > 0 && state.leftPinching && state.rightPinching && left && right)) {
    state.twoHandGrab = null;
    if (state.editing) state.gestureMessage = "Edit placement · pinch with both hands to move, rotate and scale.";
    else state.gestureMessage = state.sceneRevealed
      ? "Viewing · pinch once to gather the scene away."
      : "Viewing · pinch once to bring the scene in.";
    return;
  }
  const midpoint = mul(add(left.pinchPosition, right.pinchPosition), 0.5);
  const span = distance(left.pinchPosition, right.pinchPosition);
  if (span < CFG.minimumHandSpan) {
    state.twoHandGrab = null;
    state.gestureMessage = "Move your hands a little further apart, then pinch.";
    return;
  }
  const direction = normalize(sub(right.pinchPosition, left.pinchPosition));
  const placement = state.placement;
  let grab = state.twoHandGrab;
  if (!grab) {
    const local = mul(quatRotate(quatConjugate(placement.quaternion), sub(midpoint, placement.position)), 1 / placement.scale);
    grab = {
      distance: span,
      localPivot: local,
      startScale: placement.scale,
      startDirection: direction,
      startOrientation: { ...placement.quaternion },
      filteredMidpoint: midpoint,
      filteredScale: placement.scale,
      filteredOrientation: { ...placement.quaternion },
      time: now,
    };
    state.twoHandGrab = grab;
  } else {
    const dt = now - grab.time;
    if (dt > 0 && dt < CFG.maximumGestureGap) {
      const factor = 1 - Math.exp(-dt / CFG.gestureDamping);
      const targetScale = Math.min(CFG.maximumScale, Math.max(CFG.minimumScale, grab.startScale * span / grab.distance));
      grab.filteredMidpoint = add(grab.filteredMidpoint, mul(sub(midpoint, grab.filteredMidpoint), factor));
      grab.filteredScale += (targetScale - grab.filteredScale) * factor;
      const delta = quatFromUnitVectors(grab.startDirection, direction);
      const targetOrientation = quatMul(delta, grab.startOrientation);
      grab.filteredOrientation = quatSlerp(grab.filteredOrientation, targetOrientation, factor);
      grab.time = now;
      placement.scale = grab.filteredScale;
      placement.quaternion = grab.filteredOrientation;
      const offset = quatRotate(placement.quaternion, mul(grab.localPivot, grab.filteredScale));
      placement.position = sub(grab.filteredMidpoint, offset);
    } else {
      state.twoHandGrab = null;
    }
  }
  state.gestureMessage = "Holding · move, rotate and scale with both hands; release to place.";
}

/**
 * Advance pinch, two-hand transform, reach dissolve and fist wind by one frame.
 * `input.left` / `input.right` are hand samples or null. `input.touch` is optional.
 * A right-hand double pinch sets `state.modeSwitch` to the session mode to request.
 */
export function stepGestures(state, input) {
  const now = input.now;
  state.modeSwitch = null;
  const leftHand = pinchSample(input.left);
  const rightHand = pinchSample(input.right);
  state.leftPinching = leftHand ? pinchActive(leftHand, state.leftPinching) : false;
  state.rightPinching = rightHand ? pinchActive(rightHand, state.rightPinching) : false;
  if (!state.leftPinching && !state.rightPinching) state.pinchArmed = true;

  if (!state.editing && Number.isFinite(state.visibilityStart) &&
      now - state.visibilityStart >= state.transitionDuration) {
    state.visibilityStart = -Infinity;
    state.visibilityFrom = state.sceneRevealed ? 1 : 0;
    state.message = state.sceneRevealed ? "Scene is here." : "Scene is gathered away.";
  }

  let singleDue = false;
  if (state.rightTapFirst != null && now - state.rightTapFirst > CFG.doublePinchWindow) {
    state.rightTapFirst = null;
    singleDue = state.rightSinglePending;
    state.rightSinglePending = false;
  }
  const tapDown = rightHand ? rightHand.pinchGap < (state.rightTapDown ? CFG.tapRelease : CFG.pinchEngage) : false;
  if (tapDown && !state.rightTapDown && !state.leftPinching && state.pointCount > 0) {
    if (state.rightTapFirst != null) {
      state.rightTapFirst = null;
      state.rightSinglePending = false;
      toggleImmersion(state, now);
      state.message = state.immersive
        ? "Immersion · switching to full VR. The edge softens."
        : "Back to mixed reality.";
    } else {
      state.rightTapFirst = now;
      state.rightSinglePending = !state.editing && state.pinchArmed;
    }
  }
  state.rightTapDown = tapDown;

  const immediate = state.pinchArmed && state.leftPinching;
  if (!state.editing && state.pointCount > 0 && (immediate || singleDue)) {
    setVisibility(state, !state.sceneRevealed, now);
    state.message = state.sceneRevealed ? "Scene appearing…" : "Scene gathering away…";
    state.pinchArmed = false;
  }

  updateTwoHand(state, leftHand, rightHand, now);
  updateTouch(state, [input.left, input.right], input.touch, now);
  updateWind(state, [input.left?.curl ?? null, input.right?.curl ?? null], now);
  return state;
}
