// src/components/segmented-button/element.ts
/**
 * `<m-segmented-button>` with `<m-segment>` children.
 *
 * Segmented buttons are no longer recommended in M3 Expressive: the connected
 * button group (`<m-button-group kind="connected">`) replaces them. The
 * element is kept for apps that still follow the earlier guidance.
 *
 * Each `<m-segment>` declares one segment (`value`, `icon`, `checkmark-icon`,
 * `disabled`, `selected`, and its text as the label). The element reads them
 * into the factory's config; the children stay where the framework put them.
 *
 * `mode="single"` (the default) keeps exactly one segment selected;
 * `mode="multi"` toggles each. `value` on the host is the default selection
 * (comma-separated in a multi element), which moves the live one until the
 * user or script changes it; without it, the segments' `selected` is the
 * default. The `value` property is the live selection: a string or null in a
 * single element, an array in a multi one. A press that changes the
 * selection dispatches `change`.
 *
 * Add `selection-semantics` to opt in to an ARIA radiogroup in single mode
 * or a group of checkboxes in multi mode.
 *
 * Parts: `segmented-button`, `button`, `segment`, `text`, `icon`, `ripple`.
 *
 * @deprecated Use the connected button group (createButtonGroup with
 * kind: "connected" / `<m-button-group kind="connected">`) instead; segmented
 * buttons are no longer recommended in M3 Expressive.
 *
 * An opt-in entry, outside `material/elements` and its registry: import it
 * from `material/components/segmented-button/element` with the element CSS
 * `material/elements/css/segmented-button` and the shadow base
 * `material/elements/css/ripple`, which every element's shadow root adopts.
 *
 * @module components/segmented-button/element
 */

import { activeElementOf } from "../../core/dom/focus";
import createSegmentedButton, { applySelectionSemantics } from "./segmented-button";
import type {
  Density, SegmentConfig, SegmentedButtonComponent, SegmentedButtonConfig, SegmentedButtonEvent,
} from "./types";
import {
  createDeclarationClass, defineElement, DEFAULT_PREFIX, type Config, type DefineOptions, type ElementAttributes,
  type ElementHost, type ElementInstance, type ElementSpec,
} from "../../elements/define";

/**
 * The live selection: one value or none in a single element, several in a multi one.
 *
 * @deprecated Use ButtonGroupValue with the connected button group
 * (`<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export type SegmentedButtonValue = string | string[] | null;

type Item = SegmentConfig & { value: string; selected: boolean; disabled: boolean };
type Listener = (event: SegmentedButtonEvent) => void;

const isMulti = (host: HTMLElement): boolean => host.getAttribute("mode") === "multi";

/** Values from a property or the `value` attribute; a multi element's attribute is comma-separated. */
const parse = (value: unknown, multi: boolean): string[] => {
  if (value === null || value === undefined || value === "") return [];
  const all = Array.isArray(value)
    ? value.map(String)
    : multi
      ? String(value).split(",").map((part) => part.trim()).filter(Boolean)
      : [String(value)];
  return multi ? all : all.slice(0, 1);
};

/** `m-segmented-button` reads `m-segment`; another prefix, its own. */
const segmentTag = (host: HTMLElement): string => host.localName.replace(/segmented-button$/, "segment");

const declaredSegments = (host: HTMLElement): Item[] => {
  const tag = segmentTag(host);
  const items: Item[] = [];
  for (const child of Array.from(host.children)) {
    if (child.localName !== tag) continue;
    const text = child.getAttribute("label") ?? (child.textContent ?? "").trim();
    const icon = child.getAttribute("icon") ?? undefined;
    const ariaLabel = child.getAttribute("aria-label")?.trim() || undefined;
    items.push({
      // An icon-only segment is named by its aria-label, falling back to its value: keep one.
      value: child.getAttribute("value") ?? (text || String(items.length)),
      ...(text ? { text } : {}),
      ...(icon === undefined ? {} : { icon }),
      ...(ariaLabel ? { ariaLabel } : {}),
      ...(child.hasAttribute("checkmark-icon") ? { checkmarkIcon: child.getAttribute("checkmark-icon") ?? undefined } : {}),
      disabled: child.hasAttribute("disabled"),
      selected: child.hasAttribute("selected"),
    });
  }
  return items;
};

/** The segments last applied to each element, which the next update compares against. */
const applied = new WeakMap<HTMLElement, Item[]>();

const readSegments = (host: HTMLElement): Config => {
  const items = declaredSegments(host);
  const multi = isMulti(host);
  // The host's `value` is the default selection; without it, the segments' `selected`.
  const chosen = host.hasAttribute("value")
    ? parse(host.getAttribute("value"), multi)
    : parse(items.filter((item) => item.selected).map((item) => item.value), multi);
  applied.set(host, items);
  return { segments: items.map((item) => ({ ...item, selected: chosen.includes(item.value) })) } satisfies SegmentedButtonConfig;
};

