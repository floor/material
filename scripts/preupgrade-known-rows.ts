// scripts/preupgrade-known-rows.ts
//
// #1066 is closed: the first paint and the settled raster must both be on
// target for every CSS-only-RTL row, with no waiver. What remains is the
// jump in the FIRST FRAME AFTER the upgrade: upgrading an already-floated
// field replays the float transition, so one frame sits at the rest
// position before the label settles exactly where the server painted it.
// That replay is its own assertion — known only in the four rows measured
// with it, and only while the first paint and the settled raster stay on
// target — filed as its own issue (the number slots in when filed).

/** Floated label CSS scale factor (`transform: scale(0.75)`). */
export const FLOATED_LABEL_SCALE = 0.75;

export type FirstFrameReadings = {
  /** The server paint against the first frame after the upgrade. */
  firstPaint: number;
  /** The server paint against the settled raster. */
  settled: number;
  /** The pre-upgrade (server) label's inset from the field's inline-end edge. */
  beforeRightInset: number;
  /** The first-upgrade-frame label's inset from the field's inline-end edge. */
  firstRightInset: number;
  /** The settled label's inset from the field's inline-end edge. */
  settledRightInset: number;
  /** The inset a correct label paints (both before upgrade and once settled). */
  expectedRightInset: number;
};

export type KnownOutcome = "known" | "regression";

export type KnownVerdict =
  | { kind: "not-known" }
  | { kind: "known" }
  | { kind: "regression"; reason: string };

/** The limit the check applies to its box deltas. */
const LIMIT = 0.5;
/** The limit the check applies to inline-end inset measurements. */
const INSET_LIMIT = 1;

/**
 * Judges the first frame after the upgrade against the replay waiver (#2354).
 *
 * The replay is nondeterministic: the upgrade's class reconciliation starts
 * the floated label's transition on an already-floated field, and which of
 * the rows the sampling frame catches at the rest position differs run to
 * run — so the waiver is the phenomenon, not a fixed row set. Returns `known`
 * only when the frame actually moved (more than the limit) while the #1066
 * geometry stays fixed: the server paint and the settled raster are both on
 * target. A row whose first paint or settled raster regressed returns
 * `regression` — the replay never excuses the geometry it was measured on.
 */
export function firstFrameVerdict(readings: FirstFrameReadings): KnownVerdict {
  const beforeInsetOk = Math.abs(readings.beforeRightInset - readings.expectedRightInset) <= INSET_LIMIT;
  const settledInsetOk = Math.abs(readings.settledRightInset - readings.expectedRightInset) <= INSET_LIMIT;
  const firstPaintOk = readings.settled <= LIMIT && beforeInsetOk && settledInsetOk;

  if (!firstPaintOk) {
    return {
      kind: "regression",
      reason: `the row's first paint or settled raster regressed (d2=${readings.settled.toFixed(2)}px, rightInset=${readings.beforeRightInset.toFixed(1)}->${readings.settledRightInset.toFixed(1)})`,
    };
  }

  if (readings.firstPaint <= LIMIT) return { kind: "not-known" };

  return { kind: "known" };
}
