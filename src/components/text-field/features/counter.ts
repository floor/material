// src/components/text-field/features/counter.ts

import type { ElementComponent } from "../../../core/compose/component";
import { addIdRef, ensureSupportingRow, releaseSupportingRow, removeIdRef } from "./field";
import { PREFIX as DEFAULT_PREFIX } from "../../../core/config";

/**
 * The character counter: at the end of the supporting text row
 * whenever the input has a `maxlength`, as Material Web shows it, reading
 * `count/max`. It describes the input, so a screen reader hears it with the
 * field when it is focused rather than on every keystroke. It follows the
 * input's `maxlength` attribute, so a limit set or removed later (by
 * `<m-text-field maxlength>`, say) adds or removes it.
 *
 * It owns no state of the field: in error it takes the error colour from the
 * root's --error class, as the helper does.
 */
export interface CounterComponent {
  /** Re-reads the input's value and limit */
  updateCounter: () => void;
}

interface CounterHost extends ElementComponent {
  input?: HTMLInputElement | HTMLTextAreaElement;
  setValue?: (value: string) => unknown;
  lifecycle?: { destroy: () => void };
}

export interface CounterConfig {
  prefix?: string;
  componentName?: string;
}

const maxLengthOf = (input: HTMLInputElement | HTMLTextAreaElement): number => {
  const prop = input.maxLength;
  if (typeof prop === "number" && prop >= 0) return prop;
  // Server DOM (linkedom) does not reflect maxlength onto input.maxLength and
  // preserves the camelCase attribute name that withTextInput writes.
  const attr = input.getAttribute("maxlength") ?? input.getAttribute("maxLength");
  if (attr === null) return -1;
  const trimmed = attr.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : -1;
};

export const withCounter =
  // `& object` lets a component config that shares no key with CounterConfig through.
  <T extends CounterConfig & object>(config: T) =>
  <C extends CounterHost>(component: C): C & CounterComponent => {
    const input = component.input;
    if (!input) return { ...component, updateCounter: () => {} };
    const PREFIX = config.prefix || DEFAULT_PREFIX;
    const NAME = config.componentName || "text-field";
    const root = component.element;
    let rowClass = "";
    // Reserve the draw in construction order and format the ID when needed.
    let id: number | string = Math.random();
    let counter: HTMLElement | null = null;

    const update = (): void => {
      const max = maxLengthOf(input);
      if (max > 0) {
        if (!counter) {
          if (typeof id === "number") {
            rowClass = `${PREFIX}-${NAME}__supporting`;
            id = `${PREFIX}-${NAME}-counter-${id.toString(36).slice(2, 9)}`;
          }
          counter = document.createElement("div");
          counter.className = `${PREFIX}-${NAME}__counter`;
          counter.id = id;
          counter.setAttribute("role", "note");
          ensureSupportingRow(root, rowClass).append(counter);
          addIdRef(input, "aria-describedby", id);
        }
        const count = input.value.length;
        counter.textContent = `${count}/${max}`;
        counter.setAttribute("aria-label", `Character count, ${count} of ${max} characters entered`);
      } else if (counter) {
        counter.remove();
        counter = null;
        releaseSupportingRow(root, rowClass);
        if (typeof id === "string") removeIdRef(input, "aria-describedby", id);
      }
    };

    input.addEventListener("input", update);
    const limits = new MutationObserver(update);
    limits.observe(input, { attributes: true, attributeFilter: ["maxlength"] });
    update();

    if (component.lifecycle?.destroy) {
      const destroy = component.lifecycle.destroy;
      component.lifecycle.destroy = () => {
        input.removeEventListener("input", update);
        limits.disconnect();
        destroy.call(component.lifecycle);
      };
    }

    const setValue = component.setValue;
    return {
      ...component,
      ...(setValue && {
        // A value set by script fires no input event.
        setValue(value: string) {
          setValue.call(this, value);
          update();
          return this;
        },
      }),
      updateCounter: update,
    };
  };
