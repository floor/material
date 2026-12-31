// src/elements/app-bar.ts
/**
 * `<m-app-bar>`: the app bar as a container with slots. `<m-top-app-bar>` is
 * the same element under the deprecated name, built from `createBarSpec`.
 *
 * Children are the headline, and `headline` its text when there are none;
 * `slot="leading"` takes the navigation icon button and `slot="trailing"` the
 * action icon buttons. `heading-level` picks `h1`–`h6` for the headline,
 * defaulting to `1`. `type` is `small`, `center`, `medium` or `large`, as
 * the factory names them. Small, medium, large and flexible bars accept
 * `subtitle` below the headline; small and flexible bars also accept
 * `headline-align="center"`, and flexible bars a noninteractive image in
 * `slot="image"`. `type="center"` is a small bar that is always centred.
 * Use `inset-layout="wide"` for wider edge and title insets.
 *
 * The bar shows its scrolled state once the window scrolls past
 * `scroll-threshold`; `no-scroll` turns that off and `no-compress` keeps a
 * medium or large bar from compressing. `scroll-target` names the id of a
 * scrolling element to follow instead of the window; any other scroller can
 * drive the bar through `setScrollState(scrolled)`.
 *
 * Parts: `top-app-bar`, `leading`, `headline`, `subtitle`, `trailing`.
 *
 * @module elements
 */

import createTopAppBar from "../components/top-app-bar";
import type { TopAppBarComponent } from "../components/top-app-bar/top-app-bar";
import type { TopAppBarConfig, TopAppBarType } from "../components/top-app-bar/types";
import { isFlexibleAppBar } from "../components/top-app-bar/config";
import { TOP_APP_BAR_DEFAULTS } from "../components/top-app-bar/constants";
import { PREFIX } from "../core/config";
import { defineElement, type Config, type DefineOptions, type ElementInstance, type ElementSpec } from "./define";

const namedSlot = (name: string): HTMLSlotElement => {
  const slot = document.createElement("slot");
  slot.name = name;
  return slot;
};

/**
 * The factory sets the headline as text: the element puts a slot there, and
 * the text after it (see `headlineFallback`). Slots go in the leading and
 * trailing containers the factory appends elements to.
 */
const create = (config: TopAppBarConfig): TopAppBarComponent => {
  const image = namedSlot("image");
  const bar = createTopAppBar({ ...config, image });
  // Keep the declared slot assigned even in layouts that do not show imagery.
  const syncImageSlot = (): void => {
    image.hidden = !bar.element.contains(image);
    if (image.hidden) bar.element.append(image);
  };
  syncImageSlot();
  const setType = bar.setType;
  bar.setType = function (type) {
    setType.call(this, type);
    syncImageSlot();
    return this;
  };
  const headline = bar.getHeadlineElement();
  const text = document.createElement("span");
  text.textContent = headline.textContent;
  headline.replaceChildren(document.createElement("slot"), text);
  bar.addLeadingElement(namedSlot("leading"));
  bar.addTrailingElement(namedSlot("trailing"));
  return bar;
};

const headlineText = (component: TopAppBarComponent): HTMLElement | null =>
  component.getHeadlineElement().querySelector("span");

// Chromium rejects :has() inside ::slotted(). Mark only assigned native
// buttons with a direct SVG, including icons inserted after assignment.
const bareIconAttribute = "data-mtrl-app-bar-bare-icon";
const bareIconOwners = new WeakMap<HTMLButtonElement, HTMLElement>();

const markBareIcons = (host: HTMLElement): (() => void) => {
  let marked = new Set<HTMLButtonElement>();
  const clear = (button: HTMLButtonElement): void => {
    if (bareIconOwners.get(button) !== host) return;
    button.removeAttribute(bareIconAttribute);
    bareIconOwners.delete(button);
  };
  const sync = (): void => {
    const icons = new Set(host.querySelectorAll<HTMLButtonElement>(
      `:scope > button:is([slot="leading"], [slot="trailing"]):not([class*="${PREFIX}-"]):has(> svg)`,
    ));
    for (const button of marked) if (!icons.has(button)) clear(button);
    for (const button of icons) {
      if (bareIconOwners.get(button) === host) continue;
      bareIconOwners.set(button, host);
      button.setAttribute(bareIconAttribute, "");
    }
    marked = icons;
  };
  sync();
  const observer = new MutationObserver(sync);
  observer.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ["slot", "class"] });
  return () => {
    observer.disconnect();
    marked.forEach(clear);
  };
};

/**
 * Marks the leading container while nothing is assigned to its slot. The
 * element always puts a slot there, so `:empty` never holds and the stylesheet
 * cannot tell an empty leading from one with an icon; the title's end gap
 * belongs to an icon that is there (components/_top-app-bar.scss).
 */
const leadingEmptiness = (component: TopAppBarComponent): (() => void) => {
  const leading = component.getLeadingContainer();
  const slot = leading.querySelector("slot") as HTMLSlotElement;
  const sync = (): void => {
    leading.toggleAttribute("data-empty", slot.assignedElements().length === 0);
  };
  sync();
  slot.addEventListener("slotchange", sync);
  return () => slot.removeEventListener("slotchange", sync);
};

/**
 * Shows the `headline` text while the default slot has no content. Not the
 * slot's own fallback: the whitespace between the slotted buttons is
 * assigned to the default slot, which would hide it.
 */
