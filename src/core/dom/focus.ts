// src/core/dom/focus.ts

/**
 * The focused element as seen from a node's own root: the shadow root it
 * lives in, or the document.
 *
 * `document.activeElement` stops at the shadow host when focus is inside a
 * shadow root, so a component rendered in one never finds its focused item
 * there. A detached node has neither root, and gets the document's.
 *
 * @param node - A node of the component, usually its element
 * @returns The active element of that node's root, or null
 */
export const activeElementOf = (node: Node): Element | null => {
  // Checked by shape: the Document and ShadowRoot of another realm (a frame,
  // a test DOM) fail instanceof.
  const root = node.getRootNode() as Node & Partial<DocumentOrShadowRoot>;
  return root.activeElement !== undefined ? root.activeElement : document.activeElement;
};

/**
 * The element that really has focus, looked for through open shadow roots:
 * where focus goes back to after an overlay closes, when the overlay may sit
 * in another root than whatever opened it.
 *
 * @returns The innermost focused element, or null
 */
export const deepActiveElement = (doc: Document = document): Element | null => {
  let active = doc.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
};

/**
 * The tab stops in a container, in the order Tab reaches them: through slots
 * to what is assigned to them and into shadow roots, which is where the
 * content of a web component sits. Slots are told by shape, as the roots are
 * above.
 */
export const tabStops = (container: Element): HTMLElement[] => {
  const found: HTMLElement[] = [];
  const visit = (element: Element): void => {
    const assigned =
      element.localName === "slot" &&
      (element as Partial<HTMLSlotElement>).assignedElements?.({ flatten: true });
    if (
      !assigned &&
      (element as HTMLElement).tabIndex >= 0 &&
      !element.matches(":disabled,[inert] *,[inert],[aria-hidden='true']") &&
      ((element as HTMLElement).offsetWidth || element.getClientRects().length) > 0
    )
      found.push(element as HTMLElement);
    for (const child of assigned && assigned.length
      ? assigned
      : (element.shadowRoot ?? element).children)
      visit(child);
  };
  for (const child of container.children) visit(child);
  return found;
};

/**
 * Keeps Tab inside a modal: from its last tab stop to its first, and Shift+Tab
 * from the first (or the modal itself) to the last. Between them the browser
 * moves focus as it always does. For a keydown listener on the modal.
 *
 * @param container - The modal, which the keydown reached
 * @param event - The keydown
 */
export const wrapTab = (container: HTMLElement, event: KeyboardEvent): void => {
  if (event.key !== "Tab" || event.defaultPrevented) return;
  const stops = tabStops(container);
  const active = deepActiveElement();
  const target = !stops.length
    ? container
    : event.shiftKey
      ? (active === stops[0] || !stops.includes(active as HTMLElement)) && stops.at(-1)
      : active === stops.at(-1) && stops[0];
  if (target) {
    event.preventDefault();
    target.focus();
  }
};

export interface FocusTrapOptions {
  /** Fallback focus target when the captured opener is disconnected or body. */
  fallbackReturn?: () => HTMLElement | null;
  /** Initial focus target on activate; pass `false` to leave initial focus to the caller. */
  initialFocus?: (() => HTMLElement | null) | false;
  /** Reclaim stray `focusin` events outside the container (e.g. non-top-layer modals). */
  reclaimFocus?: boolean;
  /** Optional predicate guarding Tab wrapping and focus reclaim (e.g. topmost modal). */
  isActive?: () => boolean;
  /** Whether to install the Tab wrap listener (default `true`). */
  wrap?: boolean;
  /** Where to attach keydown/focusin listeners (default `"container"`, or `"document"` when `reclaimFocus` is true). */
  listenerTarget?: "container" | "document";
  /** Optional custom tab-stop resolver (defaults to `tabStops(container)`). */
  stops?: () => HTMLElement[];
  /** Keep the keydown listener attached across `deactivate()` until `destroy()` (for top-layer sheets). */
  keepListener?: boolean;
}

