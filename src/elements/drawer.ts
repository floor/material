// src/elements/drawer.ts
/**
 * `<m-drawer>` and `<m-drawer-item>`: the navigation drawer under its old
 * name, kept for 3.x. The rules are navigation-drawer.ts's; see
 * `<m-navigation-drawer>`.
 *
 * @deprecated use `<m-navigation-drawer>`. Material Design 3 names the
 * component the navigation drawer. It keeps working throughout 3.x.
 *
 * @module elements
 */

import type { NavigationDrawerComponent } from "../components/drawer/types";
import { createDrawerSpec } from "./navigation-drawer";
import { createDeclarationClass, defineElement, type DefineOptions, type ElementAttributes, type ElementInstance } from "./define";
import { DEFAULT_PREFIX } from "./define";

const drawerSpec = createDrawerSpec("drawer");
/** @deprecated use `navigationDrawerElement`. It keeps working throughout 3.x. */
export const drawerElement = defineElement<NavigationDrawerComponent>(drawerSpec);
/** @deprecated use `NavigationDrawerSpec`. It keeps working throughout 3.x. */
export type DrawerSpec = typeof drawerSpec;
/** @deprecated use `NavigationDrawerElement`. It keeps working throughout 3.x. */
export interface DrawerElement extends ElementInstance<DrawerSpec, NavigationDrawerComponent> {
  expandSection(id: string): this;
  collapseSection(id: string): this;
  toggleSection(id: string): this;
  isSectionExpanded(id: string): boolean;
  getExpandedSections(): string[];
}

/**
 * @deprecated use `navigationDrawerItemDeclaration`. It keeps working throughout 3.x.
 *
 * `<m-drawer-item>` declares one destination, section headline or divider,
 * and renders nothing. Its text content is the label unless `label` is set.
 */
export const drawerItemDeclaration = {
  name: "drawer-item",
  attributes: {
    type: { type: "string" },
    value: { type: "string" },
    label: { type: "string" },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
    icon: { type: "string" },
    "icon-directional": { type: "boolean" },
    /** Markup (HTML). Not sanitized by default: see Markup and sanitizing. Shown while this destination is active. */
    "selected-icon": { type: "string" },
    "selected-icon-directional": { type: "boolean" },
    badge: { type: "string" },
    href: { type: "string" },
    expanded: { type: "boolean" },
    /** On a parent item: its header is a destination of its own (see `selectable` on the item config). */
    selectable: { type: "boolean" },
    /** Overrides the drawer's `expand-on-active` for this section. */
    "expand-on-active": { type: "boolean-value" },
    disabled: { type: "boolean" },
  },
} as const;
/** @deprecated use `NavigationDrawerItemAttributes`. It keeps working throughout 3.x. */
export type DrawerItemAttributes = ElementAttributes<typeof drawerItemDeclaration>;

/**
 * @deprecated use `defineNavigationDrawer`. Registers `<m-drawer>` and
 * `<m-drawer-item>` (or with another prefix). It keeps working throughout 3.x.
 */
export const defineDrawer = (options?: DefineOptions): string => {
  const itemTag = `${options?.prefix ?? DEFAULT_PREFIX}-${drawerItemDeclaration.name}`;
  if (!customElements.get(itemTag)) customElements.define(itemTag, createDeclarationClass(drawerItemDeclaration.attributes));
  return drawerElement.define(options);
};

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    /** @deprecated use `m-navigation-drawer`. It keeps working throughout 3.x. */
    "m-drawer": DrawerElement;
    /** @deprecated use `m-navigation-drawer-item`. It keeps working throughout 3.x. */
    "m-drawer-item": HTMLElement & DrawerItemAttributes;
  }
}
