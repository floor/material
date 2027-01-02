// src/components/drawer/types.ts

import type { ForwardedEventPayload } from "../../core/dom/create";
import { BaseComponentConfig } from "../../core/config/component";

/**
 * Drawer variant type — controls layout behavior
 * @category Components
 * @remarks
 * - standard: Inline drawer, can be permanently visible or toggled. Best for expanded+ window sizes.
 * - modal: Overlay drawer with scrim. Best for compact/medium window sizes.
 * @deprecated use `NavigationDrawerVariant`. It keeps working throughout 3.x.
 */
export type DrawerVariant = "standard" | "modal";

/**
 * Drawer position — which edge the drawer anchors to; `bottom` docks the
 * drawer to the bottom edge with large top corners (the bottom drawer variant).
 * @category Components
 * @deprecated use `NavigationDrawerPosition`. It keeps working throughout 3.x.
 */
export type DrawerPosition = "start" | "end" | "bottom";

/**
 * Configuration for a navigation destination item
 * @category Components
 * @deprecated use `NavigationDrawerItemConfig`. It keeps working throughout 3.x.
 */
export interface DrawerItemConfig {
  /** Item type — defaults to 'item' if omitted */
  type?: "item" | "divider" | "section";

  /** Unique identifier for the item */
  id?: string;

  /** Destination label text */
  label?: string;

  /** Icon HTML content (placed before label). Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
  icon?: string;
  /** Mirror `icon` horizontally in RTL (`.mtrl-icon--directional`). @default false */
  iconDirectional?: boolean;

  /** Icon HTML content shown while this item is the active destination, in place of `icon`. Markup (HTML). Not sanitized by default: see Markup and sanitizing. */
  activeIcon?: string;
  /** Mirror `activeIcon` horizontally in RTL (`.mtrl-icon--directional`). @default false */
  activeIconDirectional?: boolean;

  /** Navigation URL for a leaf destination. */
  href?: string;

  /**
   * A non-empty list makes this item a disclosure section. One level is rendered.
   * Material defines no drawer sub-menu, but it defines the menu, so the section
   * takes the menu's motion: its rows grow and shrink from the header edge with
   * a scale and fade (duration-medium1, easing-emphasized), while the panel's
   * height carries the rows below it on the same curve
   * (https://m3.material.io/components/menus/guidelines and /specs, read
   * 2026-12-27). Set `--mtrl-drawer-section-reveal-scale: 1` on the drawer for a
   * plain height reveal with the fade.
   */
  items?: DrawerItemConfig[];

  /** Initial section state. If omitted, an active child opens the section. */
  expanded?: boolean;

  /**
   * Makes a section's header a destination of its own: it can be selected
   * (a `select` event, `aria-current`) and, with `href`, opens a page. Its
   * chevron button still opens and closes the section. A section with an
   * `href` is selectable without this flag.
   */
  selectable?: boolean;

  /**
   * Overrides the drawer's `expandOnActive` for this item: when true, a
   * selectable section expands when it becomes active, by click or by value.
   * Set false to keep a section collapsed under a drawer that turns it on.
   */
  expandOnActive?: boolean;

  /** Badge text (e.g. unread count) */
  badge?: string;

  /** Whether this item is initially active/selected */
  active?: boolean;

  /** Section label text (only when type is 'section') */
  sectionLabel?: string;

  /** Whether the item is disabled */
  disabled?: boolean;
}

/**
 * Event detail emitted when a drawer item is selected
 * @category Components
 * @deprecated use `NavigationDrawerSelectEvent`. It keeps working throughout 3.x.
 */
export interface DrawerSelectEvent {
  /** The selected item's id */
  id: string;
  /** The id again, as the `value` of the `<m-navigation-drawer>` element's `change` */
  value: string;
  /** The selected item's label */
  label: string;
  /** The selected item's index within navigation items (excludes dividers/sections) */
  index: number;
  /** The underlying DOM event */
  originalEvent: Event;
}

/**
 * The new state of a drawer disclosure section.
 * @deprecated use `NavigationDrawerSectionEvent`. It keeps working throughout 3.x.
 */
export interface DrawerSectionEvent {
  id: string;
  value: string;
  label: string;
  expanded: boolean;
  originalEvent?: Event;
}

/**
 * Events emitted by drawer state, navigation items and root DOM forwarding.
 * @deprecated use `NavigationDrawerEvents`. It keeps working throughout 3.x.
 */
