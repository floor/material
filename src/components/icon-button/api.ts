// src/components/icon-button/api.ts

import type { IconButtonComponent, IconButtonEvents } from "./types";
import type { EventCallback } from "../../core/state/emitter";
import {
  IconButtonVariant,
  IconButtonSize,
  IconButtonShape,
  IconButtonWidth,
} from "./constants";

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

const variants = ["filled", "tonal", "outlined", "standard"] as const;
const sizes = ["xs", "s", "m", "l", "xl"] as const;
const shapes = ["round", "square"] as const;
const widths = ["narrow", "default", "wide"] as const;
const readClass = (el: HTMLElement, baseClass: string, list: readonly string[], fallback: string): string =>
  list.find((name) => el.classList.contains(`${baseClass}--${name}`)) ?? fallback;
const writeClass = (
  el: HTMLElement,
  baseClass: string,
  list: readonly string[],
  value: string,
  fallback: string | null = null,
): void => {
  const classList = el.classList;
  classList.remove(...list.map((name) => `${baseClass}--${name}`));
  if (value !== fallback) classList.add(`${baseClass}--${value}`);
};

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
    const el = component.element as HTMLButtonElement;

    // Create the icon API wrapper
    const iconAPI = {
      setIcon: (html: string) => {
        component.icon.setIcon(html);
        return iconAPI;
      },
      getIcon: () => component.icon.getIcon(),
      getElement: () => component.icon.getElement(),
    };

    // Create the IconButton component with all API methods
    const iconButtonComponent: IconButtonComponent = {
      element: el,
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

      getValue: () => el.value,

      setValue(value: string) {
        el.value = value;
        return iconButtonComponent;
      },

      getVariant() {
        return readClass(el, baseClass, variants, "standard") as IconButtonVariant;
      },

      setVariant(variant: IconButtonVariant | string) {
        writeClass(el, baseClass, variants, variant);
        return iconButtonComponent;
      },

      getSize() {
        return readClass(el, baseClass, sizes, "s") as IconButtonSize;
      },

      setSize(size: IconButtonSize | string) {
        writeClass(el, baseClass, sizes, size, "s");
        return iconButtonComponent;
      },

      getShape() {
        return readClass(el, baseClass, shapes, "round") as IconButtonShape;
      },

      setShape(shape: IconButtonShape | string) {
        // The round class is always added: the per-size radii and the
        // selected/pressed morph are keyed on it (see config.ts).
        writeClass(el, baseClass, shapes, shape);
        return iconButtonComponent;
      },

      getWidth() {
        return readClass(el, baseClass, widths, "default") as IconButtonWidth;
      },

      setWidth(width: IconButtonWidth | string) {
        writeClass(el, baseClass, widths, width, "default");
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
        component.icon.setIcon(icon);
        return iconButtonComponent;
      },

      getIcon() {
        return component.icon.getIcon();
      },

      setSelectedIcon(icon: string) {
        toggleState?.setSelectedIcon(icon);
        return iconButtonComponent;
      },

      getSelectedIcon() {
        return toggleState?.getSelectedIcon() || "";
      },

      isToggle() {
        return toggleState?.isToggle() || false;
      },

      select() {
        toggleState?.select();
        return iconButtonComponent;
      },

      deselect() {
        toggleState?.deselect();
        return iconButtonComponent;
      },

      toggleSelected() {
        toggleState?.toggle();
        return iconButtonComponent;
      },

      isSelected() {
        return toggleState?.isSelected() || false;
      },

      setAriaLabel(label: string) {
        el.setAttribute("aria-label", label);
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
        if (component.addClass) component.addClass(...classes);
        else classes.forEach((cls) => el.classList.add(cls));
        return iconButtonComponent;
      },

      removeClass(...classes: string[]) {
        if (component.removeClass) component.removeClass(...classes);
        else classes.forEach((cls) => el.classList.remove(cls));
        return iconButtonComponent;
      },
    };

    return iconButtonComponent;
  };
