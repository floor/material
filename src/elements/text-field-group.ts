// src/elements/text-field-group.ts
/**
 * `<m-text-field-group>`: connected group of `<m-text-field>` elements.
 *
 * Outer corners stay 16dp (`large`), inner connected corners tighten to 4dp
 * (`extra-small`) with a 2dp gap, and a field showing an error disconnects so
 * the corners on both sides of the break return to 16dp until the error clears.
 *
 * Parts: `text-field-group`.
 *
 * @module elements
 */

import { createTextFieldGroup } from "../components/text-field/group";
import type {
  TextFieldGroupComponent,
  TextFieldGroupConfig,
  TextFieldGroupOrientation,
} from "../components/text-field/types";
import { PREFIX } from "../core/config";
import {
  defineElement,
  type DefineOptions,
  type ElementInstance,
  type ElementSpec,
} from "./define";

const CORNERS = ["ss", "se", "es", "ee"] as const;
type Corner = (typeof CORNERS)[number];

const INNER_CORNER = `var(--${PREFIX}-sys-shape-corner-extra-small, 4px)`;
const ERROR_CLASS = `${PREFIX}-text-field--error`;
const FIELD_CLASS = `${PREFIX}-text-field`;
const GROUP_CLASS = `${PREFIX}-text-field-group`;

const cornerProp = (corner: Corner): string => `--${PREFIX}-text-field-corner-${corner}`;

const isFieldError = (el: HTMLElement): boolean => {
  if (el.hasAttribute("error") || el.classList.contains(ERROR_CLASS)) return true;
  const inner = el.shadowRoot?.querySelector(`.${FIELD_CLASS}`);
  return inner ? inner.classList.contains(ERROR_CLASS) : false;
};

const clearCorners = (el: HTMLElement): void => {
  for (const corner of CORNERS) {
    const prop = cornerProp(corner);
    if (el.style.getPropertyValue(prop)) el.style.removeProperty(prop);
  }
};

const setCorner = (el: HTMLElement, corner: Corner, active: boolean): void => {
  const prop = cornerProp(corner);
  const current = el.style.getPropertyValue(prop).trim();
  if (active) {
    if (current !== INNER_CORNER) el.style.setProperty(prop, INNER_CORNER);
  } else if (current) {
    el.style.removeProperty(prop);
  }
};

const syncCorners = (
  children: readonly HTMLElement[],
  orientation: TextFieldGroupOrientation,
): void => {
  const errors = children.map(isFieldError);
  for (let i = 0; i < children.length; i++) {
    const el = children[i]!;
    if (errors[i]) {
      clearCorners(el);
      continue;
    }
    const prevClean = i > 0 && !errors[i - 1];
    const nextClean = i < children.length - 1 && !errors[i + 1];
    if (orientation === "vertical") {
      setCorner(el, "ss", prevClean);
      setCorner(el, "se", prevClean);
      setCorner(el, "es", nextClean);
      setCorner(el, "ee", nextClean);
    } else {
      setCorner(el, "ss", prevClean);
      setCorner(el, "es", prevClean);
      setCorner(el, "se", nextClean);
      setCorner(el, "ee", nextClean);
    }
  }
};

const syncHandlers = new WeakMap<HTMLElement, () => void>();

const textFieldGroupSpec = {
  name: "text-field-group",
  create: (config) => createTextFieldGroup(config as TextFieldGroupConfig),
  styles: ["text-field"],
  hostStyles: ":host{display:block}",
  attributes: {
    orientation: {
      type: "string",
      config: "orientation",
      update: (c, v, host) => {
        const next: TextFieldGroupOrientation = v === "vertical" ? "vertical" : "horizontal";
        c.element.classList.toggle(`${GROUP_CLASS}--vertical`, next === "vertical");
        c.element.classList.toggle(`${GROUP_CLASS}--horizontal`, next === "horizontal");
        syncHandlers.get(host)?.();
      },
    },
    "aria-label": {
      type: "string",
      config: "ariaLabel",
      update: (c, v) => {
        if (v) c.element.setAttribute("aria-label", String(v));
        else c.element.removeAttribute("aria-label");
      },
    },
    "aria-labelledby": {
      type: "string",
      config: "ariaLabelledBy",
      update: (c, v) => {
        if (v) c.element.setAttribute("aria-labelledby", String(v));
        else c.element.removeAttribute("aria-labelledby");
      },
    },
  },
  setup: (host, c) => {
    const slot = document.createElement("slot");
    c.element.appendChild(slot);

    let disposed = false;
    let tracked: HTMLElement[] = [];
    const observers: MutationObserver[] = [];
    const observedShadows = new Set<Element>();

    const currentOrientation = (): TextFieldGroupOrientation =>
      host.getAttribute("orientation") === "vertical" ? "vertical" : "horizontal";

    const sync = (): void => {
      if (disposed) return;
      syncCorners(tracked, currentOrientation());
    };

    const observeInner = (child: HTMLElement): void => {
      if (disposed || typeof MutationObserver !== "function") return;
      const inner = child.shadowRoot?.querySelector(`.${FIELD_CLASS}`);
      if (!inner || observedShadows.has(inner)) return;
      observedShadows.add(inner);
      const innerObserver = new MutationObserver(sync);
      innerObserver.observe(inner, { attributes: true, attributeFilter: ["class"] });
      observers.push(innerObserver);
    };

    const rebind = (): void => {
      for (const observer of observers) observer.disconnect();
      observers.length = 0;
      observedShadows.clear();

      const assigned = typeof slot.assignedElements === "function"
        ? slot.assignedElements({ flatten: true })
        : Array.from(host.children);
      const next = assigned.filter((el): el is HTMLElement => el instanceof HTMLElement);

      for (const prev of tracked) {
        if (!next.includes(prev)) clearCorners(prev);
      }
      tracked = next;

      if (typeof MutationObserver === "function") {
        for (const child of tracked) {
          const attrObserver = new MutationObserver(sync);
          attrObserver.observe(child, { attributes: true, attributeFilter: ["error", "class"] });
          observers.push(attrObserver);

          if (child.shadowRoot) {
            observeInner(child);
          } else if (child.localName.includes("-") && typeof customElements !== "undefined" && typeof customElements.whenDefined === "function") {
            void customElements.whenDefined(child.localName).then(() => {
              if (!disposed && tracked.includes(child)) {
                observeInner(child);
                sync();
              }
            });
          }
        }
      }
      sync();
    };

    syncHandlers.set(host, sync);
    slot.addEventListener("slotchange", rebind);
    rebind();

    return () => {
      disposed = true;
      syncHandlers.delete(host);
      slot.removeEventListener("slotchange", rebind);
      for (const observer of observers) observer.disconnect();
      observers.length = 0;
      for (const child of tracked) clearCorners(child);
      tracked = [];
    };
  },
} satisfies ElementSpec<TextFieldGroupComponent>;

export const textFieldGroupElement = defineElement<TextFieldGroupComponent>(textFieldGroupSpec);
export type TextFieldGroupSpec = typeof textFieldGroupSpec;
/** `<m-text-field-group>` as a ref or a query returns it. */
export type TextFieldGroupElement = ElementInstance<TextFieldGroupSpec, TextFieldGroupComponent>;

/** Registers `<m-text-field-group>` (or `<prefix-text-field-group>`). */
export const defineTextFieldGroup = (options?: DefineOptions): string => textFieldGroupElement.define(options);

declare global {
  interface HTMLElementTagNameMap {
    "m-text-field-group": TextFieldGroupElement;
  }
}
