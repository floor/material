import { expect, test } from "bun:test";
import { defaultConfig } from "../../../src/components/icon-button/config";
import {
  DEFAULT_RIPPLE_CONFIG,
  ICON_BUTTON_SHAPES,
  ICON_BUTTON_SIZES,
  ICON_BUTTON_TYPES,
  ICON_BUTTON_VARIANTS,
  ICON_BUTTON_WIDTHS,
} from "../../../src/components/icon-button/constants";

test("icon-button factory literal defaults match the exported constants", () => {
  expect(defaultConfig).toMatchObject({
    variant: ICON_BUTTON_VARIANTS.STANDARD,
    size: ICON_BUTTON_SIZES.S,
    shape: ICON_BUTTON_SHAPES.ROUND,
    width: ICON_BUTTON_WIDTHS.DEFAULT,
    type: ICON_BUTTON_TYPES.BUTTON,
    rippleConfig: { duration: DEFAULT_RIPPLE_CONFIG.DURATION },
  });
});
