const NO_BOX = [2, 2, 2, 2];

function finiteNumbers(values, count) {
  return Array.isArray(values) && values.length === count && values.every((n) => Number.isFinite(n));
}

/**
 * Parse a pipeline sidecar (`walk-into-memory.scene` version 1).
 * Returns null when the JSON is missing or not this version.
 * `windConfig` matches the visionOS layout:
 * [ground, up, still x0 x1 y0 y1, water x0 x1 y0 y1, stillDepth].
 */
export function parseSidecar(json) {
  let data = json;
  if (typeof json === "string") {
    try {
      data = JSON.parse(json);
    } catch {
      return null;
    }
  }
  if (!data || data.version !== 1) return null;
  const edgeFrame = finiteNumbers(data.edgeFrame, 24) ? data.edgeFrame.slice() : null;
  const wind = data.wind;
  let windConfig = null;
  if (edgeFrame && wind && finiteNumbers(wind.stillBox, 4) && Number.isFinite(wind.ground) &&
      Number.isFinite(wind.up) && Number.isFinite(wind.stillDepth)) {
    const water = finiteNumbers(wind.waterBox, 4) ? wind.waterBox : NO_BOX;
    windConfig = [wind.ground, wind.up, ...wind.stillBox, ...water, wind.stillDepth];
  }
  return {
    cameraHeight: Number.isFinite(data.cameraHeight) ? data.cameraHeight : null,
    imageSize: finiteNumbers(data.imageSize, 2) ? data.imageSize.slice() : null,
    edgeFrame,
    windConfig,
    hasWater: finiteNumbers(wind?.waterBox, 4),
  };
}
