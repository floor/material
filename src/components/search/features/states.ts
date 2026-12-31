// src/components/search/features/states.ts

import type { SearchComponent } from "../types";
import {
  SearchConfig,
  SearchState,
  SearchStructure,
  SearchViewMode,
  SearchVariant,
} from "../types";
import {
  SEARCH_STATES,
  SEARCH_VIEW_MODES,
  SEARCH_CLASSES,
  SEARCH_ICONS,
} from "../constants";

import { PREFIX } from "../../../core/config";
import { paintNamedIcon } from "./structure";
import { hideFromTopLayer, showInTopLayer, onModalEscape, type ModalEscape } from "../../../core/dom/layer";
import { activeElementOf, deepActiveElement } from "../../../core/dom/focus";
import { effectiveZoom } from "../../../core/dom/zoom";
import { getCleanup, type CleanupScope } from "../../../core/compose/cleanup";
/**
 * Adds state management features to the search component
 * Handles bar ↔ view transitions per MD3 specifications
 *
 * @param config Search configuration
 * @returns Component enhancer with state management features
 */
/** What this feature reads off the component it is handed. */
interface StatesHost {
  element: HTMLElement;
  getClass: (name: string) => string;
  resources?: CleanupScope;
  structure?: SearchStructure;
  emit?: (event: string, data: unknown) => unknown;
}

