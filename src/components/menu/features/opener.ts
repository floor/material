// src/components/menu/features/opener.ts

import { createMenuTasks } from "./tasks";
import { bindContextOpener } from "./context-opener";
import {
  MenuConfig,
  MenuFeatureHost,
  MenuIconButtonOpener,
  MenuOpenerApi,
  OpenerComponent,
  OpenerTarget,
} from "../types";
import { focusWithin } from "./layer";
import { setHTML } from "../../../core/dom/html";

/**
 * A component used as the menu opener. It is resolved by its element,
 * getElement() or input, and follows the menu's open state when it can.
 */
// OpenerComponent and OpenerTarget moved to ../types, so MenuOpenerApi
// there can name them.

/**
 * Adds opener functionality to menu component
 * Manages the relationship between menu and its opener element
 *
 * @param config - Menu configuration
 * @returns Component enhancer with opener management functionality
 */
const withOpener =
  (config: MenuConfig) =>
  // Generic, so the accumulated pipeline type survives (see #109).
  <C extends MenuFeatureHost>(component: C): C & { opener: MenuOpenerApi } => {
  // There used to be a `if (!component.element)` guard here, warning and
  // returning the component untouched. withElement runs before this in the
  // only pipe that calls it, so it could not fire -- and it made the return
  // type a union of enhanced and not, which collapsed to C and erased this
  // feature from the pipeline type. The host type requires the element.
  const tasks = createMenuTasks();
  let disposeContext: (() => void) | undefined;
  let restoreFocusFrame: number | null = null;
  let blurTimer: ReturnType<typeof setTimeout> | null = null;

  const cancelRestoreFocus = (): void => {
    tasks.cancelAnimationFrame(restoreFocusFrame);
    restoreFocusFrame = null;
  };
  const cancelBlurTimer = (): void => {
    tasks.clearTimeout(blurTimer);
    blurTimer = null;
  };

  // The keyboard feature already tracks Tab navigation for its handlers; the
  // same key press decides whether focus returns to the opener.
  const isTabNavigationActive = (): boolean =>
    component.keyboard?.isTabNavigationActive?.() ?? false;

  // Track opener state
  const state = {
    openerElement: null as HTMLElement | null,
    openerComponent: null as OpenerComponent | null,
    ownedOpener: null as HTMLButtonElement | null,
    activeClass: "", // Store the appropriate active class based on element type
  };

  const isIconButtonOpener = (opener: OpenerTarget): opener is MenuIconButtonOpener =>
    typeof opener === "object" && opener !== null && "kind" in opener && opener.kind === "icon-button";

  const createOwnedIconButton = (descriptor: MenuIconButtonOpener): HTMLButtonElement => {
    if (!(descriptor.mount instanceof HTMLElement)) {
      throw new Error("Menu icon-button opener requires a mount HTMLElement");
    }
    const label = typeof descriptor.label === "string" ? descriptor.label.trim() : "";
    if (!label) {
      throw new Error("Menu icon-button opener requires a non-empty accessible label");
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = [
      component.getClass("menu__opener"),
      component.getClass("menu__opener--icon-button"),
      component.getClass(
        config.variant !== "baseline" && config.color === "vibrant"
          ? "menu__opener--vibrant"
          : "menu__opener--standard",
      ),
      descriptor.selected ? component.getClass("menu__opener--selected") : null,
    ]
      .filter(Boolean)
      .join(" ");
    button.setAttribute("aria-label", label);
    button.disabled = Boolean(descriptor.disabled);
    if (descriptor.icon) {
      const iconSpan = document.createElement("span");
      iconSpan.className = component.getClass("menu__opener-icon");
      iconSpan.setAttribute("aria-hidden", "true");
      setHTML(iconSpan, descriptor.icon);
      button.append(iconSpan);
    }
    descriptor.mount.append(button);
    return button;
  };

  /**
   * Resolves the opener element from string, direct reference, component, or owned descriptor
   * Handles components with element property, components with getElement() method,
   * or DOM elements directly
   */
  const resolveOpener = (
    opener: OpenerTarget,
  ): { element: HTMLElement | null; component: OpenerComponent | null; owned: boolean } => {
    if (!opener) return { element: null, component: null, owned: false };

    if (isIconButtonOpener(opener)) {
      return { element: createOwnedIconButton(opener), component: null, owned: true };
    }

    // Handle string selector
    if (typeof opener === "string") {
      const element = document.querySelector(opener);
      if (!element) {
        console.warn(`Menu opener not found: ${opener}`);
        return { element: null, component: null, owned: false };
      }
      return { element: element as HTMLElement, component: null, owned: false };
    }

    // Handle component with element property (most common case)
    if (typeof opener === "object" && opener !== null) {
      // Case 1: Component with element property
      if ("element" in opener && opener.element instanceof HTMLElement) {
        return { element: opener.element, component: opener, owned: false };
      }

      // Case 2: Component with getElement method
      if ("getElement" in opener && typeof opener.getElement === "function") {
        const element = opener.getElement();
        if (element instanceof HTMLElement) {
          return { element, component: opener, owned: false };
        }
      }

      // Case 3: Component with input property (like text field)
      if ("input" in opener && opener.input instanceof HTMLElement) {
        return { element: opener.input, component: opener, owned: false };
      }

      // Case 4: Direct HTML element
      if (opener instanceof HTMLElement) {
        return { element: opener, component: null, owned: false };
      }
    }

    console.warn("Invalid opener type:", opener);
    return { element: null, component: null, owned: false };
  };

  /**
   * Determine the appropriate active class based on element type
   */
  const determineActiveClass = (element: HTMLElement): string => {
    // Check if this is one of our component types
    const classPrefix = component.getClass("").split("-")[0];

    // Check element tag and classes to determine appropriate active class
    // An mtrl button keeps its pressed shape while its menu is open. Any other
    // <button> (a FAB, an icon button) is not a button component: the button's
    // pressed rule would reshape it, as it turned the FAB menu's FAB from 16 to
    // 8px corners and dropped its shadow, so it gets the generic class.
    if (element.tagName === "BUTTON" && element.classList.contains(`${classPrefix}-button`)) {
      return `${classPrefix}-button--active`;
    } else if (element.classList.contains(`${classPrefix}-chip`)) {
      return `${classPrefix}-chip--selected`;
    } else if (
      element.classList.contains(`${classPrefix}-text-field`) ||
      element.classList.contains(`${classPrefix}-select`)
    ) {
      return `${classPrefix}-text-field--focused`;
    } else {
      // Default active class for other elements
      return `${classPrefix}-menu__opener--active`;
    }
  };

  /**
   * Sets up opener click handler for toggling menu
   */
  const setupOpenerEvents = (openerData: {
    element: HTMLElement;
    component: OpenerComponent | null;
    owned?: boolean;
    syncLiveState?: boolean;
  }): void => {
    const { element: openerElement, component: openerComponent, owned = false, syncLiveState = false } = openerData;

    if (tasks.destroyed || !openerElement) return;

    // Remove previously attached event if any
    if (state.openerElement && state.openerElement !== openerElement) {
      cleanup();
    }

    // Store references
    state.openerElement = openerElement;
    state.openerComponent = openerComponent;
    state.ownedOpener = owned ? (openerElement as HTMLButtonElement) : null;

    // Determine the appropriate active class for this opener
    state.activeClass = determineActiveClass(openerElement);

    // When manualOpen is true, the opener is only used for positioning —
    // the consumer calls open()/close() themselves.
    if (!config.manualOpen) {
      disposeContext?.();
      if (config.contextMenu) {
        disposeContext = bindContextOpener(openerElement, (x, y, event) => component.menu?.openAt(x, y, event),
          () => !tasks.destroyed && state.openerElement === openerElement && openerElement.isConnected &&
            !openerElement.closest(":disabled,[inert],[hidden],[aria-disabled=true],dialog:not([open])"));
      } else {
        openerElement.addEventListener("click", handleOpenerClick);
        openerElement.addEventListener("keydown", handleOpenerKeydown);
      }

      // Add blur/focusout handler to close menu when opener loses focus
      openerElement.addEventListener("blur", handleOpenerBlur);
    }

    // A listbox popup belongs to a combobox, which carries its own ARIA
    if (config.listbox) return;

    // The opener carries what it opens. A toolbar builds its overflow button
    // with aria-haspopup="menu" already, so an existing value is kept rather
    // than replaced by a plain "true"; open and close keep aria-expanded and
    // the active state up to date from here.
    if (!openerElement.hasAttribute("aria-haspopup")) openerElement.setAttribute("aria-haspopup", "true");
    openerElement.setAttribute("aria-expanded", "false");

    // Get menu ID or generate one
    let menuId = component.element.id;
    if (!menuId) {
      menuId = `menu-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      component.element.id = menuId;
    }

    // Connect menu and opener with ARIA
    openerElement.setAttribute("aria-controls", menuId);
    syncMenuName(openerElement);

    // If the menu is already open while its opener is replaced, sync the live
    // expanded state, active class, and surface position to the new opener.
    // Skip during initial setup so `visible: true` menus wait for attachment.
    if (syncLiveState && component.menu?.isOpen()) {
      openerElement.setAttribute("aria-expanded", "true");
      setOpenerActive(true);
      component.menu.reposition();
    }
  };

  /**
   * Applies active visual state to opener
   */
  const setOpenerActive = (active: boolean): void => {
    if (!state.openerElement) return;

    // Case 1: Component with setActive method (like our button component)
    if (
      state.openerComponent &&
      typeof state.openerComponent.setActive === "function"
    ) {
      state.openerComponent.setActive(active);
      return;
    }

    // Case 2: Component with selected property (like our chip component)
    if (state.openerComponent && "selected" in state.openerComponent) {
      state.openerComponent.selected = active;
      return;
    }

    // Case 3: TextField component with focus/blur methods
    if (
      state.openerComponent &&
      typeof state.openerComponent.focus === "function" &&
      typeof state.openerComponent.blur === "function"
    ) {
      if (active) {
        state.openerComponent.focus();
      } else {
        state.openerComponent.blur();
      }
      return;
    }

    // Case 4: Standard DOM element fallback with classes
    if (state.openerElement.classList) {
      if (active) {
        state.openerElement.classList.add(state.activeClass);
      } else {
        state.openerElement.classList.remove(state.activeClass);
      }
    }
  };

  /**
   * Restores focus to the opener properly
   * Handles both component and element cases
   */
  const restoreFocusToOpener = (): void => {
    // Skip if we don't have a valid opener
    if (!state.openerElement) return;
    cancelRestoreFocus();

    // Case 1: Component with focus method
    const openerComponent = state.openerComponent;
    if (openerComponent && typeof openerComponent.focus === "function") {
      restoreFocusFrame = tasks.requestAnimationFrame(() => {
        restoreFocusFrame = null;
        openerComponent.focus!();
      });
      return;
    }

    // Case 2: Component with input that can be focused (like text field)
    if (
      openerComponent &&
      "input" in openerComponent &&
      openerComponent.input instanceof HTMLElement
    ) {
      const input = openerComponent.input;
      restoreFocusFrame = tasks.requestAnimationFrame(() => {
        restoreFocusFrame = null;
        input.focus();
      });
      return;
    }

    // Case 3: Default - focus the element directly
    const openerElement = state.openerElement;
    if (!openerElement) return;
    restoreFocusFrame = tasks.requestAnimationFrame(() => {
      restoreFocusFrame = null;
      openerElement.focus();
    });
  };

  const isOpenerDisabled = (): boolean => Boolean(state.ownedOpener?.disabled);

  /**
   * Handles opener element click
   */
  const handleOpenerClick = (e: MouseEvent): void => {
    if (isOpenerDisabled()) return;
    e.preventDefault();
    e.stopPropagation();

    // Toggle menu visibility with mouse interaction type
    if (component.menu) {
      const isOpen = component.menu.isOpen();

      if (isOpen) {
        component.menu.close(e);
      } else {
        component.menu.open(e, "mouse");
      }
    }
  };

  /**
   * Handles keyboard events on the opener element
   */
  const handleOpenerKeydown = (e: KeyboardEvent): void => {
    // Only handle events if we have a menu controller
    if (!component.menu || isOpenerDisabled()) return;

    // Determine if menu is currently open
    const isOpen = component.menu.isOpen();

    switch (e.key) {
      case "Enter":
      case " ": // Space
      case "ArrowDown":
      case "Down":
      case "ArrowUp":
      case "Up":
        // Prevent default browser behavior
        e.preventDefault();

        // Open menu if closed, with keyboard interaction type. Which item
        // takes focus follows the opening event: ArrowUp takes the last.
        if (!isOpen) {
          component.menu.open(e, "keyboard");
        }
        break;

      case "Escape":
        // Close the menu if it's open
        if (isOpen) {
          e.preventDefault();
          component.menu.close(e);
        }
        break;
    }
  };

  /**
   * Handles opener blur/focusout events
   */
  const handleOpenerBlur = (e: FocusEvent): void => {
    // Only handle events if we have a menu controller and menu is open
    if (!component.menu || !component.menu.isOpen()) return;

    // Get the related target (element receiving focus)
    const relatedTarget = e.relatedTarget as HTMLElement;

    // If this is tab navigation, always close the menu regardless of next focus target
    if (isTabNavigationActive()) {
      cancelBlurTimer();
      blurTimer = tasks.setTimeout(() => {
        blurTimer = null;
        // Verify menu is still open (may have been closed in the meantime)
        if (component.menu && component.menu.isOpen()) {
          // Close the menu but don't restore focus
          component.menu.close(e, false);
        }
      }, 10);
      return;
    }

    // For non-tab navigation (like mouse clicks):
    // Don't close if focus is moving to any of these:
    // 1. To the menu itself
    // 2. To a child of the menu
    // 3. To another menu button/opener
    if (relatedTarget) {
      // Check if focus moved to menu or its children
      if (focusWithin(config, component.element, relatedTarget)) {
        return;
      }

      // Check if focus moved to another menu button/opener (has aria-haspopup)
      if (
        relatedTarget.getAttribute("aria-haspopup") === "true" ||
        relatedTarget.closest('[aria-haspopup="true"]')
      ) {
        return;
      }
    }

    // Wait a brief moment to ensure we're not in the middle of another operation
    // This helps prevent conflicts with click handlers
    cancelBlurTimer();
    blurTimer = tasks.setTimeout(() => {
      blurTimer = null;
      // Verify menu is still open (may have been closed in the meantime)
      if (component.menu && component.menu.isOpen()) {
        // Close the menu but don't restore focus since focus has moved elsewhere
        component.menu.close(e, false);
      }
    }, 50);
  };

  /**
   * Removes event listeners from opener
   */
  const cleanup = (): void => {
    tasks.cancelAll();
    restoreFocusFrame = null;
    blurTimer = null;
    disposeContext?.();
    disposeContext = undefined;
    if (state.openerElement) {
      if (!config.manualOpen) {
        state.openerElement.removeEventListener("click", handleOpenerClick);
        state.openerElement.removeEventListener("keydown", handleOpenerKeydown);
        state.openerElement.removeEventListener("blur", handleOpenerBlur);
      }
      state.openerElement.removeAttribute("aria-haspopup");
      state.openerElement.removeAttribute("aria-expanded");
      state.openerElement.removeAttribute("aria-controls");

      // Clean up active state if present
      setOpenerActive(false);
    }

    if (state.ownedOpener) {
      state.ownedOpener.remove();
      state.ownedOpener = null;
    }

    // Reset state
    state.openerComponent = null;
    state.openerElement = null;
    state.activeClass = "";
  };

  let autoLabel: string | null = null;

  const openerName = (el: HTMLElement | null): string => {
    if (el) {
      const direct = el.getAttribute("aria-label")?.trim();
      if (direct) return direct;
      const text = el.textContent?.replace(/\s+/g, " ").trim();
      if (text) return text;
    }
    return "Menu";
  };

  const syncMenuName = (el: HTMLElement | null): void => {
    if (component.element.hasAttribute("aria-labelledby")) return;
    const current = component.element.getAttribute("aria-label");
    if (!current || current === autoLabel) {
      autoLabel = openerName(el);
      component.element.setAttribute("aria-label", autoLabel);
    }
  };

  // Initialize with provided opener
  const { element, component: openerComponent, owned } = resolveOpener(config.opener);
  if (element) setupOpenerEvents({ element, component: openerComponent, owned });
  else if (!config.listbox) syncMenuName(null);

  // Register with lifecycle if available
  if (component.lifecycle) {
    const originalDestroy = component.lifecycle.destroy || (() => {});
    component.lifecycle.destroy = () => {
      if (tasks.destroyed) return;
      tasks.destroy();
      cleanup();
      originalDestroy.call(component.lifecycle);
    };
  }

  // Listen for menu state changes to update opener
  component.on("open", () => {
    cancelRestoreFocus();
    cancelBlurTimer();
    if (state.openerElement && !config.listbox) {
      syncMenuName(state.openerElement);
      state.openerElement.setAttribute("aria-expanded", "true");
      setOpenerActive(true);
    }
  });

  component.on("close", (event: { restoreFocus?: boolean; focusTarget?: HTMLElement }) => {
    cancelBlurTimer();
    if (state.openerElement && !config.listbox) {
      // Always update ARIA attributes
      state.openerElement.setAttribute("aria-expanded", "false");
      setOpenerActive(false);

      // Handle focus restoration when requested
      if (event.restoreFocus && !isTabNavigationActive()) {
        if (event.focusTarget?.isConnected && event.focusTarget !== state.openerElement) event.focusTarget.focus({ preventScroll: true });
        else restoreFocusToOpener();
      }
    }
  });

  // Return enhanced component
  return {
    ...component,
    opener: {
      /**
       * Sets a new opener element
       * @param opener - New opener element, selector, or component
       * @returns Component for chaining
       */
      setOpener(opener: OpenerTarget) {
        if (tasks.destroyed) return component;
        const resolved = resolveOpener(opener);
        if (resolved.element) {
          setupOpenerEvents({ element: resolved.element, component: resolved.component, owned: resolved.owned, syncLiveState: true });
        }
        return component;
      },

      /**
       * Gets the current opener element
       * @returns Current opener element
       */
      getOpener() {
        return state.openerElement;
      },

      /**
       * Gets the current opener component if available
       * @returns Current opener component or null
       */
      getOpenerComponent() {
        return state.openerComponent;
      },

      /**
       * Sets the active state of the opener
       * @param active - Whether opener should appear active
       * @returns Component for chaining
       */
      setActive(active: boolean) {
        setOpenerActive(active);
        return component;
      },

      /**
       * Restores focus to the opener
       * @returns Component for chaining
       */
      focus() {
        restoreFocusToOpener();
        return component;
      },
    },
  };
};

export default withOpener;
