// src/components/menu/features/controller.ts

import type { MenuInternalConfig } from "../on-demand";
import type { MenuComponent } from "../types";
import { createMenuTasks } from "./tasks";
import {
  MenuItem,
  MenuDivider,
  MenuContent,
  MenuControllerApi,
  MenuFeatureHost,
  MenuPosition,
} from "../types";
import { menuOpened, menuClosed } from "./registry";
import { eventWithin, focusWithin } from "./layer";
import { createRipple } from "../../../core/compose/features/ripple";
import { holdContains } from "../../../core/dom/hold";
import { deepActiveElement } from "../../../core/dom/focus";
import { createPendingMenuKeys } from "../../../core/dom/pending-keys";
import { createSubmenuLoader, hasNestedItems, MenuSubmenuApi } from "./loader";
import { eventsFrom, onTopLayerClose, showInTopLayer, type EventsFrom } from "../../../core/dom/layer";

import { setHTML } from "../../../core/dom/html";

/** The scroll listener: on the capture phase, to hear panels scroll too; passive. */
const SCROLL_LISTENER: AddEventListenerOptions = { capture: true, passive: true };

/**
 * Adds controller functionality to the menu component
 * Manages state, rendering, positioning, and event handling
 *
 * @param config - Menu configuration
 * @returns Component enhancer with menu controller functionality
 */
