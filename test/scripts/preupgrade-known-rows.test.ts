// test/scripts/preupgrade-known-rows.test.ts
//
// The known-issue waiver of the pre-upgrade check (#1066) covers only the
// documented first-paint inline-end inset mismatch. Any other failure on a
// listed row stays active as a regression, a healed row is stale, and missing
// keys are reported separately from stale or regressed rows.
import { describe, expect, test } from "bun:test";
import {
  expectedFirstPaintShift,
  KNOWN_FIRST_PAINT,
  knownFirstPaintVerdict,
  missingKnownRows,
  type FirstPaintReadings,
  type KnownOutcome,
} from "../../scripts/preupgrade-known-rows";

const chromiumKey = "chromium SSR css-rtl text-field filled floated";
const webkitKey = "webkit SSR css-rtl text-field filled floated";
expect(KNOWN_FIRST_PAINT.has(chromiumKey)).toBe(true);
expect(KNOWN_FIRST_PAINT.has(webkitKey)).toBe(true);

const passing: FirstPaintReadings = {
  firstPaint: 0,
  settled: 0,
  beforeRightInset: 16,
  firstRightInset: 16,
  settledRightInset: 16,
  expectedRightInset: 16,
  settledLabelWidth: 80.91,
  otherDelta: 0,
};

