// src/core/dom/layer.ts

import { shadowHost } from "./shadow-host";
import { isImeComposing } from "./ime";

/**
 * How an element is promoted to the browser's top layer:
 * - `popover-auto`: `popover="auto"`, which the browser light-dismisses (a
 *   click outside, Escape, another auto popover opening)
 * - `popover-manual`: `popover="manual"`, closed only by its owner
 * - `modal`: a `<dialog>` shown with `showModal()`, which makes the rest of
 *   the page inert and closes on Escape
 */
export type TopLayerKind = "popover-auto" | "popover-manual" | "modal";

export interface TopLayerOptions {
  kind: TopLayerKind;
}

type Layered = Omit<HTMLElement, "showPopover"> &
  Partial<Pick<HTMLDialogElement & HTMLElement, "showModal" | "close" | "open" | "showPopover">>;

// Hides the owner asked for (Element -> 1), event dispatch numbers
// (Event -> number), and active marker counts per window (Window -> number).
const seen = new WeakMap<object, number>();

/**
 * Whether the browser can show an element of this kind in the top layer:
 * `showPopover` for the popovers, `HTMLDialogElement.prototype.showModal` for
 * a modal.
 *
 * @param kind - The kind of top-layer element
 * @returns True where the browser supports it
 */
export const supportsTopLayer = (kind: TopLayerKind): boolean =>
  typeof (kind === "modal"
    ? typeof HTMLDialogElement === "function" && HTMLDialogElement.prototype.showModal
    : typeof HTMLElement === "function" && HTMLElement.prototype.showPopover) === "function";

/** Whether an element is showing in the top layer. */
const isShown = (element: Layered): boolean =>
  !!(element.open || (element.showPopover && element.matches(":popover-open")));

/**
 * Shows an element in the top layer, above everything else on the page
 * whatever its z-index and whatever clips or transforms its ancestors. The
 * element stays where it is in the DOM, so it keeps the styles of its tree,
 * a shadow root's included.
 *
 * The element must be connected, and for `modal` be a `<dialog>`. Showing an
 * element already shown does nothing.
 *
 * Where the browser has no support for the kind, nothing changes and false is
 * returned: the caller keeps its own positioning and stacking, which is what
 * it did before the top layer.
 *
 * @param element - The element to show
 * @param options - The kind of top-layer element
 * @returns True when the element is in the top layer
 */
export const showInTopLayer = (
  element: Layered,
  { kind }: TopLayerOptions,
): boolean => {
  seen.delete(element);
  if (kind === "modal") {
    if (!element.showModal) return false;
    if (!element.open) element.showModal();
    return true;
  }
  if (!element.showPopover) return false;
  element.setAttribute("popover", kind.slice(8));
  if (!isShown(element)) element.showPopover();
  return true;
};

/**
 * Takes an element out of the top layer. Does nothing when it is not shown.
 * This close is not reported to onTopLayerClose.
 *
 * @param element - The element shown with showInTopLayer
 */
export const hideFromTopLayer = (element: Layered): void => {
  if (!isShown(element)) return;
  seen.set(element, 1);
  if (element.open) element.close?.();
  else element.hidePopover();
};

/**
 * Reports the closes the browser makes on its own: a light dismiss or Escape
 * for `popover="auto"` (a `toggle` event to `closed`), Escape or a form for a
 * modal dialog (its `close` event, which follows an uncanceled `cancel`).
 * Closes made with hideFromTopLayer are not reported, nor is a close the
 * element was shown again after.
 *
 * @param element - The element shown with showInTopLayer
 * @param callback - Called once for each close
 * @returns A function that stops the reports
 */
export const onTopLayerClose = (
  element: HTMLElement,
  callback: () => void,
): (() => void) => {
  const listener = (event: Event): void => {
    if (
      (event.type === "toggle") === element.hasAttribute("popover") &&
      (event as ToggleEvent).newState !== "open" &&
      !isShown(element) &&
      !seen.delete(element)
    )
      callback();
  };
  element.addEventListener("toggle", listener);
  element.addEventListener("close", listener);
  return () => {
    element.removeEventListener("toggle", listener);
    element.removeEventListener("close", listener);
  };
};

/** Track library reasons independently of any inert flag the app already set. */
const inertReasons = new WeakMap<Element, { count: number; appInert: boolean }>();

