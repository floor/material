// scripts/heap-batch-statistic.ts
//
// Statistic for the batch code saturation gate in check-heap-budgets.ts: a
// real per-instance code-retention leak grows every late 10k interval, while
// one-time V8 tier-up steps land in one (or two) intervals. Taking each
// trial's second-lowest clamped late increment ignores a single flat interval
// and a single spike, but fails when three intervals keep growing (e.g. a flat
// 0 with [512, 512, 512] would be missed by a minimum).

/** One trial's clamped (>= 0), ascending late increments. */
export const clampedLateIncrements = (increments: readonly number[]): number[] =>
  increments.map((value) => Math.max(0, value)).sort((a, b) => a - b);

/** The second-lowest clamped late increment of one trial. */
export const secondLowestLateIncrement = (increments: readonly number[]): number => {
  if (increments.length < 2) throw new Error("At least two late increments are required");
  return clampedLateIncrements(increments)[1]!;
};

/** Median of the trials' second-lowest clamped increments, scaled to the 40k span. */
export const lateCodeSaturation = (trialIncrements: readonly (readonly number[])[]): number => {
  if (trialIncrements.length === 0) throw new Error("At least one trial is required");
  const values = trialIncrements.map(secondLowestLateIncrement).sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  const median = values.length % 2 === 1 ? values[mid]! : (values[mid - 1]! + values[mid]!) / 2;
  return 4 * median;
};