export const withStates =
  (config: SearchConfig, getComponent: () => SearchComponent) =>
  // Generic, so the accumulated pipeline type survives to the features after
  // this one. A concrete parameter type would erase it — the defect fixed in
  // text field's withDensity (#109).
  <C extends StatesHost>(component: C) => {
  // Initialize state
  let currentState: SearchState = config.initialState || SEARCH_STATES.BAR;
  let currentViewMode: SearchViewMode =
    config.viewMode || SEARCH_VIEW_MODES.DOCKED;
  let currentVariant: SearchVariant = config.variant === "divided" ? "divided" : "contained";
  let isDisabled = config.disabled === true;
  let dockedExpansion = 0;
  let dockedScrim: HTMLElement | null = null;
  const resources = getCleanup(component);
  let focusFrame: number | null = null;
  const cancelPendingFocus = (): void => {
    if (focusFrame !== null) cancelAnimationFrame(focusFrame);
    focusFrame = null;
  };
  resources.add(cancelPendingFocus);
  // Both ways into the view focus the input on the next animation frame:
  // expanding from the bar, and being created open. A second request replaces
  // the first, so one frame is ever pending: the collapse that follows cancels
  // it, and a dismissed view does not take focus back.
  const focusInputNextFrame = (): void => {
    const input = component.structure?.input;
    if (!input) return;
    cancelPendingFocus();
    // Take the baseline after top-layer focus restoration. A later choice,
    // even in a different shadow root, wins over the planned input focus.
    const doc = input.ownerDocument;
    const focused = deepActiveElement(doc);
    const localFocus = activeElementOf(input);
    focusFrame = requestAnimationFrame(() => {
      focusFrame = null;
      const active = deepActiveElement(doc);
      // A closed outer root can hide a move within the search from the document.
      if (active && active !== doc.body && (active !== focused || activeElementOf(input) !== localFocus)) return;
      input.focus();
    });
  };

  // Helper to get prefixed class names
  const getClass = (className: string): string => {
    return component.getClass ? component.getClass(className) : className;
  };

  // The open view. It was in the page's flow, so a docked view pushed
  // the page down, and a full-screen search covered the page even collapsed.
  // Now the bar and its results show in the top layer together, over the bar's
  // place: docked under the bar's width over a scrim, full screen as a modal
  // surface. The root keeps the bar's height in the page meanwhile.
  const prefix = config.prefix ?? PREFIX;
  const property = (name: string) => `--${prefix}-search-${name}`;
  const place = (): void => {
    const surface = component.structure?.surface;
    if (!surface) return;
    const box = component.element.getBoundingClientRect();
    // The rect is in viewport pixels, while the fixed surface takes lengths
    // in its own zoomed space. Its zoom can differ from the bar's, and the
    // helper reads it across shadow boundaries on either path.
    const zoom = effectiveZoom(surface);
    surface.style.setProperty(property("top"), `${box.top / zoom}px`);
    surface.style.setProperty(property("left"), `${box.left / zoom}px`);
    surface.style.setProperty(property("width"), `${box.width / zoom}px`);
  };
  // A press on the scrim closes the docked view. A popover's backdrop is not
  // its own target, as a dialog's is: the press lands on whatever is under it,
  // which may not even take focus from the input, so it is caught here.
  const onOutside = (event: PointerEvent): void => {
    const surface = component.structure?.surface;
    if (surface && !event.composedPath().includes(surface)) collapseToBar(false);
  };
  // Escape on a full-screen view, from anywhere in it but the input (which
  // clears its text first), is a key press handled for the topmost open modal
  let escape: ModalEscape | undefined;
  // Set while the surface moves in or out of the top layer, and focus is put
  // back, so that focus does not reopen the view.
  let refocusing = false;
  // A full-screen view is a modal dialog, which ignores and inerts everything
  // outside it. The live region has to sit in that dialog to be announced.
  // Docked and the closed bar keep it on the root, where it already was.
  let pendingStatus: { text: string; frame: number } | null = null;
  const cancelPendingStatus = (): void => {
    if (pendingStatus) cancelAnimationFrame(pendingStatus.frame);
    pendingStatus = null;
  };
  resources.add(cancelPendingStatus);
  const placeStatus = (insideModal: boolean): void => {
    const status = component.structure?.status;
    const surface = component.structure?.surface;
    if (!status || !surface) return;
    const parent = insideModal ? surface : component.element;
    if (status.parentElement === parent) return;

    // The node can still be blank while a previous move's announcement is
    // pending. A count rendered since that move takes precedence.
    const currentText = status.textContent;
    const text = currentText || pendingStatus?.text;
    parent.append(status);
    cancelPendingStatus();
    if (!text || (!insideModal && currentText)) return;

    // Announce after the last move, once the node is in its final location.
    if (currentText) status.textContent = "";
    const frame = requestAnimationFrame(() => {
      pendingStatus = null;
      const structure = component.structure;
      if (!status.textContent && (structure?.input.value || structure?.suggestionsList?.childElementCount)) {
        status.textContent = text;
      }
    });
    pendingStatus = { text, frame };
  };
  const openSurface = (): void => {
    const surface = component.structure?.surface;
    if (!surface) return;
    const focused = activeElementOf(component.element);
    place();
    refocusing = true;
    if (currentViewMode === SEARCH_VIEW_MODES.FULLSCREEN) {
      // A real modal: the page is inert, and Escape is the dialog's cancel.
      placeStatus(true);
      surface.removeAttribute("role");
      surface.setAttribute("aria-label", component.structure?.input.getAttribute("aria-label") || "Search");
      showInTopLayer(surface, { kind: "modal" });
      escape?.stop();
      escape = onModalEscape(surface, () => collapseToBar());
    } else {
      placeStatus(false);
      if (!dockedScrim && surface.isConnected && typeof surface.showPopover === "function") {
        const scrim = surface.ownerDocument.createElement("div");
        scrim.setAttribute("data-search-scrim", "");
        scrim.setAttribute("aria-hidden", "true");
        scrim.inert = true;
        component.element.append(scrim);
        dockedScrim = scrim;
        resources.add(() => scrim.remove());
      }
      if (dockedScrim) showInTopLayer(dockedScrim, { kind: "popover-manual" });
      showInTopLayer(surface, { kind: "popover-manual" });
      document.addEventListener("pointerdown", onOutside, true);
    }
    // showModal() focuses the first control, the back button; the person was
    // typing.
    if (focused instanceof HTMLElement && surface.contains(focused) && activeElementOf(component.element) !== focused) {
      focused.focus({ preventScroll: true });
    }
    refocusing = false;
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
  };
  const closeSurface = (restoreFocus = true): void => {
    const surface = component.structure?.surface;
    if (!surface) return;
    // Leaving the top layer hides the surface for a moment, which drops focus:
    // it goes back to where it was, unless the view was dismissed from outside.
    const focused = activeElementOf(component.element);
    const hadFocus = focused instanceof HTMLElement && surface.contains(focused);
    refocusing = true;
    hideFromTopLayer(surface);
    if (dockedScrim) hideFromTopLayer(dockedScrim);
    placeStatus(false);
    // A closed popover is hidden, and the bar must show in the page.
    surface.removeAttribute("popover");
    surface.removeAttribute("aria-label");
    // Closed, the <dialog> is only the bar's box.
    surface.setAttribute("role", "none");
    const now = activeElementOf(component.element);
    if (hadFocus && restoreFocus && now !== focused) focused.focus({ preventScroll: true });
    else if (!restoreFocus && now instanceof HTMLElement && surface.contains(now)) now.blur();
    refocusing = false;
    window.removeEventListener("scroll", place, true);
    window.removeEventListener("resize", place);
    escape?.stop();
    document.removeEventListener("pointerdown", onOutside, true);
  };

  const beginPlacement = (): (() => void) | undefined => {
    const surface = component.structure?.surface;
    if (!surface || currentVariant !== "contained") return;
    surface.setAttribute("data-search-placing", "");
    return () => {
      // Commit the new padding before re-enabling focus-only transitions.
      void surface.offsetWidth;
      surface.removeAttribute("data-search-placing");
    };
  };

  /**
   * Transitions from bar state to view state
   */
  const expandToView = (): void => {
    if (isDisabled || refocusing) return;
    // An explicit docked expand supersedes a pending focus-exit close, even
    // when the view is still open and needs no transition or event.
    if (currentViewMode === SEARCH_VIEW_MODES.DOCKED) dockedExpansion++;
    if (currentState === SEARCH_STATES.VIEW) return;

    const element = component.element;
    const structure = component.structure;
    const endPlacement = beginPlacement();

    // Update state
    currentState = SEARCH_STATES.VIEW;

    // Update classes
    element.classList.remove(getClass(SEARCH_CLASSES.STATE_BAR));
    element.classList.add(getClass(SEARCH_CLASSES.STATE_VIEW));

    // Update leading icon to back arrow. The button keeps its own name.
    if (structure?.leadingIcon) {
      structure.leadingIcon.setAttribute("aria-label", "Go back");
      paintNamedIcon(structure.leadingIcon, SEARCH_ICONS.BACK);
    }

    openSurface();
    endPlacement?.();
    structure?.input.setAttribute("aria-expanded", "true");

    // Focus input after transition
    focusInputNextFrame();

    // Emit expand event
    if (component.emit) {
      component.emit("expand", {
        component: getComponent(),
        state: currentState,
        viewMode: currentViewMode,
      });
    }
  };

  /**
   * Transitions from view state to bar state
   */
  const collapseToBar = (restoreFocus = true): void => {
    if (currentState === SEARCH_STATES.BAR) {
      return;
    }

    const element = component.element;
    const structure = component.structure;
    const endPlacement = beginPlacement();

    // Update state
    currentState = SEARCH_STATES.BAR;
    cancelPendingFocus();
    cancelPendingStatus();

    // Update classes
    element.classList.remove(getClass(SEARCH_CLASSES.STATE_VIEW));
    element.classList.add(getClass(SEARCH_CLASSES.STATE_BAR));

    // Update leading icon to search icon. The button keeps its own name.
    if (structure?.leadingIcon) {
      structure.leadingIcon.setAttribute("aria-label", "Search");
      paintNamedIcon(structure.leadingIcon, config.leadingIcon || SEARCH_ICONS.SEARCH);
    }

    closeSurface(restoreFocus);
    endPlacement?.();
    structure?.input.setAttribute("aria-expanded", "false");
    structure?.input.removeAttribute("aria-activedescendant");
    if (structure?.status) structure.status.textContent = "";

    // Emit collapse event
    if (component.emit) {
      component.emit("collapse", {
        component: getComponent(),
        state: currentState,
        viewMode: currentViewMode,
      });
    }
  };

  /**
   * Sets the view mode (docked or fullscreen)
   */
  const setViewMode = (mode: SearchViewMode): void => {
    if (mode === currentViewMode) {
      return;
    }

    const element = component.element;

    // Remove current view mode class
    element.classList.remove(
      getClass(
        currentViewMode === SEARCH_VIEW_MODES.DOCKED
          ? SEARCH_CLASSES.VIEW_DOCKED
          : SEARCH_CLASSES.VIEW_FULLSCREEN,
      ),
    );

    // Update state
    currentViewMode = mode;

    // Add new view mode class
    element.classList.add(
      getClass(
        mode === SEARCH_VIEW_MODES.DOCKED
          ? SEARCH_CLASSES.VIEW_DOCKED
          : SEARCH_CLASSES.VIEW_FULLSCREEN,
      ),
    );

    // An open view reopens in the new mode: modal or not.
    if (currentState === SEARCH_STATES.VIEW) {
      closeSurface();
      openSurface();
    }
  };

  /** Sets the variant, contained or divided. */
  const setVariant = (variant: SearchVariant): void => {
    if (variant === currentVariant) return;
    component.element.classList.replace(
      getClass(currentVariant === "divided" ? SEARCH_CLASSES.VARIANT_DIVIDED : SEARCH_CLASSES.VARIANT_CONTAINED),
      getClass(variant === "divided" ? SEARCH_CLASSES.VARIANT_DIVIDED : SEARCH_CLASSES.VARIANT_CONTAINED),
    );
    currentVariant = variant;
  };

  /** Apply the same native and interactive-control state in either direction. */
  const applyDisabled = (disabled: boolean): void => {
    isDisabled = disabled;
    const element = component.element;
    const structure = component.structure;
    const aria = disabled ? "true" : "false";

    if (disabled) element.classList.add(getClass(SEARCH_CLASSES.DISABLED));
    else element.classList.remove(getClass(SEARCH_CLASSES.DISABLED));
    element.setAttribute("aria-disabled", aria);
    if (structure?.input) structure.input.disabled = disabled;

    const interactiveElements = [
      structure?.leadingIcon,
      structure?.clearButton,
    ].filter(Boolean);
    if (structure?.trailingContainer) {
      structure.trailingContainer.querySelectorAll("button")
        .forEach((button) => interactiveElements.push(button));
    }
    interactiveElements.forEach((element) => {
      if (element) {
        (element as HTMLElement).tabIndex = disabled ? -1 : 0;
        element.setAttribute("aria-disabled", aria);
      }
    });

    // An empty clear button stays out of the tab order after enabling.
    if (!disabled && structure?.clearButton && structure.input && !structure.input.value) {
      structure.clearButton.tabIndex = -1;
    }
  };

  const disableComponent = (): void => applyDisabled(true);
  const enableComponent = (): void => applyDisabled(false);

  /**
   * Updates the populated state class based on input value
   */
  const updatePopulatedState = (hasValue: boolean): void => {
    const element = component.element;

    if (hasValue) {
      element.classList.add(getClass(SEARCH_CLASSES.POPULATED));
    } else {
      element.classList.remove(getClass(SEARCH_CLASSES.POPULATED));
    }
  };

  /**
   * Updates the focused state class
   */
  const updateFocusedState = (isFocused: boolean): void => {
    const element = component.element;

    if (isFocused) {
      element.classList.add(getClass(SEARCH_CLASSES.FOCUSED));
    } else {
      element.classList.remove(getClass(SEARCH_CLASSES.FOCUSED));
    }
  };

  // Created open: the surface goes to the top layer once the search is in the
  // page, which it cannot be before.
  if (currentState === SEARCH_STATES.VIEW) {
    setTimeout(() => {
      if (currentState === SEARCH_STATES.VIEW && component.element.isConnected) {
        openSurface();
        // Showing the surface focuses its first control, the back button
        // (showModal() for full screen, showPopover() for docked). M3: a
        // selected search entry point opens focused search.
        focusInputNextFrame();
      }
    }, 0);
  }

  // Apply initial disabled state if needed
  if (isDisabled) {
    // Use setTimeout to ensure structure is ready
    setTimeout(() => {
      disableComponent();
    }, 0);
  }

  // Return enhanced component with state management
  return {
    ...component,

    // State management API
    states: {
      /**
       * Expands to search view
       */
      expand: expandToView,

      /**
       * Collapses to search bar
       */
      collapse: collapseToBar,

      /**
       * Gets the current state
       */
      getState: (): SearchState => currentState,

      /**
       * Checks if currently expanded (in view state)
       */
      isExpanded: (): boolean => currentState === SEARCH_STATES.VIEW,
      getDockedExpansion: (): number => dockedExpansion,

      /**
       * Sets the view mode
       */
      setViewMode,

      /**
       * Gets the current view mode
       */
      getViewMode: (): SearchViewMode => currentViewMode,

      setVariant,

      getVariant: (): SearchVariant => currentVariant,

      /**
       * Updates populated state
       */
      updatePopulatedState,

      /**
       * Updates focused state
       */
      updateFocusedState,
    },

    // Disabled state management (for backward compatibility)
    disabled: {
      /**
       * Enables the component
       */
      enable(): typeof this {
        enableComponent();
        return this;
      },

      /**
       * Disables the component
       */
      disable(): typeof this {
        disableComponent();
        return this;
      },

      /**
       * Checks if component is disabled
       */
      isDisabled: (): boolean => isDisabled,
    },
  };
};
