import { describe, expect, test } from "bun:test";
import { resolveToken } from "../../../scripts/conformance/reference-resolver";

describe("reference-resolver: slider baseline coverage", () => {
  test("the with-overlap handle outline rows are measured, not a gap", () => {
    for (const token of [
      "md.comp.slider.with-overlap.handle.outline.width",
      "md.comp.slider.with-overlap.handle.outline.color",
    ]) {
      const row = resolveToken(token, { cataloguePage: "sliders" });
      expect(row).toMatchObject({ state: "not-yet-measured", inDenominator: true });
      expect(row.issue).toBeUndefined();
      expect(resolveToken(token, { measured: new Set([token]) })).toMatchObject({ state: "measured", inDenominator: true });
    }
  });

  test("the active and selected stop rows are measured, not a gap", () => {
    for (const token of [
      "md.comp.slider.active.stop-indicator.container.color",
      "md.comp.slider.active.stop-indicator.container.opacity",
      "md.comp.slider.disabled.active.stop-indicator.container.color",
      "md.comp.slider.stop-indicator.color-selected",
      "md.comp.slider.disabled.stop-indicator.color-selected",
    ]) {
      const row = resolveToken(token, { cataloguePage: "sliders" });
      expect(row).toMatchObject({ state: "not-yet-measured", inDenominator: true });
      expect(row.issue).toBeUndefined();
      expect(resolveToken(token, { measured: new Set([token]) })).toMatchObject({ state: "measured", inDenominator: true });
    }
  });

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
