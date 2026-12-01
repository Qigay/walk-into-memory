import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { parseSidecar } from "../src/sidecar.js";

const MAGIC = 0x5053474e;
const QUEST_CAP = 560_000;

function decodeSceneY(buffer) {
  const raw = gunzipSync(buffer);
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const count = view.getUint32(8, true);
  const fractional = raw[13];
  assert.equal(magic, MAGIC);
  assert.equal(version, 2);
  const scale = 2 ** fractional;
  let floor = 0;
  let above = 0;
  for (let i = 0; i < count; i++) {
    const base = 16 + i * 9;
    const coords = [];
    for (let axis = 0; axis < 3; axis++) {
      const o = base + axis * 3;
      let value = raw[o] | (raw[o + 1] << 8) | (raw[o + 2] << 16);
      if (value & 0x800000) value -= 0x1000000;
      coords.push(value / scale);
    }
    const sceneY = -coords[1];
    if (Math.abs(sceneY - 1.55) < 0.03) floor += 1;
    if (sceneY < 0.2) above += 1;
  }
  return { count, floor, above };
}

test("synthetic courtyard is a pipeline-compatible SPZ plus sidecar", () => {
  const bytes = readFileSync(new URL("../public/samples/synthetic-courtyard.spz", import.meta.url));
  const decoded = decodeSceneY(bytes);
  assert.ok(decoded.count > 50000 && decoded.count < QUEST_CAP);
  assert.ok(decoded.floor > 1000, "floor points should sit near the camera height in y-down scene space");
  assert.ok(decoded.above > 100, "the tree canopy should rise above the camera");
  const sidecar = parseSidecar(readFileSync(new URL("../public/samples/synthetic-courtyard.json", import.meta.url), "utf8"));
  assert.equal(sidecar.cameraHeight, 1.55);
  assert.equal(sidecar.edgeFrame.length, 24);
  assert.equal(sidecar.windConfig[0], 1.55);
  assert.equal(sidecar.windConfig[1], -1);
  assert.ok(sidecar.windConfig[2] < sidecar.windConfig[3]);
  const notice = readFileSync(new URL("../public/samples/SYNTHETIC.txt", import.meta.url), "utf8");
  assert.match(notice, /no photograph/i);
});
