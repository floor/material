// src/elements/navigation-rail.ts
/**
 * `<m-navigation-rail>` with `<m-navigation-rail-item>` children: the
 * standard (in-page) navigation rail.
 *
 * Each `<m-navigation-rail-item>` declares one destination (`value`, `icon`,
 * `selected-icon`, `badge`, `badge-label`, `href`, `disabled`, and its text as
 * the label). An item with `href` renders as a link and keeps native
 * navigation. The rail reads them into the factory's config and updates in
 * place when they change; the children stay where the framework put them.
 * `value` on the rail is the default destination, which moves the live one
 * until the user or script changes it; the `value` property is the live one.
 *
 * `expanded` reflects the rail's state, as `open` does on `<details>`: the
 * menu button sets and removes it. `expand` and `collapse` are dispatched as
 * the user or a method changes it (not when the attribute is what changed);
 * they are state, not the model, so the `value` attribute still moves a rail
 * that was only expanded. `no-ripple` drops the items' ripple (a change
 * recreates the rail). `no-toggle` drops the menu button, and an
 * element with `slot="header"` (a FAB) goes below it. `layout="modal"` is the
 * modal layout: the expanded rail is a native `<dialog>` in the element's
 * shadow root, shown with `showModal()` in the top layer, the page outside
 * inert and the scrim its `::backdrop`; collapsed, it is hidden. Escape and a
 * click on the backdrop collapse it. `collapsed-width` sets the collapsed
 * width in CSS pixels, clamped to 80–96 (default 96; 80 is the narrow
 * collapsed rail). The expanded active indicator hugs its icon and label
 * with the 16dp leading and trailing spaces; `indicator-width="full-width"`
 * spans the item instead.
 *
 * Parts: `navigation-rail`, `header`, `toggle`, `items`, `item`, `content`, `indicator`, `icon`,
 * `label`.
 *
 * @module elements
 */

import createNavigationRail from "../components/navigation-rail";
import { createBaseConfig } from "../components/navigation-rail/config";
import { isServerDocument } from "../core/dom/server-document";
import { setHTML } from "../core/dom/html";
import { openedBeforeScaffold } from "../components/scaffold/rail-start";
import { destinationKey } from "../core/navigation/destinations";
import { keeping } from "./keep";
import { trackSelection, type SelectionChanged } from "./selection";
import { PREFIX } from "../core/config";
import type {
  NavigationRailComponent, NavigationRailConfig, NavigationRailItemConfig,
} from "../components/navigation-rail/types";
import {
  createDeclarationClass, defineElement, DEFAULT_PREFIX, offWhenPresent, reflectConfiguredBoolean,
  type Config, type DefineOptions, type ElementAttributes, type ElementHost, type ElementInstance, type ElementSpec,
} from "./define";

const warnedMissingIcon = /*#__PURE__*/ new WeakMap<HTMLElement, 1 | 2>();

/**
 * The declared destinations, `active` as given; the navigation bar reads its
 * items the same way. The factory throws on an item
 * without a label or an icon and on a repeated id, which a framework can
 * render on the way to a complete item: such an item is left out until it is
 * complete. In development builds where `process.env.NODE_ENV` is defined and
 * not `"production"`, the first icon-less item schedules one animation frame
 * per host and warns once if the host is still connected and an item still has
 * no icon; `material/ssr` drops its scheduled frames when the render ends,
 * native ESM with no `process` global stays silent, and production application
 * bundles strip the branch.
 */
export const declaredItems = (host: HTMLElement, active: string | null): NavigationRailItemConfig[] => {
  const itemTag = `${host.localName}-item`;
  const items: NavigationRailItemConfig[] = [];
  const ids = new Set<string>();
  for (const child of Array.from(host.children)) {
    if (child.localName !== itemTag) continue;
    const label = child.getAttribute("label") ?? (child.textContent ?? "").trim();
    const id = child.getAttribute("value") ?? label;
    const icon = child.getAttribute("icon") ?? "";
    if (!label || !icon || !id || ids.has(id)) {
      if (/*#__PURE__*/ (() => { try { return process.env.NODE_ENV !== "production"; } catch { return false; } })() && process.env.NODE_ENV !== "production" && !icon && !warnedMissingIcon.has(host)) {
        warnedMissingIcon.set(host, 1);
        requestAnimationFrame(() => {
          if (!host.isConnected || warnedMissingIcon.get(host) === 2) {
            if (!host.isConnected) warnedMissingIcon.delete(host);
            return;
          }
          const current = Array.from(host.children).filter((node) => node.localName === itemTag);
          const index = current.findIndex((node) => !(node.getAttribute("icon") ?? ""));
          if (index < 0) {
            warnedMissingIcon.delete(host);
            return;
          }
          warnedMissingIcon.set(host, 2);
          const missing = current[index]!;
          const value = (missing.getAttribute("value") ?? "").trim();
          console.warn(`[mtrl] ${host.localName}: <${itemTag}> ${value ? `"${value}"` : `at position ${index + 1}`} has no icon attribute and was omitted.`);
        });
      }
      continue;
    }
    ids.add(id);
    const badge = child.getAttribute("badge");
    items.push({
      id,
      label,
      icon,
      iconDirectional: child.hasAttribute("icon-directional"),
      activeIcon: child.getAttribute("selected-icon") ?? undefined,
      activeIconDirectional: child.hasAttribute("selected-icon-directional"),
      href: child.getAttribute("href") ?? undefined,
      // A present, empty badge is the dot.
      badge: badge === null ? undefined : badge === "" ? true : badge,
      badgeLabel: child.getAttribute("badge-label") ?? undefined,
      disabled: child.hasAttribute("disabled"),
      active: id === active,
    });
  }
  return items;
};

