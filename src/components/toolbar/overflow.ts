// src/components/toolbar/overflow.ts
//
// The factory's toolbar overflow runtime: it measures the available space,
// FAB and each item's intrinsic size under one ResizeObserver, runs the pure
// fitToolbar calculation, and writes only a changed split: trailing actions
// are parked (connected, inert, out of flow, not painted) and returned, the
// More button appears with a reason and hides when the menu would be empty,
// docked centred gaps close from 32px to 4px, and focus moves between an
// action and the More button without being lost.
import { fitToolbar } from "./fit";

/** Where the page's own overflow opener stands. */
export type ToolbarPageOpener =
  | { kind: "auto"; button: HTMLElement | null }
  | { kind: "shared"; button: HTMLElement }
  | { kind: "owned"; button: HTMLElement };

export interface ToolbarOverflowOptions {
  root: HTMLElement;
  bar: HTMLElement;
  strip: HTMLElement;
  block: string;
  variant: "floating" | "docked";
  arrangement: "spread" | "center";
  vertical: boolean;
  placement: string;
  autoOverflow: boolean;
  /** Items in source order, parked ones included, without a More button. */
  items: () => HTMLElement[];
  /** The paired FAB element, when there is one. */
  fab: () => HTMLElement | null;
  /** The focus target of an item. */
  targetOf: (item: HTMLElement) => HTMLElement | null;
  /** Whether an item can move into the More menu. */
  isMovable: (item: HTMLElement) => boolean;
  /** The page's opener model, settled at creation. */
  pageOpener: () => ToolbarPageOpener;
  /** The existing automatic More button, if one has been made. */
  autoButton: () => HTMLElement | null;
  /** Makes (or returns) the automatic More button. */
  ensureAutoButton: () => HTMLElement;
  /** Re-syncs the roving tabindex after items park or return. */
  rovingSync: () => void;
}

export interface ToolbarOverflow {
  /** Coalesces measurement and fit into one task before paint. */
  schedule(): void;
  /** Whether an element is parked out of the bar. */
  isParked(element: HTMLElement): boolean;
  /** The key of the action that was focused when it moved into More. */
  getRememberedKey(): string | null;
  setRememberedKey(key: string | null): void;
  /** A stable key for an item. */
  keyOf(element: HTMLElement): string;
  /** Stops observing and returns parked elements to the bar. */
  destroy(): void;
}

const isDisabled = (element: HTMLElement | null): boolean =>
  !!element &&
  (element.matches(":disabled") ||
    element.hasAttribute("disabled") ||
    element.getAttribute("aria-disabled") === "true");

/** The parent in the composed tree (crossing shadow roots at a host). */
const composedParent = (element: Element): HTMLElement | null => {
  if (element.parentElement) return element.parentElement;
  const parent = element.parentNode;
  return parent && (parent as ShadowRoot).host ? ((parent as ShadowRoot).host as HTMLElement) : null;
};

/** Whether `node` is `container` or inside it, across shadow roots. */
const containsComposed = (container: Element, node: Element | null): boolean => {
  for (let current: Element | null = node; current; current = composedParent(current)) {
    if (current === container) return true;
  }
  return false;
};

