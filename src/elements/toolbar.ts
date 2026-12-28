// src/elements/toolbar.ts
/**
 * `<m-toolbar>`: M3 Expressive's docked and floating toolbars as a container
 * with slots.
 *
 * Children are the items (`<m-icon-button>`, `<m-button>`, a text field),
 * inside the element with the `toolbar` role: one tab stop, walked with the
 * arrow keys, Home and End. Each item's host takes the tab stop and delegates
 * focus to its control. `slot="fab"` takes a FAB, beside the toolbar and
 * outside its tab stop. `slot="overflow"` takes an `<m-menu>`: the toolbar
 * adds a "more" button and makes it the menu's anchor.
 *
 * `variant`, `orientation`, `placement`, `arrangement`, `fab-position` and
 * `scroll-behavior` are the factory's options; `color` and `flat` (no
 * elevation) change in place. `show()` and `hide()` move the toolbar on and
 * off screen, and `show` and `hide` are dispatched when it does.
 *
 * `scroll-behavior="collapse"` is docked only: on scroll the bar shrinks to
 * the 48dp target area, and `collapse` and `expand` are dispatched when it
 * does. It has no effect on a floating toolbar yet; collapsing one into a FAB
 * is a later release.
 *
 * Parts: `toolbar`, `bar`, `fab`, `overflow`.
 *
 * @module elements
 */

import createToolbar from "../components/toolbar";
import type { ToolbarComponent, ToolbarConfig } from "../components/toolbar/types";
import { adoptStyle } from "./styles";
import { defineElement, type Config, type DefineOptions, type ElementInstance, type ElementSpec } from "./define";

type UpdateBar = HTMLElement & { _u?: () => void };

const movable = (element: HTMLElement): boolean =>
  (element.hasAttribute("data-mtrl-icon-button") || element.hasAttribute("data-mtrl-button")) &&
  (["aria-labelledby", "aria-label", "label"].some((name) => !!element.getAttribute(name)?.trim()) ||
    Array.from(element.childNodes).some((child) =>
      (child.nodeType === 3 || (child.nodeType === 1 && (child as Element).localName !== "svg" &&
        (child as Element).getAttribute("aria-hidden") !== "true")) &&
      !!child.textContent?.trim()));

const slotted = (host: HTMLElement, name: string): boolean =>
  Array.from(host.children).some((child) => child.getAttribute("slot") === name);

const namedSlot = (name: string): HTMLSlotElement => {
  const slot = document.createElement("slot");
  slot.name = name;
  return slot;
};

/**
 * The factory with slots where its items, FAB and overflow menu go: the
 * default slot is the only item, and the toolbar walks what is assigned to it.
 */
const create = (config: ToolbarConfig & { hasFab?: boolean; hasOverflow?: boolean }): ToolbarComponent => {
  const { hasFab, hasOverflow, ...rest } = config;
  const ref: {
    bar: UpdateBar;
    describe?: (element: HTMLElement) => object | undefined;
    stop?: () => void;
    resources?: { destroyed?: boolean; add(cleanup: () => void): void };
  } = { bar: null as unknown as UpdateBar };
  const toolbar = createToolbar({
    ...rest,
    prepareMenu: async (opener) => {
      const [leaf] = await Promise.all([
        import("../components/toolbar/slotted"),
        adoptStyle(opener.getRootNode(), "menu"),
      ]);
      if (ref.stop || ref.resources?.destroyed) return;
      ref.describe = leaf.default;
      ref.stop = leaf.watch((opener.getRootNode() as ShadowRoot).host as HTMLElement, ref.bar);
      ref.resources?.add(ref.stop);
      ref.bar._u?.();
    },
    items: [document.createElement("slot")],
    fab: hasFab ? namedSlot("fab") : undefined,
    overflow: hasOverflow ? () => null : undefined,
    _i: (element: HTMLElement, update: () => void) => {
      ref.bar._u = update;
      if (!movable(element)) return undefined;
      return ref.describe ? ref.describe(element) : true;
    },
  } as ToolbarConfig);
  ref.bar = toolbar.bar as UpdateBar;
  ref.resources = toolbar.resources;
  // The menu itself is shown in the top layer; its slot only has to exist.
  if (hasOverflow) toolbar.element.append(namedSlot("overflow"));
  return toolbar;
};

const readToolbar = (host: HTMLElement): Config => ({
  hasFab: slotted(host, "fab"),
  hasOverflow: slotted(host, "overflow"),
  elevated: !host.hasAttribute("flat"),
  autoOverflow: !host.hasAttribute("no-auto-overflow"),
});

