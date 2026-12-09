import { describe, expect, test } from "bun:test";
import { isNoWorseThanPin } from "../../scripts/carousel-fluid-comparator";

describe("carousel fluid-sweep comparator", () => {
  test("eliminating a v3.17.1 visible-set mismatch (visible 1 -> 0) is strictly better than the unpaired sentinel", () => {
    // At 1712px reduced-motion multi-browse, v3.17.1 had visible=1 (unpaired sentinel pin box=0.50, fade=0.02, opacity=0.02).
    // Fixing the visible-set mismatch yields visible=0 with paired box/fade/opacity readings.
    expect(isNoWorseThanPin(
      { box: 462.33, fade: 0.99, opacity: 0.99, visible: 0 },
      { box: 0.5, fade: 0.02, opacity: 0.02, visible: 1 },
    )).toBe(true);
  });

  test("introducing a visible-set mismatch (visible 0 -> 1) still fails", () => {
    expect(isNoWorseThanPin(
      { box: 0, fade: 0, opacity: 0, visible: 1 },
      { box: 728.4, fade: 0.96, opacity: 0.96, visible: 0 },
    )).toBe(false);
  });

  test("paired rows (visible 0 -> 0) keep exact 0.01 tolerances", () => {
    expect(isNoWorseThanPin(
      { box: 10.01, fade: 0.51, opacity: 0.51, visible: 0 },
      { box: 10, fade: 0.5, opacity: 0.5, visible: 0 },
    )).toBe(true);
    expect(isNoWorseThanPin(
      { box: 10.02, fade: 0.5, opacity: 0.5, visible: 0 },
      { box: 10, fade: 0.5, opacity: 0.5, visible: 0 },
    )).toBe(false);
    expect(isNoWorseThanPin(
      { box: 10, fade: 0.52, opacity: 0.5, visible: 0 },
      { box: 10, fade: 0.5, opacity: 0.5, visible: 0 },
    )).toBe(false);
  });
});
