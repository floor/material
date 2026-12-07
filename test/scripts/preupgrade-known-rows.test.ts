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
    // The real rows: the server paint differs from the first frame (d1) and so
    // from the settled raster (d2), while the settled edge holds.
    expect(knownFirstPaintVerdict(knownKey, { ...waived, firstPaint: 26.97, settled: 26.97 })).toEqual({ kind: "known" });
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
  });

  test("a listed row whose first paint healed is stale", () => {
    expect(knownFirstPaintVerdict(knownKey, waived)).toEqual({
      kind: "stale",
      reason: "the row passes; remove it from KNOWN_FIRST_PAINT",
    });
  });

  test("a Chromium-shaped mismatch - first frame green, settled raster red - is waived, not stale", () => {
    expect(knownFirstPaintVerdict(knownKey, { ...waived, settled: 26.97 })).toEqual({ kind: "known" });
  });

  test("a row outside the list is not the waiver's business", () => {
    expect(knownFirstPaintVerdict("chromium SSR dir=rtl text-field filled floated", {
      ...waived, firstPaint: 26.97,
    })).toEqual({ kind: "not-known" });
  });
});
