// src/components/button/config.ts
import { mergeComponentConfig, createElementConfig } from "../../core/config/component";
import { ButtonConfig } from "./types";

/**
 * Default configuration for the Button component.
 * These values will be used when not explicitly specified by the user.
 *
 * @category Components
 */
export const defaultConfig: ButtonConfig = {
  variant: "filled",
  size: "s",
  shape: "round",
  disabled: false,
  type: "button",
  ripple: true,
  rippleConfig: {
    duration: 450,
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
  mergeComponentConfig(defaultConfig, config, "button", isolated);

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
  const attributes: Record<string, string | boolean | undefined> = {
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
