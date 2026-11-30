import assert from "node:assert/strict";
import test from "node:test";
import { strideFor, QUEST_SPLAT_BUDGET } from "../src/budget.js";
import {
  createGestureState,
  createPlacement,
  immersionLevels,
  quatRotate,
  setEditing,
  stepGestures,
  visibilityProgress,
} from "../src/gestures.js";
import { fingerCurl, handFromJoints } from "../src/hands.js";
import { fileIsYDown } from "../src/orient.js";
import { captureReveal } from "../src/reveal.js";
import { parseSidecar } from "../src/sidecar.js";

function hand(partial) {
  return {
    pinchGap: 0.1,
    pinchPosition: { x: 0, y: 1.2, z: -0.4 },
    curl: 0.95,
    reachPosition: { x: 0, y: 1.2, z: -0.4 },
    reachGap: 0.1,
    ...partial,
  };
}

test("left pinch toggles the reveal and does not repeat until release", () => {
  const state = createGestureState();
  state.pointCount = 100;
  stepGestures(state, { now: 1, left: hand({ pinchGap: 0.02 }), right: null });
  assert.equal(state.sceneRevealed, false);
  stepGestures(state, { now: 1.1, left: hand({ pinchGap: 0.02 }), right: null });
  assert.equal(state.sceneRevealed, false);
  stepGestures(state, { now: 1.2, left: hand({ pinchGap: 0.08 }), right: null });
  stepGestures(state, { now: 1.3, left: hand({ pinchGap: 0.02 }), right: null });
  assert.equal(state.sceneRevealed, true);
  const progress = visibilityProgress(state, 1.3);
  assert.ok(progress > 0 && progress < 1);
});

test("a right-hand double pinch switches immersion and does not hide the scene", () => {
  const state = createGestureState();
  state.pointCount = 100;
  const pinch = hand({ pinchGap: 0.02, pinchPosition: { x: 0.2, y: 1.2, z: -0.3 } });
  const open = hand({ pinchGap: 0.08, pinchPosition: pinch.pinchPosition });
  stepGestures(state, { now: 2, left: null, right: pinch });
  stepGestures(state, { now: 2.1, left: null, right: open });
  stepGestures(state, { now: 2.3, left: null, right: pinch });
  assert.equal(state.immersive, true);
  assert.equal(state.modeSwitch, "immersive-vr");
  assert.equal(state.sceneRevealed, true);
  const levels = immersionLevels(state, 2.3);
  assert.ok(levels.surround < 0.2);
});

test("one right pinch waits out the double-pinch window", () => {
  const state = createGestureState();
  state.pointCount = 100;
  stepGestures(state, { now: 5, left: null, right: hand({ pinchGap: 0.02 }) });
  stepGestures(state, { now: 5.2, left: null, right: hand({ pinchGap: 0.08 }) });
  assert.equal(state.sceneRevealed, true);
  stepGestures(state, { now: 5.5, left: null, right: hand({ pinchGap: 0.08 }) });
  assert.equal(state.sceneRevealed, false);
  assert.equal(state.immersive, false);
});

test("a fist is not a pinch, and holding it starts the wind", () => {
  const state = createGestureState();
  state.pointCount = 100;
  state.hasSidecar = true;
  const fist = hand({ pinchGap: 0.01, curl: 0.4 });
  for (let i = 0; i < 8; i++) stepGestures(state, { now: 10 + i * 0.05, left: fist, right: null });
  assert.equal(state.sceneRevealed, true);
  assert.equal(state.windOn, true);
  assert.ok(state.windLevel > 0);
});

test("two-hand pinch scales the scene only while editing", () => {
  const state = createGestureState();
  state.pointCount = 100;
  state.placement = createPlacement();
  const left = (x) => hand({ pinchGap: 0.01, pinchPosition: { x, y: 1.2, z: -0.4 } });
  stepGestures(state, { now: 1, left: left(-0.15), right: left(0.15) });
  assert.equal(state.placement.scale, 1);
  setEditing(state, true, 1);
  stepGestures(state, { now: 2, left: left(-0.15), right: left(0.15) });
  stepGestures(state, { now: 2.05, left: left(-0.45), right: left(0.45) });
  assert.ok(state.placement.scale > 2, `scale was ${state.placement.scale}`);
});

