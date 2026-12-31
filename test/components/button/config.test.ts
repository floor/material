import { describe, expect, test } from "bun:test";
import { clearGlobalDefaults } from "../../../src/core/config/global";
import { createBaseConfig, defaultConfig } from "../../../src/components/button/config";
import { BUTTON_SHAPES, BUTTON_SIZES, BUTTON_TYPES, BUTTON_VARIANTS, DEFAULT_RIPPLE_CONFIG } from "../../../src/components/button/constants";
import { defaultConfig as splitDefaults } from "../../../src/components/split-button/config";
import { SPLIT_BUTTON_DEFAULTS } from "../../../src/components/split-button/constants";
import type { ButtonConfig } from "../../../src/components/button/types";

const calls: ButtonConfig[] = [
  {},
  { variant: "text", size: "m", class: "mtrl-fab-menu__item" },
  { className: "named" },
  { class: "from-class", className: "from-name" },
  { className: ["one", "two"] },
  { disabled: true, type: "submit", ariaLabel: "Label" },
];

test("button and split button factory defaults match their constants", () => {
  expect(defaultConfig).toMatchObject({
    variant: BUTTON_VARIANTS.FILLED,
    size: BUTTON_SIZES.S,
    shape: BUTTON_SHAPES.ROUND,
    type: BUTTON_TYPES.BUTTON,
    rippleConfig: { duration: DEFAULT_RIPPLE_CONFIG.DURATION },
  });
  expect(splitDefaults).toMatchObject({
    variant: SPLIT_BUTTON_DEFAULTS.VARIANT,
    size: SPLIT_BUTTON_DEFAULTS.SIZE,
    trailingLabel: SPLIT_BUTTON_DEFAULTS.TRAILING_LABEL,
  });
});

describe("button config merge", () => {
  test("an empty registry makes the isolated merge match the public one", () => {
    clearGlobalDefaults();
    for (const config of calls) {
      expect(createBaseConfig(config, true)).toEqual(createBaseConfig(config, false));
    }
  });
});
