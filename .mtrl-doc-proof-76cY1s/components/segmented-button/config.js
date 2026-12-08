import { createComponentConfig, processClassNames } from "../../core/config/component.js";
import { SelectionMode, Density } from "./types.js";
import { SEGMENTED_BUTTON_DEFAULTS } from "./constants.js";
export const DEFAULT_CONFIG = {
    mode: SelectionMode.SINGLE,
    ripple: SEGMENTED_BUTTON_DEFAULTS.RIPPLE,
    density: SEGMENTED_BUTTON_DEFAULTS.DENSITY,
};
export const createBaseConfig = (config = {}) => createComponentConfig(DEFAULT_CONFIG, config, "segmented-button");
const DENSITY_STEPS = {
    [Density.DEFAULT]: 0,
    [Density.COMFORTABLE]: 1,
    [Density.COMPACT]: 2,
};
export const toDensity = (density) => typeof density === "string" && density in DENSITY_STEPS ? density : Density.DEFAULT;
export const densityValue = (density) => {
    const steps = DENSITY_STEPS[density];
    return steps > 0 ? `${-steps}` : null;
};
export const getContainerConfig = (config) => {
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
            processClassNames(config.className || ""),
            config.disabled ? `${config.prefix}-segmented-button--disabled` : null,
            density !== Density.DEFAULT
                ? `${config.prefix}-segmented-button--density-${density}`
                : null,
        ].filter((name) => Boolean(name)),
        interactive: true,
    };
};