/** The named slot the factory's header takes, when the rail has content for it. */
const headerSlot = (host: HTMLElement): HTMLSlotElement | undefined => {
  if (!Array.from(host.children).some((child) => child.getAttribute("slot") === "header")) return undefined;
  const slot = document.createElement("slot");
  slot.name = "header";
  return slot;
};

const readRail = (host: HTMLElement): Config =>
  ({
    items: declaredItems(host, host.getAttribute("value")),
    ...offWhenPresent(host, "showToggle", "no-toggle"),
    ...offWhenPresent(host, "ripple", "no-ripple"),
    header: headerSlot(host),
  }) satisfies NavigationRailConfig;

const withoutActive = (items: NavigationRailItemConfig[]): string =>
  JSON.stringify(items.map(({ active: _active, ...item }) => item));

/**
 * Applies the declared items in place, keeping the selection. A clean rail
 * takes its `value` attribute again, whose item may only now be complete.
 * Returns false when a header appears or goes, which the factory places only
 * at creation.
 */
const updateRail = (host: ElementHost<NavigationRailComponent>, component: NavigationRailComponent): boolean => {
  const header = component.element.querySelector('slot[name="header"]') !== null;
  if (header !== !!headerSlot(host)) return false;
  const items = declaredItems(host, host.dirty ? component.getActive() : host.getAttribute("value"));
  if (withoutActive(items) === withoutActive(component.getItems())) return true;
  // The factory renders its items again and keeps the focused one focused.
  component.setItems(items);
  return true;
};

const setAriaLabel = (component: NavigationRailComponent, value: unknown): void => {
  // The factory reads ariaLabel at creation only: write the landmark's name.
  component.element.setAttribute("aria-label", value === null || value === undefined ? "Primary navigation" : String(value));
};

const started = /*#__PURE__*/ new WeakSet<HTMLElement>();
const openSignal = (): string => `--${PREFIX}-navigation-rail-open`;

function startsOpen(host: HTMLElement): boolean {
  if (started.has(host)) return false;
  started.add(host);
  const scaffold = host.parentElement;
  const tag = host.localName.replace(/navigation-rail$/, "scaffold");
  if (host.slot !== "leading" || scaffold?.localName !== tag || scaffold.getAttribute("navigation") !== "auto" ||
      !Array.from(scaffold.children).some(child => child.getAttribute("slot") === "bottom")) return false;
  const view = host.ownerDocument.defaultView;
  return !!view?.customElements && !view.customElements.get(tag) &&
    view.getComputedStyle?.(host).getPropertyValue(openSignal()).trim() === "inline-size";
}

