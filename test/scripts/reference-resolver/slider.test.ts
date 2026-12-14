import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: slider baseline gaps (#1680)", () => {
  test("pre-Expressive baseline slider tokens stay in the denominator under #1680", () => {
    for (const token of [
      "md.comp.slider.with-tick-marks.container.size",
      "md.comp.slider.with-tick-marks.active.container.color",
      "md.comp.slider.label.container.height",
      "md.comp.slider.label.label-text.size",
      "md.comp.slider.handle.elevation",
      "md.comp.slider.handle.shadow-color",
    ]) {
      expect(resolveToken(token)).toMatchObject({
        state: "not-implemented",
        inDenominator: true,
        issue: 1680,
        issueKey: "slider/baseline",
      });
    }
    expect(resolveToken("md.comp.slider.label.label-text.type")).toMatchObject({
      state: "no-value",
      inDenominator: false,
    });
  });
});
