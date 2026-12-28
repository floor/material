// src/components/split-button/config.ts
import {
  createComponentConfig,
  createElementConfig,
  BaseComponentConfig,
} from "../../core/config/component";
import { SplitButtonConfig } from "./types";

/**
 * Default configuration
 */
export const defaultConfig: Partial<SplitButtonConfig> = {
  variant: "filled",
  size: "s",
  disabled: false,
  trailingLabel: "More options",
};

/**
 * Creates the base configuration with the defaults applied
 * @param {SplitButtonConfig} config - User provided configuration
 * @returns {SplitButtonConfig} Complete configuration
 */
export const createBaseConfig = (config: SplitButtonConfig = {}): SplitButtonConfig =>
  createComponentConfig(
    defaultConfig as BaseComponentConfig,
    config as BaseComponentConfig,
    "split-button"
  ) as SplitButtonConfig;

/**
 * Element configuration. The two buttons are a group, so a screen reader
 * announces them together and the group can carry a name of its own.
 * `groupLabel` is that name. `ariaLabel` names the leading button and is
 * not copied onto the group.
 * @param {SplitButtonConfig} config - Configuration
 * @returns {Object} Element configuration for withElement
 */
export const getElementConfig = (config: SplitButtonConfig) => {
  const attributes: Record<string, string> = { role: "group" };
  if (config.groupLabel) attributes["aria-label"] = config.groupLabel;
  if (config.chevronAlignment) attributes["data-chevron-alignment"] = config.chevronAlignment;

  return createElementConfig({ ...(config as BaseComponentConfig), ariaLabel: undefined }, {
    tag: "div",
    attributes,
  });
};

export default defaultConfig;
