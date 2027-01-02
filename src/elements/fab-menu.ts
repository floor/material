// src/elements/fab-menu.ts
/**
 * `<m-fab-menu>` with `<m-fab-menu-item>` children.
 *
 * Each `<m-fab-menu-item>` declares one action: its text (or `label`),
 * `value` and `icon`. The FAB takes `icon` and `aria-label`, which names the
 * menu it opens. `color`, `size`, `presentation` and `placement` are the
 * factory's options: the expressive list below 600px, the baseline menu from
 * 600px, unless `presentation` says otherwise.
 *
 * `open` is state, as on `<m-menu>`: the attribute reflects whether the menu
 * is open, and setting or removing it opens or closes it. `show()`, `hide()`
 * and `toggle()` do the same. `open` and `close` are dispatched as it opens
 * and closes, by those methods or the user (not when the attribute or the
 * property is what changed: that is applied at once, and quietly), and
 * `select` with the item's value when one is chosen.
 *
 * Parts: `fab-menu`, `fab`, `list`, `item`.
 *
 * @module elements
 */

import { PREFIX } from "../core/config";
import { getComponentDefaults } from "../core/config/global";
import { shadowHost } from "../core/dom/shadow-host";
import { composeFabMenu } from "../components/fab-menu/fab-menu";
import type { FabMenuComponent, FabMenuConfig, FabMenuItem } from "../components/fab-menu/types";
import {
  createDeclarationClass, defineElement, DEFAULT_PREFIX, type Config, type DefineOptions, type ElementAttributes,
  type ElementInstance, type ElementSpec,
} from "./define";

/** The FAB menu, with the methods the element adds to it. */
export type FabMenuElementComponent = FabMenuComponent & {
  /** Opens the menu. */
  show: () => void;
  /** Closes the menu. */
  hide: () => void;
};

/** The actions `<tag>` children declare. */
const declaredItems = (host: Element, tag: string): FabMenuItem[] =>
  Array.from(host.children)
    .filter((child) => child.localName === tag)
    .map((child) => {
      const text = child.getAttribute("label") ?? (child.textContent ?? "").trim();
      return { id: child.getAttribute("value") ?? text, text, icon: child.getAttribute("icon") ?? undefined };
    });

/** The items each FAB menu was built with, which a change of the declarations compares against. */
const built = new WeakMap<FabMenuComponent, string>();

const create = (config: FabMenuConfig & { host: HTMLElement }): FabMenuElementComponent => {
  const { host, ...rest } = config;
  const bridge = Reflect.get(globalThis, Symbol.for("mtrl.ssr")) as {
    fabMenu?: (host: HTMLElement, config: FabMenuConfig) => FabMenuComponent | undefined;
  } | undefined;
  const menu = bridge?.fabMenu?.(host, rest) ?? composeFabMenu(rest, { open: host.hasAttribute("open") });
  built.set(menu, JSON.stringify(rest.items));
  // Reflected before the element dispatches the events, so a listener reads the new state
  menu.on("open", () => host.toggleAttribute("open", true));
  menu.on("close", () => host.removeAttribute("open"));
  return Object.assign(menu, {
    show: (): void => void menu.open(),
    hide: (): void => void menu.close(),
  });
};

const rendered = "data-mtrl-fab-menu-ssr";
const visibleMenu = (): string => `.${PREFIX}-menu--visible`;
const renderedMenus = new WeakMap<Element, { surface: HTMLElement; style: HTMLStyleElement }>();

const keepRenderedMenu = (root: ShadowRoot): null => {
  const surface = root.querySelector<HTMLElement>(`${visibleMenu()}[${rendered}]`);
  const style = root.querySelector<HTMLStyleElement>(`style[${rendered}]`);
  const host = shadowHost(root);
  if (host && surface && style) renderedMenus.set(host, { surface, style });
  return null;
};