export const holdInert = (element: Element): (() => void) => {
  const reasons = inertReasons.get(element) ?? { count: 0, appInert: element.hasAttribute("inert") };
  if (reasons.count++ === 0) {
    inertReasons.set(element, reasons);
    if (!reasons.appInert) element.setAttribute("inert", "");
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--reasons.count > 0) return;
    inertReasons.delete(element);
    if (!reasons.appInert && !element.getAttribute("inert")) element.removeAttribute("inert");
  };
};

/**
 * A modal outside the top layer: makes everything but `keep` inert,
 * as showModal() does for a top-layer dialog. The siblings of `keep` and of
 * each of its ancestors, up to the body, crossing shadow roots, get `inert`;
 * app-owned inert flags stay in place. The undo releases this modal’s holds.
 */
export const inertOutside = (keep: Element): (() => void) => {
  const releases: (() => void)[] = [];
  for (
    let node: Element | null = keep, parent: ParentNode | null | undefined;
    (parent = node?.parentNode);
  ) {
    for (const sibling of parent.children) {
      if (
        sibling !== node &&
        !/^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(sibling.tagName)
      ) {
        releases.push(holdInert(sibling));
      }
    }
    node =
      parent === document.body
        ? null
        : shadowHost(parent) ?? (parent.parentElement && (parent as Element));
  }
  return () => {
    releases.splice(0).forEach((release) => release());
  };
};

/** Holds inert while the sheet is closed, independently of other layers. */
export const sheetInert = (element: HTMLElement): ((hidden: boolean) => void) => {
  let release: (() => void) | undefined;
  return (hidden) => {
    if (hidden) release ??= holdInert(element);
    else {
      const undo = release;
      release = undefined;
      undo?.();
    }
  };
};

/** What eventsFrom returns: see there. */
export interface EventsFrom {
  /** Whether the event's dispatch began after the call */
  after: (event: Event) => boolean;
  /** Releases the marker. Harmless when called again. */
  stop: () => void;
}

// The order in which key presses and clicks began their dispatch, kept while
// an overlay is open: one capture listener on the window numbers each event
// before it reaches anything else.
let clock = 0;
const mark = (event: Event): void => {
  seen.set(event, ++clock);
};

const toggleMark = (view: Window, d: number): void => {
  const u = (seen.get(view) ?? 0) + d;
  seen.set(view, u);
  if (u === (d + 1) / 2)
    for (const t of ["keydown", "click"])
      if (d > 0) view.addEventListener(t, mark, true);
      else view.removeEventListener(t, mark, true);
};

/**
 * Tells the events that came after this call from the one that was already
 * on its way: "the event that opened an overlay never dismisses it".
 *
 * @param element - An element of the overlay, which says which window it is in
 * @returns `after(event)`, and `stop()` for when the overlay closes
 */
export const eventsFrom = (element: HTMLElement): EventsFrom => {
  const view = element.ownerDocument.defaultView!;
  let since = clock;
  toggleMark(view, 1);
  return {
    after: (event) => (seen.get(event) ?? 0) > since,
    stop: () => {
      if (since >= 0) {
        since = -1;
        toggleMark(view, -1);
      }
    },
  };
};

/** A modal's place in the Escape stack: see onModalEscape. */
export interface ModalEscape {
  /**
   * True for the rest of the task the modal opened in, for the one event the
   * marker cannot number: the `cancel` the browser sends the topmost modal
   * `<dialog>` for the key press that opened it, when the page stopped that
   * key press before it reached the window.
   */
  opening: boolean;
  /** Takes the modal off the stack. Harmless when called again. */
  stop: () => void;
}

interface EscapeEntry extends ModalEscape {
  e: HTMLElement;
  v: Window & typeof globalThis;
  s: number;
  d: () => unknown;
  refuseCancel: () => void;
  clearRefusal: () => void;
}

// The open modals, in the order they opened: the last one is on top.
const escapes: EscapeEntry[] = [];

const onEscapeKey = (event: KeyboardEvent): void => {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  let at = escapes.length;
  while (
    at-- &&
    (escapes[at].v !== event.currentTarget ||
      (!escapes[at].e.isConnected && (escapes[at].stop(), true)))
  );
  const top = escapes[at];
  const open = (event.composedPath() as Partial<Element>[]).find(
    (n) => n.localName === "dialog" && n.hasAttribute?.("open"),
  );
  if (!top || (open && open !== top.e)) return;
  if (isImeComposing(event)) {
    top.refuseCancel();
    return;
  }
  event.preventDefault();
  if ((seen.get(event) ?? 0) > top.s) {
    top.opening = false;
    top.clearRefusal();
    top.d();
  }
};

