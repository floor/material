// src/elements/tooltip.ts
/**
 * `<m-tooltip>`: a tooltip for another element, in the top layer.
 *
 * The target is the element whose id is the `for` attribute, looked up in
 * the tooltip's own root and then the document, or the element given to the
 * `target` property, which wins over `for`. The text is the `text` attribute,
 * or the element's text when there is none; the factory writes a string, so
 * the text is read rather than slotted. The tooltip shows on hover and focus
 * as the factory does, and `show()`/`hide()` drive it from script;
 * `no-show-on-hover` and `no-show-on-focus` turn either trigger off.
 *
 * The surface stays in the element's shadow root, with its styles, and opens
 * in the top layer (`layer: "top"`). An id reference cannot cross into that
 * root, so the target is described by the host: the target's
 * `aria-describedby` names the host's id (one is given when it has none), and
 * the host carries the text as its `aria-label`, which a description reads
 * whether the tooltip shows or not. The host is `aria-hidden`, so the text is
 * not read a second time as page content. A target in a
 * shadow root below the host's tree is described through
 * `ariaDescribedByElements`; one in a tree above it, which can reference
 * neither, gets the text as its `aria-description`.
 *
 * The `caret` attribute enables the optional arrow.
 * Parts: `tooltip`, `arrow` (with `caret`).
 *
 * @module elements
 */

import createTooltip, { TOOLTIP_DEFAULTS } from "../components/tooltip";
import type { TooltipAction, TooltipComponent, TooltipConfig, TooltipPosition } from "../components/tooltip/types";
import { defineElement, offWhenPresent, type DefineOptions, type ElementInstance, type ElementSpec } from "./define";
import { shadowHost } from "../core/dom/shadow-host";
import { addIdRef, removeIdRef } from "../core/dom/attributes";

const textOf = (host: HTMLElement): string => host.getAttribute("text") ?? (host.textContent ?? "").trim();

interface Wiring {
  host: HTMLElement;
  /** Undoes the description on the current target. */
  undescribe: (() => void) | null;
}

const wirings = new WeakMap<TooltipComponent, Wiring>();
/** Targets set by the `target` property, which win over `for`. */
const explicit = new WeakMap<TooltipComponent, HTMLElement>();
/** Action lists set through the `actions` property. */
const actionsMap = new WeakMap<TooltipComponent, ReadonlyArray<TooltipAction>>();
let ids = 0;

/** Whether `tree` is the root of `node` or of one of its shadow hosts. */
const reaches = (tree: Node, node: Node): boolean => {
  let root = node.getRootNode();
  while (root !== tree) {
    const host = shadowHost(root);
    if (!host) return false;
    root = host.getRootNode();
  }
  return true;
};

/** Makes the target described by the tooltip text; returns the undo. */
const describe = (host: HTMLElement, target: HTMLElement, component: TooltipComponent): (() => void) => {
  // The factory points the target at the surface, an id it cannot reach
  // from outside the shadow root
  removeIdRef(target, "aria-describedby", component.element.id);
  // The host's name is the text, so the description reads it once: the
  // host's own text and the surface's would otherwise both count. When the
  // rich tooltip carries focusable actions inside its shadow root, keep the
  // host exposed so assistive technology can reach those actions.
  const hasActions = (actionsMap.get(component)?.length ?? 0) > 0;
  if (hasActions) host.removeAttribute("aria-hidden");
  else host.setAttribute("aria-hidden", "true");
  const description = [host.getAttribute("subhead")?.trim(), component.getText().trim()]
    .filter(Boolean)
    .join(". ");
  host.setAttribute("aria-label", description);
  const tree = host.getRootNode();
  if (target.getRootNode() === tree) {
    if (!host.id) host.id = `m-tooltip-${++ids}`;
    const id = host.id;
    addIdRef(target, "aria-describedby", id);
    return () => removeIdRef(target, "aria-describedby", id);
  }
  const reflecting = target as HTMLElement & { ariaDescribedByElements?: readonly Element[] | null };
  if (reaches(tree, target) && "ariaDescribedByElements" in reflecting) {
    const previous = reflecting.ariaDescribedByElements;
    reflecting.ariaDescribedByElements = [...(previous ?? []), host];
    return () => void (reflecting.ariaDescribedByElements = previous);
  }
  if (target.hasAttribute("aria-description")) return () => {};
  target.setAttribute("aria-description", description);
  return () => target.removeAttribute("aria-description");
};

