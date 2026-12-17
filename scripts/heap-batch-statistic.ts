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

const medianOf = (values: number[]): number => {
  if (values.length === 0) throw new Error("At least one trial is required");
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** Median of the trials' second-lowest clamped increments, scaled to the 40k span. */
export const lateCodeSaturation = (trialIncrements: readonly (readonly number[])[]): number => {
  if (trialIncrements.length === 0) throw new Error("At least one trial is required");
  return 4 * medianOf(trialIncrements.map(secondLowestLateIncrement));
};

/** Median across trials of the total net late code growth (b50-b10). */
export const lateCodeNet = (trialIncrements: readonly (readonly number[])[]): number => {
  if (trialIncrements.length === 0) throw new Error("At least one trial is required");
  return medianOf(trialIncrements.map((values) => values.reduce((sum, value) => sum + value, 0)));
};

export interface BatchCodeGateResult {
  readonly saturation: number;
  readonly net: number;
  readonly pass: boolean;
}

/**
 * Both bounds must pass: the second-lowest saturation statistic (tolerant of
 * one flat interval and one tier-change spike) and the original median net
 * bound (b50-b10 codeTotal), which catches a steady leak offset by V8 code
 * losses inside individual intervals.
 */
export const batchCodeGate = (
  trialIncrements: readonly (readonly number[])[],
  maxBytes: number,
): BatchCodeGateResult => {
  const saturation = lateCodeSaturation(trialIncrements);
  const net = lateCodeNet(trialIncrements);
  return { saturation, net, pass: saturation <= maxBytes && net <= maxBytes };
};