describe("the known first-paint waiver stays narrow", () => {
  test("an unmodified known row stays known (Chromium and WebKit shapes)", () => {
    // Chromium: first frame keeps the server paint (d1=0, inset stays 42.97),
    // settled corrects the 26.97 px inline-end inset shift.
    expect(knownFirstPaintVerdict(chromiumKey, {
      ...passing,
      firstPaint: 0,
      settled: 26.97,
      beforeRightInset: 42.97,
      firstRightInset: 42.97,
      settledRightInset: 16,
    })).toEqual({ kind: "known" });

    // WebKit on DejaVu Sans (server): wider label (settledWidth 89.25 px -> +29.75 px shift).
    expect(knownFirstPaintVerdict(webkitKey, {
      ...passing,
      firstPaint: 29.75,
      settled: 29.75,
      beforeRightInset: 45.75,
      firstRightInset: 16,
      settledRightInset: 16,
      settledLabelWidth: 89.25,
    })).toEqual({ kind: "known" });

    // WebKit on Liberation Sans (CI container): narrower label (settledWidth 79.50 px -> +26.50 px shift).
    expect(knownFirstPaintVerdict(webkitKey, {
      ...passing,
      firstPaint: 26.5,
      settled: 26.5,
      beforeRightInset: 42.5,
      firstRightInset: 16,
      settledRightInset: 16,
      settledLabelWidth: 79.5,
    })).toEqual({ kind: "known" });

    expect(expectedFirstPaintShift(89.25)).toBeCloseTo(29.75, 2);
    expect(expectedFirstPaintShift(79.5)).toBeCloseTo(26.5, 2);
  });

  test("a first-frame shift away from the settled edge fails (Round 5 mutation)", () => {
    // Round-5 mutation: server 42.97 -> first frame 69.94 -> settled 16.00 px.
    // d1 has the same unsigned magnitude (26.97 px) as the correction, but in
    // the opposite direction.
    expect(knownFirstPaintVerdict(chromiumKey, {
      ...passing,
      firstPaint: 26.97,
      settled: 26.97,
      beforeRightInset: 42.97,
      firstRightInset: 69.94,
      settledRightInset: 16,
    })).toMatchObject({ kind: "regression" });
  });

  test("a pre-upgrade shift in the wrong sign or far outside the documented magnitude fails", () => {
    // Shifted the opposite way from the RTL edge (-26.97 px instead of +26.97 px).
    expect(knownFirstPaintVerdict(chromiumKey, {
      ...passing,
      firstPaint: 0,
      settled: 26.97,
      beforeRightInset: -10.97,
      firstRightInset: -10.97,
      settledRightInset: 16,
    })).toMatchObject({ kind: "regression" });

    // Magnitude far outside the documented 26.97 px (±2 px) shift.
    expect(knownFirstPaintVerdict(chromiumKey, {
      ...passing,
      firstPaint: 0,
      settled: 45,
      beforeRightInset: 61,
      firstRightInset: 61,
      settledRightInset: 16,
    })).toMatchObject({ kind: "regression" });
  });

  test("a settled d2 regression once the pre-upgrade inset is fixed fails", () => {
    // Round-4 mutation: pre-upgrade pivot fixed (rightInset 16 -> 16), then the
    // settled label moved down 20 px.
    expect(knownFirstPaintVerdict(chromiumKey, {
      ...passing,
      firstPaint: 0,
      settled: 20,
      beforeRightInset: 16,
      firstRightInset: 16,
      settledRightInset: 16,
      otherDelta: 20,
    })).toMatchObject({ kind: "regression" });

    // Even a purely horizontal d2=20 px with rightInset 16 -> 16 fails because
    // the documented pre-upgrade inset mismatch is absent.
    expect(knownFirstPaintVerdict(chromiumKey, {
      ...passing,
      firstPaint: 0,
      settled: 20,
      beforeRightInset: 16,
      firstRightInset: 16,
      settledRightInset: 16,
      otherDelta: 0,
    })).toMatchObject({ kind: "regression" });
  });

  test("an unrelated vertical shift fails even while #1066 is still present", () => {
    expect(knownFirstPaintVerdict(chromiumKey, {
      ...passing,
      firstPaint: 0,
      settled: 26.97,
      beforeRightInset: 42.97,
      firstRightInset: 42.97,
      settledRightInset: 16,
      otherDelta: 20,
    })).toMatchObject({ kind: "regression" });
  });

  test("a settled inset of 0 fails", () => {
    expect(knownFirstPaintVerdict(chromiumKey, {
      ...passing,
      firstPaint: 0,
      settled: 42.97,
      beforeRightInset: 42.97,
      firstRightInset: 42.97,
      settledRightInset: 0,
    })).toMatchObject({ kind: "regression" });

    expect(knownFirstPaintVerdict(webkitKey, {
      ...passing,
      firstPaint: 29.75,
      settled: 45.75,
      beforeRightInset: 45.75,
      firstRightInset: 16,
      settledRightInset: 0,
    })).toMatchObject({ kind: "regression" });
  });

  test("a healed row goes stale only when the entire row predicate passes", () => {
    expect(knownFirstPaintVerdict(chromiumKey, passing)).toEqual({
      kind: "stale",
      reason: "the row passes; remove it from KNOWN_FIRST_PAINT",
    });

    // If d1/d2 are 0 but beforeRightInset is still off, the full predicate did
    // not pass: it is not stale.
    expect(knownFirstPaintVerdict(chromiumKey, {
      ...passing,
      beforeRightInset: 42.97,
      firstRightInset: 42.97,
    })).toMatchObject({ kind: "regression" });
  });

  test("a row outside the list is not the waiver's business", () => {
    expect(knownFirstPaintVerdict("chromium SSR dir=rtl text-field filled floated", {
      ...passing,
      firstPaint: 26.97,
      settled: 26.97,
      beforeRightInset: 42.97,
      firstRightInset: 16,
    })).toEqual({ kind: "not-known" });
  });

  test("missingKnownRows flags unvisited keys without conflating regressions or stale rows", () => {
    const outcomes = new Map<string, KnownOutcome>();
    for (const key of KNOWN_FIRST_PAINT) outcomes.set(key, "known");
    outcomes.set(chromiumKey, "regression");
    outcomes.set(webkitKey, "stale");
    expect(missingKnownRows(outcomes)).toEqual([]);

    outcomes.delete(chromiumKey);
    expect(missingKnownRows(outcomes)).toEqual([chromiumKey]);
  });
});
