// test/scripts/preupgrade-known-rows.test.ts
//
// The known-issue waiver of the pre-upgrade check (#1066) covers only the
// documented first-paint inline-end inset mismatch. Any other failure on a
// listed row stays active as a regression, a healed row is stale, and missing
// keys are reported separately from stale or regressed rows.
import { describe, expect, test } from "bun:test";
import {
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
  settledRightInset: 16,
  expectedRightInset: 16,
  otherDelta: 0,
};

describe("the known first-paint waiver stays narrow", () => {
  test("an unmodified known row stays known (Chromium and WebKit shapes)", () => {
    // Chromium: first frame keeps the server paint (d1=0), settled corrects the
    // 26.97 px inline-end inset shift.
    expect(knownFirstPaintVerdict(chromiumKey, {
      ...passing,
      firstPaint: 0,
      settled: 26.97,
      beforeRightInset: 42.97,
      settledRightInset: 16,
    })).toEqual({ kind: "known" });

    // WebKit: first frame already moves by the 26.97 px inline-end inset shift.
    expect(knownFirstPaintVerdict(webkitKey, {
      ...passing,
      firstPaint: 26.97,
      settled: 26.97,
      beforeRightInset: 42.97,
      settledRightInset: 16,
    })).toEqual({ kind: "known" });
  });

  test("a settled d2 regression once the pre-upgrade inset is fixed fails", () => {
    // Round-4 mutation: pre-upgrade pivot fixed (rightInset 16 -> 16), then the
    // settled label moved down 20 px.
    expect(knownFirstPaintVerdict(chromiumKey, {
      ...passing,
      firstPaint: 0,
      settled: 20,
      beforeRightInset: 16,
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
      settledRightInset: 0,
    })).toMatchObject({ kind: "regression" });

    expect(knownFirstPaintVerdict(webkitKey, {
      ...passing,
      firstPaint: 26.97,
      settled: 42.97,
      beforeRightInset: 42.97,
      settledRightInset: 0,
    })).toMatchObject({ kind: "regression" });
  });

  test("a healed row goes stale only when the entire row predicate passes", () => {
    expect(knownFirstPaintVerdict(chromiumKey, passing)).toEqual({
      kind: "stale",
      reason: "the row passes; remove it from KNOWN_FIRST_PAINT",
    });

    // If d1/d2 are 0 but beforeRightInset is still off, the full predicate did
    // not pass: it is not stale (and d2=0 is not explained by insetShift=27).
    expect(knownFirstPaintVerdict(chromiumKey, {
      ...passing,
      beforeRightInset: 43,
    })).toMatchObject({ kind: "regression" });
  });

  test("a row outside the list is not the waiver's business", () => {
    expect(knownFirstPaintVerdict("chromium SSR dir=rtl text-field filled floated", {
      ...passing,
      firstPaint: 26.97,
      settled: 26.97,
      beforeRightInset: 42.97,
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
