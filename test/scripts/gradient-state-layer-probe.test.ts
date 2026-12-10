import { describe, expect, test } from "bun:test";
import { compareColour, compositeOver, readProbe, solidGradientColour } from "../../scripts/conformance/matrix";
import type { CaseResult } from "../../scripts/conformance/measure";

const palettes = {
  light: { OnSurface: "#1D1B20", SurfaceContainerHighest: "#E6E0E9", Primary: "#6750A4" },
  dark: { OnSurface: "#E6E0E9", SurfaceContainerHighest: "#36343B", Primary: "#D0BCFF" },
  seed: { OnSurface: "#171D1A", SurfaceContainerHighest: "#DCE5DF", Primary: "#1F6A4E" },
};

function makeCase(lightBgImage: string, darkBgImage: string, seedBgImage: string): CaseResult {
  const part = (backgroundImage: string) => ({
    rect: { x: 0, y: 0, width: 200, height: 56 },
    style: {
      backgroundColor: "rgb(230, 224, 233)",
      backgroundImage,
      opacity: "1",
    },
  });
  return {
    id: "filled/light/hover",
    state: "hover",
    density: 0,
    zoom: 1,
    parts: { input: part(lightBgImage) },
    themes: {
      palettes,
      light: { input: part(lightBgImage) },
      dark: { input: part(darkBgImage) },
      seed: { input: part(seedBgImage) },
    },
  };
}

describe("linear-gradient state-layer probe", () => {
  test("solidGradientColour extracts uniform linear-gradient stops and rejects multi-colour gradients", () => {
    expect(solidGradientColour("linear-gradient(rgba(29, 27, 32, 0.08), rgba(29, 27, 32, 0.08))"))
      .toBe("rgba(29, 27, 32, 0.08)");
    expect(solidGradientColour("linear-gradient(to bottom, color(srgb 0.113725 0.105882 0.12549 / 0.08) 0%, color(srgb 0.113725 0.105882 0.12549 / 0.08) 100%)"))
      .toBe("color(srgb 0.113725 0.105882 0.12549 / 0.08)");
    expect(solidGradientColour("none")).toBe("rgba(0, 0, 0, 0)");
    expect(solidGradientColour("linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))")).toBeNull();
    expect(solidGradientColour('url("pattern.png")')).toBeNull();
  });

  test("compositeOver blends a solid state-layer colour over the container background", () => {
    // 8% #1D1B20 (29, 27, 32) over #E6E0E9 (230, 224, 233):
    // R = 29*0.08 + 230*0.92 = 213.92 -> 214 (0xD6)
    // G = 27*0.08 + 224*0.92 = 208.24 -> 208 (0xD0)
    // B = 32*0.08 + 233*0.92 = 216.92 -> 217 (0xD9)
    expect(compositeOver("rgba(29, 27, 32, 0.08)", "#E6E0E9")).toEqual({ hex: "#D6D0D9", opacity: 1 });
    expect(compositeOver("rgba(0, 0, 0, 0)", "#E6E0E9")).toEqual({ hex: "#E6E0E9", opacity: 1 });
  });

  test("readProbe reads alpha from a solid linear-gradient backgroundImage", () => {
    const hover = makeCase(
      "linear-gradient(rgba(29, 27, 32, 0.08), rgba(29, 27, 32, 0.08))",
      "linear-gradient(rgba(230, 224, 233, 0.08), rgba(230, 224, 233, 0.08))",
      "linear-gradient(rgba(23, 29, 26, 0.08), rgba(23, 29, 26, 0.08))",
    );
    const probe = { part: "input", read: "opacity" as const, paint: "backgroundImage" };
    expect(readProbe(new Map(), hover, probe, "filled/hover/opacity", v => v)).toBe("0.08");

    const none = makeCase("none", "none", "none");
    expect(readProbe(new Map(), none, probe, "outlined/hover/opacity", v => v)).toBe("0");

    const multi = makeCase(
      "linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))",
      "linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))",
      "linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))",
    );
    expect(() => readProbe(new Map(), multi, probe, "bad/opacity", v => v)).toThrow(/solid linear-gradient/);
  });

  test("pressed opacity combines both paints and requires the ripple to cover the layer", () => {
    const row: CaseResult = {
      id: "filled/m/ordinary/pressed composite", state: "pressed", density: 0, zoom: 1,
      parts: {
        layer: { rect: { x: 20, y: 20, width: 40, height: 40 }, style: { backgroundColor: "#FFFFFF", opacity: "0.08" } },
        ripple: { rect: { x: 0, y: 0, width: 80, height: 80 }, style: { backgroundColor: "#FFFFFF", opacity: "0.1" } },
      },
    };
    const probe = { part: "layer", read: "composite-opacity", overlay: "ripple" } as const;
    const read = () => readProbe(new Map(), row, probe, row.id, v => v);
    expect(read()).toBe("0.172");
    row.parts.ripple!.style.backgroundColor = "rgba(255, 255, 255, 0.5)";
    expect(read()).toBe("0.126");
    row.parts.ripple!.rect.x = 40;
    expect(read).toThrow("ripple does not cover");
    row.parts.ripple = null;
    expect(read).toThrow("missing part ripple");
  });

  test("compareColour resolves a solid linear-gradient layer to its M3 colour role across themes", () => {
    const hover = makeCase(
      "linear-gradient(rgba(29, 27, 32, 0.08), rgba(29, 27, 32, 0.08))",
      "linear-gradient(rgba(230, 224, 233, 0.08), rgba(230, 224, 233, 0.08))",
      "linear-gradient(rgba(23, 29, 26, 0.08), rgba(23, 29, 26, 0.08))",
    );
    const result = compareColour(
      { part: "input", style: "backgroundImage", gradientLayer: true },
      [{ engine: "chromium", result: hover }, { engine: "webkit", result: hover }],
      "filled/hover/color",
    );
    expect(result.material.value).toBe("OnSurface");
    expect(result.status("OnSurface")).toBe("match");

    const none = makeCase("none", "none", "none");
    const absent = compareColour(
      { part: "input", style: "backgroundImage", gradientLayer: true },
      [{ engine: "chromium", result: none }, { engine: "webkit", result: none }],
      "outlined/hover/color",
    );
    expect(absent.material.value).toBe("transparent");
    expect(absent.status("OnSurface")).toBe("drift");
  });
});