/**
 * Escape for a modal, handled as a key press. One bubble listener on the
 * window serves every open modal: after the listeners on the document, so
 * whatever is open inside the modal keeps a key it has used, and wherever
 * focus is, the body included. Only the topmost modal is told, and never for
 * the key press that opened it (see eventsFrom).
 *
 * @param element - The modal's element, which says which window it is in
 * @param escape - Called for an Escape that is the modal's: it closes, or refuses
 * @param d - Optional key handler when Escape dispatches a cancelable `cancel` event
 * @returns The modal's entry: `opening`, and `stop()` for when it closes
 */
export const onModalEscape = (
  element: HTMLElement,
  escape: () => void,
  d?: (() => unknown) | false,
): ModalEscape => {
  const v = element.ownerDocument.defaultView!;
  let refusingCancel = false;
  let refusalTimer: ReturnType<typeof setTimeout> | undefined;
  function onKeyUp(event: KeyboardEvent): void {
    if (event.key === "Escape" || event.keyCode === 27) clearRefusal();
  }
  function clearRefusal(): void {
    refusingCancel = false;
    if (refusalTimer !== undefined) {
      clearTimeout(refusalTimer);
      refusalTimer = undefined;
    }
    v.removeEventListener("keyup", onKeyUp);
  }
  const refuseCancel = (): void => {
    clearRefusal();
    refusingCancel = true;
    v.addEventListener("keyup", onKeyUp);
    refusalTimer = setTimeout(clearRefusal, 0);
  };
  const onCancel = (event: Event): void => {
    if (!event.cancelable) {
      // The browser will close the dialog whatever a listener does: let the
      // normal close path run so the component's state follows.
      clearRefusal();
      if (!entry.opening) escape();
      return;
    }
    event.preventDefault();
    if (refusingCancel) {
      clearRefusal();
      return;
    }
    if (!entry.opening) escape();
  };
  const entry: EscapeEntry = {
    e: element,
    v,
    s: clock,
    d: d || escape,
    refuseCancel,
    clearRefusal,
    opening: true,
    stop: () => {
      clearRefusal();
      const at = escapes.indexOf(entry);
      if (at < 0) return;
      escapes.splice(at, 1);
      toggleMark(v, -1);
      element.removeEventListener("cancel", onCancel);
      if (!escapes.some((other) => other.v === v))
        v.removeEventListener("keydown", onEscapeKey);
    },
  };
  toggleMark(v, 1);
  escapes.push(entry);
  element.addEventListener("cancel", onCancel);
  v.addEventListener("keydown", onEscapeKey);
  setTimeout(() => {
    entry.opening = false;
  }, 0);
  return entry;
};

// The open standard sheets that close on Escape from the document
const openSheets = new Set<HTMLElement>();

/** Whether `node` sits inside `ancestor`, crossing slots and shadow roots. */
const isInside = (ancestor: Node, node: Node): boolean => {
  for (let cur: Node | null = node; cur; ) {
    if (cur === ancestor) return true;
    cur = (cur as Element).assignedSlot ?? cur.parentNode ?? shadowHost(cur);
  }
  return false;
};

/** Records whether a standard sheet that closes on Escape is open. */
export const setSheetOpen = (element: HTMLElement, open: boolean): void => {
  if (open) openSheets.add(element);
  else openSheets.delete(element);
};

/**
 * Whether an open modal on the Escape stack, or an open standard sheet on
 * `event`'s composed path, sits inside `element` (crossing slots and shadow
 * roots). That one takes the Escape, so `element` must not close too.
 * Disconnected standard sheets are pruned so a sheet removed without
 * close/destroy neither leaks nor blocks an outer sheet.
 */
export const escapeTakenInside = (element: HTMLElement, event?: Event): boolean => {
  if (escapes.some((entry) => entry.e !== element && entry.e.isConnected && isInside(element, entry.e))) {
    return true;
  }
  const path = event?.composedPath();
  for (const sheet of openSheets) {
    if (!sheet.isConnected) {
      openSheets.delete(sheet);
      continue;
    }
    if (sheet !== element && (!path || path.includes(sheet)) && isInside(element, sheet)) {
      return true;
    }
  }
  return false;
};