export interface DrawerEvents {
  open: () => void;
  close: () => void;
  /** User activation only; setActive() is silent. */
  select: (payload: DrawerSelectEvent) => void;
  expand: (payload: DrawerSectionEvent) => void;
  collapse: (payload: DrawerSectionEvent) => void;
  click: (payload: ForwardedEventPayload<MouseEvent, HTMLElement>) => void;
  keydown: (payload: ForwardedEventPayload<KeyboardEvent, HTMLElement>) => void;
}

/**
 * Configuration interface for the Drawer component
 * @category Components
 * @deprecated use `NavigationDrawerConfig`. It keeps working throughout 3.x.
 */
export interface DrawerConfig extends BaseComponentConfig {
  /**
   * Drawer variant that determines layout behavior
   * @default 'standard'
   */
  variant?: DrawerVariant | string;

  /**
   * Drawer anchor position. `start` and `end` dock to the side; `bottom`
   * opens from the bottom edge as a full-width bottom surface with 16dp top
   * corners and square bottom corners (md.comp.navigation-drawer.bottom.container.shape).
   * @default 'start'
   */
  position?: DrawerPosition | string;

  /**
   * Whether the drawer is initially open
   * @default false
   */
  open?: boolean;

  /**
   * Whether the modal drawer can be dismissed by clicking the scrim, or with
   * Escape.
   *
   * Escape is a key press, handled by the topmost open modal only, after
   * whatever is open inside it has had the key: `false` holds for any number
   * of presses. The remaining limit, with `layer: "top"`: a close request
   * that is not a key press (a back gesture) is the browser's `cancel`, which
   * it forces on the third refusal in a row.
   * @default true
   */
  dismissible?: boolean;

  /**
   * `"top"` makes a modal drawer's root a `<dialog>` element, rendered where
   * the drawer is, and opens it with `showModal()`: in the browser's top
   * layer, above every z-index and outside any clipping ancestor, with the
   * rest of the page inert, a shadow root's page included. The scrim is its
   * `::backdrop`, and Escape reaches the drawer as the dialog's `cancel`
   * event. The sheet slides as without it.
   *
   * A standard drawer stays in the page, and where the browser has no
   * `showModal()` the drawer behaves as without it.
   */
  layer?: "top";

  /**
   * Optional headline text displayed at the top of the drawer
   * @example 'Mail'
   */
  headline?: string;

  /**
   * The drawer's accessible name. Default: the headline, or "Navigation".
   */
  ariaLabel?: string;

  /**
   * Navigation items configuration array.
   * Supports destination items, dividers, section labels and collapsible
   * sections (an item with a non-empty `items` list, which opens and closes
   * with the menu's motion; see {@link DrawerItemConfig.items}).
   * @example
   * [
   *   { id: 'inbox', label: 'Inbox', icon: '<svg>...</svg>', badge: '24', active: true },
   *   { type: 'divider' },
   *   { type: 'section', label: 'Labels' },
   *   { id: 'family', label: 'Family', icon: '<svg>...</svg>' },
   * ]
   */
  items?: DrawerItemConfig[];

  /**
   * Drawer width as a CSS value
   * @default 360
   */
  width?: string | number;

  /**
   * An alias for the density scale's last step: sets `--mtrl-density: -5`,
   * so items land on the 36dp height of that step while keeping their 48dp
   * touch target. Sheet padding, typography, icons, badges and dividers are
   * unchanged — density never moves type or icons.
   * @default false
   */
  dense?: boolean;

  /**
   * When true, a selectable section expands in the same frame when it becomes
   * active, by click or by value, and emits `expand`; a later hand collapse
   * stays collapsed. An item's `expandOnActive` overrides this drawer value.
   * @default false
   */
  expandOnActive?: boolean;

  /**
   * Whether items show a ripple on press. The ripple is clipped to the
   * item shape, so it reads as part of the active indicator.
   * @default true
   */
  ripple?: boolean;

  /**
   * Additional CSS classes to add to the drawer
   */
  class?: string;

  /**
   * Component prefix for class names
   * @default 'mtrl'
   */
  prefix?: string;

  /**
   * Component name used in class generation
   */
  componentName?: string;

  /** `select` listener registered at creation. */
  onSelect?: DrawerEvents["select"];

  /** `open` listener registered at creation. */
  onOpen?: DrawerEvents["open"];

  /** `close` listener registered at creation. */
  onClose?: DrawerEvents["close"];

  /** Section listeners registered at creation. */
  onExpand?: DrawerEvents["expand"];
  onCollapse?: DrawerEvents["collapse"];
}