/** Points each menu in the overflow slot at the overflow button. */
const anchorMenus = (component: ToolbarComponent): void => {
  const slot = component.element.querySelector<HTMLSlotElement>('slot[name="overflow"]');
  for (const menu of slot?.assignedElements() ?? []) {
    (menu as HTMLElement & { anchor?: unknown }).anchor = component.overflowButton;
  }
};

const toolbarSpec = {
  name: "toolbar",
  slots: ["fab", "overflow"] as const,
  create: (config) => create(config as ToolbarConfig),
  // The overflow button is an icon button in the toolbar's own shadow root.
  styles: ["icon-button", "toolbar"],
  deferredStyles: ["menu"],
  hostStyles: ":host{display:block}",
  attributes: {
    variant: { type: "string", config: "variant" },
    color: { type: "string", config: "color", update: (c, v) => c.setColor(v === null ? "standard" : String(v)) },
    orientation: { type: "string", config: "orientation" },
    placement: { type: "string", config: "placement" },
    arrangement: { type: "string", config: "arrangement" },
    flat: {
      type: "boolean",
      update: (c, v) =>
        void c.element.classList.toggle(
          `${c.getClass("toolbar")}--elevated`,
          !v && c.element.classList.contains(`${c.getClass("toolbar")}--floating`)
        ),
    },
    "fab-position": { type: "string", config: "fabPosition" },
    "scroll-behavior": { type: "string", config: "scrollBehavior" },
    "scroll-threshold": { type: "number", config: "scrollThreshold" },
    "overflow-label": { type: "string", config: "overflowLabel" },
    "no-auto-overflow": {
      type: "boolean",
      update: (c, v) => {
        c.config.autoOverflow = !v;
        c.bar.dispatchEvent(new Event("slotchange"));
      },
    },
    "aria-label": {
      type: "string",
      update: (c, v) => c.bar.setAttribute("aria-label", v === null ? "Toolbar" : String(v)),
    },
  },
  methods: ["show", "hide"] as const,
  events: {
    show: { detail: () => null, state: true },
    hide: { detail: () => null, state: true },
    collapse: { detail: () => null, state: true },
    expand: { detail: () => null, state: true },
  },
  config: readToolbar,
  // A FAB or an overflow menu arriving or leaving changes what the factory built.
  observeChildren: (host, component) =>
    slotted(host, "fab") === !!component.element.querySelector('slot[name="fab"]') &&
    slotted(host, "overflow") === !!component.element.querySelector('slot[name="overflow"]'),
  setup: (host, component) => {
    const label = host.getAttribute("aria-label");
    if (label !== null) component.bar.setAttribute("aria-label", label);
    const overflow = component.element.querySelector<HTMLSlotElement>('slot[name="overflow"]');
    const onOverflow = (): void => anchorMenus(component);
    overflow?.addEventListener("slotchange", onOverflow);
    anchorMenus(component);
    // The factory syncs the roving tabindex on the bar's slotchange
    // (src/components/toolbar/toolbar.ts). The browser queues that event as a
    // microtask; dispatching it here sets the one tab stop before connect returns.
    component.bar.dispatchEvent(new Event("slotchange"));
    // Mirror the state on the host for callers. Items inherit their styles
    // from the internal toolbar so rewriting the host class leaves them alone.
    const collapsedClass = `${component.getClass("toolbar")}--collapsed`;
    host.classList.remove(collapsedClass);
    const onCollapse = (): void => host.classList.add(collapsedClass);
    const onExpand = (): void => host.classList.remove(collapsedClass);
    component.on("collapse", onCollapse);
    component.on("expand", onExpand);
    return () => {
      overflow?.removeEventListener("slotchange", onOverflow);
      component.off("collapse", onCollapse);
      component.off("expand", onExpand);
    };
  },
} satisfies ElementSpec<ToolbarComponent>;

export const toolbarElement = defineElement<ToolbarComponent>(toolbarSpec);
export type ToolbarSpec = typeof toolbarSpec;
/** `<m-toolbar>` as a ref or a query returns it. */
export type ToolbarElement = ElementInstance<ToolbarSpec, ToolbarComponent>;

/** Registers `<m-toolbar>` (or `<prefix-toolbar>`). */
export const defineToolbar = (options?: DefineOptions): string => toolbarElement.define(options);

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-toolbar": ToolbarElement;
  }
}
