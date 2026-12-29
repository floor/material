// src/components/icon-button/api.ts

import type { IconButtonComponent, IconButtonEvents } from "./types";
import type { EventCallback } from "../../core/state/emitter";
import {
  ICON_BUTTON_VARIANTS,
  ICON_BUTTON_SIZES,
  ICON_BUTTON_SHAPES,
  ICON_BUTTON_WIDTHS,
  IconButtonVariant,
  IconButtonSize,
  IconButtonShape,
  IconButtonWidth,
} from "./constants";
import {
  normalizeVariant,
  normalizeSize,
  normalizeShape,
  normalizeWidth,
} from "./config";

/**
 * API configuration options for the IconButton component
 *
 * @category Components
 * @internal
 */
interface ApiOptions {
  /**
   * Disabled state management API
   */
  disabled: {
    /** Enables the component */
    enable: () => void;
    /** Disables the component */
    disable: () => void;
    /** Checks if component is disabled */
    isDisabled: () => boolean;
  };

  /**
   * Lifecycle management API
   */
  lifecycle: {
    /** Destroys the component */
    destroy: () => void;
  };

  /**
   * Toggle state management API (optional)
   */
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
}

/**
 * Base component with element properties
 *
 * @category Components
 * @internal
 */
interface ComponentWithElements {
  /** The DOM element */
  element: HTMLElement;

  /** Icon management */
  icon: {
    /** Sets icon HTML content */
    setIcon: (html: string) => unknown;
    /** Removes icon HTML content */
    removeIcon: () => void;
    /** Gets icon HTML content */
    getIcon: () => string;
    /** Gets icon DOM element */
    getElement: () => HTMLElement | null;
  };

  /** Gets a class name with component's prefix */
  getClass: (name: string) => string;

  /** Component name */
  componentName?: string;

  /** The factory always composes withEvents before exposing this API. */
  on: (event: string, handler: EventCallback) => unknown;
  off: (event: string, handler: EventCallback) => unknown;

  /** Class manipulation */
  addClass?: (...classes: string[]) => unknown;
  removeClass?: (...classes: string[]) => unknown;
}

/**
 * Enhances an IconButton component with public API methods
 *
 * Higher-order function that adds the full public API to the IconButton component,
 * exposing methods for changing appearance, handling state, and managing toggle behavior.
 *
 * @param options - API configuration options
 * @returns Higher-order function that adds API methods to component
 *
 * @category Components
 * @internal
 */