/** The factory writes its mode on its root. */
const multiple = (c: SegmentedButtonComponent): boolean => c.element.getAttribute("data-mode") === "multi";

const model = (c: SegmentedButtonComponent): SegmentedButtonValue => {
  const value = c.getValue();
  return multiple(c) ? value : (value[0] ?? null);
};

/** Selects exactly the given values: selecting first, so a single element is never left empty on the way. */
const select = (c: SegmentedButtonComponent, value: unknown): void => {
  const wanted = parse(value, multiple(c));
  for (const next of wanted) c.select(next);
  for (const current of c.getValue()) if (!wanted.includes(current)) c.deselect(current);
};

/**
 * The factory's `enable()` re-enables the segments that were not disabled at
 * creation, not the ones disabled now: every segment's state is applied from
 * the declared items instead.
 */
const applyDisabled = (host: HTMLElement, c: SegmentedButtonComponent, items: Item[]): void => {
  const all = host.hasAttribute("disabled");
  if (all) c.disable();
  else c.enable();
  for (const item of items) {
    if (all || item.disabled) c.disableSegment(item.value);
    else c.enableSegment(item.value);
  }
};

const applyAriaLabels = (c: SegmentedButtonComponent, items: Item[]): void => {
  for (const [index, item] of items.entries()) {
    const button = c.segments[index]?.element;
    if (!button) continue;
    const label = item.ariaLabel ?? (item.icon && !item.text ? item.value : undefined);
    if (label) button.setAttribute("aria-label", label);
    else button.removeAttribute("aria-label");
  }
};

/**
 * Applies a change of the segments' `value`, `text` (when text presence is
 * unchanged), `disabled` or `aria-label` in place, so focus stays on the
 * segment button with no DOM rebuild. Structural changes (icon, checkmarkIcon,
 * adding/removing text, segment count, or clean default `selected`) return
 * false and rebuild, preserving the focused position.
 */
const updateSegments = (host: ElementHost<SegmentedButtonComponent>, component: SegmentedButtonComponent): boolean => {
  const items = declaredSegments(host);
  const previous = applied.get(host) ?? [];
  if (items.length !== previous.length || items.length !== component.segments.length) return false;
  for (const [index, item] of items.entries()) {
    const before = previous[index];
    if (Boolean(item.text) !== Boolean(before.text) || item.icon !== before.icon) return false;
    if (item.checkmarkIcon !== before.checkmarkIcon) return false;
    if (item.selected !== before.selected && !host.hasAttribute("value")) return false;
  }
  const focused = host.shadowRoot?.activeElement;
  const focusedIndex = component.segments.findIndex(({ element }) => element === focused);
  applied.set(host, items);
  for (const [index, item] of items.entries()) {
    const segment = component.segments[index];
    if (!segment) continue;
    const button = segment.element as HTMLButtonElement;
    if (button.value !== item.value) button.value = item.value;
    if (item.text) {
      const label = segment.element.querySelector<HTMLElement>("[class$='-segmented-button__text']");
      if (label && label.textContent !== item.text) label.textContent = item.text;
    }
  }
  applyDisabled(host, component, items);
  applyAriaLabels(component, items);
  if (focusedIndex >= 0 && component.segments[focusedIndex]?.isDisabled()) {
    const next = component.segments.find((segment, at) => at > focusedIndex && !segment.isDisabled())
      ?? component.segments.slice(0, focusedIndex).reverse().find((segment) => !segment.isDisabled());
    next?.element.focus({ preventScroll: true });
  }
  return true;
};

/** Preserve the focused position when a declaration change needs a rebuild. */
const observeSegments = (host: ElementHost<SegmentedButtonComponent>, component: SegmentedButtonComponent): boolean => {
  if (updateSegments(host, component)) return true;

  const focused = host.shadowRoot?.activeElement;
  const index = component.segments.findIndex(({ element }) => element === focused);
  if (index >= 0) {
    const document = host.ownerDocument;
    // A false return rebuilds synchronously. Restore after it, provided
    // focus did not move to a control elsewhere during teardown.
    queueMicrotask(() => {
      if (host.ownerDocument !== document || host.shadowRoot?.activeElement ||
          (document.activeElement !== document.body && activeElementOf(host) !== host)) return;
      const replacement = host.component;
      if (!replacement || replacement === component) return;
      const next = replacement.segments.find((segment, at) => at >= index && !segment.isDisabled())
        ?? replacement.segments.slice(0, index).reverse().find(segment => !segment.isDisabled());
      next?.element.focus({ preventScroll: true });
    });
  }
  return false;
};