const navigationRailSpec = {
  name: "navigation-rail",
  slots: ["header"] as const,
  // `config` below supplies the host
  create: (config) => {
    const { layout, host, ...rest } = config as unknown as NavigationRailConfig & { host: HTMLElement };
    if (startsOpen(host) && layout !== "modal") {
      openedBeforeScaffold.set(host, host.parentElement!);
      rest.expanded = true;
      host.setAttribute("expanded", "");
    }
    const rail = createNavigationRail({ ...rest, layout: layout === "modal" ? "modal" : "standard" });
    // The frame width is unknown on the server. CSS can swap buttons but cannot
    // change the accessible name, icon or expanded state of the original.
    if (isServerDocument(host.ownerDocument) && host.slot === "leading" && layout !== "modal" && !rail.isExpanded()) {
      const toggle = rail.element.querySelector(`.${PREFIX}-navigation-rail__toggle`);
      const options = createBaseConfig(rest);
      // The closed rail is display:none. Its wide preview must be available
      // to assistive technology before the live rail takes over.
      if (options.hideWhenCollapsed) {
        // Keep the closed rail out of layout and focus even before a linked
        // stylesheet arrives. The expanded preview overrides the UA rule.
        rail.element.setAttribute("hidden", "");
        rail.element.removeAttribute("inert");
        rail.element.removeAttribute("aria-hidden");
      }
      if (toggle) {
        const preview = host.ownerDocument.createElement("button");
        preview.className = toggle.className;
        preview.type = "button";
        preview.disabled = true;
        preview.setAttribute("aria-label", options.collapseLabel!);
        preview.setAttribute("aria-expanded", "true");
        setHTML(preview, options.collapseIcon);
        toggle.after(preview);
      }
    }
    // `expanded` reflects the state the menu button changes, before the
    // element dispatches `expand` or `collapse`, so a listener reads it.
    // Setting it back to the same value is a no-op for the factory.
    const reflect = (): void => reflectConfiguredBoolean(host, "expanded", rail.isExpanded());
    rail.on("expand", reflect);
    rail.on("collapse", reflect);
    return rail;
  },
  styles: ["navigation-rail"],
  get hostStyles() { return `:host{display:block;flex-shrink:0;${openSignal()}:initial}`; },
  // A destination focused in server markup is still focused after the upgrade,
  // and the rail, which scrolls its own destinations, stays where it was.
  keep: keeping({
    focus: destinationKey((part) => `${PREFIX}-navigation-rail${part}`),
    scroll: (root: ShadowRoot): Record<string, Element | null> => ({ rail: root.querySelector(`.${PREFIX}-navigation-rail`) }),
  }),
  attributes: {
    value: { type: "string", update: (c, v) => void c.setActive(v === null ? null : String(v)) },
    expanded: { type: "boolean", config: "expanded", update: (c, v) => void (v ? c.expand() : c.collapse()) },
    "hide-when-collapsed": { type: "boolean", config: "hideWhenCollapsed" },
    layout: { type: "string", config: "layout" },
    "collapsed-width": { type: "number", config: "collapsedWidth" },
    "expanded-width": { type: "number", config: "expandedWidth" },
    "indicator-width": { type: "string", config: "indicatorWidth" },
    "no-toggle": { type: "boolean" },
    "no-ripple": { type: "boolean" },
    "expand-label": { type: "string", config: "expandLabel" },
    "collapse-label": { type: "string", config: "collapseLabel" },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. Shown while the rail is collapsed. */
    "expand-icon": { type: "string", config: "expandIcon" },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. Shown while the rail is expanded. */
    "collapse-icon": { type: "string", config: "collapseIcon" },
    "aria-label": { type: "string", config: "ariaLabel", update: (c, v) => setAriaLabel(c, v) },
  },
  properties: {
    value: {
      get: (c) => c.getActive(),
      set: (c, v) => void c.setActive(v === null || v === undefined ? null : String(v)),
    },
  },
  methods: ["expand", "collapse", "toggle"] as const,
  model: "value" as const,
  events: {
    // The factory emits `select` on a click or a keyboard activation, and
    // setActive() is silent: `setup` forwards it as `change`. Listed here for
    // its type and the adapters.
    change: {
      detail: (payload) => ({ value: (payload as { value: string }).value }),
    },
    // State beside the model: the rail stays clean, so `value` still moves it.
    expand: { detail: () => null, state: true },
    collapse: { detail: () => null, state: true },
  },
  config: (host) => ({ ...readRail(host), host }),
  setup: (host, component, changed?: SelectionChanged<NavigationRailComponent>) => {
    const restore = trackSelection(host, component, changed);
    const onSelect = ({ id }: { id: string }): void => {
      host.dispatchEvent(new CustomEvent("change", { detail: { value: id }, bubbles: true, composed: true }));
    };
    component.on("select", onSelect);
    return () => {
      restore();
      component.off("select", onSelect);
    };
  },
  observeChildren: updateRail,
} satisfies ElementSpec<NavigationRailComponent>;

export const navigationRailElement = defineElement<NavigationRailComponent>(navigationRailSpec);
export type NavigationRailSpec = typeof navigationRailSpec;
/** `<m-navigation-rail>` as a ref or a query returns it. */
export type NavigationRailElement = ElementInstance<NavigationRailSpec, NavigationRailComponent>;

/**
 * `<m-navigation-rail-item>` declares one destination and renders nothing.
 * Its text content is the label unless `label` is set; `icon` is required.
 */
export const navigationRailItemDeclaration = {
  name: "navigation-rail-item",
  attributes: {
    value: { type: "string" },
    label: { type: "string" },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
    icon: { type: "string" },
    "icon-directional": { type: "boolean" },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. Shown while this destination is active. */
    "selected-icon": { type: "string" },
    "selected-icon-directional": { type: "boolean" },
    href: { type: "string" },
    badge: { type: "string" },
    "badge-label": { type: "string" },
    disabled: { type: "boolean" },
  },
} as const;
export type NavigationRailItemAttributes = ElementAttributes<typeof navigationRailItemDeclaration>;

/** Registers `<m-navigation-rail>` and `<m-navigation-rail-item>` (or with another prefix). */
export const defineNavigationRail = (options?: DefineOptions): string => {
  const itemTag = `${options?.prefix ?? DEFAULT_PREFIX}-${navigationRailItemDeclaration.name}`;
  // Defined first, so items already in the page are upgraded before the rail
  // reads them.
  if (!customElements.get(itemTag)) {
    customElements.define(itemTag, createDeclarationClass(navigationRailItemDeclaration.attributes));
  }
  return navigationRailElement.define(options);
};

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-navigation-rail": NavigationRailElement;
    "m-navigation-rail-item": HTMLElement & NavigationRailItemAttributes;
  }
}
