import { describe, expect, test } from "bun:test";
import { colourProbeTheme } from "../../scripts/conformance/colour-probe-theme";
import {
  ELEVATION_PROBE_SHADOW,
  SHAPE_PROBE_PX,
  STATE_PROBE_OPACITY,
  elevationProbeMarkers,
  probeHelperGuard,
  shapeProbeMarkers,
  stateProbeMarkers,
  typescaleProbeValue,
} from "../../scripts/conformance/probe-theme-manifest";

describe("the probe theme contract", () => {
  test("pins the helper-count guard to the survey", () => {
    expect(probeHelperGuard).toEqual({
      tree: "c4d201142d881d60cfc35042b448dbd2e24f7a97",
      sheets: 86,
      sites: 1323,
      runtime: 748,
      withTypeFlag: 887,
      buildOnly: 99,
      hardColours: 10,
      rawColorMix: 20,
      paintedShadows: 15,
      literalRadii: 75,
      typeExceptions: 14,
      currentColor: 52,
    });
  });

  test("keeps shape, state and elevation values unique inside each kind", () => {
    const kinds = [shapeProbeMarkers(), stateProbeMarkers(), elevationProbeMarkers()];
    for (const markers of kinds) {
      const values = markers.map(marker => marker.value);
      expect(new Set(values).size).toBe(values.length);
    }
    expect(SHAPE_PROBE_PX.medium).toBe("12.01px");
    expect(STATE_PROBE_OPACITY["focus-state-layer-opacity"]).not.toBe(STATE_PROBE_OPACITY["pressed-state-layer-opacity"]);
    expect(stateProbeMarkers()[0]?.property).toBe("--mtrl-sys-state-hover-state-layer-opacity");
    expect(ELEVATION_PROBE_SHADOW["level-0"]).toBe("none");
    expect(ELEVATION_PROBE_SHADOW["level-1"]).not.toBe(ELEVATION_PROBE_SHADOW["level-2"]);
  });

  test("nudges a typescale role without sharing the colour hex space", () => {
    expect(typescaleProbeValue("14px", "font-size")).toBe("14.01px");
    expect(typescaleProbeValue("400", "font-weight")).toBe("401");
    expect(typescaleProbeValue("20px", "line-height")).toBe("20.01px");
    expect(typescaleProbeValue("-0.25px", "letter-spacing")).toBe("-0.24px");
    const colourValues = new Set(Object.values(colourProbeTheme.hexByRole));
    expect(colourValues.size).toBe(Object.keys(colourProbeTheme.hexByRole).length);
  });
});
