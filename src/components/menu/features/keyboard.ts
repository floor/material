// src/components/menu/features/keyboard.ts

import { createMenuTasks } from "./tasks";
import { activeElementOf, deepActiveElement } from "../../../core/dom/focus";
import { effectiveZoom } from "../../../core/dom/zoom";
import {
  KeyboardActions,
  KeyboardMenuState,
  MenuFeatureHost,
  MenuItem,
} from "../types";

/**
 * Keyboard navigation handler for menus
 * Manages focus management and keyboard interactions for accessibility
 */
export const createKeyboardNavigation = (component: MenuFeatureHost) => {
  const tasks = createMenuTasks();

  // Track tab navigation state
  let isTabNavigation = false;

  // Typeahead search state
  let typeaheadBuffer = "";
  let lastTypedAt = 0;
  let typeaheadTimeout: ReturnType<typeof setTimeout> | null = null;
  const TYPEAHEAD_DELAY = 500; // Reset buffer after 500ms of no typing

  let tabTimeout: ReturnType<typeof setTimeout> | null = null;
  const handleTabKey = (e: KeyboardEvent) => {
    isTabNavigation = e.key === "Tab";
    tasks.clearTimeout(tabTimeout);
    tabTimeout = tasks.setTimeout(() => { isTabNavigation = false; }, 100);
  };
  document.addEventListener("keydown", handleTabKey);
  const handlers = new Map<HTMLElement, (e: KeyboardEvent) => void>();
  const removeKeyboardHandlers = (element: HTMLElement) => {
    const handler = handlers.get(element);
    if (handler) element.removeEventListener("keydown", handler);
    handlers.delete(element);
  };
  const destroy = () => {
    tasks.destroy();
    document.removeEventListener("keydown", handleTabKey);
    handlers.forEach((_, element) => removeKeyboardHandlers(element));
    resetTypeahead();
    isTabNavigation = false;
    tabTimeout = null;
  };

  /**
   * Gets all focusable elements in the document
   * Useful for Tab navigation management
   */
  const getFocusableElements = (): HTMLElement[] => {
    // Query all potentially focusable elements
    const focusableElementsString =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const elements = document.querySelectorAll(
      focusableElementsString,
    ) as NodeListOf<HTMLElement>;

    // Convert to array and filter out hidden elements
    return Array.from(elements).filter((element) => {
      return (
        element.offsetParent !== null && !element.classList.contains("hidden")
      );
    });
  };

  /**
   * The item that opened a submenu. A submenu records the id of that item and
   * its own depth, so the item can be found one level up. This used to come
   * from `state.activeSubmenuItem`, which the controller's state never had.
   */
  const parentItemOf = (menuElement: HTMLElement): HTMLElement | null => {
    const parentId = menuElement.getAttribute("data-parent-item");
    if (!parentId) return null;
    const level = parseInt(menuElement.getAttribute("data-level") || "1", 10);
    // Submenus live on document.body, or beside a top-layer menu in its own
    // tree, so they are found from this submenu's root — but only this menu's. Matching on level alone returned the first submenu at
    // that level on the page, which with two menus open is the wrong one.
    const owner = component.element.id;
    const scope =
      level <= 1
        ? component.element
        : Array.from((menuElement.getRootNode() as ParentNode).querySelectorAll<HTMLElement>(
            `.${component.getClass("menu--submenu")}`
          )).find((candidate) =>
            (!owner || candidate.getAttribute("data-owner") === owner) &&
            candidate.getAttribute("data-level") === String(level - 1)
          );
    // Falling back to `document` was the same defect in miniature: it searched
    // every menu on the page for the parent item.
    return Array.from((scope ?? component.element).querySelectorAll<HTMLElement>(
      `.${component.getClass("menu__item")}`
    )).find((candidate) => candidate.getAttribute("data-id") === parentId) ?? null;
  };

  /**
   * Every item in a menu, disabled ones included. A disabled item can take
   * focus and be read out, it just cannot be chosen
   * (m3.material.io menu accessibility, "Interactability"), so it belongs in
   * the set focus moves through. An item that is not rendered (display: none,
   * its own or an ancestor's) cannot take focus, so it is not a stop: the
   * browser's own checkVisibility decides, and a DOM without it (a browser
   * older than the ones README supports) keeps every item, which is how the
   * keyboard behaved before.
   */
  const menuItems = (menuElement: HTMLElement): HTMLElement[] =>
    (Array.from(
      menuElement.querySelectorAll(`.${component.getClass("menu__item")}`)
    ) as HTMLElement[]).filter((item) => item.checkVisibility?.() !== false);

  /**
   * Focuses an element inside the menu without scrolling the ancestors that
   * hold the menu: in an explicit container, a native focus scroll moves the
   * container and drags the menu with it, over its opener (measured: 120 to 40
   * on open, 0 to 259 with the menu at the container's top). The menu's own
   * list scrolls instead, only when the element is outside the list's box, so
   * a keyboard move still reveals an item a capped menu had scrolled away.
   */
  const listOf = (menuElement: HTMLElement): HTMLElement =>
    menuElement.querySelector<HTMLElement>(`.${component.getClass("menu__list")}`) ?? menuElement;

  /**
   * Whether the menu lives in an explicit container rather than the body. A
   * container's focus scroll moves the container and the menu with it; the
   * body and top-layer paths keep the browser's own behaviour, which they had
   * before this change.
   */
  const inContainer = (menuElement: HTMLElement): boolean => {
    // A top-layer menu keeps the browser's own focus behaviour whatever its
    // parent: it is inserted next to its opener, so a nested opener's host is
    // its parentElement and would read as an explicit container. The popover
    // attribute is the marker — `:popover-open` is not asked of `matches()`,
    // which throws on it in a DOM without the popover API (JSDOM 26).
    if (menuElement.hasAttribute("popover")) return false;
    const parent = menuElement.parentElement;
    return !!parent && parent !== document.body && parent !== document.documentElement;
  };

  const focusInMenu = (element: HTMLElement, menuElement: HTMLElement): void => {
    if (!inContainer(menuElement)) {
      element.focus();
      return;
    }
    element.focus({ preventScroll: true });
    const list = listOf(menuElement);
    const listRect = list.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    // The rects are in the viewport's pixels, scrollTop in the list's own:
    // under a CSS zoom a 0.7-scaled list needs the distance divided back.
    const zoom = effectiveZoom(list);
    if (rect.top < listRect.top) list.scrollTop -= (listRect.top - rect.top) / zoom;
    else if (rect.bottom > listRect.bottom) list.scrollTop += (rect.bottom - listRect.bottom) / zoom;
  };

  /**
   * Resets the typeahead search buffer
   */
  const resetTypeahead = (): void => {
    typeaheadBuffer = "";
    if (typeaheadTimeout) {
      tasks.clearTimeout(typeaheadTimeout);
      typeaheadTimeout = null;
    }
  };

  /**
   * Sets up initial focus within the menu
   * @param menuElement - The menu element to set focus within
   * @param interactionType - How the menu was opened: a key focuses an item,
   *   a pointer the surface
   * @param openingEvent - The event the menu opened on, when there was one
   */
  const handleInitialFocus = (
    menuElement: HTMLElement,
    interactionType: "keyboard" | "mouse",
    openingEvent?: Event,
  ): (() => void) | undefined => {
    // Reset typeahead when menu opens
    resetTypeahead();

    const items = menuItems(menuElement);

    // The opening event is the intent: ArrowUp opens on the last item, as the
    // menu button pattern asks, and every other open takes the first. The last
    // item focus can reach skips a disabled one; when every item is disabled
    // the last still takes focus, because the menu leaves focus nowhere
    // otherwise.
    const last = openingEvent instanceof KeyboardEvent &&
      (openingEvent.key === "ArrowUp" || openingEvent.key === "Up");
    const target = last
      ? [...items].reverse().find(
          (item) => !item.classList.contains(component.getClass("menu__item--disabled")),
        ) ?? items[items.length - 1]
      : items[0];

    // Set one tab stop: the item focus is about to land on
    items.forEach((item) => item.setAttribute("tabindex", "-1"));
    target?.setAttribute("tabindex", "0");

    // An arrow may have moved focus before the opening timer ran. The menu
    // contains itself, so the root is not an item. Submenus live beside the
    // root menu, and focus in a shadow root must be read there.
    const focused = activeElementOf(menuElement);
    if (focused !== menuElement && menuElement.contains(focused) ||
      focused?.closest(`.${component.getClass("menu--submenu")}`)?.getAttribute("data-owner") === menuElement.id) return;

    // Opened with a key: focus an item, which is what the spec asks for and
    // what a person navigating by key expects to see marked
    // (m3.material.io menu accessibility, "Initial focus").
    if (interactionType === "keyboard" && target) {
      const before = deepActiveElement();
      const beforeInRoot = activeElementOf(target);
      focusInMenu(target, menuElement);
      if (activeElementOf(target) === target) return;
      return () => {
        if (menuElement.contains(target) && activeElementOf(target) === beforeInRoot && deepActiveElement() === before) {
          focusInMenu(target, menuElement);
        }
      };
    }

    // Opened with a pointer: focus the menu itself. Focus is still inside
    // the menu, so Escape works and a screen reader announces it, but no
    // item is marked, and the first arrow press then lands on the first
    // item rather than stepping past it to the second.
    menuElement.setAttribute("tabindex", "-1");
    if (inContainer(menuElement)) menuElement.focus({ preventScroll: true });
    else menuElement.focus();
    return undefined;
  };

  /**
   * Handles keydown events on the menu or submenu
   */
  const handleMenuKeydown = (
    e: KeyboardEvent,
    state: KeyboardMenuState,
    actions: KeyboardActions,
  ): void => {
    // Which menu the key belongs to is read from the element the event came
    // from. It used to come from `state.activeSubmenu`, a field the
    // controller's state never had, so every key was handled against the
    // root menu: an arrow inside a submenu looked for the focused item among
    // the root's items, found nothing, and jumped to the root's first item.
    const target = e.target as HTMLElement | null;
    const targetMenu = (target?.closest?.(`.${component.getClass("menu")}`) ??
      null) as HTMLElement | null;
    const menuElement = targetMenu ?? component.element;
    const isSubmenu =
      !!targetMenu &&
      targetMenu.classList.contains(component.getClass("menu--submenu"));

    // Focus moves through every item, disabled ones included
    const items = menuItems(menuElement);

    if (items.length === 0) return;

    // Find the currently focused item
    const focusedElement = activeElementOf(menuElement) as HTMLElement;
    let focusedItemIndex = -1;

    if (focusedElement && items.includes(focusedElement)) {
      focusedItemIndex = items.indexOf(focusedElement);
    }

    // Simplified focus function
    const focusItem = (index: number) => {
      if (items[index]) {
        focusInMenu(items[index], menuElement);
      }
    };

    // Handle typeahead search for printable characters
    if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();

      // Queued letters carry their original gap even when replay runs at once.
      if (e.timeStamp - lastTypedAt >= TYPEAHEAD_DELAY) typeaheadBuffer = "";
      lastTypedAt = e.timeStamp;
      typeaheadBuffer += e.key.toLowerCase();

      // Clear existing timeout
      if (typeaheadTimeout) {
        tasks.clearTimeout(typeaheadTimeout);
      }

      // Set timeout to reset buffer
      typeaheadTimeout = tasks.setTimeout(() => {
        typeaheadBuffer = "";
        typeaheadTimeout = null;
      }, TYPEAHEAD_DELAY);

      // Find matching item
      const matchIndex = items.findIndex((item) => {
        const textElement = item.querySelector(
          `.${component.getClass("menu__item-text")}`,
        );
        const text = textElement?.textContent?.toLowerCase() || "";
        return text.startsWith(typeaheadBuffer);
      });

      if (matchIndex !== -1) {
        focusItem(matchIndex);
      } else if (typeaheadBuffer.length > 1) {
        // If no match with multiple chars, try just the last character
        const lastChar = typeaheadBuffer.slice(-1);
        const singleCharMatch = items.findIndex((item) => {
          const textElement = item.querySelector(
            `.${component.getClass("menu__item-text")}`,
          );
          const text = textElement?.textContent?.toLowerCase() || "";
          return text.startsWith(lastChar);
        });

        if (singleCharMatch !== -1) {
          typeaheadBuffer = lastChar; // Reset buffer to just this char
          focusItem(singleCharMatch);
        }
      }

      return;
    }

    const isHorizontal = !isSubmenu && menuElement.classList.contains(`${component.getClass("menu--horizontal")}`);
    const moveFocus = (delta: 1 | -1): void => {
      if (focusedItemIndex < 0) {
        focusItem(delta > 0 ? 0 : items.length - 1);
      } else {
        focusItem((focusedItemIndex + delta + items.length) % items.length);
      }
    };
    const isRtl = isHorizontal && typeof getComputedStyle === "function" && getComputedStyle(menuElement).direction === "rtl";

    switch (e.key) {
      case "ArrowDown":
      case "Down":
        e.preventDefault();
        e.stopPropagation();
        if (isHorizontal) {
          if (
            focusedItemIndex >= 0 &&
            items[focusedItemIndex].classList.contains(`${component.getClass("menu__item--submenu")}`) &&
            !items[focusedItemIndex].classList.contains(`${component.getClass("menu__item--disabled")}`)
          ) {
            const itemElement = items[focusedItemIndex];
            const itemIndex = parseInt(itemElement.getAttribute("data-index") ?? "0", 10);
            actions.handleSubmenuClick?.(state.items[itemIndex] as MenuItem, itemIndex, itemElement);
          }
          break;
        }
        moveFocus(1);
        break;

      case "ArrowUp":
      case "Up":
        e.preventDefault();
        e.stopPropagation();
        if (!isHorizontal) moveFocus(-1);
        break;

      case "Home":
        e.preventDefault();
        e.stopPropagation();
        focusItem(0);
        break;

      case "End":
        e.preventDefault();
        e.stopPropagation();
        focusItem(items.length - 1);
        break;

      case "Enter":
      case " ":
        e.preventDefault();
        e.stopPropagation();
        // A key held from the opener must not choose the first item.
        if (!e.repeat && focusedItemIndex >= 0) {
          items[focusedItemIndex].click();
        }
        break;

      case "ArrowRight":
      case "Right":
        e.preventDefault();
        e.stopPropagation();
        if (isHorizontal) {
          moveFocus(isRtl ? -1 : 1);
          break;
        }
        if (isSubmenu) {
          // In a submenu, right arrow opens nested submenus
          if (
            focusedItemIndex >= 0 &&
            items[focusedItemIndex].classList.contains(
              `${component.getClass("menu__item--submenu")}`,
            ) &&
            // A disabled item does not open its submenu, as a click does not
            !items[focusedItemIndex].classList.contains(
              `${component.getClass("menu__item--disabled")}`,
            )
          ) {
            const itemElement = items[focusedItemIndex];
            const itemIndex = parseInt(
              itemElement.getAttribute("data-index") ?? "0",
              10,
            );
            // The submenu's own items, live from the item it was opened with:
            // `setItems` may have replaced the menu's top-level list since.
            const itemData = state.items[itemIndex] as MenuItem;
            if (itemData?.submenu) {
              actions.handleNestedSubmenuClick?.(
                itemData,
                itemIndex,
                itemElement,
              );
            }
          }
        } else {
          // In main menu, right arrow opens a submenu
          if (
            focusedItemIndex >= 0 &&
            items[focusedItemIndex].classList.contains(
              `${component.getClass("menu__item--submenu")}`,
            ) &&
            // A disabled item does not open its submenu, as a click does not
            !items[focusedItemIndex].classList.contains(
              `${component.getClass("menu__item--disabled")}`,
            )
          ) {
            // Get the correct menu item data
            const itemElement = items[focusedItemIndex];
            const itemIndex = parseInt(
              itemElement.getAttribute("data-index") ?? "0",
              10,
            );
            const itemData = state.items[itemIndex] as MenuItem;

            // Open submenu
            actions.handleSubmenuClick?.(itemData, itemIndex, itemElement);
          }
        }
        break;

      case "ArrowLeft":
      case "Left":
        e.preventDefault();
        e.stopPropagation();
        if (isHorizontal) {
          moveFocus(isRtl ? 1 : -1);
          break;
        }
        if (isSubmenu) {
          // In a submenu, left arrow returns to the parent menu
          {
            const parentItem = parentItemOf(menuElement);
            const currentLevel = parseInt(
              menuElement.getAttribute("data-level") || "1",
              10,
            );
            actions.closeSubmenu?.(currentLevel);
            if (parentItem) parentItem.focus();
          }
        }
        break;

      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        if (isSubmenu) {
          // In a submenu, Escape closes just that submenu and goes back to
          // the item that opened it
          {
            const parentItem = parentItemOf(menuElement);
            const currentLevel = parseInt(
              menuElement.getAttribute("data-level") || "1",
              10,
            );
            actions.closeSubmenu?.(currentLevel);
            if (parentItem) parentItem.focus();
          }
        } else {
          // In main menu, Escape closes the entire menu and restores focus to opener
          actions.closeMenu(e, true);
        }
        break;

      case "Tab":
        // Clear typeahead buffer when closing
        typeaheadBuffer = "";
        if (typeaheadTimeout) {
          tasks.clearTimeout(typeaheadTimeout);
          typeaheadTimeout = null;
        }

        // Close the menu when tabbing out and move focus to next focusable element
        e.preventDefault();

        // Find the opener element
        const openerElement = component.opener?.getOpener?.();

        // Always close the menu
        actions.closeMenu(e, true); // Pass true to restore focus to opener

        // If we want to move to the next/previous focusable element after the opener:
        if (openerElement) {
          // Let the browser focus the opener first (happens because we passed true above)
          // Then we can optionally set a timeout to move to next element
          tasks.setTimeout(() => {
            // Optional: If you want to move focus to next/prev element after restoring to opener
            if (e.shiftKey) {
              // For shift+tab, we could let natural tabbing continue from the opener
            } else {
              // For tab, we could programmatically focus the next element
              const focusableElements = getFocusableElements();
              const openerIndex = focusableElements.indexOf(openerElement);
              if (
                openerIndex >= 0 &&
                openerIndex < focusableElements.length - 1
              ) {
                focusableElements[openerIndex + 1].focus();
              }
            }
          }, 0);
        }
        break;
    }
  };

  /**
   * Set up keydown handler for a menu element
   */
  const setupKeyboardHandlers = (
    menuElement: HTMLElement,
    state: KeyboardMenuState,
    actions: KeyboardActions,
  ) => {
    if (tasks.destroyed) return;
    removeKeyboardHandlers(menuElement);
    // Make all menu items focusable via keyboard navigation
    const items = menuElement.querySelectorAll(
      `.${component.getClass("menu__item")}:not(.${component.getClass(
        "menu__item--disabled",
      )})`,
    ) as NodeListOf<HTMLElement>;
    items.forEach((item) => {
      item.tabIndex = -1;
    });

    // Set first item as focusable
    if (items.length > 0) {
      items[0].tabIndex = 0;
    }

    const handler = (e: KeyboardEvent) => handleMenuKeydown(e, state, actions);
    handlers.set(menuElement, handler);
    menuElement.addEventListener("keydown", handler);
  };

  /**
   * Checks if current interaction is tab navigation
   */
  const isTabNavigationActive = () => isTabNavigation;

  // Return the public API
  return {
    destroy,
    removeKeyboardHandlers,
    handleInitialFocus,
    replayKeys(menuElement: HTMLElement, keys: readonly KeyboardEvent[], ownsFocus: () => boolean): void {
      const handler = handlers.get(menuElement);
      if (handler) keys.every(event => {
        handler(event);
        return ownsFocus();
      });
    },
    handleMenuKeydown,
    setupKeyboardHandlers,
    isTabNavigationActive,
    getFocusableElements,
    resetTypeahead,
  };
};

/**
 * Adds keyboard navigation functionality to the menu component
 *
 * @param config - Menu configuration
 * @returns Component enhancer with keyboard navigation functionality
 */
const withKeyboard =
  () =>
  // Generic, so the accumulated pipeline type survives (see #109).
  <C extends MenuFeatureHost>(component: C) => {
  if (!component.element) {
    return component;
  }

  // Create keyboard navigation controller
  const keyboard = createKeyboardNavigation(component);

  if (component.lifecycle) {
    const originalDestroy = component.lifecycle.destroy;
    component.lifecycle.destroy = () => {
      keyboard.destroy();
      originalDestroy.call(component.lifecycle);
    };
  }

  // Return enhanced component
  return {
    ...component,
    keyboard,
  };
};

export default withKeyboard;