const headlineFallback = (component: TopAppBarComponent): (() => void) => {
  const slot = component.getHeadlineElement().querySelector("slot") as HTMLSlotElement;
  const sync = (): void => {
    const assigned = slot.assignedNodes();
    const hasElements = assigned.some(node => node.nodeType === Node.ELEMENT_NODE);
    slot.toggleAttribute("data-has-elements", hasElements);
    const text = headlineText(component);
    if (text) {
      text.hidden = hasElements || assigned.some(node => (node.textContent ?? "").trim() !== "");
    }
  };
  sync();
  slot.addEventListener("slotchange", sync);
  return () => slot.removeEventListener("slotchange", sync);
};

const readBar = (host: HTMLElement): Config =>
  ({
    // A scroll target replaces the window as what the bar follows.
    ...(host.hasAttribute("no-scroll") || host.hasAttribute("scroll-target") ? { scrollable: false } : {}),
    ...(host.hasAttribute("no-compress") ? { compressible: false } : {}),
  }) satisfies Partial<TopAppBarConfig>;

const threshold = (host: HTMLElement): number => {
  const value = Number(host.getAttribute("scroll-threshold") ?? TOP_APP_BAR_DEFAULTS.SCROLL_THRESHOLD);
  return Number.isNaN(value) ? TOP_APP_BAR_DEFAULTS.SCROLL_THRESHOLD : value;
};

/**
 * Follows the element whose id `scroll-target` names. Listening at the
 * document, in the capture phase, finds a target rendered after the bar.
 */
const followScrollTarget = (host: HTMLElement, component: TopAppBarComponent): (() => void) => {
  const id = host.getAttribute("scroll-target");
  if (!id || host.hasAttribute("no-scroll")) return () => undefined;
  const update = (target: Element): void => {
    const position = target.scrollTop;
    const bar = component.getClass("top-app-bar");
    const staysSmall = position > 0 && isFlexibleAppBar(host.getAttribute("type")) &&
      component.element.classList.contains(`${bar}--compressible`) &&
      component.element.classList.contains(`${bar}--scrolled`);
    component.setScrollState(position > threshold(host) || staysSmall);
  };
  const onScroll = (event: Event): void => {
    const target = event.composedPath()[0];
    if (target instanceof Element && target.id === id) update(target);
  };
  const initial = host.ownerDocument.getElementById(id);
  if (initial) update(initial);
  host.ownerDocument.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => host.ownerDocument.removeEventListener("scroll", onScroll, { capture: true });
};

/** The app bar's one spec, under the tag name Material gives it. */
export const createBarSpec = (name: string) => ({
  name,
  configName: "top-app-bar",
  slots: ["leading", "trailing", "image"] as const,
  create: (config) => create(config as TopAppBarConfig),
  styles: ["top-app-bar"],
  // The surface determines whether the bar is in flow. A block host would
  // occupy a grid cell even when the surface is positioned absolutely.
  hostStyles: ":host{display:contents}",
  attributes: {
    type: { type: "string", config: "type", update: (c, v) => void c.setType((v ?? "small") as TopAppBarType) },
    headline: {
      type: "string",
      config: "title",
      update: (c, v) => {
        const text = headlineText(c);
        if (text) text.textContent = v === null ? "" : String(v);
      },
    },
    "heading-level": {
      type: "number",
      config: "headingLevel",
      update: (c, v) => void c.setHeadingLevel(v as NonNullable<TopAppBarConfig["headingLevel"]>),
    },
    subtitle: { type: "string", config: "subtitle", update: (c, v) => void c.setSubtitle(v === null ? "" : String(v)) },
    "headline-align": {
      type: "string",
      config: "titleAlign",
      update: (c, v) => void c.setTitleAlign(v === "center" ? "center" : "start"),
    },
    "inset-layout": {
      type: "string",
      config: "insetLayout",
      update: (c, v) => {
        if (v === "standard" || v === "wide") c.element.setAttribute("data-inset-layout", v);
        else c.element.removeAttribute("data-inset-layout");
      },
    },
    "no-scroll": { type: "boolean" },
    "no-compress": { type: "boolean" },
    "scroll-threshold": { type: "number", config: "scrollThreshold" },
    "scroll-target": { type: "string" },
    "aria-label": {
      type: "string",
      // The factory names the banner "Top app bar" and takes no other name.
      update: (c, v) => c.element.setAttribute("aria-label", v === null ? "Top app bar" : String(v)),
    },
  },
  methods: ["setScrollState"] as const,
  config: readBar,
  setup: (host, component) => {
    const label = host.getAttribute("aria-label");
    if (label !== null) component.element.setAttribute("aria-label", label);
    const cleanups = [headlineFallback(component), leadingEmptiness(component), markBareIcons(host), followScrollTarget(host, component)];
    return () => cleanups.forEach((cleanup) => cleanup());
  },
}) satisfies ElementSpec<TopAppBarComponent>;

export const appBarSpec = createBarSpec("app-bar");
export const appBarElement = defineElement<TopAppBarComponent>(appBarSpec);
export type AppBarSpec = typeof appBarSpec;
/** `<m-app-bar>` as a ref or a query returns it. */
export type AppBarElement = ElementInstance<AppBarSpec, TopAppBarComponent>;

/** Registers `<m-app-bar>` (or `<prefix-app-bar>`). */
export const defineAppBar = (options?: DefineOptions): string => appBarElement.define(options);

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-app-bar": AppBarElement;
  }
}
