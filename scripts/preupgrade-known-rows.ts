// scripts/preupgrade-known-rows.ts
//
// #1066 is closed: the first paint and the settled raster must both be on
// target for every CSS-only-RTL row, with no waiver. What remains is the
// jump in the FIRST FRAME AFTER the upgrade: upgrading an already-floated
// field replays the float transition, so one frame sits at the rest
// position before the label settles exactly where the server painted it.
// That replay is its own assertion (#2354), known only in the rows it was
// measured on, and only while the #1066 geometry it was measured on stays
// fixed: the first frame's inset sits at the rest position's inset too, the
// server paint and the settled raster are both on target.

/** Row keys: `<engine> <case name>`, as the check prints them. */
export const KNOWN_FIRST_FRAME: ReadonlySet<string> = new Set([
  "chromium SSR css-rtl text-field filled floated",
  "chromium SSR css-rtl select filled floated",
  "chromium SSR css-rtl select outlined floated",
  "webkit SSR css-rtl text-field filled floated",
]);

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

export type KnownVerdict =
  | { kind: "not-known" }
  | { kind: "known" }
  | { kind: "regression"; reason: string };

/** The limit the check applies to its box deltas. */
const LIMIT = 0.5;
/** The limit the check applies to inline-end inset measurements. */
const INSET_LIMIT = 1;

/**
 * Judges one row against the first-frame replay waiver (#2354).
 *
 * Returns `known` only when a measured row actually shows the replay (the
 * first frame moved more than the limit, and its inset sits at the rest
 * position's inset, away from the target) while the #1066 geometry it was
 * filed under stays fixed: the server paint and the settled raster are both
 * on target. Returns `stale`-as-regression when a listed row's replay is
 * gone, and `regression` when a listed row's first paint or settled raster
 * regressed — the replay never excuses the geometry it was measured on.
 */
export function firstFrameVerdict(key: string, readings: FirstFrameReadings): KnownVerdict {
  if (!KNOWN_FIRST_FRAME.has(key)) return { kind: "not-known" };

  const beforeInsetOk = Math.abs(readings.beforeRightInset - readings.expectedRightInset) <= INSET_LIMIT;
  const settledInsetOk = Math.abs(readings.settledRightInset - readings.expectedRightInset) <= INSET_LIMIT;
  const firstPaintOk = readings.settled <= LIMIT && beforeInsetOk && settledInsetOk;

  if (!firstPaintOk) {
    return {
      kind: "regression",
      reason: `the row's first paint or settled raster regressed (d2=${readings.settled.toFixed(2)}px, rightInset=${readings.beforeRightInset.toFixed(1)}->${readings.settledRightInset.toFixed(1)})`,
    };
  }

  if (readings.firstPaint <= LIMIT) {
    return {
      kind: "regression",
      reason: "the replay is gone; remove the row from KNOWN_FIRST_FRAME",
    };
  }

  // The replay's signature: the first frame sits at the rest position, whose
  // inline-end inset is away from the target the server already painted.
  if (Math.abs(readings.firstRightInset - readings.expectedRightInset) <= INSET_LIMIT) {
    return {
      kind: "regression",
      reason: `the first frame moved (${readings.firstPaint.toFixed(2)}px) but its inset is on target (${readings.firstRightInset.toFixed(1)}), so it is not the #2354 replay`,
    };
  }

  return { kind: "known" };
}
