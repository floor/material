// test/scripts/preupgrade-known-rows.test.ts
//
// The first-frame replay waiver (#2354) covers only its measured rows, and
// only while the #1066 geometry they were measured on stays fixed: the first
// frame sits at the rest position (its inset away from the target), while the
// server paint and the settled raster are both on target. Any other reading
// on a listed row is a regression, and an unlisted row never waives.
import { describe, expect, test } from "bun:test";
import {
  firstFrameVerdict,
  KNOWN_FIRST_FRAME,
  type FirstFrameReadings,
} from "../../scripts/preupgrade-known-rows";

const knownKey = "chromium SSR css-rtl text-field filled floated";
expect(KNOWN_FIRST_FRAME.has(knownKey)).toBe(true);
expect(KNOWN_FIRST_FRAME.has("chromium SSR css-rtl text-field baseline floated")).toBe(false);

const replay: FirstFrameReadings = {
  firstPaint: 25.33,
  settled: 0.05,
  beforeRightInset: 16,
  firstRightInset: 42,
  settledRightInset: 16,
  expectedRightInset: 16,
};

describe("the first-frame replay waiver stays narrow", () => {
  test("a measured replay stays known", () => {
    expect(firstFrameVerdict(knownKey, replay)).toEqual({ kind: "known" });
  });

  test("a replay whose first frame lands on target is not the #2354 replay", () => {
    expect(firstFrameVerdict(knownKey, { ...replay, firstRightInset: 16.2 })).toEqual({
      kind: "regression",
      reason: "the first frame moved (25.33px) but its inset is on target (16.2), so it is not the #2354 replay",
    });
  });

  test("a listed row whose replay healed asks to be removed", () => {
    expect(firstFrameVerdict(knownKey, { ...replay, firstPaint: 0.05, firstRightInset: 16 })).toEqual({
      kind: "regression",
      reason: "the replay is gone; remove the row from KNOWN_FIRST_FRAME",
    });
  });

  test("the replay never excuses the #1066 geometry", () => {
    expect(firstFrameVerdict(knownKey, { ...replay, settled: 25, settledRightInset: 41 })).toMatchObject({
      kind: "regression",
    });
    expect(firstFrameVerdict(knownKey, { ...replay, beforeRightInset: 41, settledRightInset: 41 })).toMatchObject({
      kind: "regression",
    });
  });

  test("an unlisted row never waives", () => {
    expect(firstFrameVerdict("webkit SSR css-rtl text-field baseline floated", replay)).toEqual({ kind: "not-known" });
  });
});
