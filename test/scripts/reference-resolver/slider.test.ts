import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: slider baseline coverage", () => {
  test("baseline slider rows can count as measured", () => {
    for (const token of [
      "md.comp.slider.with-tick-marks.container.size",
      "md.comp.slider.with-tick-marks.active.container.color",
      "md.comp.slider.label.container.height",
      "md.comp.slider.label.label-text.size",
      "md.comp.slider.handle.elevation",
      "md.comp.slider.handle.shadow-color",
    ]) {
      const row = resolveToken(token, { cataloguePage: "sliders", measured: new Set([token]) });
      expect(row).toMatchObject({ state: "measured", inDenominator: true });
      expect(row.issue).toBeUndefined();
    }
    expect(resolveToken("md.comp.slider.label.label-text.type")).toMatchObject({
      state: "no-value",
      inDenominator: false,
    });
  });
});
