// src/components/menu/config.ts

import {
  createComponentConfig,
  createElementConfig,
} from "../../core/config/component";
import { MenuConfig, MenuDensity, MenuFeatureHost, MenuTargetSize } from "./types";
import type { ApiOptions } from "./api";
import { MENU_DEFAULTS, MENU_CLASSES } from "./constants";
import { supportsTopLayer } from "../../core/dom/layer";

/**
 * Default configuration for the Menu component
 * These values will be used when not explicitly specified by the user.
 *
 * @category Components
 */

/** A density step the menu can apply. Anything else is ignored. */
export const menuDensityStep = (value: unknown): MenuDensity | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  const step = Number(value);
  return step === 0 || step === -1 || step === -2 || step === -3 ? step : undefined;
};

/** A target-size override the menu can apply. Anything else is ignored. */
export const menuTargetSize = (value: unknown): MenuTargetSize | undefined => {
  if (value === "auto" || value === "compact" || value === "touch") return value;
  return undefined;
};

export const defaultConfig: Partial<MenuConfig> = {
  items: [],
  position: MENU_DEFAULTS.POSITION,
  closeOnSelect: MENU_DEFAULTS.CLOSE_ON_SELECT,
  closeOnClickOutside: MENU_DEFAULTS.CLOSE_ON_CLICK_OUTSIDE,
  closeOnEscape: MENU_DEFAULTS.CLOSE_ON_ESCAPE,
  openSubmenuOnHover: MENU_DEFAULTS.OPEN_SUBMENU_ON_HOVER,
  offset: MENU_DEFAULTS.OFFSET,
  autoFlip: MENU_DEFAULTS.AUTO_FLIP,
  visible: false,
};

/**
 * Creates the base configuration for Menu component by merging user-provided
 * config with default values.
 *
 * @param {MenuConfig} config - User provided configuration
 * @returns {MenuConfig} Complete configuration with defaults applied
 * @category Components
 * @internal
 */
export const createBaseConfig = (config: MenuConfig): MenuConfig => {
  // First, ensure we have an opener element
  if (!config.opener) {
    throw new Error("Menu component requires an opener element or selector");
  }

  // Apply default configuration
  const merged = createComponentConfig(defaultConfig, config, "menu") as MenuConfig;
  // Without popover support the menu keeps its usual layer, so the features
  // only ever see a top layer they can use
  if (merged.layer === "top" && !supportsTopLayer("popover-manual")) {
    merged.layer = undefined;
  }
  return merged;
};

/**
 * Generates element configuration for the Menu component.
 * This function creates the necessary attributes and configuration
 * for the DOM element creation process.
 *
 * @param {MenuConfig} config - Menu configuration
 * @returns {Object} Element configuration object for withElement
 * @category Components
 * @internal
 */
export const getElementConfig = (config: MenuConfig) => {
  // Custom styles based on configuration
  const styles: Record<string, string> = {};

  if (config.width) {
    styles.width = config.width;
  }

  if (config.maxHeight) {
    styles.maxHeight = config.maxHeight;
  }

  // Element attributes
  // As a listbox popup the surface is only a container: the list inside is
  // the listbox, and nothing in it takes focus
  const density = menuDensityStep(config.density);
  const targetSize = menuTargetSize(config.targetSize);
  const attributes: Record<string, string> = {
    role: config.listbox ? "presentation" : "menu",
    ...(config.listbox ? {} : { tabindex: "-1" }),
    ...(!config.listbox && config.variant === "horizontal" ? { "aria-orientation": "horizontal" } : {}),
    "aria-hidden": (!config.visible).toString(),
    // 0 is the published row, so it carries no attribute.
    ...(density === -1 || density === -2 || density === -3 ? { density: String(density) } : {}),
    // "auto" leaves sizing to CSS media / --mtrl-menu-target-min.
    ...(targetSize === "compact" || targetSize === "touch" ? { "target-size": targetSize } : {}),
  };

  return createElementConfig(config, {
    tag: "div",
    // Styles go through the style option, not the style attribute. The
    // attribute took a joined string, and CSS text has no camelCase, so
    // `maxHeight` was dropped there by the parser -- harmlessly, because
    // features/position.ts applies config.maxHeight on open.
    style: styles,
    attributes,
    className: [
      config.visible ? MENU_CLASSES.VISIBLE : null,
      config.dense ? `${config.prefix}-menu--dense` : null,
      config.selectedIndicator === "check" ? `${config.prefix}-menu--indicator-check` : null,
      // The expressive menu (vertical by default, or horizontal) and its colour mapping
      config.variant === "horizontal"
        ? `${config.prefix}-menu--horizontal`
        : config.variant !== "baseline"
          ? `${config.prefix}-menu--vertical`
          : null,
      config.variant !== "baseline" && config.color === "vibrant"
        ? `${config.prefix}-menu--vibrant`
        : null,
      config.class,
    ].filter(Boolean),
    forwardEvents: {
      keydown: true,
    },
  });
};

/**
 * Creates API configuration for the Menu component.
 * This connects the core component features to the public API.
 *
 * @param {Object} component - Component with menu features
 * @returns {Object} API configuration object
 * @category Components
 * @internal
 */
// `menu` and `opener` are optional on MenuFeatureHost because the features
// that install them are handed a component without them. By the time an API
// config is built, withController and withOpener have both run -- so this
// requires them, and the forwarding below needs no optional chaining for them.
type MenuApiHost = MenuFeatureHost &
  Required<Pick<MenuFeatureHost, "menu" | "opener">>;

export const getApiConfig = (component: MenuApiHost): ApiOptions => ({
  menu: {
    open: (event, interactionType) =>
      component.menu?.open(event, interactionType),
    openAt: (x, y, event) => component.menu.openAt(x, y, event),
    close: (event, restoreFocus, skipAnimation) =>
      component.menu?.close(event, restoreFocus, skipAnimation),
    toggle: (event, interactionType) =>
      component.menu?.toggle(event, interactionType),
    isOpen: () => component.menu?.isOpen() || false,
    setItems: (items) => component.menu.setItems(items),
    getItems: () => component.menu.getItems(),
    setPosition: (position) => component.menu.setPosition(position),
    getPosition: () => component.menu.getPosition(),
    setSelected: (itemId) => component.menu.setSelected(itemId),
    getSelected: () => component.menu.getSelected(),
  },
  opener: {
    setOpener: (opener) => component.opener.setOpener(opener),
    // The cast is a known lie, kept where it is findable. The opener element
    // is null until one is set, and MenuComponent.getOpener is declared
    // `() => HTMLElement`. Making that honest is a public signature change, so
    // it is a decision rather than a fix.
    getOpener: () => component.opener.getOpener() as HTMLElement,
  },
  submenu: {
    hasOpenSubmenu: () => component.submenu?.hasOpenSubmenu() || false,
    closeAllSubmenus: () => component.submenu?.closeAllSubmenus(),
  },
  events: {
    on: (event, handler) => component.on?.(event, handler),
    off: (event, handler) => component.off?.(event, handler),
  },
  lifecycle: {
    destroy: () => component.lifecycle?.destroy(),
  },
});

export default defaultConfig;
