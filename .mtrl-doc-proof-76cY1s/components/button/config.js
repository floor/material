import { mergeComponentConfig, createElementConfig } from "../../core/config/component.js";
import { BUTTON_VARIANTS, BUTTON_TYPES, DEFAULT_RIPPLE_CONFIG, BUTTON_SIZES, BUTTON_SHAPES, } from "./constants.js";
export const defaultConfig = {
    variant: BUTTON_VARIANTS.FILLED,
    size: BUTTON_SIZES.S,
    shape: BUTTON_SHAPES.ROUND,
    disabled: false,
    type: BUTTON_TYPES.BUTTON,
    ripple: true,
    rippleConfig: {
        duration: DEFAULT_RIPPLE_CONFIG.DURATION,
    },
};
export const createBaseConfig = (config = {}, isolated = false) => mergeComponentConfig(defaultConfig, config, "button", isolated);
export const getElementConfig = (config) => {
    const attributes = {
        type: config.type || "button",
    };
    if (config.disabled === true) {
        attributes.disabled = true;
    }
    if (config.value !== undefined) {
        attributes.value = config.value;
    }
    return createElementConfig(config, {
        tag: "button",
        attributes,
        className: config.class,
        forwardEvents: {
            click: (component) => !component.element.disabled,
            focus: true,
            blur: true,
        },
    });
};
export default defaultConfig;
