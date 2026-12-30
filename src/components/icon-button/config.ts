// src/components/icon-button/config.ts

// Class names are written out in full. The class helpers no longer add the
// `mtrl-` prefix for you, so a modifier built here carries it.
import { PREFIX } from "../../core/config";
import {
  createComponentConfig,
  createElementConfig,
} from "../../core/config/component";
import { IconButtonConfig } from "./types";
import {
  ICON_BUTTON_VARIANTS,
  ICON_BUTTON_SIZES,
  ICON_BUTTON_SHAPES,
  ICON_BUTTON_WIDTHS,
  ICON_BUTTON_TYPES,
  DEFAULT_RIPPLE_CONFIG,
  type IconButtonVariant,
  type IconButtonSize,
  type IconButtonShape,
  type IconButtonWidth,
} from "./constants";

const VALID_VARIANTS = new Set<string>(Object.values(ICON_BUTTON_VARIANTS));
const VALID_SIZES = new Set<string>(Object.values(ICON_BUTTON_SIZES));
const VALID_SHAPES = new Set<string>(Object.values(ICON_BUTTON_SHAPES));
const VALID_WIDTHS = new Set<string>(Object.values(ICON_BUTTON_WIDTHS));

export const normalizeVariant = (variant: unknown): IconButtonVariant =>
  typeof variant === "string" && VALID_VARIANTS.has(variant)
    ? (variant as IconButtonVariant)
    : ICON_BUTTON_VARIANTS.STANDARD;

export const normalizeSize = (size: unknown): IconButtonSize =>
  typeof size === "string" && VALID_SIZES.has(size)
    ? (size as IconButtonSize)
    : ICON_BUTTON_SIZES.S;

export const normalizeShape = (shape: unknown): IconButtonShape =>
  typeof shape === "string" && VALID_SHAPES.has(shape)
    ? (shape as IconButtonShape)
    : ICON_BUTTON_SHAPES.ROUND;

export const normalizeWidth = (width: unknown): IconButtonWidth =>
  typeof width === "string" && VALID_WIDTHS.has(width)
    ? (width as IconButtonWidth)
    : ICON_BUTTON_WIDTHS.DEFAULT;

/**
 * Default configuration for the IconButton component
 *
 * Provides reasonable defaults for creating icon buttons
 * according to Material Design 3 guidelines.
 *
 * @category Components
 * @internal
 */
export const defaultConfig: Partial<IconButtonConfig> = {
  variant: ICON_BUTTON_VARIANTS.STANDARD,
  size: ICON_BUTTON_SIZES.S,
  shape: ICON_BUTTON_SHAPES.ROUND,
  width: ICON_BUTTON_WIDTHS.DEFAULT,
  disabled: false,
  type: ICON_BUTTON_TYPES.BUTTON,
  toggle: false,
  selected: false,
  ripple: true,
  tooltip: false,
  rippleConfig: {
    duration: DEFAULT_RIPPLE_CONFIG.DURATION,
  },
};

/**
 * Creates the base configuration for IconButton component
 *
 * Merges user-provided configuration with default values and validates
 * the configuration to ensure all required properties have values.
 *
 * @param config - User provided configuration
 * @returns Complete configuration with defaults applied
 *
 * @category Components
 * @internal
 */
export const createBaseConfig = (
  config: IconButtonConfig,
): IconButtonConfig => {
  const baseConfig = createComponentConfig(
    defaultConfig,
    config,
    "icon-button",
  ) as IconButtonConfig;
  return {
    ...baseConfig,
    variant: normalizeVariant(baseConfig.variant),
    size: normalizeSize(baseConfig.size),
    shape: normalizeShape(baseConfig.shape),
    width: normalizeWidth(baseConfig.width),
  };
};

/**
 * Generates element configuration for the IconButton component
 *
 * Transforms the user-friendly IconButtonConfig into the internal format required
 * by the withElement function. Creates all the appropriate CSS classes and attributes
 * needed to properly render the IconButton in the DOM.
 *
 * @param config - IconButton configuration
 * @returns Element configuration object for withElement
 *
 * @category Components
 * @internal
 */