/** Keep the first paint in place while the browser loads and positions the live menu. */
const handOffMenu = (host: HTMLElement, c: FabMenuElementComponent): (() => void) | undefined => {
  const renderedMenu = renderedMenus.get(host);
  renderedMenus.delete(host);
  if (!renderedMenu || !c.isOpen() || c.getPresentation() !== "menu" || getComponentDefaults("fab-menu")?.menu) return;

  const { surface, style } = renderedMenu;
  surface.setAttribute("inert", "");
  c.element.append(surface, style);
  const remove = () => {
    observer.disconnect();
    surface.remove();
    style.remove();
  };
  const observer = new MutationObserver(() => {
    const live = c.element.querySelector(`${visibleMenu()}:not([${rendered}])`);
    // Commit the live surface's visible style before restoring its transitions.
    if (live) void live.getBoundingClientRect();
    if (live || !c.isOpen()) remove();
  });
  observer.observe(c.element, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  observer.observe(host, { attributes: true, attributeFilter: ["open"] });
  return remove;
};

const fabMenuSpec = {
  name: "fab-menu",
  // `config` below supplies the host and the items
  create: (config) => create(config as unknown as FabMenuConfig & { host: HTMLElement }),
  // The menu presentation's menu renders in this shadow root, next to the FAB
  styles: ["button", "fab", "menu", "fab-menu"],
  attributes: {
    // Applied in the attribute callback, where the events it causes are not
    // dispatched. The menu reflecting its own state changes nothing.
    open: {
      type: "boolean",
      update: (c, v) => {
        if (!!v !== c.isOpen()) (v ? c.show : c.hide)();
      },
    },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
    icon: { type: "string", config: "icon" },
    /** Names the FAB and the actions it opens. */
    "aria-label": {
      type: "string",
      config: "ariaLabel",
      // A removed or empty name leaves the FAB without the attribute, as at creation without it
      update: (c, v) => (v === null || v === "" ? c.fab.removeAttribute("aria-label") : c.fab.setAttribute("aria-label", String(v))),
    },
    color: { type: "string", config: "color" },
    size: { type: "string", config: "size" },
    presentation: { type: "string", config: "presentation" },
    placement: { type: "string", config: "placement" },
  },
  methods: ["show", "hide", "toggle"] as const,
  events: {
    open: { detail: () => ({}), state: true },
    close: { detail: () => ({}), state: true },
    select: { detail: (payload) => ({ value: (payload as { value: string }).value }) },
  },
  config: (host): Config => ({ host, items: declaredItems(host, `${host.localName}-item`) }),
  keep: { capture: keepRenderedMenu },
  setup: (host, c) => {
    if (host.hasAttribute("open")) c.show();
    return handOffMenu(host, c);
  },
  // The items are the factory's: a change of the declarations rebuilds it.
  // Anything else the observer sees -- the host's own `open` reflecting the
  // state -- leaves it alone.
  observeChildren: (host, c) => built.get(c) === JSON.stringify(declaredItems(host, `${host.localName}-item`)),
} satisfies ElementSpec<FabMenuElementComponent>;

export const fabMenuElement = defineElement<FabMenuElementComponent>(fabMenuSpec);
export type FabMenuSpec = typeof fabMenuSpec;
/** `<m-fab-menu>` as a ref or a query returns it. */
export type FabMenuElement = ElementInstance<FabMenuSpec, FabMenuElementComponent>;

/** `<m-fab-menu-item>` declares one action and renders nothing. Its text is the label unless `label` is set. */
export const fabMenuItemDeclaration = {
  name: "fab-menu-item",
  attributes: {
    value: { type: "string" },
    label: { type: "string" },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
    icon: { type: "string" },
  },
} as const;
export type FabMenuItemAttributes = ElementAttributes<typeof fabMenuItemDeclaration>;

/** Registers `<m-fab-menu>` and `<m-fab-menu-item>` (or with another prefix). */
export const defineFabMenu = (options?: DefineOptions): string => {
  // Defined first, so items already in the page are upgraded before the menu reads them.
  const itemTag = `${options?.prefix ?? DEFAULT_PREFIX}-${fabMenuItemDeclaration.name}`;
  if (!customElements.get(itemTag)) customElements.define(itemTag, createDeclarationClass(fabMenuItemDeclaration.attributes));
  return fabMenuElement.define(options);
};

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-fab-menu": FabMenuElement;
    "m-fab-menu-item": HTMLElement & FabMenuItemAttributes;
  }
}
