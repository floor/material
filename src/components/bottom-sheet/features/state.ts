// src/components/bottom-sheet/features/state.ts

import { BottomSheetConfig, BottomSheetState } from "../types";
import {
  BOTTOM_SHEET_CLASSES,
  BOTTOM_SHEET_EVENTS,
  BOTTOM_SHEET_STATES,
  BOTTOM_SHEET_VARIANTS,
} from "../constants";
import { createFocusTrap } from "../../../core/dom/focus";
import { PREFIX } from "../../../core/config";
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
    // An expand or collapse move runs to the content's real height, read from
    // the box under the stylesheet's own expanded cap (keeping the responsive
    // top clearance): the height is written as a custom property only for the
    // move and dropped when the spring ends or is cancelled, so at rest the
    // stylesheet cap stands and content can grow or resize freely.
    const box = structure.container;
    const view = element.ownerDocument.defaultView;
    const expandedVar = `--${PREFIX}-bottom-sheet-expanded-height`;
    const peekValue = `var(--${PREFIX}-bottom-sheet-peek-height, 50%)`;
    const partialClass = `${root}--${BOTTOM_SHEET_STATES.PARTIAL}`;
    const expandedClass = `${root}--${BOTTOM_SHEET_STATES.EXPANDED}`;
    let moveRun = 0;
    /** The container's layout height in its own CSS pixels (not scaled by CSS zoom). */
    const layoutHeight = (): number => {
      const computed = view?.getComputedStyle(box).height;
      const value = computed ? Number.parseFloat(computed) : Number.NaN;
      return Number.isFinite(value) ? value : box.getBoundingClientRect().height;
    };
    const measureHeight = (keepNoTransition = false): number => {
      const transition = box.style.transition;
      const maxHeight = box.style.maxHeight;
      const savedExpanded = box.style.getPropertyValue(expandedVar);
      const wasPartial = element.classList.contains(partialClass);
      box.style.transition = "none";
      box.style.maxHeight = "";
      if (savedExpanded) box.style.removeProperty(expandedVar);
      if (wasPartial) {
        element.classList.remove(partialClass);
        element.classList.add(expandedClass);
      }
      void box.offsetHeight;
      const height = layoutHeight();
      if (wasPartial) {
        element.classList.remove(expandedClass);
        element.classList.add(partialClass);
      }
      if (savedExpanded) box.style.setProperty(expandedVar, savedExpanded);
      box.style.maxHeight = maxHeight;
      void box.offsetHeight;
      if (!keepNoTransition) box.style.transition = transition;
      return height;
    };
    const dropExpandedHeight = (): void => {
      if (!box.style.getPropertyValue(expandedVar)) return;
      const transition = box.style.transition;
      box.style.transition = "none";
      box.style.removeProperty(expandedVar);
      void box.offsetHeight;
      box.style.transition = transition;
    };
    const isSheetTransition = (animation: Animation): animation is CSSTransition => {
      const property = (animation as Partial<CSSTransition>).transitionProperty;
      return property === "transform" || property === "max-height";
    };
    const scheduleDrop = (token: number): void => {
      let checks = 0;
      const watch = (): void => {
        if (token !== moveRun) return;
        void box.offsetHeight;
        const animations = (box.getAnimations?.() ?? []).filter(
          (animation) => isSheetTransition(animation) && animation.playState === "running",
        );
        if (animations.length) {
          void Promise.all(animations.map((animation) => animation.finished.then(() => {}, () => {}))).then(() => {
            if (token === moveRun) dropExpandedHeight();
          });
          return;
        }
        if (box.style.transition === "none" || box.style.maxHeight !== "" || checks === 0) {
          checks += 1;
          view?.requestAnimationFrame(watch);
          return;
        }
        dropExpandedHeight();
      };
      view?.requestAnimationFrame(watch);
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
    boxObserver?.observe(box);

    const setState = (next: BottomSheetState): void => {
      if (next === state) return;
      const previous = state;
      state = next;
      moveRun += 1;
      const token = moveRun;
      // A move made while the container is still travelling keeps its place:
      // freeze the running transform and height, cancel the transitions, then
      // start the next spring from there. A browser reversing a linear()
      // spring on its own jumps to the end of the easing.
      const reduced = view?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
      const starting = previous === BOTTOM_SHEET_STATES.HIDDEN && next !== BOTTOM_SHEET_STATES.HIDDEN;
      const sheetTransitions = (box.getAnimations?.() ?? []).filter(isSheetTransition);
      const running = sheetTransitions.filter((animation) => animation.playState === "running");
      const frozen: { transform?: string; maxHeight?: string } = {};
      if (!reduced && running.length) {
        const transform = running.some((animation) => animation.transitionProperty === "transform");
        const height = running.some((animation) => animation.transitionProperty === "max-height");
        if (transform || height) {
          const root = box.parentElement;
          const boxRect = box.getBoundingClientRect();
          const rootBottom = root?.getBoundingClientRect().bottom ?? view?.innerHeight ?? 0;
          const local = layoutHeight();
          const scale = local > 0 ? boxRect.height / local : 1;
          const offset = (boxRect.top - (rootBottom - boxRect.height)) / (scale || 1);
          if (transform && Math.abs(offset) > 0.01) frozen.transform = `translateY(${offset}px)`;
          frozen.maxHeight = `${local}px`;
        }
      }
      if (frozen.transform !== undefined || frozen.maxHeight !== undefined) {
        for (const animation of sheetTransitions) animation.cancel();
        box.style.transition = "none";
        if (frozen.transform !== undefined) box.style.transform = frozen.transform;
        if (frozen.maxHeight !== undefined) box.style.maxHeight = frozen.maxHeight;
        void box.offsetHeight;
      }
      const moving = frozen.transform !== undefined || frozen.maxHeight !== undefined;
      let usesHeight = false;
      let releasesTransition = false;
      // The closed sheet rests at the expanded cap (with top clearance).
      // Opening directly to expanded already has its rest cap, so only
      // transform travels and mid-open content growth is never held behind a
      // measured cap. Opening to partial sets the peek height offscreen before
      // sliding in.
      if (starting && !moving) {
        if (next === BOTTOM_SHEET_STATES.PARTIAL) {
          box.style.transition = "none";
          box.style.maxHeight = peekValue;
          void box.offsetHeight;
        }
      } else if (starting && next === BOTTOM_SHEET_STATES.EXPANDED) {
        const height = measureHeight();
        box.style.setProperty(expandedVar, `${height}px`);
        usesHeight = true;
      } else if (!starting && previous !== BOTTOM_SHEET_STATES.EXPANDED && next === BOTTOM_SHEET_STATES.EXPANDED) {
        const height = measureHeight(true);
        box.style.setProperty(expandedVar, `${height}px`);
        usesHeight = true;
        releasesTransition = true;
      } else if (previous === BOTTOM_SHEET_STATES.EXPANDED && next === BOTTOM_SHEET_STATES.PARTIAL && !moving) {
        const height = layoutHeight();
        box.style.transition = "none";
        box.style.setProperty(expandedVar, `${height}px`);
        void box.offsetHeight;
        usesHeight = true;
      }
      applyState(next);
      if (starting && !moving) {
        box.style.transition = "";
        box.style.maxHeight = "";
      } else if (moving) {
        box.style.transition = "";
        box.style.maxHeight = "";
        box.style.transform = "";
      } else if (releasesTransition || (previous === BOTTOM_SHEET_STATES.EXPANDED && next === BOTTOM_SHEET_STATES.PARTIAL)) {
        box.style.transition = "";
      }
      const keepsHeight = usesHeight || box.style.getPropertyValue(expandedVar) !== "";
      if (next === BOTTOM_SHEET_STATES.HIDDEN) box.style.removeProperty(expandedVar);
      else if (keepsHeight) scheduleDrop(token);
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
