// src/components/bottom-sheet/features/state.ts

import { BottomSheetConfig, BottomSheetState } from "../types";
import {
  BOTTOM_SHEET_CLASSES,
  BOTTOM_SHEET_EVENTS,
  BOTTOM_SHEET_STATES,
  BOTTOM_SHEET_VARIANTS,
} from "../constants";
import { createFocusTrap } from "../../../core/dom/focus";
import {
  escapeTakenInside,
  hideFromTopLayer,
  inertOutside,
  onModalEscape,
  onTopLayerClose,
  setSheetOpen,
  sheetInert,
  showInTopLayer,
  type ModalEscape,
} from "../../../core/dom/layer";

interface StateComponent {
  element: HTMLElement;
  getClass: (name: string) => string;
  emit: (event: string, data?: unknown) => unknown;
  structure: {
    scrim: HTMLElement | null;
    container: HTMLElement;
    setContent: (next: string | HTMLElement) => void;
  };
}

/**
 * Opening, closing and the two open heights.
 *
 * Events go through `component.emit`, which is what the composed events
 * enhancer provides. Reaching for `component.events.emit` throws, because that
 * shape comes from a different enhancer the barrel exports under another name.
 */
export const withState =
  (config: BottomSheetConfig) =>
  <C extends StateComponent>(component: C) => {
    const { element, getClass, structure } = component;
    const root = getClass(BOTTOM_SHEET_CLASSES.ROOT);
    const isModal = config.variant === BOTTOM_SHEET_VARIANTS.MODAL;
    // A modal sheet whose root is a <dialog> shown with showModal()
    const top = config.layer === "top";
    const setInert = sheetInert(element);

    let state: BottomSheetState =
      config.initialState ?? BOTTOM_SHEET_STATES.HIDDEN;
    const focusTrap = createFocusTrap(element, { initialFocus: false, wrap: isModal, keepListener: top });
    /** Undoes the inert page of a modal sheet outside the top layer */
    let restorePage: (() => void) | undefined;
    let escape: ModalEscape | undefined;

    // A standard sheet on the document that closes on Escape keeps its open
    // state on the Escape registry, so a sheet that contains it leaves the
    // key press to it
    const standard = !top && !isModal && !!config.closeOnEscape;
    const trackOpen = (): void => {
      if (standard) setSheetOpen(element, state !== BOTTOM_SHEET_STATES.HIDDEN);
    };

    // A modal sheet's place among the open modals, while it is open: Escape
    // is a key press handled there, for the topmost one, in both layers
    const onStack = (on: boolean): void => {
      escape?.stop();
      escape =
        on && isModal
          ? onModalEscape(element, () => {
              if (config.closeOnEscape) close();
            })
          : undefined;
    };

    // A modal sheet outside the top layer does what showModal() does for one
    // inside it: the page goes inert and Tab stays in the sheet.
    const trap = (on: boolean): void => {
      onStack(on);
      if (!isModal || top) return;
      restorePage?.();
      restorePage = on ? inertOutside(element) : undefined;
    };

    const applyState = (next: BottomSheetState): void => {
      for (const name of Object.values(BOTTOM_SHEET_STATES)) {
        element.classList.toggle(`${root}--${name}`, name === next);
      }
      const open = next !== BOTTOM_SHEET_STATES.HIDDEN;
      // Keep the closing animation visible while taking its controls out of the Tab order.
      setInert(!open);
      element.setAttribute("aria-hidden", open ? "false" : "true");
      element.style.pointerEvents = open ? "" : "none";
    };

    const fullHeight = `${root}--full-height`;
    // The stylesheet squares the top corners when this class is on an
    // ancestor of the container. offsetTop is the layout edge, so the slide
    // in does not decide it. A short sheet stays rounded, and a box that has
    // not been laid out (height 0) is not the top of the viewport.
    const syncFullHeight = (): void => {
      const box = structure.container;
      element.classList.toggle(
        fullHeight,
        state === BOTTOM_SHEET_STATES.EXPANDED && box.offsetHeight > 0 && box.offsetTop < 1,
      );
    };
    // Replacing the body changes the layout without a state change or a
    // window resize. A later size change of the same node is observed below.
    const placeContent = structure.setContent;
    structure.setContent = (next) => {
      placeContent(next);
      syncFullHeight();
    };
    // Growing or shrinking the mounted content moves the container without
    // setContent or a window resize. The class follows that size.
    const boxObserver = typeof ResizeObserver === "function"
      ? new ResizeObserver(() => {
          if (state === BOTTOM_SHEET_STATES.EXPANDED) syncFullHeight();
        })
      : null;
    boxObserver?.observe(structure.container);

    const setState = (next: BottomSheetState): void => {
      if (next === state) return;
      const previous = state;
      state = next;
      applyState(next);
      trackOpen();
      syncFullHeight();
      component.emit(BOTTOM_SHEET_EVENTS.STATE_CHANGE, { state: next, previous });
    };

    const handleKeydown = (event: KeyboardEvent): void => {
      if (
        event.defaultPrevented ||
        event.key !== "Escape" ||
        state === BOTTOM_SHEET_STATES.HIDDEN ||
        !config.closeOnEscape ||
        !event.composedPath().includes(element) ||
        escapeTakenInside(element, event)
      )
        return;
      event.preventDefault();
      close();
    };

    const handleScrimClick = (event: MouseEvent): void => {
      if ((event.currentTarget !== element || event.target === element) && config.closeOnScrimClick)
        close();
    };

    function open(to: BottomSheetState = BOTTOM_SHEET_STATES.PARTIAL): void {
      if (state === to) return;
      const wasHidden = state === BOTTOM_SHEET_STATES.HIDDEN;

      if (wasHidden && isModal) {
        focusTrap.capture();
      }

      if (wasHidden && top) {
        setInert(false);
        if (!showInTopLayer(element, { kind: "modal" })) element.setAttribute("open", "");
        // styled closed first, so the sheet slides and the backdrop fades in
        void element.offsetWidth;
      }

      setState(to);

      if (wasHidden) {
        trap(true);
        if (isModal) {
          focusTrap.activate();
          structure.container.focus();
        }
        component.emit(BOTTOM_SHEET_EVENTS.OPEN);
      }
    }

    function close(): void {
      if (state === BOTTOM_SHEET_STATES.HIDDEN) return;
      setState(BOTTOM_SHEET_STATES.HIDDEN);
      trap(false);
      // out of the top layer first: the page is inert until then. The
      // stylesheet keeps it in the top layer while it slides out.
      if (top) hideFromTopLayer(element);

      // focus goes back where it came from, so a keyboard user is not dropped
      // at the top of the page
      if (isModal) focusTrap.deactivate(true);

      component.emit(BOTTOM_SHEET_EVENTS.CLOSE);
    }

    applyState(state);
    trackOpen();
    syncFullHeight();
    if (state !== BOTTOM_SHEET_STATES.HIDDEN) onStack(true);
    const onResize = (): void => {
      if (state === BOTTOM_SHEET_STATES.EXPANDED) syncFullHeight();
    };
    const view = element.ownerDocument.defaultView;
    view?.addEventListener("resize", onResize);
    let stopCloses: (() => void) | null = null;
    if (top) {
      element.addEventListener("click", handleScrimClick);
      // a close the browser made on its own still closes the sheet
      stopCloses = onTopLayerClose(element, close);
      if (state !== BOTTOM_SHEET_STATES.HIDDEN && element.isConnected) {
        showInTopLayer(element, { kind: "modal" });
        if (isModal) focusTrap.activate();
      }
    } else if (!isModal && config.closeOnEscape) {
      document.addEventListener("keydown", handleKeydown);
    }
    structure.scrim?.addEventListener("click", handleScrimClick);

    return {
      ...component,
      state: {
        open,
        close,
        expand: () => open(BOTTOM_SHEET_STATES.EXPANDED),
        collapse: () => open(BOTTOM_SHEET_STATES.PARTIAL),
        isOpen: () => state !== BOTTOM_SHEET_STATES.HIDDEN,
        getState: () => state,
        setState,
        /** Releases the listeners this feature put on the document */
        release: () => {
          boxObserver?.disconnect();
          view?.removeEventListener("resize", onResize);
          document.removeEventListener("keydown", handleKeydown);
          setSheetOpen(element, false);
          structure.scrim?.removeEventListener("click", handleScrimClick);
          element.removeEventListener("click", handleScrimClick);
          focusTrap.destroy();
          trap(false);
          stopCloses?.();
          if (top) hideFromTopLayer(element);
        },
      },
    };
  };
