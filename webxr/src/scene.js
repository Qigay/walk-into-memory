import * as THREE from "three";
import { SplatMesh } from "@sparkjsdev/spark";
import { QUEST_SPLAT_BUDGET, strideFor } from "./budget.js";
import { fileIsYDown } from "./orient.js";
import { sampleIndices } from "./reveal.js";

export { fileIsYDown };

export function collectSamples(mesh) {
  const count = mesh.numSplats || 0;
  const wanted = new Set(sampleIndices(count));
  const samples = [];
  if (!wanted.size) return samples;
  mesh.forEachSplat((index, center) => {
    if (wanted.has(index)) samples.push({ x: center.x, y: center.y, z: center.z });
  });
  return samples;
}

/** Bake a 180° X turn so a y-down file matches the y-up SPZ frame. Returns true if it flipped. */
export function orientUpright(mesh, samples, cameraHeight) {
  if (!fileIsYDown(samples, cameraHeight)) return false;
  const store = mesh.packedSplats || mesh.extSplats;
  if (!store?.setSplat) return false;
  const flip = new THREE.Quaternion(1, 0, 0, 0);
  mesh.forEachSplat((index, center, scales, quaternion, opacity, color) => {
    center.y = -center.y;
    center.z = -center.z;
    quaternion.premultiply(flip);
    store.setSplat(index, center, scales, quaternion, opacity, color);
  });
  store.needsUpdate = true;
  mesh.updateVersion();
  for (const sample of samples) {
    sample.y = -sample.y;
    sample.z = -sample.z;
  }
  return true;
}

export async function loadSplat({ url, bytes, fileName }) {
  const options = { raycastable: false };
  if (url) options.url = url;
  if (bytes) {
    options.fileBytes = bytes;
    options.fileName = fileName || "scene.spz";
  } else if (fileName) options.fileName = fileName;
  const mesh = new SplatMesh(options);
  await mesh.initialized;
  return mesh;
}

/** Keep at most the Quest budget. Extra splats are dropped with a uniform stride. */
export async function capToBudget(mesh, budget = QUEST_SPLAT_BUDGET) {
  const sourceCount = mesh.numSplats || 0;
  const stride = strideFor(sourceCount, budget);
  if (stride <= 1) return { mesh, sourceCount, kept: sourceCount, stride };
  const copy = new SplatMesh({
    raycastable: false,
    maxSplats: Math.ceil(sourceCount / stride) + 8,
  });
  await copy.initialized;
  mesh.forEachSplat((index, center, scales, quaternion, opacity, color) => {
    if (index % stride === 0) copy.pushSplat(center, scales, quaternion, opacity, color);
  });
  const kept = copy.packedSplats?.numSplats || copy.extSplats?.numSplats || 0;
  copy.numSplats = kept;
  if (copy.packedSplats) copy.packedSplats.needsUpdate = true;
  copy.updateVersion();
  mesh.dispose();
  return { mesh: copy, sourceCount, kept, stride };
}
