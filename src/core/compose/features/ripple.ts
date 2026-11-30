// src/core/compose/features/ripple.ts

import { BaseComponent, ElementComponent } from "../component";
import { LifecycleComponent } from "./lifecycle";
import { RIPPLE_CONFIG } from "./constants";
import { getCleanup } from "../cleanup";
import { PREFIX } from "../../config";

/**
 * Ripple configuration interface
 */
export interface RippleConfig {
  /**
   * How long, in milliseconds, a released wave lingers before it is removed
   */
  duration?: number;
}

/**
 * Ripple controller interface
 */
export interface RippleController {
  /**
   * Mounts ripple effect to an element
   * @param element - Target element
   */
  mount: (element: HTMLElement) => void;

  /**
   * Unmounts ripple effect from an element
   * @param element - Target element
   */
  unmount: (element: HTMLElement) => void;
}

/**
 * Configuration for ripple feature
 */
export interface RippleFeatureConfig {
  ripple?: boolean;
  rippleConfig?: RippleConfig;
}

/**
 * Component with ripple capabilities
 */
export interface RippleComponent extends BaseComponent {
  ripple: RippleController;
}

/**
 * Creates a ripple controller for managing ripple effects
 * @param config - Ripple configuration
 * @returns Ripple controller
 */
const RELEASE = ["pointerup", "pointercancel", "mouseleave"] as const;

/**
 * For each document, the elements a ripple was mounted on in the running
 * task, each after the function that looks at it. Keyed weakly by the
 * document, so a list lasts no longer than its document where the microtask
 * never runs (a server render). Not a property of the document: a document
 * answers for the names of its forms, images and embeds ahead of anything a
 * script stored on it, so a page could take any property name.
 */
const pending = new WeakMap<Document, ((() => boolean) | HTMLElement)[]>();

/**
 * Looks at every element mounted in the task, then makes the static ones
 * relative: every read before any write, so the batch costs one style
 * recalculation however many elements it holds.
 */
const settle = (owner: Document): void => {
  const mounted = pending.get(owner);
  // Settled already, by a press that came before the microtask.
  if (!mounted) return;
  pending.delete(owner);
  const fix: HTMLElement[] = [];
  for (let index = 0; index < mounted.length; index += 2) {
    if ((mounted[index] as () => boolean)()) fix.push(mounted[index + 1] as HTMLElement);
  }
  for (const element of fix) element.style.position = "relative";
};

export const createRipple = (config: RippleConfig = {}): RippleController => {
  // The wave's motion and opacity come from the stylesheet.
  const options = { duration: config.duration ?? RIPPLE_CONFIG.duration };

  const mounts = new WeakMap<HTMLElement, () => void>();

  return {
    mount(element) {
      if (!element || mounts.has(element)) return;
      const doc = element.ownerDocument;
      const view = doc.defaultView;
      if (!view) return;
      const container = doc.createElement("div");
      container.className = `${PREFIX}-ripple`;
      element.appendChild(container);
      // The waves in flight, kept from the first press: most elements are
      // never pressed.
      let waves: Set<() => void> | undefined;
      // The container is absolutely positioned, so a `static` element is made
      // `relative`. That takes one computed-style read. Made here, between
      // the writes of two creations, it forced a style recalculation for
      // every element created under a connected parent: `look` is called
      // later, once, and says whether the element has to be made relative.
      // An element that is not connected yet computes nothing and keeps its
      // turn.
      let checked = false;
      const look = (): boolean => {
        if (checked || !element.isConnected) return false;
        checked = true;
        return view.getComputedStyle?.(element).position === "static";
      };
      // The elements mounted in one task are looked at together at its end,
      // before the first paint.
      let mounted = pending.get(doc);
      if (!mounted) {
        pending.set(doc, (mounted = []));
        queueMicrotask(() => settle(doc));
      }
      mounted.push(look, element);

      // Pointer events, so a touch shows its press while the finger is down: the ripple
      // is the press, and mousedown only fires on touch after the finger lifts.
      const press = (event: PointerEvent): void => {
        // A list still waiting means its microtask never ran: a press settles
        // it, so one lost microtask cannot hold back every later batch.
        settle(doc);
        // Not looked at yet: it was detached when its batch was settled.
        if (look()) element.style.position = "relative";
        const bounds = element.getBoundingClientRect();
        const zoom = (element as { currentCSSZoom?: number }).currentCSSZoom;
        const width = element.offsetWidth;
        const scale =
          (zoom && zoom !== 1
            ? zoom
            : width && Math.round(bounds.width) !== width && bounds.width / width) || 1;
        const size = (Math.max(bounds.width, bounds.height) * 2) / scale;
        const wave = doc.createElement("div");
        wave.className = `${PREFIX}-ripple-wave active`;
        Object.assign(wave.style, {
          width: `${size}px`, height: `${size}px`,
          left: `${(event.clientX - bounds.left) / scale - size / 2}px`,
          top: `${(event.clientY - bounds.top) / scale - size / 2}px`,
        });
        let timer: number | undefined;
        let released = false;
        const removeListeners = (): void => {
          for (const type of RELEASE) doc.removeEventListener(type, release);
        };
        const dispose = (): void => {
          removeListeners();
          if (timer !== undefined) view.clearTimeout(timer);
          wave.remove();
          waves?.delete(dispose);
        };
        const release = (): void => {
          if (released) return;
          released = true;
          removeListeners();
          wave.classList.add("fade-out");
          timer = view.setTimeout(dispose, options.duration);
        };
        (waves ||= new Set()).add(dispose);
        for (const type of RELEASE) doc.addEventListener(type, release);
        container.appendChild(wave);
      };
      element.addEventListener("pointerdown", press);
      mounts.set(element, () => {
        // An element unmounted before it was looked at is left alone.
        checked = true;
        element.removeEventListener("pointerdown", press);
        waves?.forEach((dispose) => dispose());
        container.remove();
      });
    },
    unmount(element) {
      mounts.get(element)?.();
      mounts.delete(element);
    },
  };
};

/**
 * Adds ripple effect functionality to a component
 *
 * @param config - Configuration object
 * @returns Function that enhances a component with ripple effect
 */
export const withRipple =
  // `& object` lets a component config that shares no key with RippleFeatureConfig through.
  <T extends RippleFeatureConfig & object>(config: T) =>
  <C extends ElementComponent & Partial<LifecycleComponent>>(
    component: C
  ): C & RippleComponent => {
    if (!config.ripple) return component as C & RippleComponent;

    const rippleInstance = createRipple(config.rippleConfig);

    // Immediately mount ripple to ensure it's available right away
    rippleInstance.mount(component.element);

    const resources = getCleanup(component);
    resources.add(() => rippleInstance.unmount(component.element));

    return {
      ...component,
      ripple: rippleInstance,
    };
  };
