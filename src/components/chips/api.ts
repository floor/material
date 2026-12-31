// src/components/chips/api.ts
import type { EventCallback } from "../../core/state/emitter";
import { ChipsComponent, ChipComponent, ChipConfig } from "./types";

/**
 * API options interface - structured by feature area
 */
/**
 * What withAPI needs handed to it. Exported because getApiConfig in config.ts
 * builds exactly this, so one description serves both.
 */
export interface ApiOptions {
  config: {
    multiSelect: boolean;
  };
  chips: {
    /**
     * Null when the controller is not there to make one. withAPI discards the
     * value and hands back the chips container, so nothing downstream reads
     * it -- but the declaration said ChipComponent, which getApiConfig's own
     * fallback could not satisfy.
     */
    addChip: (chipConfig: ChipConfig) => ChipComponent | null;
    removeChip: (chipOrIndex: ChipComponent | number) => void;
    getChips: () => ChipComponent[];
    getSelectedChips: () => ChipComponent[];
    getSelectedValues: () => (string | null)[];
    selectByValue: (values: string | string[], triggerEvent?: boolean) => void;
    clearSelection: () => void;
    scrollToChip: (chipOrIndex: ChipComponent | number) => void;
  };
  layout: {
    setScrollable: (isScrollable: boolean) => void;
    isScrollable: () => boolean;
    setVertical: (isVertical: boolean) => void;
    isVertical: () => boolean;
  };
  label: {
    setText: (text: string) => void;
    getText: () => string;
    setPosition: (position: "start" | "end") => void;
    getPosition: () => string;
  };
  keyboard: {
    enableKeyboardNavigation: () => void;
    disableKeyboardNavigation: () => void;
  };
  events: {
    on: (event: string, handler: EventCallback) => void;
    off: (event: string, handler: EventCallback) => void;
  };
  lifecycle: {
    destroy: () => void;
  };
}

const call = (bag: object | undefined, key: string, args: readonly unknown[] = []): unknown => {
  const fn = bag && (bag as Record<string, unknown>)[key];
  if (typeof fn !== "function") return;
  return (fn as (...inner: unknown[]) => unknown).apply(bag, args as unknown[]);
};

/**
 * Enhances a chips component with a streamlined API
 * @param {ApiOptions} options - API configuration options
 * @returns {Function} Higher-order function that adds API methods to component
 * @internal This is an internal utility for the Chips component
 */
export const withAPI =
  (options: ApiOptions) =>
  (component: { element: HTMLElement }): ChipsComponent => {
    return {
      ...component,

      // Element access
      element: component.element,

      // Chip management
      addChip(chipConfig) {
        call(options.chips, "addChip", [chipConfig]);
        return this;
      },

      removeChip(chipOrIndex) {
        call(options.chips, "removeChip", [chipOrIndex]);
        return this;
      },

      getChips() {
        return (call(options.chips, "getChips") as ChipComponent[] | undefined) ?? [];
      },

      getSelectedChips() {
        return (call(options.chips, "getSelectedChips") as ChipComponent[] | undefined) ?? [];
      },

      getSelectedValues() {
        return (call(options.chips, "getSelectedValues") as (string | null)[] | undefined) ?? [];
      },

      /**
       * Gets the current value (selected values) - form field compatibility
       * @returns Single string value for single-select, array for multi-select
       */
      getValue(): string | string[] | null {
        if (
          options.chips &&
          typeof options.chips.getSelectedValues === "function"
        ) {
          // A chip may carry no value, so getSelectedValues can contain
          // nulls. This method is documented for form-field compatibility and
          // declared `string | string[] | null`, so a valueless chip
          // contributes nothing rather than a null nobody could submit.
          const values = options.chips
            .getSelectedValues()
            .filter((value): value is string => value !== null);
          // For single-select mode, return first value as string (or null if none)
          if (!options.config?.multiSelect) {
            return values.length > 0 ? values[0] : null;
          }
          // For multi-select mode, return array
          return values;
        }
        return options.config?.multiSelect ? [] : null;
      },

      /**
       * Sets the value (selects chips by value) - form field compatibility
       * @param values - Value or array of values to select
       * @returns The chips instance for chaining
       */
      setValue(values: string | string[] | null | undefined) {
        if (
          options.chips &&
          typeof options.chips.selectByValue === "function"
        ) {
          // Clear current selection first
          if (options.chips.clearSelection) {
            options.chips.clearSelection();
          }

          // Normalize values to array and filter out empty/null values
          let valueArray: string[] = [];
          if (values) {
            if (Array.isArray(values)) {
              valueArray = values.filter((v) => v != null && v !== "");
            } else if (typeof values === "string" && values !== "") {
              valueArray = [values];
            }
          }

          // Select chips if we have values
          if (valueArray.length > 0) {
            options.chips.selectByValue(valueArray, false); // Don't trigger event on setValue
          }
        }
        return this;
      },

      /**
       * Selects chips by their values
       * @param values - Value or array of values to select
       * @param triggerEvent - Emits `change` when true; silent by default
       * @returns The chips instance for chaining
       */
      selectByValue(values, triggerEvent = false) {
        call(options.chips, "selectByValue", [values, triggerEvent]);
        return this;
      },

      clearSelection() {
        call(options.chips, "clearSelection");
        return this;
      },

      // Layout management
      setScrollable(isScrollable) {
        call(options.layout, "setScrollable", [isScrollable]);
        return this;
      },

      setVertical(isVertical) {
        call(options.layout, "setVertical", [isVertical]);
        return this;
      },

      // Label management
      setLabel(text) {
        call(options.label, "setText", [text]);
        return this;
      },

      getLabel() {
        return (call(options.label, "getText") as string | undefined) ?? "";
      },

      setLabelPosition(position) {
        call(options.label, "setPosition", [position]);
        return this;
      },

      getLabelPosition() {
        return (call(options.label, "getPosition") as string | undefined) ?? "start";
      },

      // Navigation
      scrollToChip(chipOrIndex) {
        call(options.chips, "scrollToChip", [chipOrIndex]);
        return this;
      },

      enableKeyboardNavigation() {
        call(options.keyboard, "enableKeyboardNavigation");
        return this;
      },

      // The controller's keyboard switch, typed: the spread above
      // carried it untyped
      keyboard: {
        enable: () => options.keyboard?.enableKeyboardNavigation?.(),
        disable: () => options.keyboard?.disableKeyboardNavigation?.(),
      },

      // Event management
      on(event, handler) {
        call(options.events, "on", [event, handler]);
        return this;
      },

      off(event, handler) {
        call(options.events, "off", [event, handler]);
        return this;
      },

      // Lifecycle management
      destroy() {
        call(options.lifecycle, "destroy");
      },
    };
  };