/** The element `for` names, in the host's root, then the document. */
const forTarget = (host: HTMLElement): HTMLElement | null => {
  const id = host.getAttribute("for");
  if (!id) return null;
  const root = host.getRootNode() as Partial<Document>;
  const found = root.getElementById?.(id) ?? host.ownerDocument.getElementById(id);
  return found instanceof HTMLElement ? found : null;
};

/**
 * Points the tooltip at its target, after `for`, `target` or the text
 * changed. `force` describes the target again even when it is the same.
 */
const retarget = (component: TooltipComponent, force = false): void => {
  const wiring = wirings.get(component);
  if (!wiring) return;
  const target = explicit.get(component) ?? forTarget(wiring.host);
  if (target === component.target && wiring.undescribe && !force) return;
  wiring.undescribe?.();
  wiring.undescribe = null;
  if (!target) return;
  if (target !== component.target) component.setTarget(target);
  wiring.undescribe = describe(wiring.host, target, component);
};

const tooltipSpec = {
  name: "tooltip",
  create: (config) => createTooltip({ ...config as TooltipConfig, layer: "top" }),
  styles: ["button", "tooltip"],
  // The host renders nothing itself: the surface is in the top layer
  hostStyles: ":host{display:contents}",
  attributes: {
    for: { type: "string", update: (c) => retarget(c) },
    text: {
      type: "string",
      config: "text",
      update: (c, _v, host) => {
        c.setText(textOf(host));
        retarget(c, true);
      },
    },
    subhead: {
      type: "string",
      config: "subhead",
      update: (c, v) => {
        c.setSubhead(typeof v === "string" ? v : undefined);
        retarget(c, true);
      },
    },
    position: {
      type: "string",
      config: "position",
      update: (c, v) => void c.setPosition((v ?? "bottom") as TooltipPosition),
    },
    variant: { type: "string", config: "variant" },
    caret: { type: "boolean-value", config: "caret", default: TOOLTIP_DEFAULTS.CARET },
    "show-delay": { type: "number", config: "showDelay" },
    "hide-delay": { type: "number", config: "hideDelay" },
    "no-show-on-hover": { type: "boolean" },
    "no-show-on-focus": { type: "boolean" },
  },
  properties: {
    target: {
      get: (c) => explicit.get(c) ?? null,
      set: (c, v) => {
        if (v instanceof HTMLElement) explicit.set(c, v);
        else explicit.delete(c);
        retarget(c);
      },
    },
    actions: {
      get: (c) => actionsMap.get(c) ?? [],
      set: (c, v) => {
        const list = Array.isArray(v) ? (v as ReadonlyArray<TooltipAction>) : [];
        actionsMap.set(c, list);
        c.setActions(list);
        retarget(c, true);
      },
    },
  },
  methods: ["show", "hide"] as const,
  config: (host) => ({
    ...(host.hasAttribute("text") ? {} : { text: textOf(host) }),
    ...offWhenPresent(host, "showOnHover", "no-show-on-hover"),
    ...offWhenPresent(host, "showOnFocus", "no-show-on-focus"),
  }),
  setup: (host, component) => {
    // Rebuilds save the spec getter's explicit target. Public reads go through
    // the host and must still report the element resolved by `for`.
    const getProperty = Reflect.get(host, "getProperty") as (name: string) => unknown;
    Object.defineProperty(host, "getProperty", {
      configurable: true,
      value: (name: string) => name === "target" ? component.target : getProperty.call(host, name),
    });
    const wiring: Wiring = { host, undescribe: null };
    wirings.set(component, wiring);
    retarget(component);
    return () => {
      Reflect.deleteProperty(host, "getProperty");
      wiring.undescribe?.();
      wirings.delete(component);
    };
  },
  observeChildren: (host, component) => {
    if (!host.hasAttribute("text")) {
      // `describe()` writes `aria-label` on the host, which wakes this
      // observer again: only new text is applied, not the observer's own write.
      const text = textOf(host);
      if (text !== component.getText()) {
        component.setText(text);
        retarget(component, true);
      }
    }
    return true;
  },
} satisfies ElementSpec<TooltipComponent>;

export const tooltipElement = defineElement<TooltipComponent>(tooltipSpec);
export type TooltipSpec = typeof tooltipSpec;
/** `<m-tooltip>` as a ref or a query returns it. */
export type TooltipElement = ElementInstance<TooltipSpec, TooltipComponent>;

/** Registers `<m-tooltip>` (or `<prefix-tooltip>`). */
export const defineTooltip = (options?: DefineOptions): string => tooltipElement.define(options);

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-tooltip": TooltipElement;
  }
}
