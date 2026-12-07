// scripts/preupgrade-known-rows.ts
//
// The known first-paint rows of issue #1066, and the verdict that keeps the
// waiver narrow. A CSS-only `direction: rtl` is invisible to every first-paint
// selector (`:dir()` reads the document language, `[dir]` needs the
// attribute), so a server-rendered floated label paints from the wrong inline
// edge until the upgrade lands. That wrong server paint is waived, in the
// first frame after the upgrade (d1) and against the settled raster it
// settles away from (d2). The settled label's own inset from the field's edge
// stays asserted — it reads the settled geometry alone — so a regression in
// the settled layout still fails the check, and a listed row that passes
// every metric fails the stale verdict so its entry is removed with the fix.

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

/** The limit the check applies to its first-paint box delta. */
const LIMIT = 0.5;

/**
 * Judges one row against the known-issue waiver. The documented defect is the
 * first-paint edge mismatch: the server paint differs from the first frame
 * after the upgrade (d1) and therefore from the settled raster (d2, which
 * compares the same wrong server paint against the settled one). Both are
 * waived on a listed row. The settled label's own inset from the field's edge
 * stays asserted: it reads the settled geometry alone, so a settled-layout
 * regression (a settled inset of 0, say) fails the check like any other row.
 * A listed row that heals is stale.
 */
export function knownFirstPaintVerdict(key: string, readings: FirstPaintReadings): KnownVerdict {
  if (!KNOWN_FIRST_PAINT.has(key)) return { kind: "not-known" };
  const settledOk = Math.abs(readings.settledRightInset - readings.settledRightInsetExpected) <= 1;
  if (!settledOk) {
    return {
      kind: "regression",
      reason: `the settled inset regressed (settled rightInset=${readings.settledRightInset.toFixed(1)} against ${readings.settledRightInsetExpected})`,
    };
  }
  // The mismatch reaches the first frame in WebKit (d1) and only the settled
  // raster in Chromium (d1 green, d2 red), so a row is stale only when every
  // metric is green.
  if (readings.firstPaint <= LIMIT && readings.settled <= LIMIT) {
    return { kind: "stale", reason: "the row passes; remove it from KNOWN_FIRST_PAINT" };
  }
  return { kind: "known" };
}
