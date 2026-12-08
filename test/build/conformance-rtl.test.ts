// test/build/conformance-rtl.test.ts
import { describe, expect, test } from "bun:test";
import { compareRtl, mirrorProbe } from "../../scripts/conformance/rtl";
import type { CaseResult, PartResult } from "../../scripts/conformance/measure";

const part = (x: number, width: number): PartResult => ({ rect: { x, y: 0, width, height: 16 }, style: {} });
const sample = (parts: CaseResult["parts"]): CaseResult => ({ id: "rtl", state: "rest", density: 0, zoom: 1, parts });

describe("conformance RTL edges", () => {
  test("mirrors physical left and right probes", () => {
    const ltr = { part: "item", relativeTo: "root", inset: "left" } as const;
    const rtl = { ...ltr, inset: "right" } as const;
    expect(mirrorProbe(ltr)).toEqual(rtl);
    expect(mirrorProbe(rtl)).toEqual(ltr);
    expect(mirrorProbe({ part: "input", relativeTo: "icon", contentInset: "right" })).toEqual({
      part: "input", relativeTo: "icon", contentInset: "left",
    });
    expect(mirrorProbe({ part: "item", style: "paddingLeft" })).toEqual({ part: "item", style: "paddingRight" });
    expect(mirrorProbe({ part: "first", relativeTo: "second", gap: "right" })).toEqual({
      part: "second", relativeTo: "first", gap: "right",
    });
  });

  test("swaps the two side inset readings back into LTR order", () => {
    const probe = { part: "item", sideInsets: "root" };
    const rtl = sample({ item: part(24, 60), root: part(0, 100) });
    expect(mirrorProbe(probe)).toEqual(probe);
    expect(compareRtl(rtl, probe, "16px / 24px")).toEqual({ actual: "16px / 24px" });
  });

  test("reports a missing part as a failure", () => {
    expect(compareRtl(sample({ item: null }), { part: "item", style: "paddingRight" }, "16px")).toEqual({
      actual: null, error: "rtl: missing part item in rtl",
    });
  });

  test("allows 0.01px and fails on a 0.02px difference", () => {
    const rtl = sample({ item: part(0, 83.98), root: part(0, 100) });
    const probe = { part: "item", relativeTo: "root", inset: "right" } as const;
    expect(compareRtl(rtl, probe, "16.01px")).toEqual({ actual: "16.02px" });
    expect(compareRtl(rtl, probe, "16px")).toEqual({ actual: "16.02px", error: "Difference exceeds 0.01px" });
  });
});
