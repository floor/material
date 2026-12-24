import { PREFIX } from "../config";
import { warnDev } from "../utils/warn";
import { BREAKPOINT_NAMES, readBreakpointProfile, type Breakpoint } from "./breakpoints";

export interface SizeObserver {
  /** The latest size class, or null until the first measurement. */
  get(): Breakpoint | null;
  /** Subscribe to the first measurement and subsequent class changes. */
  on(event: "change", listener: (size: Breakpoint) => void): () => void;
  destroy(): void;
}

/**
 * Observe a mounted element's content width or a window's viewport. Call this
 * after mount for browser behavior. It is inert on the server and for detached
 * elements, and the first measurement happens after the call returns.
 */
export function observeSize(target?: Window | Element): SizeObserver {
  let size: Breakpoint | null = null;
  let destroyed = false;
  let detach: (() => void) | undefined;
  const listeners = new Set<(size: Breakpoint) => void>();
  const observer: SizeObserver = {
    get: () => size,
    on(_event, listener) {
      if (!destroyed) listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    destroy() {
      destroyed = true;
      detach?.();
      detach = undefined;
      listeners.clear();
    },
  };
  if (typeof window === "undefined") return observer;
  const source = target ?? window;
  const element = "ownerDocument" in source ? source : undefined;
  const view = "ownerDocument" in source ? source.ownerDocument.defaultView : source;
  if (!view || element?.isConnected === false) return observer;

  const publish = (next: Breakpoint): void => {
    if (destroyed || size === next) return;
    size = next;
    for (const listener of listeners) listener(next);
  };
  const boundaries = BREAKPOINT_NAMES.slice(1);

  view.queueMicrotask(() => {
    if (destroyed || element?.isConnected === false) return;
    const read = readBreakpointProfile(element ?? view.document.documentElement, PREFIX);
    if (read.error) warnDev("SizeObserver", read.error);
    const { profile } = read;

    if (element) {
      const Resize = element.ownerDocument.defaultView?.ResizeObserver;
      if (!Resize) return;
      const resize = new Resize(([entry]) => {
        if (!entry || !element.isConnected) return;
        const width = entry.contentRect.width;
        for (let index = boundaries.length - 1; index >= 0; index--) {
          const name = boundaries[index]!;
          if (width >= profile[name]) { publish(name); return; }
        }
        publish(BREAKPOINT_NAMES[0]);
      });
      resize.observe(element);
      detach = () => resize.disconnect();
      return;
    }

    const queries = boundaries.map(name => ({
      name, media: view.matchMedia(`(min-width: ${profile[name]}px)`),
    }));
    const sample = (): void => {
      for (let index = queries.length - 1; index >= 0; index--) {
        const { name, media } = queries[index]!;
        if (media.matches) { publish(name); return; }
      }
      publish(BREAKPOINT_NAMES[0]);
    };
    for (const { media } of queries) media.addEventListener("change", sample);
    detach = () => {
      for (const { media } of queries) media.removeEventListener("change", sample);
    };
    sample();
  });
  return observer;
}