/**
 * Drawer component interface — public API
 * @category Components
 * @deprecated use `NavigationDrawerComponent`. It keeps working throughout 3.x.
 */
export interface DrawerComponent {
  /** The drawer's root DOM element */
  element: HTMLElement;

  /**
   * Gets a class name with the component's prefix
   * @param name - Base class name
   * @returns Prefixed class name
   */
  getClass: (name: string) => string;

  /**
   * Opens the drawer
   * @returns The drawer component for chaining
   */
  open: () => DrawerComponent;

  /**
   * Closes the drawer
   * @returns The drawer component for chaining
   */
  close: () => DrawerComponent;

  /**
   * Toggles the drawer open/closed state
   * @returns The drawer component for chaining
   */
  toggle: () => DrawerComponent;

  /**
   * Checks if the drawer is currently open
   * @returns True if the drawer is open
   */
  isOpen: () => boolean;

  /**
   * Sets the active navigation item by id
   * @param id - Item id to activate
   * @returns The drawer component for chaining
   */
  setActive: (id: string) => DrawerComponent;

  /**
   * Gets the currently active item id
   * @returns Active item id or null
   */
  getActive: () => string | null;
  /** Reads the current model value without changing selection. */
  getValue: () => string | null;

  /**
   * Sets the headline text
   * @param text - Headline text
   * @returns The drawer component for chaining
   */
  setHeadline: (text: string) => DrawerComponent;

  /**
   * Gets the headline text
   * @returns Headline text
   */
  getHeadline: () => string;

  /**
   * Sets the navigation items
   * @param items - Array of item configurations
   * @returns The drawer component for chaining
   */
  setItems: (items: DrawerItemConfig[]) => DrawerComponent;

  /**
   * Gets the current items configuration
   * @returns Array of item configurations
   */
  getItems: () => DrawerItemConfig[];

  /**
   * Sets a badge on a specific item
   * @param id - Item id
   * @param badge - Badge text or empty string to remove
   * @returns The drawer component for chaining
   */
  setBadge: (id: string, badge: string) => DrawerComponent;

  /** Open, close or toggle the disclosure with this id. */
  expandSection: (id: string) => DrawerComponent;
  collapseSection: (id: string) => DrawerComponent;
  toggleSection: (id: string) => DrawerComponent;
  isSectionExpanded: (id: string) => boolean;
  /** Expanded section ids in document order. */
  getExpandedSections: () => string[];

  /**
   * Adds an event listener
   * @param event - Event name ('select', 'open', 'close')
   * @param handler - Event handler function
   * @returns The drawer component for chaining
   */
  on: <K extends keyof DrawerEvents>(event: K, handler: DrawerEvents[K]) => DrawerComponent;

  /**
   * Removes an event listener
   * @param event - Event name
   * @param handler - Event handler function
   * @returns The drawer component for chaining
   */
  off: <K extends keyof DrawerEvents>(event: K, handler: DrawerEvents[K]) => DrawerComponent;

  /**
   * Adds CSS classes to the drawer element
   * @param classes - One or more class names to add
   * @returns The drawer component for chaining
   */
  addClass: (...classes: string[]) => DrawerComponent;

  /**
   * Destroys the drawer component and cleans up resources
   */
  destroy: () => void;

  /** API for managing component lifecycle */
  lifecycle: {
    /** Destroys the component and cleans up resources */
    destroy: () => void;
  };
}

/** The navigation drawer's config; the drawer is the navigation drawer. */
export type NavigationDrawerConfig = DrawerConfig;
/** The navigation drawer's component. */
export type NavigationDrawerComponent = DrawerComponent;
/** The navigation drawer's variant. */
export type NavigationDrawerVariant = DrawerVariant;
/** The navigation drawer's position. */
export type NavigationDrawerPosition = DrawerPosition;
/** The navigation drawer's item config. */
export type NavigationDrawerItemConfig = DrawerItemConfig;
/** The navigation drawer's select event detail. */
export type NavigationDrawerSelectEvent = DrawerSelectEvent;
/** The navigation drawer's section event detail. */
export type NavigationDrawerSectionEvent = DrawerSectionEvent;
/** The navigation drawer's events. */
export type NavigationDrawerEvents = DrawerEvents;

declare module "../../core/config/global" {
  interface ComponentConfigMap {
    "navigation-drawer"?: Partial<NavigationDrawerConfig>;
    /** @deprecated Use `navigation-drawer`. It keeps working throughout 3.x. */
    drawer?: Partial<NavigationDrawerConfig>;
  }
}
