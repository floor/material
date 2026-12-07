// test/scripts/preupgrade-known-rows.test.ts
//
// The known-issue waiver of the pre-upgrade check (#1066) covers the first
// paint alone. These pin the three verdicts, including the negative one a
// review planted: a settled-layout regression on a listed row must fail the
// check, not ride the waiver.
import { describe, expect, test } from "bun:test";
import { KNOWN_FIRST_PAINT, knownFirstPaintVerdict, type FirstPaintReadings } from "../../scripts/preupgrade-known-rows";

const knownKey = "chromium SSR css-rtl text-field filled floated";
expect(KNOWN_FIRST_PAINT.has(knownKey)).toBe(true);

// The unmodified row, measured at the round-3 baseline: the first paint
// differs, the settled geometry holds.
const waived: FirstPaintReadings = { firstPaint: 0, settled: 0, settledRightInset: 16, settledRightInsetExpected: 16 };

describe("the known first-paint waiver stays narrow", () => {
  test("a row whose first paint alone differs is waived", () => {
    expect(knownFirstPaintVerdict(knownKey, { ...waived, firstPaint: 26.97 })).toEqual({ kind: "known" });
  });

  test("a settled-layout regression on a listed row fails, not rides the waiver", () => {
    // The planted regression from the round-3 review: the settled label's
    // inline inset set to 0, d1 green, d2 at 42.97 px.
    expect(knownFirstPaintVerdict(knownKey, {
      firstPaint: 0,
      settled: 42.97,
      settledRightInset: 0,
      settledRightInsetExpected: 16,
    })).toMatchObject({ kind: "regression" });
    expect(knownFirstPaintVerdict(knownKey, {
      firstPaint: 26.97,
      settled: 42.97,
      settledRightInset: 0,
      settledRightInsetExpected: 16,
    })).toMatchObject({ kind: "regression" });
    // A settled raster that drifts past the limit with the edge still held
    expect(knownFirstPaintVerdict(knownKey, {
      firstPaint: 26.97,
      settled: 3,
      settledRightInset: 16,
      settledRightInsetExpected: 16,
    })).toMatchObject({ kind: "regression" });
  });

  test("a listed row whose first paint healed is stale", () => {
    expect(knownFirstPaintVerdict(knownKey, waived)).toEqual({
      kind: "stale",
      reason: "the first paint healed; remove the row from KNOWN_FIRST_PAINT",
    });
  });

  test("a row outside the list is not the waiver's business", () => {
    expect(knownFirstPaintVerdict("chromium SSR dir=rtl text-field filled floated", {
      ...waived, firstPaint: 26.97,
    })).toEqual({ kind: "not-known" });
  });
});
