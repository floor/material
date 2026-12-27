// src/components/button/config.ts
import { mergeComponentConfig, createElementConfig } from "../../core/config/component";
import { keepDefaults } from "../../core/config/keep-defaults";
import { ButtonConfig } from "./types";
import {
  BUTTON_VARIANTS,
  BUTTON_TYPES,
  DEFAULT_RIPPLE_CONFIG,
  BUTTON_SIZES,
  BUTTON_SHAPES,
} from "./constants";

/**
 * Default configuration for the Button component.
 * These values will be used when not explicitly specified by the user.
 *
 * @category Components
 */
export const defaultConfig: ButtonConfig = {
  variant: BUTTON_VARIANTS.FILLED,
  size: BUTTON_SIZES.S,
  shape: BUTTON_SHAPES.ROUND,
  disabled: false,
  type: BUTTON_TYPES.BUTTON,
  ripple: true, // Explicitly enable ripple effects by default
  rippleConfig: {
    duration: DEFAULT_RIPPLE_CONFIG.DURATION,
  },
};

/**
 * Creates the base configuration for Button component by merging user-provided
 * config with default values. Global configuration is automatically applied
 * by createComponentConfig.
 *
 * @param {ButtonConfig} config - User provided configuration
 * @param {boolean} isolated - Internal. Build from the button defaults plus
 *   this config. The public button registry is not read and not written.
 * @returns {ButtonConfig} Complete configuration with defaults applied
 * @category Components
 * @internal
 */
export const createBaseConfig = (config: ButtonConfig = {}, isolated = false): ButtonConfig =>
  keepDefaults(
    mergeComponentConfig(defaultConfig, config, "button", isolated),
    defaultConfig,
    "button",
    isolated,
  );

/**
 * Generates element configuration for the Button component.
 * This function creates the necessary attributes and configuration
 * for the DOM element creation process.
 *
 * @param {ButtonConfig} config - Button configuration
 * @returns {Object} Element configuration object for withElement
 * @category Components
 * @internal
 */
export const getElementConfig = (config: ButtonConfig) => {
  // Create the attributes object
  const attributes: Record<string, string | boolean> = {
    type: config.type || "button",
  };

  // Only add disabled attribute if it's explicitly true
  if (config.disabled === true) {
    attributes.disabled = true;
  }

  // Add value attribute only if it exists
  if (config.value !== undefined) {
    attributes.value = config.value;
  }

  return createElementConfig(config, {
    tag: "button",
    attributes,
    className: config.class,
    forwardEvents: {
      click: (component: { element: HTMLButtonElement }) =>
        !component.element.disabled,
      focus: true,
      blur: true,
    },
  });
};

export default defaultConfig;