export const createToolbarOverflow = (options: ToolbarOverflowOptions): ToolbarOverflow => {
  const { root, bar, strip, block } = options;
  const doc = root.ownerDocument;
  const view = doc.defaultView as
    | (Window & typeof globalThis & { ResizeObserver?: typeof ResizeObserver; MutationObserver?: typeof MutationObserver })
    | null;
  const parkedClass = `${block}__item--parked`;
  const keys = new WeakMap<HTMLElement, string>();
  let keyCounter = 0;
  const keyOf = (element: HTMLElement): string => {
    let key = keys.get(element);
    if (!key) {
      key = `item-${++keyCounter}`;
      keys.set(element, key);
    }
    return key;
  };

  let destroyed = false;
  let scheduled = false;
  let lastSignature = "";
  let rememberedKey: string | null = null;
  const parkedElements = new Set<HTMLElement>();
  const inertOwned = new WeakSet<HTMLElement>();
  const observed = new Set<Element>();

  const isParked = (element: HTMLElement): boolean => element.classList.contains(parkedClass);

  const park = (element: HTMLElement): void => {
    if (destroyed || isParked(element)) return;
    element.classList.add(parkedClass);
    if (!element.hasAttribute("inert")) {
      element.setAttribute("inert", "");
      inertOwned.add(element);
    }
    const target = options.targetOf(element) ?? element;
    if (typeof target.tabIndex === "number") target.tabIndex = -1;
    parkedElements.add(element);
  };

  const unpark = (element: HTMLElement): void => {
    if (isParked(element)) element.classList.remove(parkedClass);
    if (inertOwned.has(element)) {
      element.removeAttribute("inert");
      inertOwned.delete(element);
    }
    parkedElements.delete(element);
  };

  const deepActiveElement = (): Element | null => {
    let active: Element | null = doc.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active;
  };

  const mainSize = (element: HTMLElement, vertical: boolean): number => {
    const box = element.getBoundingClientRect();
    return vertical ? box.height : box.width;
  };

  const containingBlock = (): HTMLElement | null => {
    if (options.placement !== "none") {
      for (let node = composedParent(root); node; node = composedParent(node)) {
        const position = view?.getComputedStyle(node).position;
        if (position && position !== "static") return node;
      }
      return doc.documentElement;
    }
    return composedParent(root) ?? doc.documentElement;
  };

  const availableExtent = (blockEl: HTMLElement): number => {
    if (!view) return 0;
    const vertical = options.vertical;
    if (options.placement !== "none") {
      return vertical ? blockEl.clientHeight : blockEl.clientWidth;
    }
    const initial = blockEl === doc.documentElement || blockEl === doc.body;
    if (initial) {
      return vertical ? (view.innerHeight || doc.documentElement.clientHeight) : doc.documentElement.clientWidth;
    }
    const style = view.getComputedStyle(blockEl);
    const padding = vertical
      ? (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0)
      : (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    return (vertical ? blockEl.clientHeight : blockEl.clientWidth) - padding;
  };

  let resizeObserver: ResizeObserver | null = null;
  const ResizeObserverCtor = view?.ResizeObserver ?? (typeof ResizeObserver !== "undefined" ? ResizeObserver : undefined);
  if (ResizeObserverCtor) {
    resizeObserver = new ResizeObserverCtor(() => schedule());
  }

  let childObserver: MutationObserver | null = null;
  const MutationObserverCtor = view?.MutationObserver ?? (typeof MutationObserver !== "undefined" ? MutationObserver : undefined);
  if (MutationObserverCtor) {
    childObserver = new MutationObserverCtor(() => schedule());
    childObserver.observe(strip, { childList: true });
    childObserver.observe(bar, { childList: true });
  }

  const onFonts = () => schedule();
  const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
  fonts?.addEventListener?.("loadingdone", onFonts);
  if (fonts?.ready && typeof fonts.ready.then === "function") {
    void fonts.ready.then(() => schedule());
  }
  const onSlotChange = () => schedule();
  bar.addEventListener("slotchange", onSlotChange);

  const observe = (wanted: readonly Element[]): void => {
    if (!resizeObserver) return;
    const next = new Set(wanted);
    for (const element of observed) {
      if (!next.has(element)) {
        resizeObserver.unobserve(element);
        observed.delete(element);
      }
    }
    for (const element of next) {
      if (!observed.has(element)) {
        resizeObserver.observe(element);
        observed.add(element);
      }
    }
  };

  interface Entry {
    element: HTMLElement;
    key: string;
    mustStay: boolean;
    opener: boolean;
  }

  const focusTargetOf = (entry: Entry): HTMLElement => options.targetOf(entry.element) ?? entry.element;

  const apply = (): void => {
    if (destroyed || !root.isConnected) return;
    // A hidden toolbar's transform would become the parked items' containing
    // block; it refits when shown again.
    if (root.classList.contains(`${block}--hidden`)) return;
    const vertical = options.vertical;
    const blockEl = containingBlock();
    if (!blockEl) return;
    const available = availableExtent(blockEl);
    if (!(available > 0)) return;

    // Read phase: sizes, the FAB and the row's available space, before any
    // DOM write.
    const baseItems = options.items().filter((item) => item !== bar && item !== strip);
    const mode = options.pageOpener();
    const entries: Entry[] = baseItems.map((element) => ({
      element,
      key: keyOf(element),
      mustStay: !options.isMovable(element),
      opener: false,
    }));
    if (mode.kind === "shared" || mode.kind === "owned") {
      entries.push({ element: mode.button, key: keyOf(mode.button), mustStay: true, opener: true });
    }
    const sizes = entries.map((entry) => mainSize(entry.element, vertical));
    const fabEl = options.fab();
    const fabSize = fabEl ? mainSize(fabEl, vertical) : 0;

    const fit = fitToolbar({
      variant: options.variant,
      arrangement: options.arrangement,
      orientation: vertical ? "vertical" : "horizontal",
      items: entries.map((entry, index) => ({ size: sizes[index]!, mustStay: entry.mustStay })),
      available,
      fab: fabSize > 0 ? fabSize : undefined,
      allowOverflow: mode.kind === "owned" ? false : options.autoOverflow,
      reserveMore: !(mode.kind === "shared" || mode.kind === "owned"),
      ...(options.variant === "floating" && options.placement === "none" ? { margin: 0 as const } : {}),
    });

    const wanted: Element[] = [blockEl, ...baseItems];
    if (fabEl) wanted.push(fabEl);
    if (mode.kind === "shared" || mode.kind === "owned") wanted.push(mode.button);
    observe(wanted);

    const visibleSet = new Set(fit.visible);
    const overflowSet = new Set(fit.overflow);
    const visibleEntries = entries.filter((_, index) => visibleSet.has(index));

    let autoMore: HTMLElement | null = null;
    if (mode.kind === "auto" && fit.more) autoMore = options.ensureAutoButton();
    const autoButton = mode.kind === "auto" ? (autoMore ?? options.autoButton()) : null;

    const signature = [
      visibleEntries.map((entry) => entry.key).join(","),
      entries.filter((_, index) => overflowSet.has(index)).map((entry) => entry.key).join(","),
      fit.more ? "1" : "0",
      fit.gap.toFixed(3),
      fit.scroll ? "scroll" : "fit",
      mode.kind,
      mode.button ? keyOf(mode.button) : "",
      autoButton ? keyOf(autoButton) : "",
    ].join("|");
    if (signature === lastSignature) return;

    // Focus phase: settle focus before anything focused becomes inert.
    const active = deepActiveElement();
    const focusedItem =
      active && containsComposed(bar, active)
        ? entries.find((entry) => !entry.opener && containsComposed(entry.element, active)) ?? null
        : null;
    const focusedIndex = focusedItem ? entries.indexOf(focusedItem) : -1;

    if (focusedItem && focusedIndex >= 0 && overflowSet.has(focusedIndex)) {
      // The focused action is being parked: focus More before it becomes
      // inert and remember its key for opening the menu at its row.
      rememberedKey = focusedItem.key;
      const more: HTMLElement | null =
        mode.kind === "auto"
          ? autoMore
          : mode.kind === "shared" || mode.kind === "owned"
            ? mode.button
            : null;
      if (more) {
        unpark(more);
        more.focus();
      }
    } else if (active && mode.kind === "auto" && autoButton && !fit.more && containsComposed(autoButton, active)) {
      // Focus was on an automatic More button that disappears: focus the
      // remembered action if it returned, else the first restored enabled one.
      const enabledEntry = (entry: Entry): boolean => {
        const target = focusTargetOf(entry);
        return !isDisabled(target) && !isDisabled(entry.element);
      };
      const byKey = rememberedKey ? entries.find((entry) => entry.key === rememberedKey) : undefined;
      const restored = entries.filter(
        (entry, index) =>
          !entry.opener && visibleSet.has(index) && parkedElements.has(entry.element) && enabledEntry(entry)
      );
      const fallback = entries.find((entry, index) => !entry.opener && visibleSet.has(index) && enabledEntry(entry));
      const destination =
        byKey && !byKey.opener && visibleSet.has(entries.indexOf(byKey)) && enabledEntry(byKey)
          ? byKey
          : restored[0] ?? fallback;
      if (destination) {
        unpark(destination.element);
        focusTargetOf(destination).focus();
      }
      rememberedKey = null;
    }

    // Write phase: unpark visible items and a shown More, park the rest,
    // apply the gap, then re-sync the tab stop.
    entries.forEach((entry, index) => {
      if (visibleSet.has(index)) unpark(entry.element);
      else park(entry.element);
    });
    if (mode.kind === "auto") {
      if (fit.more && autoMore) unpark(autoMore);
      else if (!fit.more && autoButton) park(autoButton);
    }

    if (rememberedKey) {
      const index = entries.findIndex((entry) => entry.key === rememberedKey);
      if (index >= 0 && visibleSet.has(index) && !overflowSet.has(index)) rememberedKey = null;
    }

    const visibleSlots = visibleEntries.length + (fit.more ? 1 : 0);
    if (options.variant === "docked") {
      const gap = `${fit.gap}px`;
      bar.style.gap = gap;
      strip.style.gap = gap;
    } else {
      strip.style.removeProperty("gap");
      if (visibleSlots === 0) bar.style.gap = "0px";
      else bar.style.removeProperty("gap");
    }

    options.rovingSync();
    lastSignature = signature;
  };

  const schedule = (): void => {
    if (destroyed || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      apply();
    });
  };

  return {
    schedule,
    isParked,
    getRememberedKey: () => rememberedKey,
    setRememberedKey: (key) => {
      rememberedKey = key;
    },
    keyOf,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      resizeObserver?.disconnect();
      resizeObserver = null;
      childObserver?.disconnect();
      childObserver = null;
      fonts?.removeEventListener?.("loadingdone", onFonts);
      bar.removeEventListener("slotchange", onSlotChange);
      for (const element of [...parkedElements]) unpark(element);
      observed.clear();
    },
  };
};