export const getElementConfig = (config: IconButtonConfig) => {
  // Create the attributes object
  const attributes: Record<string, string | boolean | undefined> = {
    type: config.type || "button",
  };

  // Add aria-label for accessibility (required for icon buttons)
  if (config.ariaLabel) {
    attributes["aria-label"] = config.ariaLabel;
  }

  // Add aria-pressed for toggle buttons
  if (config.toggle) {
    attributes["aria-pressed"] = config.selected ? "true" : "false";
  }

  // Only add disabled attribute if it's explicitly true
  if (config.disabled === true) {
    attributes.disabled = true;
  }

  // Add value attribute if provided
  if (config.value !== undefined) {
    attributes.value = config.value;
  }

  // Create component-specific classes
  const componentClasses: string[] = [];

  // Add size class (default is 's')
  const size = normalizeSize(config.size);
  if (size !== ICON_BUTTON_SIZES.S) {
    componentClasses.push(`${PREFIX}-icon-button--${size}`);
  }

  // Add shape class, the default round included: the selected and pressed
  // shape rules are keyed on it. The shape is derived here rather than read
  // off the merge: a call that passes the key with an undefined value (a
  // spread options object) overwrites the default with it, and a missing
  // --round leaves the container at the default size's radius at every size.
  const shape = normalizeShape(config.shape);
  componentClasses.push(`${PREFIX}-icon-button--${shape}`);

  // Add width class (default is 'default')
  const width = normalizeWidth(config.width);
  if (width !== ICON_BUTTON_WIDTHS.DEFAULT) {
    componentClasses.push(`${PREFIX}-icon-button--${width}`);
  }

  // Add toggle class if in toggle mode
  if (config.toggle) {
    componentClasses.push(`${PREFIX}-icon-button--toggle`);
  }

  // Add selected class if initially selected
  if (config.toggle && config.selected) {
    componentClasses.push(`${PREFIX}-icon-button--selected`);
  }

  // Add disabled class if disabled
  if (config.disabled === true) {
    componentClasses.push(`${PREFIX}-icon-button--disabled`);
  }

  // Merge user-provided class/className with component classes
  const userClasses = config.className || config.class;
  const mergedClasses = [
    ...componentClasses,
    ...(Array.isArray(userClasses)
      ? userClasses
      : userClasses
        ? [userClasses]
        : []),
  ];

  // Create enhanced config with merged classes
  const enhancedConfig = {
    ...config,
    className: mergedClasses,
  };

  return createElementConfig(enhancedConfig, {
    tag: "button",
    attributes,
    forwardEvents: {
      click: (component: { element: HTMLButtonElement }) =>
        !component.element.disabled,
      focus: true,
      blur: true,
    },
    interactive: true,
  });
};

/**
 * Creates API configuration for the IconButton component
 *
 * Provides access to various component sub-features like disabled state
 * and lifecycle management.
 *
 * @param comp - Component with disabled and lifecycle features
 * @returns API configuration object for withAPI
 *
 * @category Components
 * @internal
 */
export const getApiConfig = (comp: {
  disabled: {
    enable: () => void;
    disable: () => void;
    isDisabled: () => boolean;
  };
  lifecycle: { destroy: () => void };
  toggleState?: {
    select: () => unknown;
    deselect: () => unknown;
    toggle: () => unknown;
    isSelected: () => boolean;
    isToggle: () => boolean;
    setIcon: (html: string) => unknown;
    setSelectedIcon: (html: string) => unknown;
    getSelectedIcon: () => string;
  };
}) => ({
  disabled: {
    enable: () => comp.disabled.enable(),
    disable: () => comp.disabled.disable(),
    isDisabled: () => comp.disabled.isDisabled(),
  },
  lifecycle: {
    destroy: () => comp.lifecycle.destroy(),
  },
  toggleState: comp.toggleState,
});

export default defaultConfig;