/** The factory names an unnamed element "Segmented button". */
const DEFAULT_LABEL = "Segmented button";

const segmentedButtonSpec = {
  name: "segmented-button",
  create: (config) => {
    const { ariaLabel, ...rest } = config as SegmentedButtonConfig & { ariaLabel?: string };
    const component = createSegmentedButton(rest);
    if (ariaLabel) component.element.setAttribute("aria-label", ariaLabel);
    // The factory's `change` reports an array whatever the mode; the element's
    // reports the `value` property's shape, so its listeners learn the mode.
    const multi = multiple(component);
    const wrapped = new Map<Listener, Listener>();
    const element: SegmentedButtonComponent = {
      ...component,
      on(event, handler) {
        const listener: Listener = (payload) => handler({ ...payload, multi } as SegmentedButtonEvent);
        wrapped.set(handler, listener);
        component.on(event, listener);
        return element;
      },
      off(event, handler) {
        component.off(event, wrapped.get(handler) ?? handler);
        wrapped.delete(handler);
        return element;
      },
    };
    return element;
  },
  styles: ["segmented-button"],
  hostStyles: ":host{display:inline-flex;vertical-align:middle}",
  attributes: {
    mode: { type: "string", config: "mode" },
    "selection-semantics": {
      type: "boolean",
      config: "selectionSemantics",
      update: (c, enabled) => applySelectionSemantics(c, enabled === true),
    },
    density: { type: "string", config: "density", update: (c, v) => void c.setDensity(String(v ?? "default") as Density) },
    disabled: {
      type: "boolean",
      config: "disabled",
      update: (c, _v, host) => applyDisabled(host, c, applied.get(host) ?? []),
    },
    "aria-label": {
      type: "string",
      config: "ariaLabel",
      update: (c, v) => c.element.setAttribute("aria-label", v === null ? DEFAULT_LABEL : String(v)),
    },
    value: { type: "string", update: (c, v) => select(c, v) },
  },
  properties: {
    value: { get: (c): SegmentedButtonValue => model(c), set: (c, v) => select(c, v) },
  },
  model: "value" as const,
  events: {
    change: {
      detail: (payload) => {
        const event = payload as SegmentedButtonEvent & { multi?: boolean };
        return { value: event.multi ? event.value : (event.value[0] ?? null) };
      },
    },
  },
  config: readSegments,
  observeChildren: observeSegments,
} satisfies ElementSpec<SegmentedButtonComponent>;

/**
 * The `<m-segmented-button>` element.
 *
 * @deprecated Use the connected button group (buttonGroupElement,
 * `<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export const segmentedButtonElement = defineElement<SegmentedButtonComponent>(segmentedButtonSpec);

/**
 * @deprecated Use ButtonGroupSpec with the connected button group
 * (`<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export type SegmentedButtonSpec = typeof segmentedButtonSpec;

/**
 * `<m-segmented-button>` as a ref or a query returns it.
 *
 * @deprecated Use ButtonGroupElement with the connected button group
 * (`<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export type SegmentedButtonElement = ElementInstance<SegmentedButtonSpec, SegmentedButtonComponent>;

/**
 * `<m-segment>` declares one segment and renders nothing. Its text content is
 * the label unless `label` is set.
 *
 * @deprecated Use `<m-button-group-item>` in a connected button group
 * (`<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export const segmentDeclaration = {
  name: "segment",
  attributes: {
    value: { type: "string" },
    label: { type: "string" },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
    icon: { type: "string" },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. Replaces the checkmark of a selected segment. */
    "checkmark-icon": { type: "string" },
    disabled: { type: "boolean" },
    selected: { type: "boolean" },
  },
} as const;

/**
 * @deprecated Use ButtonGroupItemAttributes with the connected button group
 * (`<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export type SegmentAttributes = ElementAttributes<typeof segmentDeclaration>;

/**
 * Registers `<m-segmented-button>` and `<m-segment>` (or with another prefix).
 *
 * @deprecated Use defineButtonGroup and the connected button group
 * (`<m-button-group kind="connected">`) instead; segmented buttons are no
 * longer recommended in M3 Expressive.
 */
export const defineSegmentedButton = (options?: DefineOptions): string => {
  const segment = `${options?.prefix ?? DEFAULT_PREFIX}-${segmentDeclaration.name}`;
  // Defined first, so segments already in the page are upgraded before the
  // element reads them.
  if (!customElements.get(segment)) customElements.define(segment, createDeclarationClass(segmentDeclaration.attributes));
  return segmentedButtonElement.define(options);
};

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-segmented-button": SegmentedButtonElement;
    "m-segment": HTMLElement & SegmentAttributes;
  }
}
