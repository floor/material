// scripts/preupgrade-known-rows.ts
//
// The known first-paint rows of issue #1066, and the verdict that keeps the
// waiver narrow. A CSS-only `direction: rtl` is invisible to every first-paint
// selector (`:dir()` reads the document language, `[dir]` needs the
// attribute), so a server-rendered floated label paints from the wrong inline
// edge until the upgrade lands. That wrong inline-end inset at first paint is
// the sole documented defect: `known` is returned only when the pre-upgrade
// inline-end inset is off, the settled inset is on target, no other geometry
// axis (y, width, height, trailing icon) moved, and d1/d2 are explained by
// that pre-upgrade inset shift alone. Any other failure stays active as a
// regression, and a listed row that passes the full predicate is stale.

/** Row keys: `<engine> <case name>`, as the check prints them. */
export const KNOWN_FIRST_PAINT = new Set([
  "chromium SSR css-rtl text-field filled floated",
  "chromium SSR css-rtl text-field outlined floated",
  "chromium SSR css-rtl select filled floated",
  "chromium SSR css-rtl select outlined floated",
  "webkit SSR css-rtl text-field filled floated",
  "webkit SSR css-rtl text-field outlined floated",
  "webkit SSR css-rtl select filled floated",
  "webkit SSR css-rtl select outlined floated",
]);

export type FirstPaintReadings = {
  /** The server paint against the first frame after the upgrade. */
  firstPaint: number;
  /** The server paint against the settled raster. */
  settled: number;
  /** The pre-upgrade (server) label's inset from the field's inline-end edge. */
  beforeRightInset: number;
  /** The settled label's inset from the field's inline-end edge. */
  settledRightInset: number;
  /** The inset a correct label paints (both before upgrade and once settled). */
  expectedRightInset: number;
  /**
   * Largest geometry delta outside the label's inline-axis position (`x`):
   * label `y`, `width`, `height`, and trailing icon box across first-frame and settled.
   */
  otherDelta: number;
};

export type KnownOutcome = "known" | "stale" | "regression";

export type KnownVerdict =
  | { kind: "not-known" }
  | { kind: "known" }
  | { kind: "stale"; reason: string }
  | { kind: "regression"; reason: string };

/** The limit the check applies to its box deltas. */
const LIMIT = 0.5;
/** The limit the check applies to inline-end inset measurements. */
const INSET_LIMIT = 1;

/**
 * Judges one row against the known-issue waiver (#1066).
 *
 * Returns `known` only when the documented first-paint defect is actually
 * present (the pre-upgrade inline-end inset is off while the settled inset is
 * on target, no non-inline-x geometry moved, and d1/d2 are explained by the
 * pre-upgrade inset mismatch). Returns `stale` only when the entire row
 * predicate passes (d1, d2, beforeRightInset, settledRightInset). Every other
 * failure on a listed row returns `regression`.
 */
export function knownFirstPaintVerdict(key: string, readings: FirstPaintReadings): KnownVerdict {
  if (!KNOWN_FIRST_PAINT.has(key)) return { kind: "not-known" };

  const beforeInsetOk = Math.abs(readings.beforeRightInset - readings.expectedRightInset) <= INSET_LIMIT;
  const settledInsetOk = Math.abs(readings.settledRightInset - readings.expectedRightInset) <= INSET_LIMIT;

  if (readings.firstPaint <= LIMIT && readings.settled <= LIMIT && beforeInsetOk && settledInsetOk) {
    return { kind: "stale", reason: "the row passes; remove it from KNOWN_FIRST_PAINT" };
  }

  if (!settledInsetOk) {
    return {
      kind: "regression",
      reason: `the settled inset regressed (settled rightInset=${readings.settledRightInset.toFixed(1)} against ${readings.expectedRightInset})`,
    };
  }

  if (beforeInsetOk) {
    return {
      kind: "regression",
      reason: `the pre-upgrade inset is on target (${readings.beforeRightInset.toFixed(1)} against ${readings.expectedRightInset}), so d1=${readings.firstPaint.toFixed(2)}px d2=${readings.settled.toFixed(2)}px is not the #1066 defect`,
    };
  }

  if (readings.otherDelta > LIMIT) {
    return {
      kind: "regression",
      reason: `geometry outside the label's inline-x edge moved (${readings.otherDelta.toFixed(2)}px > ${LIMIT}px)`,
    };
  }

  const insetShift = Math.abs(readings.beforeRightInset - readings.settledRightInset);
  if (Math.abs(readings.settled - insetShift) > LIMIT) {
    return {
      kind: "regression",
      reason: `settled delta ${readings.settled.toFixed(2)}px is not explained by the pre-upgrade inset shift ${insetShift.toFixed(2)}px`,
    };
  }

  // Chromium keeps the server raster on the first frame (d1 <= LIMIT) and
  // corrects on settle; WebKit corrects on the first frame (d1 ~= insetShift).
  if (readings.firstPaint > LIMIT && Math.abs(readings.firstPaint - insetShift) > LIMIT) {
    return {
      kind: "regression",
      reason: `first-frame delta ${readings.firstPaint.toFixed(2)}px is not explained by the pre-upgrade inset shift ${insetShift.toFixed(2)}px`,
    };
  }

  return { kind: "known" };
}

/**
 * Reports listed keys that were never visited during a full run, keeping
 * missing keys distinct from stale or regressed rows.
 */
export function missingKnownRows(outcomes: ReadonlyMap<string, KnownOutcome>): string[] {
  return [...KNOWN_FIRST_PAINT].filter((key) => !outcomes.has(key));
}