export interface FocusTrap {
  /** Captures the active element for focus return without attaching listeners yet. */
  capture(): void;
  /** Captures return focus if not already captured, attaches trap listeners, and optionally focuses inside. */
  activate(): void;
  /** Removes trap listeners (unless `keepListener` is set) and optionally restores focus. */
  deactivate(restoreFocus?: boolean): void;
  /** Unconditionally removes all trap listeners and clears captured focus. */
  destroy(): void;
  readonly active: boolean;
}

/**
 * Shared modal focus containment and focus-return controller.
 *
 * Captures the innermost active element across open shadow roots (`deepActiveElement`),
 * keeps Tab / Shift+Tab inside `container` via `wrapTab` (or a custom `stops` resolver),
 * optionally reclaims stray `focusin` events, and restores focus on `deactivate()`.
 */
export const createFocusTrap = (
  container: HTMLElement,
  options: FocusTrapOptions = {},
): FocusTrap => {
  const {
    fallbackReturn,
    initialFocus,
    reclaimFocus = false,
    isActive,
    wrap = true,
    listenerTarget = reclaimFocus ? "document" : "container",
    stops,
    keepListener = false,
  } = options;

  let active = false;
  let captured = false;
  let returnTarget: HTMLElement | null = null;

  const targetNode = (): HTMLElement | Document =>
    listenerTarget === "document" ? container.ownerDocument : container;

  const isInside = (node: Element | null, items: HTMLElement[]): boolean =>
    node === container || (node !== null && (container.contains(node) || items.includes(node as HTMLElement)));

  const focusInside = (): void => {
    if (initialFocus === false) return;
    const requested = typeof initialFocus === "function" ? initialFocus() : null;
    const items = stops ? stops() : tabStops(container);
    (requested || items[0] || container).focus();
  };

  const handleKeydown = (event: Event): void => {
    const keyEvent = event as KeyboardEvent;
    if (isActive && !isActive()) return;
    if (!stops) {
      wrapTab(container, keyEvent);
      return;
    }
    if (keyEvent.key !== "Tab" || keyEvent.defaultPrevented) return;
    const items = stops();
    const first = items[0];
    const last = items.at(-1);
    const current = deepActiveElement();
    const out = current === container || !isInside(current, items);
    const next = !first
      ? container
      : keyEvent.shiftKey
        ? (current === first || out) && last
        : (current === last || out) && first;
    if (next) {
      keyEvent.preventDefault();
      next.focus();
    }
  };

  const handleFocusin = (): void => {
    if (isActive && !isActive()) return;
    const items = stops ? stops() : tabStops(container);
    if (!isInside(deepActiveElement(), items)) {
      const requested = typeof initialFocus === "function" ? initialFocus() : null;
      (requested || items[0] || container).focus();
    }
  };

  const capture = (): void => {
    const doc = container.ownerDocument;
    const current = deepActiveElement();
    returnTarget = current instanceof HTMLElement && current !== doc.body ? current : null;
    captured = true;
  };

  return {
    get active(): boolean {
      return active;
    },
    capture,
    activate(): void {
      if (!captured) capture();
      if (!active) {
        const node = targetNode();
        if (wrap) node.addEventListener("keydown", handleKeydown);
        if (reclaimFocus) container.ownerDocument.addEventListener("focusin", handleFocusin);
        active = true;
      }
      focusInside();
    },
    deactivate(restoreFocus = true): void {
      if (active && !keepListener) {
        const node = targetNode();
        if (wrap) node.removeEventListener("keydown", handleKeydown);
        if (reclaimFocus) container.ownerDocument.removeEventListener("focusin", handleFocusin);
        active = false;
      }
      const target = returnTarget;
      returnTarget = null;
      captured = false;
      if (!restoreFocus) return;
      const candidate =
        target?.isConnected && !target.closest("[inert]")
          ? target
          : fallbackReturn?.() ?? null;
      if (candidate?.isConnected && !candidate.closest("[inert]")) {
        candidate.focus();
      }
    },
    destroy(): void {
      if (active) {
        const node = targetNode();
        if (wrap) node.removeEventListener("keydown", handleKeydown);
        if (reclaimFocus) container.ownerDocument.removeEventListener("focusin", handleFocusin);
        active = false;
      }
      returnTarget = null;
      captured = false;
    },
  };
};
