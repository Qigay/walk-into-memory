/** Quest 3 splat budget. The visionOS app allows up to 3 million; this client does not. */
export const QUEST_SPLAT_BUDGET = 560_000;

/** Uniform stride that keeps at most `budget` splats. 1 means keep everything. */
export function strideFor(count, budget = QUEST_SPLAT_BUDGET) {
  if (!Number.isFinite(count) || count <= budget) return 1;
  return Math.ceil(count / budget);
}
