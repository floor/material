// src/components/segmented-button/config.ts
import { createComponentConfig, processClassNames, type BaseComponentConfig } from "../../core/config/component";
import { SegmentedButtonConfig, SelectionMode, Density } from "./types";
import { SEGMENTED_BUTTON_DEFAULTS } from "./constants";

/**
 * Default configuration values for segmented buttons
 * @internal
 */
export const DEFAULT_CONFIG: SegmentedButtonConfig = {
  mode: SelectionMode.SINGLE,
  ripple: SEGMENTED_BUTTON_DEFAULTS.RIPPLE,
  density: SEGMENTED_BUTTON_DEFAULTS.DENSITY,
};

/**
 * Creates the base configuration for Segmented Button component. The return
 * type keeps the `componentName` and `prefix` createComponentConfig fills in.
 * @internal
 */
export const createBaseConfig = (config: SegmentedButtonConfig = {}) =>
  createComponentConfig(DEFAULT_CONFIG, config, "segmented-button");

/** Steps each density level takes off the height, 4dp a step */
const DENSITY_STEPS: Record<`${Density}`, number> = {
  [Density.DEFAULT]: 0,
  [Density.COMFORTABLE]: 1,
  [Density.COMPACT]: 2,
};

/**
 * Normalises a density value; anything unknown is the default
 * @internal
 */
export const toDensity = (density: unknown): `${Density}` =>
  typeof density === "string" && density in DENSITY_STEPS ? (density as `${Density}`) : Density.DEFAULT;

/**
 * The value of `--<prefix>-density` a density level sets on the container,
 * or null for the default, which inherits a denser container around it
 * @internal
 */
export const densityValue = (density: `${Density}`): string | null => {
  const steps = DENSITY_STEPS[density];
  return steps > 0 ? `${-steps}` : null;
};

/**
 * Generates element configuration for the Segmented Button container
 * @internal
 */
export const getContainerConfig = (config: SegmentedButtonConfig & { prefix: string }) => {
  const density = toDensity(config.density);

  return {
    tag: "div",
    componentName: "segmented-button",
    attributes: {
      role: "group",
      "aria-label": config.ariaLabel || "Segmented button",
      "data-mode": config.mode === SelectionMode.MULTI ? SelectionMode.MULTI : SelectionMode.SINGLE,
      "data-density": density,
    },
    className: [
      processClassNames((config as BaseComponentConfig).className || ""),
      config.disabled ? `${config.prefix}-segmented-button--disabled` : null,
      density !== Density.DEFAULT
        ? `${config.prefix}-segmented-button--density-${density}`
        : null,
    ].filter((name): name is string => Boolean(name)),
    interactive: true,
  };
};
