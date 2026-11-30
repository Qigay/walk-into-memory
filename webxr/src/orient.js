/**
 * A pipeline PLY is stored y-down. The pipeline SPZ writer flips Y and Z,
 * so Spark loads that file y-up. With a sidecar camera height, the floor
 * sits near y = -height (upright) or y = +height (still y-down).
 */
export function fileIsYDown(samples, cameraHeight) {
  if (!samples?.length || !Number.isFinite(cameraHeight)) return false;
  const ys = samples.map((point) => point.y).sort((a, b) => a - b);
  const low = ys[Math.floor((ys.length - 1) * 0.1)];
  const high = ys[Math.floor((ys.length - 1) * 0.9)];
  const upright = Math.abs(low + cameraHeight);
  const yDown = Math.abs(high - cameraHeight);
  return yDown + 0.25 < upright;
}
