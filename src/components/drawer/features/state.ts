import { DrawerConfig } from "../types";
import { DRAWER_EVENTS } from "../constants";
import { deepActiveElement, tabStops } from "../../../core/dom/focus";
import { hideFromTopLayer, holdInert, onModalEscape, onTopLayerClose, showInTopLayer, type ModalEscape } from "../../../core/dom/layer";

interface StateBaseComponent {
  element: HTMLElement;
  getClass: (name: string) => string;
  emit: (event: string, data?: unknown) => void;
}

/**
 * What withState adds
 */
export interface StateFeature {
  scrimElement: HTMLElement | null;
  drawerState: {
    open: () => void;
    close: () => void;
    toggle: () => void;
    isOpen: () => boolean;
  };
  _stateCleanup: () => void;
}

// Drawer modals share ownership so closing one cannot unlock another.
interface ModalState {
  roots: HTMLElement[];
  inertReleases: (() => void)[];
  overflow: string;
  priority: string;
}
const modals = new WeakMap<Document, ModalState>();
function updateBackground(doc: Document, state: ModalState): void {
  state.inertReleases.splice(0).forEach(release => release());
  const topmost = state.roots.at(-1);
  let branch: Element | undefined = topmost && topmost.localName !== "dialog" ? topmost : undefined;
  while (branch?.parentElement) {
    for (const sibling of branch.parentElement.children) {
      if (sibling !== branch) state.inertReleases.push(holdInert(sibling));
    }
    branch = branch.parentElement;
    if (branch === doc.body) break;
  }
}
function acquireModal(root: HTMLElement): void {
  const doc = root.ownerDocument;
  let state = modals.get(doc);
  if (!state) {
    state = { roots: [], inertReleases: [], overflow: doc.body.style.overflow, priority: doc.body.style.getPropertyPriority("overflow") };
    modals.set(doc, state);
    doc.body.style.setProperty("overflow", "hidden");
  }
  if (!state.roots.includes(root)) state.roots.push(root);
  updateBackground(doc, state);
}
function releaseModal(root: HTMLElement): void {
  const doc = root.ownerDocument;
  const state = modals.get(doc);
  if (!state || !state.roots.includes(root)) return;
  state.roots = state.roots.filter(element => element !== root);
  updateBackground(doc, state);
  if (!state.roots.length) {
    doc.body.style.setProperty("overflow", state.overflow, state.priority);
    modals.delete(doc);
  }
}

