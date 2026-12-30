// src/components/select/api.ts
import { SelectComponent, ApiOptions, SelectOptionInput, BaseComponent } from "./types";
import { MENU } from "../menu/inner";
import type { SelectMenuDensityOwner } from "./features";

/**
 * Enhances a select component with API methods
 * @param options - API configuration options
 * @returns Higher-order function that adds API methods to component
 * @internal
 */
export const withAPI =
  (options: ApiOptions) =>
  (component: BaseComponent): SelectComponent<SelectOptionInput> => ({
    ...component,
    element: component.element,
    // withMenu warns and returns early without a text field, so a select that
    // reaches the API has it. The menu stays under its symbol, which the
    // spread above carries: it is not a member.
    textField: component.textField!,

    getValue: options.select.getValue,

    setValue(value: string | null | undefined): SelectComponent<SelectOptionInput> {
      options.select.setValue(value);
      return this;
    },

    clear(): SelectComponent<SelectOptionInput> {
      options.select.clear();
      return this;
    },

    getText: options.select.getText,

    getSelectedOption: options.select.getSelectedOption,

    getOptions: options.select.getOptions,

    setOptions(newOptions: SelectOptionInput[]): SelectComponent<SelectOptionInput> {
      options.select.setOptions(newOptions);
      return this;
    },

    open(interactionType: "mouse" | "keyboard" = "mouse"): SelectComponent<SelectOptionInput> {
      // A disabled select does not open. The click and keyboard paths already
      // checked this; open() did not, so code could open a disabled select.
      if (component.textField?.input?.disabled) return this;
      const menu = component[MENU];
      if (menu && typeof menu.open === "function") {
        menu.open(undefined, interactionType);
      } else {
        options.select.open();
      }
      return this;
    },

    close(): SelectComponent<SelectOptionInput> {
      options.select.close();
      return this;
    },

    isOpen: options.select.isOpen,

    setDensity(density: string): SelectComponent<SelectOptionInput> {
      // Delegate to the text field's setDensity method
      if (component.textField?.setDensity) {
        component.textField.setDensity(density);
      }
      // The menu follows the field's compact density, and its own step wins.
      (component as BaseComponent & SelectMenuDensityOwner).selectMenuDensity?.(density);
      return this;
    },

    getDensity(): string {
      // Delegate to the text field's getDensity method
      if (component.textField?.getDensity) {
        return component.textField.getDensity();
      }
      return "default";
    },

    on(event, handler) {
      if (options.events?.on) {
        options.events.on(event, handler);
      } else if (component.on) {
        component.on(event, handler);
      }
      return this;
    },

    off(event, handler) {
      if (options.events?.off) {
        options.events.off(event, handler);
      } else if (component.off) {
        component.off(event, handler);
      }
      return this;
    },

    enable(): SelectComponent<SelectOptionInput> {
      options.disabled.enable();
      return this;
    },

    disable(): SelectComponent<SelectOptionInput> {
      options.disabled.disable();
      return this;
    },

    isDisabled(): boolean {
      return component.textField?.input?.disabled === true;
    },

    setError(error: boolean, message?: string): SelectComponent<SelectOptionInput> {
      // Delegate to the text field's setError method
      if (component.textField?.setError) {
        component.textField.setError(error, message);
      }
      return this;
    },

    clearError(): SelectComponent<SelectOptionInput> {
      // Clear error state on text field
      if (component.textField?.setError) {
        component.textField.setError(false);
      }
      return this;
    },

    destroy() {
      options.lifecycle.destroy();
    },
  });
