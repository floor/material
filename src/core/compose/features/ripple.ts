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
const RELEASE = ["pointerup", "pointercancel"] as const;

type RippleBatch = {
  kind: "frame" | "timer" | "microtask";
  items: ((() => boolean) | HTMLElement)[];
};

/**
 * For each document, the batches of ripple mounts waiting to be looked at,
 * each element after the function that looks at it. Keyed weakly by the
 * document, so a batch lasts no longer than its document where the scheduled
 * callback never runs (a server render). Not a property of the document: a
 * document answers for the names of its forms, images and embeds ahead of
 * anything a script stored on it, so a page could take any property name.
 */
const pending = new WeakMap<Document, RippleBatch[]>();

/**
 * Looks at every element of one batch, then makes the static ones relative:
 * every read before any write, so the batch costs one style recalculation
 * however many elements it holds.
 */
const settleItems = (items: ((() => boolean) | HTMLElement)[]): void => {
  const fix: HTMLElement[] = [];
  for (let index = 0; index < items.length; index += 2) {
    if ((items[index] as () => boolean)()) fix.push(items[index + 1] as HTMLElement);
  }
  for (const element of fix) element.style.position = "relative";
};

const settleBatch = (owner: Document, batch: RippleBatch): void => {
  const batches = pending.get(owner);
  const index = batches?.indexOf(batch) ?? -1;
  if (!batches || index < 0) return;
  batches.splice(index, 1);
  if (!batches.length) pending.delete(owner);
  settleItems(batch.items);
};

/** Settles every waiting batch, as a press before its scheduled callback does. */
const settle = (owner: Document): void => {
  const batches = pending.get(owner);
  if (!batches) return;
  pending.delete(owner);
  for (const batch of batches) settleItems(batch.items);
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
      // before the first paint. While the parser is building the page, each
      // custom element it connects gets its own microtask checkpoint, so a
      // microtask would still look at every element alone and force a style
      // recalculation per host. Wait for the next frame instead; in a hidden
      // tab that frame waits until the tab is shown, still before its first
      // paint. Without a frame loop, fall back to a timer. After loading, a
      // mount keeps its own microtask batch, so it never waits behind a
      // parser batch's frame.
      const kind: RippleBatch["kind"] = doc.readyState !== "loading"
        ? "microtask"
        : typeof view.requestAnimationFrame === "function"
          ? "frame"
          : typeof view.setTimeout === "function" ? "timer" : "microtask";
      let batches = pending.get(doc);
      let batch = batches?.find((candidate) => candidate.kind === kind);
      if (!batch) {
        batch = { kind, items: [] };
        if (batches) batches.push(batch);
        else pending.set(doc, (batches = [batch]));
        const scheduled = batch;
        if (kind === "frame") view.requestAnimationFrame(() => settleBatch(doc, scheduled));
        else if (kind === "timer") view.setTimeout(() => settleBatch(doc, scheduled), 0);
        else queueMicrotask(() => settleBatch(doc, scheduled));
      }
      batch.items.push(look, element);

      // Pointer events, so a touch shows its press while the finger is down: the ripple
      // is the press, and mousedown only fires on touch after the finger lifts.
      const press = (event: PointerEvent): void => {
        // A list still waiting means its microtask never ran: a press settles
        // it, so one lost microtask cannot hold back every later batch.
        settle(doc);
        // Not looked at yet: it was detached when its batch was settled.
        if (look()) element.style.position = "relative";
        const bounds = element.getBoundingClientRect();
        const zoom = (element as { currentCSSZoom?: number }).currentCSSZoom || 1;
        const width = element.offsetWidth;
        const scale =
          width && Math.abs(bounds.width - width * zoom) > zoom ? bounds.width / width : zoom;
        const size = (Math.max(bounds.width, bounds.height) * 2) / scale;
        const wave = doc.createElement("div");
        wave.className = `${PREFIX}-ripple-wave active`;
        Object.assign(wave.style, {
          width: `${size}px`, height: `${size}px`,
          left: `${(event.clientX - bounds.left) / scale - size / 2}px`,
          top: `${(event.clientY - bounds.top) / scale - size / 2}px`,
        });
        // Which pointer pressed: a release belongs to the press that made it,
        // so a touch lifting fades the touch's wave and never the wave of a
        // mouse button that is still held (m3.material.io, applying states:
        // a ripple signifies one pressed state, its tap or its click). The
        // pair, not the id alone, is the identity: Firefox numbers a touch
        // pointer 0, which a mouse can be numbered too.
        const pointerType = event.pointerType;
        const pointerId = event.pointerId;
        let timer: number | undefined;
        let released = false;
        const removeListeners = (): void => {
          for (const type of RELEASE) view.removeEventListener(type, release, true);
          doc.removeEventListener("mouseleave", release);
          view.removeEventListener("pointerdown", interrupt, true);
          view.removeEventListener("blur", interrupt);
          doc.removeEventListener("visibilitychange", interrupt);
        };
        const dispose = (): void => {
          if (!released) removeListeners();
          if (timer !== undefined) view.clearTimeout(timer);
          wave.remove();
          waves?.delete(dispose);
        };
        const release = (event?: Event): void => {
          if (released) return;
          if (!element.isConnected) return dispose();
          if (event && pointerType) {
            const type = (event as PointerEvent).pointerType;
            // A synthetic PointerEvent defaults to an empty type and id 0.
            if (type) {
              // A pointer release ends only the wave that pointer pressed
              if (type !== pointerType || (event as PointerEvent).pointerId !== pointerId) return;
            } else if (pointerType !== "mouse") {
              // A release with no pointer identity of its own (mouseleave, or
              // a synthetic event without pointer data) can only end a press
              // of the mouse, or one that carried no identity either
              return;
            }
          }
          released = true;
          removeListeners();
          wave.classList.add("fade-out");
          timer = view.setTimeout(dispose, options.duration);
        };
        // The press has already passed window capture when we add this listener,
        // so only a later primary press of the same type can interrupt it.
        // Window blur or a hidden page also ends the wave.
        const interrupt = (event: Event): void => {
          const next = event as PointerEvent;
          if (event.target === view || (event.type === "visibilitychange" && doc.visibilityState === "hidden") ||
              (next.isPrimary && pointerType && next.pointerType === pointerType)) release();
        };
        (waves ||= new Set()).add(dispose);
        for (const type of RELEASE) view.addEventListener(type, release, true);
        // Only leaving the document ends the mouse press, not leaving a child.
        doc.addEventListener("mouseleave", release);
        view.addEventListener("pointerdown", interrupt, true);
        view.addEventListener("blur", interrupt);
        doc.addEventListener("visibilitychange", interrupt);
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