const withController =
  (config: MenuInternalConfig, getComponent: () => MenuComponent) =>
  // Generic, so the accumulated pipeline type survives (see #109).
  <C extends MenuFeatureHost>(
    component: C,
  ): C & { menu: MenuControllerApi; submenu: MenuSubmenuApi } => {
  // There used to be a `if (!component.element)` guard here, warning and
  // returning the component untouched. withElement runs before this in the
  // only pipe that calls it, so it could not fire -- and it made the return
  // type a union of enhanced and not, which collapsed to C and erased this
  // feature from the pipeline type. The host type requires the element.
  const tasks = createMenuTasks();

  // Nested menus are a lazy chunk: a menu without nested items never
  // loads it, and one with them starts the load now, so it is normally there
  // before the menu opens. Until then `submenu` queues what the user does.
  const loader = createSubmenuLoader(config, component);
  const submenu = loader.api;
  if (hasNestedItems(config.items)) loader.load();

  // A top-layer menu renders next to its opener as a popover="manual"
  // element. Manual, not auto: the menu's own dismissal stays the one that
  // decides -- outside click with the opener exempt, Escape closing a
  // submenu before the menu, one menu open at a time -- and a submenu, a
  // popover beside its parent rather than inside it, cannot light-dismiss it.
  const topLayer = config.layer === "top";
  // What an open() or a close() still has to do. The later call cancels the
  // earlier one's: a menu closed before it was shown never is, and one opened
  // again while it fades stays in the document.
  type Timer = ReturnType<typeof tasks.setTimeout>;
  let showTimer: Timer = null;
  let focusTimer: Timer = null;
  let focusRequest: (() => void) | undefined;
  let hideTimer: Timer = null;
  let removeTimer: Timer = null;
  let initialTimer: Timer = null;
  let initialObserver: MutationObserver | undefined;
  // Which events came after open(). The click or the key press that opened
  // the menu is still on its way up to the document when the dismiss
  // listeners are added: it is not a request to dismiss the menu, nor a key
  // for it to handle. Every later one is, the first task's included.
  let from: EventsFrom | undefined;

  // As the listbox of a combobox, options need ids the combobox can point at
  // with aria-activedescendant, and nothing inside may take focus from it
  const listbox = config.listbox === true;
  // Every item ripples on a press, a combobox option too. Server-rendered items
  // gain the ripple when the browser creates the live component.
  const ripple = config.ripple !== false &&
    typeof component.element.ownerDocument.defaultView?.PointerEvent === "function" ? createRipple() : null;
  const itemClass = component.getClass("menu__item");
  const chosenClass = component.getClass("menu__item--chosen");
  let choosing: HTMLElement | null = null;
  let renderAfterExit = false;
  const clearChosen = (container: HTMLElement): NodeListOf<HTMLElement> => {
    const chosen = container.querySelectorAll<HTMLElement>(`.${chosenClass}`);
    for (const item of chosen) item.classList.remove(chosenClass);
    return chosen;
  };
  // Listeners each item element carries, so a rebuild releases them instead of
  // accumulating them on detached nodes (#2081).
  const itemListeners = new WeakMap<HTMLElement, Array<() => void>>();
  const trackItemListener = (
    el: HTMLElement,
    type: string,
    listener: EventListener,
    options?: boolean | AddEventListenerOptions,
  ): void => {
    el.addEventListener(type, listener, options);
    let offs = itemListeners.get(el);
    if (!offs) {
      offs = [];
      itemListeners.set(el, offs);
    }
    offs.push(() => el.removeEventListener(type, listener, options));
  };
  const releaseItemListeners = (container: HTMLElement): void => {
    for (const item of container.querySelectorAll<HTMLElement>(`.${itemClass}`)) {
      const offs = itemListeners.get(item);
      if (!offs) continue;
      for (const off of offs) off();
      itemListeners.delete(item);
    }
  };
  const unmountRipples = (container: HTMLElement): void => {
    if (!ripple) return;
    for (const item of container.querySelectorAll<HTMLElement>(`.${itemClass}`)) ripple.unmount(item);
  };
  const optionIdPrefix = `${component.getClass("menu")}-${Math.random().toString(36).slice(2, 9)}`;
  if (listbox) {
    // Pressing an option would otherwise move focus off the combobox
    component.element.addEventListener("mousedown", (e: MouseEvent) => e.preventDefault());
  }

  // Initialize state
  const state = {
    visible: config.visible || false,
    items: config.items || [],
    position: config.position,
    selectedItemId: null as string | null,
    activeItemIndex: -1,
    component,
  };

  // A menu that carries a selection marks it on the item itself: role menuitem
  // has no aria-selected for assistive technology to announce, while
  // menuitemradio requires aria-checked (WAI-ARIA 1.2) -- the check Material
  // shows beside a chosen menu item's label
  // (m3.material.io/components/menus/specs, selected state). Only the level
  // (root menu or submenu) that holds the selection marks its choice items as
  // menuitemradio; levels without the selection stay menuitem, submenu openers
  // stay menuitem, and a listbox keeps option with aria-selected. A root
  // configured for radio items keeps its role before the first choice.
  const levelContainsSelected = (items: readonly MenuContent[], itemId: string | null): boolean =>
    Boolean(itemId) && items.some((entry) => !("type" in entry) && !entry.hasSubmenu && entry.id === itemId);

  const itemRole = (items: readonly MenuContent[] = state.items): string =>
    ((config.radioItems && items === state.items) || levelContainsSelected(items, state.selectedItemId)
      ? "menuitemradio" : "menuitem");
  /** Where a listbox says which option is chosen, and a menu which item is checked. */
  const checkedAttribute = listbox ? "aria-selected" : "aria-checked";

  // Create event helpers
  const eventHelpers = {
    // Generic over the payload, so a caller's data is part of the returned
    // type. Declared as a plain Record it was erased, and the callers had to
    // cast their own data back in.
    triggerEvent<TData extends Record<string, unknown>>(
      eventName: string,
      data: TData = {} as TData,
      originalEvent?: Event,
    ) {
      const eventData = {
        menu: getComponent(),
        ...data,
        originalEvent,
        preventDefault: () => {
          eventData.defaultPrevented = true;
        },
        defaultPrevented: false,
      };

      component.emit(eventName, eventData);
      return eventData;
    },
  };

  /**
   * The opener the opener feature resolved, through the component's own
   * accessor: one resolution for the events, the ARIA state and the
   * placement, including an opener given later to setOpener().
   */
  const getOpenerElement = (): HTMLElement | null => getComponent().getOpener() ?? null;

  let anchorPoint: { x: number; y: number } | undefined;
  let pointFocus: HTMLElement | undefined;
  let closingFocus: Element | null = null;
  let pending: { opener: HTMLElement | null; keys: ReturnType<typeof createPendingMenuKeys>; page: boolean } | undefined;
  let inertOnExit = false;
  const takeOpeningKeys = () => {
    const keys = pending?.keys.take();
    pending = undefined;
    return keys;
  };

  /** Positions from the current point or opener. */
  const reposition = (): void => {
    const opener = getOpenerElement();
    if (pending && opener !== pending.opener) takeOpeningKeys();
    if (opener || anchorPoint) component.position?.positionMenu(opener ?? component.element, anchorPoint);
  };

  /**
   * Creates a DOM element for a menu item
   */
  const createMenuItem = (
    item: MenuItem,
    index: number,
    role = itemRole(),
    isHorizontal = component.element.classList.contains(component.getClass("menu--horizontal")),
  ): HTMLElement => {
    const itemElement = document.createElement("li");

    itemElement.className = itemClass;
    if (listbox) {
      itemElement.setAttribute("role", "option");
      itemElement.id = `${optionIdPrefix}-option-${index}`;
    } else {
      // A submenu's opener is a menuitem with a popup, not a radio: it opens a
      // level, it is not one of the choices.
      itemElement.setAttribute("role", item.hasSubmenu ? "menuitem" : role);
      itemElement.setAttribute("tabindex", "-1"); // Set to -1 by default, will update when needed
    }
    itemElement.setAttribute("data-id", item.id);
    itemElement.setAttribute("data-index", index.toString());

    if (item.disabled) {
      itemElement.classList.add(`${itemClass}--disabled`);
      itemElement.setAttribute("aria-disabled", "true");
    } else {
      itemElement.setAttribute("aria-disabled", "false");
    }

    // The check belongs to whichever level (root menu or submenu) carries the
    // selection and to the items that are choices: levels without the selection
    // stay menuitem, and so does the item that opens a submenu.
    if (listbox || (role === "menuitemradio" && !item.hasSubmenu)) {
      if (item.id === state.selectedItemId) {
        itemElement.classList.add(`${itemClass}--selected`);
        itemElement.setAttribute(checkedAttribute, "true");
      } else {
        itemElement.setAttribute(checkedAttribute, "false");
      }
    }

    if (item.hasSubmenu) {
      itemElement.classList.add(`${itemClass}--submenu`);
      itemElement.setAttribute("aria-haspopup", "true");
      itemElement.setAttribute("aria-expanded", "false");
    }

    // Create content container for flexible layout
    const contentContainer = document.createElement("span");
    contentContainer.className = `${component.getClass("menu__item-content")}`;

    // The leading check is a slot on every item, selected or not, so the
    // labels share one inline start. The glyph is painted only on the
    // selected item.
    if (config.selectedIndicator === "check") {
      const mark = document.createElement("span");
      mark.className = `${component.getClass("menu__item-check")}`;
      mark.setAttribute("aria-hidden", "true");
      contentContainer.appendChild(mark);
    }

    // Add icon if provided
    const hasText = Boolean(item.text.trim());
    if (item.icon) {
      const iconElement = document.createElement("span");
      iconElement.className = `${component.getClass("menu__item-icon")}`;
      if (item.iconDirectional) iconElement.classList.add(component.getClass("icon--directional"));
      // The item's name is its text. The icon is decorative beside that text.
      // An item with no text keeps the icon, so the svg can still name it.
      if (hasText) iconElement.setAttribute("aria-hidden", "true");
      setHTML(iconElement, item.icon);
      contentContainer.appendChild(iconElement);
      if (isHorizontal && !hasText) itemElement.classList.add(`${itemClass}--icon-only`);
    }

    // Add text (horizontal icon-only items omit the empty text node so padding stays symmetric)
    if (!isHorizontal || hasText || !item.icon) {
      const textElement = document.createElement("span");
      textElement.className = `${component.getClass("menu__item-text")}`;
      textElement.textContent = item.text;

      if (item.supportingText) {
        // A label and a line under it: the two stack, so they go in their own
        // box rather than beside the icon and the trailing text
        const labelElement = document.createElement("span");
        labelElement.className = `${component.getClass("menu__item-label")}`;
        const supportingElement = document.createElement("span");
        supportingElement.className = `${component.getClass(
          "menu__item-supporting",
        )}`;
        supportingElement.textContent = item.supportingText;
        labelElement.appendChild(textElement);
        labelElement.appendChild(supportingElement);
        contentContainer.appendChild(labelElement);
      } else {
        contentContainer.appendChild(textElement);
      }
    }

    // Add trailing icon if provided. The M3 menus anatomy places it between
    // the label and the trailing text, before any end mark
    // (m3.material.io/components/menus/specs, anatomy: the trailing icon
    // precedes the trailing text).
    if (item.trailingIcon) {
      const trailingElement = document.createElement("span");
      trailingElement.className = `${component.getClass("menu__item-trailing-icon")}`;
      if (item.trailingIconDirectional) trailingElement.classList.add(component.getClass("icon--directional"));
      // Decorative beside the item's text, like the leading icon. An item with
      // no text keeps the icon, so the svg can still name it.
      if (item.text.trim()) trailingElement.setAttribute("aria-hidden", "true");
      setHTML(trailingElement, item.trailingIcon);
      contentContainer.appendChild(trailingElement);
    }

    // Add shortcut if provided
    if (item.shortcut) {
      const shortcutElement = document.createElement("span");
      shortcutElement.className = `${component.getClass("menu__item-shortcut")}`;
      shortcutElement.textContent = item.shortcut;
      contentContainer.appendChild(shortcutElement);
    }

    const target = document.createElement("span");
    target.className = component.getClass("menu__item-target");
    target.setAttribute("aria-hidden", "true");
    itemElement.append(target, contentContainer);

    // Add event listeners, tracked so a rebuild can release them (#2081)
    if (!item.disabled) {
      ripple?.mount(itemElement);
      // Mouse events
      trackItemListener(itemElement, "click", (e) =>
        handleItemClick(e as MouseEvent | KeyboardEvent, item, index),
      );

      // Additional keyboard event handler for accessibility
      trackItemListener(itemElement, "keydown", (e) => {
        const ke = e as KeyboardEvent;
        if (ke.key === "Enter" || ke.key === " ") {
          ke.preventDefault();
          if (!ke.repeat) handleItemClick(ke, item, index);
        }
      });

      // Focus handling
      trackItemListener(itemElement, "focus", () => {
        state.activeItemIndex = index;
      });

      if (item.hasSubmenu && config.openSubmenuOnHover) {
        // Use submenu feature for hover handling
        trackItemListener(itemElement, "mouseenter", () => {
          submenu.handleSubmenuHover(item, index, itemElement);
        });

        // handleSubmenuLeave takes no parameters -- the event was being
        // passed and silently discarded.
        trackItemListener(itemElement, "mouseleave", () => {
          submenu.handleSubmenuLeave();
        });
      }
    }

    return itemElement;
  };

  /**
   * Creates a DOM element for a menu divider
   */
  const createDivider = (divider: MenuDivider, index: number): HTMLElement => {
    const dividerElement = document.createElement("li");
    dividerElement.className = `${component.getClass("menu__divider")}`;
    dividerElement.setAttribute("role", "separator");
    dividerElement.setAttribute("data-index", index.toString());

    if (divider.id) {
      dividerElement.setAttribute("id", divider.id);
    }

    return dividerElement;
  };

  const createSectionLabel = (
    item: { text: string; id?: string },
    index: number,
  ): HTMLElement => {
    const labelEl = document.createElement("li");
    labelEl.className = `${component.getClass("menu__section-label")}`;
    labelEl.setAttribute("role", "presentation");
    labelEl.setAttribute("data-index", index.toString());
    if (item.id) labelEl.id = item.id;
    labelEl.textContent = item.text;
    return labelEl;
  };

  /**
   * Renders the menu items
   */
  const renderMenuItems = (): void => {
    const menuList = document.createElement("ul");
    menuList.className = `${component.getClass("menu__list")}`;
    // As a listbox popup the list is the listbox; as a menu the outer surface
    // already carries role="menu" (matching submenus), so the inner list is
    // presentational and exposes a single menu role.
    menuList.setAttribute("role", listbox ? "listbox" : "none");
    if (listbox) menuList.id = `${optionIdPrefix}-listbox`;

    // A gap separates groups rather than drawing a line across one surface, so
    // the items on either side of it go into their own list. Everything else
    // stays a flat list, which is what the standard menu has always been.
    // Groups are presentational: the items inside keep their menuitem role and
    // their index into state.items, so focus order and item lookup are
    // untouched by the nesting.
    let target: HTMLElement = menuList;

    const startGroup = (): void => {
      const group = document.createElement("li");
      group.className = `${component.getClass("menu__group")}`;
      group.setAttribute("role", "none");

      const list = document.createElement("ul");
      list.setAttribute("role", "none");
      group.appendChild(list);
      menuList.appendChild(group);
      target = list;
    };

    const hasGaps = state.items.some(
      (item) => "type" in item && item.type === "gap",
    );
    if (hasGaps) startGroup();

    state.items.forEach((item, index) => {
      if ("type" in item && item.type === "gap") {
        // The space between groups is the group's own margin, so the gap
        // itself needs no element
        startGroup();
      } else if ("type" in item && item.type === "divider") {
        target.appendChild(createDivider(item, index));
      } else if ("type" in item && item.type === "section-label") {
        target.appendChild(createSectionLabel(item, index));
      } else {
        target.appendChild(createMenuItem(item as MenuItem, index));
      }
    });

    releaseItemListeners(component.element);
    unmountRipples(component.element);
    component.element.replaceChildren();
    component.element.appendChild(menuList);
  };

  /**
   * Find a menu item by its ID in the items array
   */
  const findItemById = (id: string): MenuItem | null => {
    // Search in top-level items
    for (const item of state.items) {
      if ("id" in item && item.id === id) {
        return item as MenuItem;
      }

      // Search in submenu items
      if ("submenu" in item && Array.isArray((item as MenuItem).submenu)) {
        for (const subItem of (item as MenuItem).submenu ?? []) {
          if ("id" in subItem && subItem.id === id) {
            return subItem as MenuItem;
          }
        }
      }
    }

    return null;
  };

  // What the keyboard handlers call for nested menus. The facade's methods
  // are stable, so handlers set up before the feature arrives still reach it.
  const submenuActions = {
    closeSubmenu: submenu.closeSubmenu,
    handleSubmenuClick: submenu.handleSubmenuClick,
    handleNestedSubmenuClick: submenu.handleNestedSubmenuClick,
  };

  /**
   * Handles click on a menu item
   */
  const handleItemClick = (
    e: MouseEvent | KeyboardEvent,
    item: MenuItem,
    index: number,
  ): void => {
    e.preventDefault();
    e.stopPropagation();

    // Don't process if disabled
    if (item.disabled) return;

    if (item.hasSubmenu) {
      // Delegate to submenu feature
      submenu.handleSubmenuClick(
        item,
        index,
        e.currentTarget as HTMLElement,
      );
      return;
    }

    const previousChoice = choosing;
    choosing = listbox ? null : e.currentTarget as HTMLElement;
    try {
      const selectEvent = eventHelpers.triggerEvent("select", {
        item,
        itemId: item.id,
        // The <m-menu> element's field
        value: item.id,
        itemData: item.data,
      }, e);
      if (config.closeOnSelect && !selectEvent.defaultPrevented) closeMenu(e, true);
    } finally {
      choosing = previousChoice;
    }
  };

  /**
   * Updates the selected state of menu items
   * @param itemId - The ID of the item to mark as selected, or null to clear selection
   */
  const updateSelectedState = (itemId: string | null): void => {
    // Also update state
    state.selectedItemId = itemId;

    const itemSelector = `.${component.getClass("menu__item")}`;
    const selectedClass = `${component.getClass("menu__item--selected")}`;
    const containers: HTMLElement[] = [
      component.element,
      ...(component.submenu ? component.submenu.getActiveSubmenus().map((entry) => entry.element) : []),
    ];

    for (const container of containers) {
      const menuItems = container.querySelectorAll(itemSelector) as NodeListOf<HTMLElement>;
      const levelHasSelection = Boolean(itemId) && [...menuItems].some(
        (item) => !item.hasAttribute("aria-haspopup") && item.getAttribute("data-id") === itemId,
      );

      const radioLevel = (config.radioItems && container === component.element) || levelHasSelection;

      // Update selected state for each item at this menu level
      menuItems.forEach((item) => {
        // An item that opens a submenu is a menuitem with a popup, never a
        // radio, and it is not one of the choices.
        const opens = item.hasAttribute("aria-haspopup");
        const selected = !opens && item.getAttribute("data-id") === itemId;

        item.classList.toggle(selectedClass, selected);
        // A listbox's options keep aria-selected; a menu or submenu level's
        // items are menuitemradio on a radio level and menuitem otherwise.
        if (!listbox) item.setAttribute("role", opens || !radioLevel ? "menuitem" : "menuitemradio");
        if (listbox || (radioLevel && !opens)) item.setAttribute(checkedAttribute, String(selected));
        else item.removeAttribute(checkedAttribute);
      });
    }
  };

  // What the registry closes when another menu opens. Focus is not restored to
  // this opener: the pointer or the key has already moved to the new one.
  const registryEntry = {
    close: (event?: Event) => closeMenu(event, false),
  };

  const mountMenu = (): void => {
    if (component.element.parentNode) return;
    // A top-layer menu belongs to its opener's tree. Other menus use the
    // caller's container, or the body when no container was supplied.
    const opener = topLayer ? getOpenerElement() : null;
    if (opener?.parentNode) opener.after(component.element);
    else (config.container || document.body).appendChild(component.element);
  };

  const listenForDismissal = (): void => {
    from?.stop();
    from = eventsFrom(component.element);
    if (config.closeOnClickOutside) document.addEventListener("click", handleDocumentClick);
    if (config.closeOnEscape && !listbox) document.addEventListener("keydown", handleDocumentKeydown);
  };

  const followOpener = (): void => {
    window.addEventListener("resize", handleWindowResize, { passive: true });
    window.addEventListener("scroll", handleWindowScroll, SCROLL_LISTENER);
  };

  const stopInitialMount = (): void => {
    tasks.clearTimeout(initialTimer);
    initialObserver?.disconnect();
    initialObserver = undefined;
  };

  const finishSelectionExit = (): void => {
    for (const item of clearChosen(component.element)) {
      // A reopened menu may reuse the same item before its old wave expires.
      if (ripple && item.querySelector(`.${component.getClass("ripple-wave")}`)) {
        ripple.unmount(item);
        ripple.mount(item);
      }
    }
    if (renderAfterExit) {
      renderAfterExit = false;
      renderMenuItems();
    }
  };

  const markSelectionExit = (choice: HTMLElement): void => {
    const mark = (item: HTMLElement): void => {
      // A select listener can replace the root's items synchronously.
      const current = item.isConnected ? item
        : Array.from(component.element.querySelectorAll<HTMLElement>(`.${itemClass}`))
          .find(next => next.dataset.id === item.dataset.id);
      current?.classList.add(chosenClass);
    };
    mark(choice);
    const branch = submenu.getActiveSubmenus();
    const level = branch.findIndex(({ element }) => element.contains(choice));
    for (const { menuItem } of branch.slice(0, level + 1)) mark(menuItem);
  };

  const requestFocus = (type: "keyboard" | "mouse", event: Event | undefined, origin: Element | null | undefined) => {
    const element = component.element;
    const doc = element.ownerDocument;
    const attempt = () => {
      if (focusRequest !== attempt) return;
      if (origin !== undefined) {
        const focused = deepActiveElement(doc);
        // Removing the origin leaves focus on the body or nowhere. That is not a move.
        const moved = focused !== origin &&
          (origin?.isConnected !== false || (focused && focused !== doc.body));
        if (moved && !focusWithin(config, element, focused)) {
          takeOpeningKeys();
          focusRequest = undefined;
          return;
        }
      }
      // A panel may be laid out but inert until its entrance finishes.
      if (type === "keyboard" && (element.closest("[inert]") ||
          element.checkVisibility?.({ visibilityProperty: true }) === false)) {
        tasks.requestAnimationFrame(attempt);
        return;
      }
      const keys = takeOpeningKeys() ?? config.takePendingKeys?.();
      const retry = component.keyboard?.handleInitialFocus(element, type, event);
      const ownsFocus = () => focusRequest === attempt && element.contains(deepActiveElement(doc));
      const replay = () => {
        if (keys?.length && ownsFocus()) component.keyboard?.replayKeys(element, keys, ownsFocus);
        if (focusRequest === attempt) focusRequest = undefined;
      };
      if (retry) tasks.requestAnimationFrame(() => {
        if (focusRequest === attempt) {
          retry();
          replay();
        }
      });
      else replay();
    };
    focusRequest = attempt;
  };

  /**
   * Opens the menu
   * @param {Event} [event] - Optional event that triggered the open
   * @param {'mouse'|'keyboard'} [interactionType='mouse'] - Type of interaction that triggered the open
   */
  const openMenu = (
    event?: Event,
    interactionType?: "mouse" | "keyboard",
    point?: { x: number; y: number },
  ): void => {
    if (tasks.destroyed) return;
    const changedAnchor = point !== undefined || anchorPoint !== undefined;
    anchorPoint = point;
    if (state.visible) {
      if (changedAnchor) reposition();
      if (point && !listbox && event instanceof KeyboardEvent) {
        const focused = deepActiveElement(component.element.ownerDocument);
        if (focused !== component.element && component.element.contains(focused)) return;
        tasks.clearTimeout(focusTimer);
        requestFocus("keyboard", event, focused);
        if (!showTimer) focusRequest?.();
      }
      return;
    }

    // Work out how the menu was opened when the caller does not say. It
    // decides where focus lands, and `toggle` already read the event this
    // way, so opening with a key through `open` behaved like a mouse.
    if (!interactionType) {
      if (event instanceof KeyboardEvent) interactionType = "keyboard";
      else interactionType = "mouse";
    }

    // A menu button's menu is dismissed when interaction moves outside it, so
    // only one is open at a time. This closes whichever was open, whether it
    // was opened by pointer, by key or by code.
    menuOpened(registryEntry, event);

    const doc = component.element.ownerDocument;
    const focusOrigin = !listbox && (interactionType === "keyboard" || point) ? deepActiveElement(doc) : undefined;
    const opener = getOpenerElement();
    pointFocus = undefined;
    if (point) {
      const active = focusOrigin as HTMLElement | null | undefined;
      const target = (event?.composedPath()[0] ?? event?.target) as Element | undefined;
      const control = target?.closest?.("button,a[href],input,select,textarea,[tabindex]") as HTMLElement | null | undefined;
      if (opener && control?.focus && holdContains(opener, control)) pointFocus = control;
      else if (opener && active?.focus && holdContains(opener, active)) pointFocus = active;
    }

    // Open from here on. A close still on its way out is abandoned.
    if (!listbox) requestFocus(interactionType, event, focusOrigin);
    state.visible = true;
    finishSelectionExit();
    if (config.takePendingKeys || inertOnExit) component.element.inert = false;
    inertOnExit = false;
    tasks.clearTimeout(hideTimer);
    tasks.clearTimeout(removeTimer);

    listenForDismissal();

    config.prepareSurface?.(component.element);
    // Step 1: Add the menu to the DOM if it's not already there with initial hidden state
    if (!component.element.parentNode) {
      // Apply explicit initial styling to ensure it doesn't flash
      component.element.classList.remove(
        `${component.getClass("menu--visible")}`,
      );
      component.element.setAttribute("aria-hidden", "true");
      component.element.style.transform = "scaleY(0)";
      component.element.style.opacity = "0";

      mountMenu();
    }
    if (topLayer) showInTopLayer(component.element, { kind: "popover-manual" });

    // A selected row can survive until finishSelectionExit renders the refill.
    const page = closingFocus?.isConnected === false && (focusOrigin === closingFocus || focusOrigin === doc.body);
    const target = page ? doc.body : focusOrigin;
    if (interactionType === "keyboard" && !config.takePendingKeys && target instanceof HTMLElement &&
        (page || (opener && holdContains(opener, target)))) {
      const keys = createPendingMenuKeys(target, (dismissal) => {
        if (dismissal instanceof FocusEvent && dismissal.relatedTarget instanceof Node &&
            focusWithin(config, component.element, dismissal.relatedTarget)) {
          takeOpeningKeys();
          return;
        }
        closeMenu(dismissal, dismissal instanceof KeyboardEvent && dismissal.key === "Escape");
      }, { cancelOnPointerDown: false, getPopup: () => component.element, openingEvent: event, closeOnEscape: !page || config.closeOnEscape });
      pending = { opener, keys, page };
      keys.start();
    }

    // Step 2: Use a small delay to ensure DOM operations are complete
    showTimer = tasks.setTimeout(() => {
      // Position the menu now that it's in the DOM
      reposition();

      // Set attributes for accessibility
      component.element.setAttribute("aria-hidden", "false");

      // Remove the inline styles we added
      component.element.style.transform = "";
      component.element.style.opacity = "";

      // Force a reflow before adding the visible class
      void component.element.getBoundingClientRect();

      // Add visible class to start the CSS transition
      component.element.classList.add(`${component.getClass("menu--visible")}`);

      // The side and the cap are applied. `open` already fired, before this
      // delay, and stays there. The select scrolls its active option now,
      // against the menu that was just placed.
      // @internal Not a MenuEvents member, same as "submenu-opened": a name
      // the string listener accepts, and not part of the public event type.
      component.emit("positioned", { menu: getComponent(), originalEvent: event });

      showTimer = null;
      if (focusRequest && state.visible) focusTimer = tasks.setTimeout(focusRequest, 100);

      followOpener();
    }, 20); // Short delay for browser to process

    // Trigger event. It cannot be cancelled: the menu is open.
    component.emit("open", { menu: getComponent(), originalEvent: event });
  };

  /**
   * Closes the menu
   * @param {Event} [event] - Optional event that triggered the close
   * @param {boolean} [restoreFocus=true] - Whether to restore focus to the opener element
   */
  const closeMenu = (event?: Event, restoreFocus: boolean = true): void => {
    // A closed menu stays as it is, and emits nothing. It closes once,
    // whichever of its dismissals comes first: an outside click also blurs
    // the opener, and each used to close it
    if (!state.visible) return;

    if (anchorPoint && restoreFocus) {
      const active = deepActiveElement();
      const opener = getOpenerElement();
      if (active && active !== component.element.ownerDocument.body &&
          !focusWithin(config, component.element, active) &&
          !(opener && holdContains(opener, active)) &&
          !submenu.getActiveSubmenus().some(surface => focusWithin(config, surface.element, active))) {
        restoreFocus = false;
      }
    }

    // Closed from here on. An open that had not shown the surface yet never
    // does.
    state.visible = false;
    if (choosing) markSelectionExit(choosing);
    // Tab from the opener must skip the surface while its exit still paints.
    if ((pending || config.takePendingKeys) && !restoreFocus && event instanceof KeyboardEvent && event.key === "Tab") {
      component.element.inert = true;
      inertOnExit = true;
    }
    takeOpeningKeys();
    stopInitialMount();
    tasks.clearTimeout(showTimer);
    tasks.clearTimeout(focusTimer);
    focusTimer = null;
    focusRequest = undefined;

    menuClosed(registryEntry);

    // Emit pre-close event for other features to react
    component.emit("menu-closing", { event, restoreFocus });

    // Close any open submenu first using the submenu feature
    submenu.closeAllSubmenus();

    // Remove document events
    from?.stop();
    document.removeEventListener("click", handleDocumentClick);
    document.removeEventListener("keydown", handleDocumentKeydown);
    window.removeEventListener("resize", handleWindowResize);
    window.removeEventListener("scroll", handleWindowScroll, SCROLL_LISTENER);

    // The menu is closed: say so before returning. The class and the removal
    // follow.
    const focused = deepActiveElement(component.element.ownerDocument);
    closingFocus = component.element.contains(focused) ? focused : null;
    try {
      component.emit("close", {
        menu: getComponent(),
        restoreFocus,
        focusTarget: pointFocus,
        originalEvent: event,
      });
    } finally {
      closingFocus = null;
    }
    // A `close` listener may have opened it again
    if (state.visible) return;

    hideTimer = tasks.setTimeout(() => {
      // Set attributes
      component.element.setAttribute("aria-hidden", "true");
      component.element.classList.remove(
        `${component.getClass("menu--visible")}`,
      );

      // Remove from DOM after animation completes. Removing a popover takes it
      // out of the top layer, with no toggle event.
      removeTimer = tasks.setTimeout(() => {
        if (component.element.parentNode && !state.visible) {
          component.element.parentNode.removeChild(component.element);
        }
        finishSelectionExit();
      }, 300); // Match the animation duration in CSS
    }, 50);
  };

  /**
   * Toggles the menu
   */
  const toggleMenu = (
    event?: Event,
    interactionType?: "mouse" | "keyboard",
  ): void => {
    if (state.visible) {
      closeMenu(event);
    } else {
      // Determine interaction type from event
      if (event) {
        if (event instanceof KeyboardEvent) {
          interactionType = "keyboard";
        } else if (event instanceof MouseEvent) {
          interactionType = "mouse";
        }
      }
      openMenu(event, interactionType);
    }
  };

  /**
   * Handles document click
   */
  const handleDocumentClick = (e: MouseEvent): void => {
    // The click that opened the menu
    if (from && !from.after(e)) return;

    // Don't close if clicked inside menu
    if (eventWithin(config, component.element, e)) {
      return;
    }

    // Check if clicked on opener element
    const opener = getOpenerElement();
    if (opener && eventWithin(config, opener, e)) {
      return;
    }

    // Don't close if clicked inside a submenu
    if (submenu.hasOpenSubmenu()) {
      for (const open of submenu.getActiveSubmenus()) {
        if (eventWithin(config, open.element, e)) {
          return;
        }
      }
    }

    // Close menu
    closeMenu(e, false);
  };

  /**
   * Handles document keydown
   */
  const handleDocumentKeydown = (e: KeyboardEvent): void => {
    if (pending?.page) return;
    // The key press that opened the menu
    if (from && !from.after(e)) return;

    // Check if the event target is already inside the menu or submenu
    const isTargetInsideMenu = eventWithin(config, component.element, e);
    const isTargetInsideSubmenu =
      submenu.hasOpenSubmenu() &&
      submenu
        .getActiveSubmenus()
        .some((s) => eventWithin(config, s.element, e));

    // If the event target is inside the menu/submenu, the dedicated menu keydown handler
    // will already process it, so we only need to handle Escape here
    if (state.visible) {
      if (isTargetInsideMenu) {
        // The menu has its own keydown handler, so only Escape is left here
        if (e.key === "Escape") {
          e.preventDefault();
          closeMenu(e, true);
        }
      } else if (isTargetInsideSubmenu) {
        // A submenu has no handler of its own: its keys arrive here, and the
        // handler works out which menu they belong to from the event target.
        // This branch used to stop at Escape, so an arrow inside a submenu
        // fell through to the main menu and moved focus there.
        component.keyboard?.handleMenuKeydown(e, state, {
          closeMenu,
          findItemById,
          ...submenuActions,
        });
      } else {
        // If target is outside menu, but menu is open, handle all keyboard navigation
        component.keyboard?.handleMenuKeydown(e, state, {
          closeMenu,
          findItemById,
          ...submenuActions,
        });
      }
    }
  };

  /**
   * Handles window resize
   */
  const handleWindowResize = (): void => {
    if (state.visible) {
      if (config.closeOnResize) {
        // Close menu on resize (better UX for select components)
        closeMenu(undefined, true);
      } else {
        // Reposition menu on resize (default behavior)
        reposition();
      }
    }
  };

  /**
   * Follows the opener as the page or any panel around it scrolls: element
   * scroll events do not bubble, so the listener is on the capture phase
   * The menu's own list scrolling is not a reason to move it.
   */
  const handleWindowScroll = (event?: Event): void => {
    if (event?.composedPath().includes(component.element)) return;
    if (state.visible) {
      // Use requestAnimationFrame to optimize scroll performance
      tasks.requestAnimationFrame(() => {
        // Reposition the main menu to stay attached to opener when scrolling
        reposition();
      });
    }
  };

  /** A startup open uses the normal mount and registry without an entrance or focus move. */
  const initMenu = (): void => {
    if (!state.visible) return;
    const opener = getOpenerElement();
    if (!opener) return;
    const parent = component.element.parentNode ?? (topLayer ? opener.parentNode : config.container);
    // A server-rendered element already has its surface mounted. Its
    // stand-in opener is detached when the author supplied no anchor.
    if ((!config.onInitialMount && !opener.isConnected) || (parent && !parent.isConnected)) {
      if (!initialObserver && typeof MutationObserver !== "undefined") {
        // No layout reads while the opener or its mount is detached. Stop
        // watching as soon as it connects, or the caller closes the menu.
        initialObserver = new MutationObserver(initMenu);
        initialObserver.observe(document, { childList: true, subtree: true });
        for (const node of [opener, parent]) {
          const root = node?.getRootNode();
          if (root && root !== document) initialObserver.observe(root, { childList: true, subtree: true });
        }
      }
      return;
    }
    stopInitialMount();

    menuOpened(registryEntry);
    // Closing the previous menu can run a caller's close listener.
    if (tasks.destroyed || !state.visible) return;

    component.element.classList.add(component.getClass("menu--visible"));
    mountMenu();
    if (topLayer) showInTopLayer(component.element, { kind: "popover-manual" });
    reposition();
    if (!listbox) opener.setAttribute("aria-expanded", "true");
    listenForDismissal();
    followOpener();
  };

  // Handle create-menu-items events for submenu feature
  component.on(
    "create-menu-items",
    // The payload submenu.ts emits: a submenu's items, where to put them, and
    // a callback taking just the created element.
    (event: {
      items: MenuContent[];
      container: HTMLElement;
      level?: number;
      onItemCreated?: (element: HTMLElement) => void;
    }) => {
    const { items, container, onItemCreated } = event;

    items.forEach((item, index) => {
      let element;
      if ("type" in item && item.type === "gap") {
        // Submenus are a single surface; a gap there is spacing
        element = document.createElement("li");
        element.className = `${component.getClass("menu__gap")}`;
        element.setAttribute("role", "none");
      } else if ("type" in item && item.type === "divider") {
        element = createDivider(item, index);
      } else if ("type" in item && item.type === "section-label") {
        element = createSectionLabel(item, index);
      } else {
        // Only the level that holds the selection marks its choices as
        // menuitemradio; submenus without the selection stay menuitem.
        element = createMenuItem(
          item as MenuItem,
          index,
          itemRole(items),
          container.closest(`.${component.getClass("menu--horizontal")}`) !== null,
        );
      }
      container.appendChild(element);
      if (onItemCreated) {
        onItemCreated(element);
      }
    });
  });

  component.on("remove-menu-items", ({ container }: { container: HTMLElement }) => {
    clearChosen(container);
    releaseItemListeners(container);
    unmountRipples(container);
  });

  // The element and keyboard feature already exist at this pipe stage. Render
  // the same initial tree in the browser and on the server, including tab stops.
  renderMenuItems();
  // A listbox leaves focus and keyboard handling with its combobox.
  if (!listbox) {
    component.keyboard?.setupKeyboardHandlers(component.element, state, {
      closeMenu,
      findItemById,
      ...submenuActions,
    });
  }

  // Let the caller attach the opener or place the menu before the layout read.
  if (state.visible) {
    if (config.onInitialMount) config.onInitialMount(initMenu);
    else initialTimer = tasks.setTimeout(initMenu, 0);
  }

  // Something other than the menu took it out of the top layer: close, so
  // the state and the `close` event follow
  const stopLayerClose = topLayer
    ? onTopLayerClose(component.element, () => closeMenu(undefined, false))
    : null;

  // Register with lifecycle if available
  if (component.lifecycle) {
    const originalDestroy = component.lifecycle.destroy || (() => {});
    component.lifecycle.destroy = () => {
      if (tasks.destroyed) return;
      takeOpeningKeys();
      stopInitialMount();
      focusRequest = undefined;
      tasks.destroy();
      stopLayerClose?.();
      state.visible = false;
      // A menu destroyed while open must not stay the registered one
      menuClosed(registryEntry);

      // Clean up document events
      from?.stop();
      document.removeEventListener("click", handleDocumentClick);
      document.removeEventListener("keydown", handleDocumentKeydown);
      window.removeEventListener("resize", handleWindowResize);
      window.removeEventListener("scroll", handleWindowScroll, SCROLL_LISTENER);

      // The submenu feature cleaned up after the controller when it was part
      // of the pipe; it still does. A load still in flight is dropped.
      loader.destroy();
      clearChosen(component.element);
      releaseItemListeners(component.element);
      unmountRipples(component.element);

      originalDestroy.call(component.lifecycle);
    };
  }

  // Return enhanced component
  return {
    ...component,
    submenu,
    menu: {
      reposition,
      openAt: (x, y, event) => {
        if (Number.isFinite(x) && Number.isFinite(y)) openMenu(event, undefined, { x, y });
      },
      open: (event?: Event, interactionType?: "mouse" | "keyboard") => {
        // Left undefined so openMenu can read the event; defaulting here fed
        // it "mouse" whatever opened the menu
        openMenu(event, interactionType);
        return component;
      },

      close: (event?: Event, restoreFocus = true) => {
        closeMenu(event, restoreFocus);
        return component;
      },

      toggle: (event?: Event, interactionType?: "mouse" | "keyboard") => {
        toggleMenu(event, interactionType);
        return component;
      },

      isOpen: () => state.visible,

      setItems: (items: MenuContent[]) => {
        state.items = items;
        if (hasNestedItems(items)) loader.load();
        // Keep the chosen row and its wave in the retiring surface even if
        // an element's declared items change in response to its select event.
        if (!state.visible && component.element.querySelector(`.${chosenClass}`)) {
          renderAfterExit = true;
        } else renderMenuItems();
        return component;
      },

      getItems: () => state.items,

      setPosition: (position: MenuPosition) => {
        state.position = position;
        if (state.visible) {
          reposition();
        }
        return component;
      },

      getPosition: () => state.position,

      setSelected: (itemId: string | null) => {
        updateSelectedState(itemId);
        return component;
      },

      getSelected: () => state.selectedItemId,
    },
  };
};

export default withController;