export const withAPI =
  ({ disabled, lifecycle, toggleState }: ApiOptions, updateTooltip?: (label: string) => void) =>
  (component: ComponentWithElements): IconButtonComponent => {
    const compName = component.componentName || "icon-button";
    const baseClass = component.getClass(compName);

    const setIconContent = (html: string) => {
      if (html) component.icon.setIcon(html);
      else if (!toggleState?.isToggle() || !toggleState.isSelected()) {
        component.icon.removeIcon();
      }
    };

    // Create the icon API wrapper
    const iconAPI = {
      setIcon: (html: string) => {
        setIconContent(html);
        return iconAPI;
      },
      getIcon: () => component.icon.getIcon(),
      getElement: () => component.icon.getElement(),
    };

    // Create the IconButton component with all API methods
    const iconButtonComponent: IconButtonComponent = {
      element: component.element as HTMLButtonElement,
      icon: iconAPI,

      disabled: {
        enable: () => disabled.enable(),
        disable: () => disabled.disable(),
        isDisabled: () => disabled.isDisabled(),
      },

      lifecycle: {
        destroy: () => lifecycle.destroy(),
      },

      getClass: component.getClass,

      getValue: () => (component.element as HTMLButtonElement).value,

      setValue(value: string) {
        (component.element as HTMLButtonElement).value = value;
        return iconButtonComponent;
      },

      getVariant() {
        const variants: IconButtonVariant[] = [
          "filled",
          "tonal",
          "outlined",
          "standard",
        ];
        for (const variant of variants) {
          if (
            component.element.classList.contains(`${baseClass}--${variant}`)
          ) {
            return variant;
          }
        }
        return "standard";
      },

      setVariant(variant: IconButtonVariant | string) {
        const next = normalizeVariant(variant);
        Object.values(ICON_BUTTON_VARIANTS).forEach((v) => {
          component.element.classList.remove(`${baseClass}--${v}`);
        });
        component.element.classList.add(`${baseClass}--${next}`);
        return iconButtonComponent;
      },

      getSize() {
        const sizes: IconButtonSize[] = ["xs", "s", "m", "l", "xl"];
        for (const size of sizes) {
          if (component.element.classList.contains(`${baseClass}--${size}`)) {
            return size;
          }
        }
        return "s";
      },

      setSize(size: IconButtonSize | string) {
        const next = normalizeSize(size);
        Object.values(ICON_BUTTON_SIZES).forEach((s) => {
          component.element.classList.remove(`${baseClass}--${s}`);
        });
        if (next !== ICON_BUTTON_SIZES.S) {
          component.element.classList.add(`${baseClass}--${next}`);
        }
        return iconButtonComponent;
      },

      getShape() {
        const shapes: IconButtonShape[] = ["round", "square"];
        for (const shape of shapes) {
          if (component.element.classList.contains(`${baseClass}--${shape}`)) {
            return shape;
          }
        }
        return "round";
      },

      setShape(shape: IconButtonShape | string) {
        const next = normalizeShape(shape);
        Object.values(ICON_BUTTON_SHAPES).forEach((s) => {
          component.element.classList.remove(`${baseClass}--${s}`);
        });
        // The round class is always added: the per-size radii and the
        // selected/pressed morph are keyed on it (see config.ts).
        component.element.classList.add(`${baseClass}--${next}`);
        return iconButtonComponent;
      },

      getWidth() {
        const widths: IconButtonWidth[] = ["narrow", "default", "wide"];
        for (const width of widths) {
          if (component.element.classList.contains(`${baseClass}--${width}`)) {
            return width;
          }
        }
        return "default";
      },

      setWidth(width: IconButtonWidth | string) {
        const next = normalizeWidth(width);
        Object.values(ICON_BUTTON_WIDTHS).forEach((w) => {
          component.element.classList.remove(`${baseClass}--${w}`);
        });
        if (next !== ICON_BUTTON_WIDTHS.DEFAULT) {
          component.element.classList.add(`${baseClass}--${next}`);
        }
        return iconButtonComponent;
      },

      enable() {
        disabled.enable();
        return iconButtonComponent;
      },

      isDisabled() {

        return disabled.isDisabled();

      },


      disable() {
        disabled.disable();
        return iconButtonComponent;
      },

      setIcon(icon: string) {
        // If in toggle mode and not selected, update the unselected icon
        if (toggleState?.isToggle() && !toggleState.isSelected()) {
          toggleState.setIcon(icon);
        }
        setIconContent(icon);
        return iconButtonComponent;
      },

      getIcon() {
        return component.icon.getIcon();
      },

      setSelectedIcon(icon: string) {
        if (toggleState) {
          toggleState.setSelectedIcon(icon);
        }
        return iconButtonComponent;
      },

      getSelectedIcon() {
        return toggleState?.getSelectedIcon() || "";
      },

      isToggle() {
        return toggleState?.isToggle() || false;
      },

      select() {
        if (toggleState) {
          toggleState.select();
        }
        return iconButtonComponent;
      },

      deselect() {
        if (toggleState) {
          toggleState.deselect();
        }
        return iconButtonComponent;
      },

      toggleSelected() {
        if (toggleState) {
          toggleState.toggle();
        }
        return iconButtonComponent;
      },

      isSelected() {
        return toggleState?.isSelected() || false;
      },

      setAriaLabel(label: string) {
        if (label) component.element.setAttribute("aria-label", label);
        else component.element.removeAttribute("aria-label");
        updateTooltip?.(label);
        return iconButtonComponent;
      },

      destroy() {
        lifecycle.destroy();
      },

      on<K extends keyof IconButtonEvents>(event: K, handler: IconButtonEvents[K]) {
        component.on(event, handler);
        return iconButtonComponent;
      },

      off<K extends keyof IconButtonEvents>(event: K, handler: IconButtonEvents[K]) {
        component.off(event, handler);
        return iconButtonComponent;
      },

      addClass(...classes: string[]) {
        if (component.addClass) {
          component.addClass(...classes);
        } else {
          classes.forEach((cls) => component.element.classList.add(cls));
        }
        return iconButtonComponent;
      },

      removeClass(...classes: string[]) {
        if (component.removeClass) {
          component.removeClass(...classes);
        } else {
          classes.forEach((cls) => component.element.classList.remove(cls));
        }
        return iconButtonComponent;
      },
    };

    return iconButtonComponent;
  };
