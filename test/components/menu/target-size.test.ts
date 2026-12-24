import { expect, test } from "bun:test";
import { getElementConfig, menuDensityStep, menuTargetSize } from "../../../src/components/menu/config";
import type { MenuConfig } from "../../../src/components/menu/types";

test("menuTargetSize accepts auto, compact, touch and ignores other values", () => {
  expect(menuTargetSize("auto")).toBe("auto");
  expect(menuTargetSize("compact")).toBe("compact");
  expect(menuTargetSize("touch")).toBe("touch");
  expect(menuTargetSize("invalid")).toBeUndefined();
  expect(menuTargetSize(undefined)).toBeUndefined();
});

test("getElementConfig emits target-size only for compact or touch and density for -1..-3", () => {
  const base = { opener: "#btn", prefix: "mtrl", items: [] } as MenuConfig;

  const auto = getElementConfig({ ...base, targetSize: "auto", density: 0 });
  expect(auto.attributes?.["target-size"]).toBeUndefined();
  expect(auto.attributes?.density).toBeUndefined();

  const compact = getElementConfig({ ...base, targetSize: "compact", density: -3 });
  expect(compact.attributes?.["target-size"]).toBe("compact");
  expect(compact.attributes?.density).toBe("-3");

  const touch = getElementConfig({ ...base, targetSize: "touch", density: -1 });
  expect(touch.attributes?.["target-size"]).toBe("touch");
  expect(touch.attributes?.density).toBe("-1");

  expect(menuDensityStep(-2)).toBe(-2);
});