/** Standard drawers remain in the page; modal drawers own focus and background interaction. */
export const withState = (config: DrawerConfig) => <C extends StateBaseComponent>(component: C): C & StateFeature => {
  const root = component.element;
  const doc = root.ownerDocument;
  const isModal = config.variant === "modal";
  const top = config.layer === "top";
  const dismissible = config.dismissible !== false;
  let isOpen = config.open === true;
  let destroyed = false;
  let frame: number | null = null;
  let previousFocus: HTMLElement | null = null;
  // A modal drawer's place among the open modals, while it is open: Escape is
  // a key press handled there, for the topmost one, in both layers
  let escape: ModalEscape | undefined;
  // In the top layer the root's ::backdrop is the scrim
  const scrimElement = isModal && !top ? doc.createElement("div") : null;
  if (scrimElement) {
    scrimElement.className = component.getClass("drawer__scrim");
    scrimElement.setAttribute("aria-hidden", "true");
    if (dismissible) scrimElement.addEventListener("click", close);
  }
  const cancelFocus = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };
  const hasLayout = (element: Element) => ((element as HTMLElement).offsetWidth || element.getClientRects().length) > 0;
  const focusable = (): HTMLElement[] => {
    const usable = (element: HTMLElement) => {
      const style = doc.defaultView!.getComputedStyle(element);
      return !element.matches('[aria-disabled="true"]') && !element.closest('[hidden]') && style.display !== 'none' && style.visibility !== 'hidden';
    };
    if (hasLayout(root)) return tabStops(root).filter(usable);
    // Fallback for layout-free test DOMs (e.g. JSDOM) using the same shadow + slot walk.
    const found: HTMLElement[] = [];
    const visit = (element: Element): void => {
      const assigned = element.localName === "slot" && (element as Partial<HTMLSlotElement>).assignedElements?.({ flatten: true });
      if (
        !assigned &&
        (element as HTMLElement).tabIndex >= 0 &&
        !element.matches(":disabled,[inert] *,[inert],[aria-hidden='true']") &&
        usable(element as HTMLElement)
      ) found.push(element as HTMLElement);
      for (const child of assigned && assigned.length ? assigned : (element.shadowRoot ?? element).children) visit(child);
    };
    for (const child of root.children) visit(child);
    return found;
  };
  const focusInside = () => {
    const items = focusable();
    (items.find(element => element.getAttribute("aria-current") === "page") || items[0] || root).focus();
  };
  const isTopModal = () => modals.get(doc)?.roots.at(-1) === root;
  const isInside = (active: Element | null, items: HTMLElement[]) =>
    active === root || (active !== null && (root.contains(active) || items.includes(active as HTMLElement)));
  function handleKeydown(event: KeyboardEvent): void {
    if (!isOpen || !isTopModal() || event.defaultPrevented || event.key !== "Tab") return;
    const items = focusable();
    const first = items[0], last = items.at(-1), active = deepActiveElement(), out = active === root || !isInside(active, items);
    const target = !first ? root : event.shiftKey ? (active === first || out) && last : (active === last || out) && first;
    if (target) { event.preventDefault(); target.focus(); }
  }
  // Read the innermost focused element across open shadow roots and slots so
  // focus inside custom elements or slotted content stays inside the drawer.
  function handleFocus(): void {
    if (isOpen && isTopModal() && !isInside(deepActiveElement(), focusable())) focusInside();
  }
  // The root covers the page, so a click beside the sheet lands on it, as on
  // the ::backdrop behind it
  const handleBackdropClick = (event: MouseEvent): void => {
    if (event.target === root && dismissible) close();
  };
  // A drawer opened before it is on the page is shown from activate's frame
  const showTop = (): void => {
    if (root.isConnected) showInTopLayer(root, { kind: "modal" });
  };
  const synchronize = () => {
    root.classList.toggle(`${component.getClass("drawer")}--open`, isOpen);
    root.toggleAttribute("inert", !isOpen);
    root.setAttribute("aria-hidden", String(!isOpen));
    scrimElement?.classList.toggle(`${component.getClass("drawer__scrim")}--visible`, isOpen);
  };
  const activate = () => {
    if (!isModal) return;
    previousFocus = deepActiveElement() as HTMLElement | null;
    if (root.isConnected) acquireModal(root);
    escape?.stop();
    escape = onModalEscape(
      root,
      () => {
        if (dismissible) close();
      },
      top && (() => root.dispatchEvent(new Event("cancel", { cancelable: true }))),
    );
    doc.addEventListener("keydown", handleKeydown);
    doc.addEventListener("focusin", handleFocus);
    frame = requestAnimationFrame(() => {
      frame = null;
      if (destroyed || !isOpen || !root.isConnected) return;
      if (top) showTop();
      acquireModal(root);
      if (isTopModal()) focusInside();
    });
  };
  const deactivate = () => {
    cancelFocus();
    escape?.stop();
    doc.removeEventListener("keydown", handleKeydown);
    doc.removeEventListener("focusin", handleFocus);
    const restore = isTopModal();
    // Out of the top layer first: the page is inert until then. The
    // stylesheet keeps it in the top layer while the sheet slides out.
    if (top) hideFromTopLayer(root);
    releaseModal(root);
    if (restore && previousFocus?.isConnected && !previousFocus.closest('[inert]')) previousFocus.focus();
    previousFocus = null;
  };
  function open(): void {
    if (destroyed || isOpen) return;
    isOpen = true;
    // Shown closed first, so the sheet slides and the backdrop fades in
    if (top) { showTop(); void root.offsetWidth; }
    synchronize(); activate();
    component.emit(DRAWER_EVENTS.OPEN);
  }
  function close(): void {
    if (destroyed || !isOpen) return;
    isOpen = false; deactivate(); synchronize();
    component.emit(DRAWER_EVENTS.CLOSE);
  }
  let stopCloses: (() => void) | null = null;
  if (top) {
    root.addEventListener("click", handleBackdropClick);
    // A close the browser made on its own still closes the drawer
    stopCloses = onTopLayerClose(root, close);
  }
  synchronize();
  if (isOpen) {
    if (top) showTop();
    activate();
  }
  return {
    ...component,
    scrimElement,
    drawerState: { open, close, toggle: () => isOpen ? close() : open(), isOpen: () => isOpen },
    _stateCleanup: () => {
      if (destroyed) return;
      destroyed = true; isOpen = false; deactivate(); synchronize();
      scrimElement?.removeEventListener("click", close);
      scrimElement?.remove();
      root.removeEventListener("click", handleBackdropClick);
      stopCloses?.();
    },
  };
};
