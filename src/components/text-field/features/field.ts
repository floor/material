// src/components/text-field/features/field.ts

import type { ElementComponent } from "../../../core/compose/component";
import { setHTML } from "../../../core/dom/html";

/**
 * The text field's anatomy, as M3 draws it: the root holds the
 * field — the 56dp container with its label, input, outline, icons and
 * affixes — and, under it, the supporting text row with the helper at the
 * start and the character counter at the end. The row is in the flow, so a
 * helper wraps and pushes what follows instead of overlapping it; everything
 * drawn on the container is placed against the field, so the row never moves
 * it.
 */
export interface FieldComponent {
  /** The container: label, input, outline, icons and affixes */
  field: HTMLElement;
}

export interface FieldConfig {
  prefix?: string;
  componentName?: string;
}

/** Creates the field, the container every feature after it draws into */
export const withField =
  // `& object` lets a component config that shares no key with FieldConfig through.
  <T extends FieldConfig & object>(config: T) =>
  <C extends ElementComponent>(component: C): C & FieldComponent => {
    const field = document.createElement("div");
    field.className = `${config.prefix || "mtrl"}-${config.componentName || "text-field"}__field`;
    component.element.appendChild(field);
    return { ...component, field };
  };

/** Where a feature draws on the container: the field, or the root of a component without one */
export const fieldOf = (component: { element: HTMLElement; field?: HTMLElement }): HTMLElement =>
  component.field ?? component.element;

/**
 * The supporting text row under the field, created on first use. It holds the
 * helper (first) and the counter (last); `release` removes it once both are gone.
 */
export const supportingRow = (root: HTMLElement, prefix: string, name: string) => {
  const className = `${prefix}-${name}__supporting`;
  const find = (): HTMLElement | null => root.querySelector<HTMLElement>(`:scope > .${className}`);
  return {
    ensure(): HTMLElement {
      const existing = find();
      if (existing) return existing;
      const row = document.createElement("div");
      row.className = className;
      root.appendChild(row);
      return row;
    },
    release(): void {
      const row = find();
      if (row && !row.children.length) row.remove();
    },
  };
};

/** Adds one id to an ARIA id list, keeping the ids already there */
export const addIdRef = (element: Element, attribute: string, id: string): void => {
  const ids = (element.getAttribute(attribute) || "").split(/\s+/).filter(Boolean);
  if (!ids.includes(id)) element.setAttribute(attribute, [...ids, id].join(" "));
};

/** Removes one id from an ARIA id list, and the attribute once it is empty */
export const removeIdRef = (element: Element, attribute: string, id: string): void => {
  const ids = (element.getAttribute(attribute) || "").split(/\s+/).filter((ref) => ref && ref !== id);
  if (ids.length) element.setAttribute(attribute, ids.join(" "));
  else element.removeAttribute(attribute);
};

interface SlotHost {
  element: HTMLElement;
  field?: HTMLElement;
  input?: { classList: { add: (...tokens: string[]) => void; remove: (...tokens: string[]) => void } };
  lifecycle?: { destroy: () => void };
}

interface SlotOptions {
  part: string;
  modifier: string;
  inputModifier?: string;
  hidden?: boolean;
  html?: boolean;
}

interface TextSlot {
  component: SlotHost;
  prefix: string;
  name: string;
  options: SlotOptions;
  element: HTMLElement | null;
}

const destroyTextSlot = (slot: TextSlot, destroy: () => void): void => {
  slot.element?.remove();
  slot.element = null;
  destroy.call(slot.component.lifecycle);
};

const ensureTextSlot = (slot: TextSlot): HTMLElement => {
  if (slot.element?.parentNode) return slot.element;
  const { component, prefix, name, options } = slot;
  const element = document.createElement("span");
  element.className = `${prefix}-${name}__${options.part}`;
  if (options.hidden) element.setAttribute("aria-hidden", "true");
  fieldOf(component).appendChild(element);
  component.element.classList.add(`${prefix}-${name}--with-${options.modifier}`);
  if (options.inputModifier) component.input?.classList.add(`${prefix}-${name}__input--with-${options.inputModifier}`);
  slot.element = element;
  return element;
};

export const setTextSlot = (slot: TextSlot, value: string): HTMLElement => {
  const element = ensureTextSlot(slot);
  if (slot.options.html) setHTML(element, value);
  else element.textContent = value;
  return element;
};

export const removeTextSlot = (slot: TextSlot): boolean => {
  if (!slot.element) return false;
  const { component, prefix, name, options } = slot;
  slot.element.remove();
  slot.element = null;
  component.element.classList.remove(`${prefix}-${name}--with-${options.modifier}`);
  if (options.inputModifier) component.input?.classList.remove(`${prefix}-${name}__input--with-${options.inputModifier}`);
  return true;
};

/**
 * A span slot created on first use (prefix, suffix, leading icon).
 * One copy: the three features differ by class, hidden, and how the value is written.
 */
export const installTextSlot = (
  component: SlotHost,
  names: FieldConfig,
  initial: string | undefined,
  options: SlotOptions,
): TextSlot => {
  const slot: TextSlot = {
    component,
    prefix: names.prefix || "mtrl",
    name: names.componentName || "text-field",
    options,
    element: null,
  };
  if (initial) setTextSlot(slot, initial);
  const lifecycle = component.lifecycle;
  if (lifecycle?.destroy) {
    // Keep teardown in reverse feature order, including around the trailing icon.
    lifecycle.destroy = destroyTextSlot.bind(undefined, slot, lifecycle.destroy);
  }
  return slot;
};
