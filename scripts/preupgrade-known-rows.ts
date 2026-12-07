// scripts/preupgrade-known-rows.ts
//
// The known first-paint rows of issue #1066, and the verdict that keeps the
// waiver narrow. A CSS-only `direction: rtl` is invisible to every first-paint
// selector (`:dir()` reads the document language, `[dir]` needs the
// attribute), so a server-rendered floated label paints from the wrong inline
// edge until the upgrade lands. Only that first-paint difference is waived:
// the settled geometry (the settled raster against the server paint, and the
// settled edge) stays asserted, so a regression in the settled layout still
// fails the check, and a listed row whose first paint heals fails the stale
// verdict so its entry is removed with the fix.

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
  /** The settled label's inset from the field's inline-end edge. */
  settledRightInset: number;
  /** The inset a correct settled label paints. */
  settledRightInsetExpected: number;
};

export type KnownVerdict =
  | { kind: "not-known" }
  | { kind: "known" }
  | { kind: "stale"; reason: string }
  | { kind: "regression"; reason: string };

/** The limit the check applies to its box deltas. */
const LIMIT = 0.5;

/**
 * Judges one row against the known-issue waiver. A listed row is `known` only
 * when exactly its first paint differs: the settled raster and the settled
 * edge must still hold. A listed row that holds everywhere is `stale`, and a
 * listed row whose settled geometry moved is a `regression` that fails the
 * check like any other row.
 */
export function knownFirstPaintVerdict(key: string, readings: FirstPaintReadings): KnownVerdict {
  if (!KNOWN_FIRST_PAINT.has(key)) return { kind: "not-known" };
  const settledOk =
    readings.settled <= LIMIT &&
    Math.abs(readings.settledRightInset - readings.settledRightInsetExpected) <= 1;
  if (!settledOk) {
    return {
      kind: "regression",
      reason: `the settled geometry regressed (d2=${readings.settled.toFixed(2)}px, settled rightInset=${readings.settledRightInset.toFixed(1)} against ${readings.settledRightInsetExpected})`,
    };
  }
  if (readings.firstPaint <= LIMIT) {
    return { kind: "stale", reason: "the first paint healed; remove the row from KNOWN_FIRST_PAINT" };
  }
  return { kind: "known" };
}