test("an open hand held in the scene dissolves, then gathers back", () => {
  const state = createGestureState();
  state.pointCount = 100;
  state.hasSidecar = true;
  const touch = {
    samples: [{ x: 0, y: 1, z: 0 }],
    scale: 1,
    head: { position: { x: 0, y: 1, z: 1 }, forward: { x: 0, y: 0, z: -1 } },
    worldUp: { x: 0, y: 1, z: 0 },
    worldToLocal: (v) => v,
    directionToLocal: (v) => v,
  };
  const reach = hand({
    pinchGap: 0.1,
    curl: 0.95,
    reachGap: 0.1,
    reachPosition: { x: 0, y: 1, z: 0.05 },
    pinchPosition: { x: 0, y: 1, z: 0.05 },
  });
  for (let i = 0; i < 10; i++) stepGestures(state, { now: 3 + i * 0.05, left: reach, right: null, touch });
  assert.ok(state.touchAmount.x > 0.1, `amount ${state.touchAmount.x}`);
  for (let i = 0; i < 40; i++) stepGestures(state, { now: 4 + i * 0.1, left: null, right: null, touch });
  assert.equal(state.touchAmount.x, 0);
});

test("identity quaternion leaves a vector unchanged", () => {
  const v = quatRotate({ x: 0, y: 0, z: 0, w: 1 }, { x: 2, y: -3, z: 4 });
  assert.ok(Math.abs(v.x - 2) < 1e-6 && Math.abs(v.y + 3) < 1e-6 && Math.abs(v.z - 4) < 1e-6);
});

test("reveal quantiles run front to back", () => {
  const samples = [];
  for (let i = 0; i < 50; i++) samples.push({ x: 0, y: 0, z: -i * 0.1 });
  const frame = captureReveal(samples, { x: 0, y: 0, z: 0.2 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 1, z: 0 }, 1);
  assert.equal(frame.quantiles.length, 17);
  for (let i = 1; i < frame.quantiles.length; i++) assert.ok(frame.quantiles[i] >= frame.quantiles[i - 1]);
  assert.ok(frame.far > frame.near);
});

test("sidecar and floor orientation", () => {
  const parsed = parseSidecar({
    version: 1,
    cameraHeight: 1.55,
    edgeFrame: Array.from({ length: 24 }, (_, i) => (i === 0 || i === 4 || i === 8 ? 1 : 0)),
    wind: { ground: 1.55, up: -1, stillBox: [-0.2, 0.2, -0.2, 0.8], stillDepth: 3 },
  });
  assert.equal(parsed.windConfig.length, 11);
  assert.equal(parsed.windConfig[10], 3);
  assert.equal(parseSidecar({ version: 2 }), null);
  const upright = [{ y: -1.55 }, { y: -1.5 }, { y: -0.2 }, { y: 0.4 }, { y: 1.2 }];
  const yDown = [{ y: -1.2 }, { y: -0.2 }, { y: 0.4 }, { y: 1.5 }, { y: 1.55 }];
  assert.equal(fileIsYDown(upright, 1.55), false);
  assert.equal(fileIsYDown(yDown, 1.55), true);
});

test("curl distinguishes an open hand from a fist", () => {
  function joints(folded) {
    const result = {};
    for (const finger of ["index", "middle", "ring", "pinky"]) {
      const names = [
        `${finger}-finger-metacarpal`,
        `${finger}-finger-phalanx-proximal`,
        `${finger}-finger-phalanx-intermediate`,
        `${finger}-finger-tip`,
      ];
      if (folded) {
        result[names[0]] = { x: 0, y: 0, z: 0 };
        result[names[1]] = { x: 0.02, y: 0, z: 0 };
        result[names[2]] = { x: 0.02, y: 0.02, z: 0 };
        result[names[3]] = { x: 0.004, y: 0.004, z: 0 };
      } else {
        names.forEach((name, index) => {
          result[name] = { x: index * 0.02, y: 0, z: 0 };
        });
      }
    }
    result["thumb-tip"] = { x: 0, y: 0.05, z: 0 };
    return result;
  }
  assert.ok(fingerCurl(joints(false)) > 0.9);
  assert.ok(fingerCurl(joints(true)) < 0.55);
  assert.ok(handFromJoints(joints(false)).pinchGap > 0.03);
});

test("quest budget stays at the pipeline default, not the visionOS cap", () => {
  assert.equal(QUEST_SPLAT_BUDGET, 560_000);
  assert.equal(strideFor(1000), 1);
  assert.equal(strideFor(560_000), 1);
  assert.equal(strideFor(560_001), 2);
  assert.equal(strideFor(3_000_000), 6);
});
