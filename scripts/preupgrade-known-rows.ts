// scripts/preupgrade-known-rows.ts
//
// The known first-paint rows of issue #1066, and the verdict that keeps the
// waiver narrow. A CSS-only `direction: rtl` is invisible to every first-paint
// selector (`:dir()` reads the document language, `[dir]` needs the
// attribute), so a server-rendered floated label paints from the wrong inline
// edge until the upgrade lands. That wrong inline-end inset at first paint is
// the sole documented defect: `known` is returned only when the pre-upgrade
// inline-end inset is shifted in the documented direction and within tolerance
// of the row's measured #1066 shift, the settled inset is on target, the first
// frame either stays on the server inset or corrects onto the settled inset
// (never moving away from it), no other geometry axis moved, and d1/d2 are
// explained by that shift alone. Any other failure stays active as a
// regression, and a listed row that passes the full predicate is stale.

/** Floated label CSS scale factor (`transform: scale(0.75)`). */
export const FLOATED_LABEL_SCALE = 0.75;

/**
 * Expected #1066 signed pre-upgrade inline-end inset shift from the measured
 * settled (scaled) label width. Anchoring `scale(0.75)` at `left` instead of
 * `right` shifts the inline-end edge by `W * (1 - 0.75) = settledWidth * (1 - 0.75) / 0.75`,
 * which holds under any system font (DejaVu Sans, Liberation Sans, etc.).
 */
export const expectedFirstPaintShift = (settledLabelWidth: number): number =>
  settledLabelWidth * ((1 - FLOATED_LABEL_SCALE) / FLOATED_LABEL_SCALE);

/** Row keys: `<engine> <case name>`, as the check prints them. */
export const KNOWN_FIRST_PAINT: ReadonlySet<string> = new Set([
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
  /** The first-upgrade-frame label's inset from the field's inline-end edge. */
  firstRightInset: number;
  /** The settled label's inset from the field's inline-end edge. */
  settledRightInset: number;
  /** The inset a correct label paints (both before upgrade and once settled). */
  expectedRightInset: number;
  /** The measured settled (scaled) label bounding-box width, in CSS px. */
  settledLabelWidth: number;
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
/** Tolerance around each row's documented #1066 pre-upgrade inset shift. */
const SHIFT_TOLERANCE = 2;

/**
 * Judges one row against the known-issue waiver (#1066).
 *
 * Returns `known` only when the documented first-paint defect is actually
 * present (the pre-upgrade inline-end inset is shifted toward the wrong inline
 * edge within tolerance of the row's measured #1066 value, the settled inset is
 * on target, the first frame matches either the server inset or the settled
 * inset rather than moving away, no non-inline-x geometry moved, and d1/d2 are
 * explained by the shift). Returns `stale` only when the entire row predicate
 * passes. Every other failure on a listed row returns `regression`.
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

  if (!(readings.settledLabelWidth > 0)) {
    return {
      kind: "regression",
      reason: `invalid settled label width (${readings.settledLabelWidth}) for #1066 shift check`,
    };
  }

  const expectedShift = expectedFirstPaintShift(readings.settledLabelWidth);
  const signedShift = readings.beforeRightInset - readings.settledRightInset;
  if (signedShift <= 0 || Math.abs(signedShift - expectedShift) > SHIFT_TOLERANCE) {
    return {
      kind: "regression",
      reason: `pre-upgrade inset shift ${signedShift.toFixed(2)}px does not match expected #1066 shift +${expectedShift.toFixed(2)}px (±${SHIFT_TOLERANCE}px from settledLabelWidth=${readings.settledLabelWidth.toFixed(2)}px)`,
    };
  }

  if (Math.abs(readings.settled - signedShift) > LIMIT) {
    return {
      kind: "regression",
      reason: `settled delta ${readings.settled.toFixed(2)}px is not explained by the pre-upgrade inset shift ${signedShift.toFixed(2)}px`,
    };
  }

  // First upgrade frame must either stay on the server inset (d1 <= LIMIT) or
  // correct onto the settled inset (d1 ~= signedShift). A shift away from the
  // settled edge (e.g. 42.97 -> 69.94 -> 16.00) fails here.
  const firstAtServer = Math.abs(readings.firstRightInset - readings.beforeRightInset) <= LIMIT;
  const firstAtSettled = Math.abs(readings.firstRightInset - readings.settledRightInset) <= LIMIT;
  if (readings.firstPaint <= LIMIT) {
    if (!firstAtServer) {
      return {
        kind: "regression",
        reason: `first-frame inset ${readings.firstRightInset.toFixed(1)} does not match server inset ${readings.beforeRightInset.toFixed(1)}`,
      };
    }
  } else if (!firstAtSettled || Math.abs(readings.firstPaint - signedShift) > LIMIT) {
    return {
      kind: "regression",
      reason: `first-frame inset ${readings.firstRightInset.toFixed(1)} (d1=${readings.firstPaint.toFixed(2)}px) did not correct from ${readings.beforeRightInset.toFixed(1)} to ${readings.settledRightInset.toFixed(1)}`,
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
