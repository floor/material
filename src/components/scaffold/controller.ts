// src/components/scaffold/controller.ts
import { PREFIX } from "../../core/config";
import { shadowHost } from "../../core/dom/shadow-host";
import { warnDev } from "../../core/utils/warn";
import type { ScaffoldLayout, ScaffoldPane, ScaffoldSize } from "./types";

/** Where the supporting pane can sit. */
export const SUPPORTING_POSITIONS = ["leading", "trailing"] as const;

/** The panes of each layout, the first one first: the pane `dismiss()` returns to. */
export const PANES: Record<ScaffoldLayout, ScaffoldPane[]> = {
  "list-detail": ["list", "detail"],
  "supporting-pane": ["main", "supporting"],
  "split-pane": ["primary", "secondary"],
  feed: ["feed"],
  "single-pane": ["main"],
};

const SIZES: ScaffoldSize[] = ["compact", "medium", "expanded", "large", "extra-large"];

/** A pane's default name for assistive technology: "List", "Detail", "Main", "Supporting", "Feed". */
export const paneLabel = (layout: ScaffoldLayout, pane: ScaffoldPane, label?: string | null): string | null =>
  layout === "single-pane" ? (label?.trim() ? label : null) : label ?? (pane[0] as string).toUpperCase() + pane.slice(1);

export const labelPane = (cell: HTMLElement, label: string | null): void => {
  if (label === null) {
    cell.removeAttribute("role");
    cell.removeAttribute("aria-label");
  } else {
    cell.setAttribute("role", "group");
    cell.setAttribute("aria-label", label);
  }
};

/** The panes of a layout in the order they are in the document and on screen. */
export const paneOrder = (layout: ScaffoldLayout, side: "leading" | "trailing"): ScaffoldPane[] =>
  layout === "supporting-pane" && side === "leading" ? [...PANES[layout]].reverse() : PANES[layout];

/** The nodes of a scaffold the controller works on, whoever made them. */
export interface ScaffoldTree {
  /** Carries `data-layout`, `data-pane` and `data-supporting`. */
  root: HTMLElement;
  /** The query container of the fit, inside the margins. */
  panes: HTMLElement;
  grid: HTMLElement;
  /** The element the queries style: its size changes with the size class and the fit. */
  state: HTMLElement;
  cells: Map<ScaffoldPane, HTMLElement>;
}

/** What differs between a tree the factory built and one an element adopted. */
export interface ScaffoldOwner {
  /** Whether a pane has anything in it. */
  filled: (pane: ScaffoldPane) => boolean;
  /** Whether anything stands beside the panes: a leading or a trailing region. */
  beside: () => boolean;
  /** Asks before the selected pane changes; false refuses. */
  ask: (pane: ScaffoldPane, from: ScaffoldPane) => boolean;
  /**
   * The selected pane is now this one: told when it is committed, before focus
   * moves and whether or not anything is reported. For an owner that says the
   * pane somewhere of its own (an element's attribute).
   */
  selected?: (pane: ScaffoldPane) => void;
  /** The size class is now this one, the first layout's included: told the same way. */
  sized?: (size: ScaffoldSize) => void;
  /** A report: what was sampled when the change was seen. It commits nothing. */
  changed: (pane: ScaffoldPane, visible: ScaffoldPane[]) => void;
  resized: (size: ScaffoldSize) => void;
}

export interface ScaffoldController {
  getPane: () => ScaffoldPane;
  getVisible: () => ScaffoldPane[];
  getSize: () => ScaffoldSize;
  show: (pane: ScaffoldPane) => boolean;
  dismiss: () => boolean;
  /** Writes the selected pane without asking and without an event. */
  setPane: (pane: ScaffoldPane) => void;
  setSupportingPosition: (side: "leading" | "trailing") => void;
  destroy: () => void;
}

/**
 * The selected pane, the requests to change it, focus when a pane stops being
 * rendered, and what the width reports: everything a scaffold does once its
 * tree exists. The arrangement itself is the stylesheet's.
 */
export const createController = (
  tree: ScaffoldTree,
  layout: ScaffoldLayout,
  start: { pane?: ScaffoldPane; supporting?: "leading" | "trailing" },
  owner: ScaffoldOwner,
): ScaffoldController => {
  const { root, panes, grid, state, cells } = tree;
  const names = PANES[layout];
  const first = names[0] as ScaffoldPane;
  let destroyed = false;

  let selected: ScaffoldPane = start.pane && names.includes(start.pane) ? start.pane : first;
  let side: "leading" | "trailing" = start.supporting === "leading" ? "leading" : "trailing";
  let order = paneOrder(layout, side);
  root.setAttribute("data-layout", layout);
  root.setAttribute("data-pane", selected);
  if (layout === "supporting-pane") root.setAttribute("data-supporting", side);

  const rendered = (name: ScaffoldPane): boolean => (cells.get(name) as HTMLElement).getClientRects().length > 0;
  const visible = (): ScaffoldPane[] => order.filter(rendered);
  // The class the stylesheet's queries wrote. With no layout there is none, and
  // anything that is not one of the five words is not a class either: the
  // answer is then the narrowest.
  const readSize = (style: CSSStyleDeclaration): ScaffoldSize => {
    const read = style.getPropertyValue(`--${PREFIX}-scaffold-size`).trim() as ScaffoldSize;
    return SIZES.includes(read) ? read : "compact";
  };

  // The focused element, as the roots the scaffold stands in know it, the
  // innermost first: a shadow root has an active element even when it is
  // closed and the document cannot see into it. A root with none is passed
  // (focus may be in content slotted from outside it); then down through open
  // roots to the element itself.
  const active = (): Element | null => {
    let scope = root.getRootNode() as Document | ShadowRoot;
    let found = scope.activeElement ?? null;
    while (!found) {
      const host = shadowHost(scope);
      if (!host) break;
      scope = host.getRootNode() as Document | ShadowRoot;
      found = scope.activeElement ?? null;
    }
    while (found?.shadowRoot?.activeElement) found = found.shadowRoot.activeElement;
    return found;
  };

  const paneBarPrefix = `${PREFIX}-scaffold__pane-bar--`;
  const paneGroup = (name: ScaffoldPane): HTMLElement[] => {
    const top = grid.querySelector<HTMLElement>(`:scope > .${paneBarPrefix}top.${paneBarPrefix}${name}`);
    const cell = cells.get(name) as HTMLElement;
    const bottom = grid.querySelector<HTMLElement>(`:scope > .${paneBarPrefix}bottom.${paneBarPrefix}${name}`);
    return [top, cell, bottom].filter((node): node is HTMLElement => node !== null);
  };

  // The pane that holds focus, through slots and shadow hosts: a field inside
  // a custom element in a pane (or its pane-local bar) is not found by contains().
  const focusedPane = (): ScaffoldPane | null => {
    for (let node: Node | null = active(); node; ) {
      for (const [name, cell] of cells) {
        if (node === cell) return name;
        if (node instanceof Element && node.parentNode === grid && node.classList.contains(`${paneBarPrefix}${name}`)) {
          return name;
        }
      }
      node = (node as Element).assignedSlot ?? node.parentNode ?? shadowHost(node);
    }
    return null;
  };

  // When the pane that holds focus is no longer rendered, focus goes to the
  // pane now selected. Nothing else moves focus.
  const followFocus = (held: ScaffoldPane | null): void => {
    if (!held || held === selected || rendered(held)) return;
    (cells.get(selected) as HTMLElement).focus({ preventScroll: true });
  };

  // Observe the sentinel's box, but read the CSS flag. Zoom can round
  // the computed block size without changing which panes fit.
  const readFit = (style: CSSStyleDeclaration): boolean =>
    style.getPropertyValue(`--${PREFIX}-scaffold-fit`).trim() === "1px";
  const laidOut = (): boolean => state.getClientRects().length > 0;
  let lastSize: ScaffoldSize | null = null;
  let lastFit = false;
  let reportingWidth = false;

  const measuredWidth = (): number => {
    const width = Number.parseFloat(getComputedStyle(panes).width);
    return Number.isFinite(width) ? width : 0;
  };

  const apply = (next: ScaffoldPane, report = false): void => {
    selected = next;
    // The first selection change enables the entering pane's transition.
    root.setAttribute("data-moved", "");
    root.setAttribute("data-pane", next);
    const shown = report && visible();
    if (shown && !reportingWidth && observer && laidOut()) lastFit = readFit(getComputedStyle(state));
    // The owner's callback can re-enter through the reflected attribute.
    owner.selected?.(next);
    if (!destroyed) followFocus(focusedPane());
    if (!destroyed && shown) owner.changed(next, shown);
  };

  const known = (next: ScaffoldPane): boolean => {
    if (names.includes(next)) return true;
    // String(): a template throws on a Symbol, and this value is not checked yet.
    warnDev("Scaffold", `no "${String(next)}" pane in ${layout}`);
    return false;
  };

  const show = (next: ScaffoldPane): boolean => {
    if (destroyed || !known(next) || next === selected) return false;
    if (!owner.filled(next)) {
      warnDev("Scaffold", `the "${next}" pane is empty`);
      return false;
    }
    if (!owner.ask(next, selected) || destroyed || next === selected) return false;
    apply(next, true);
    return true;
  };

  // From 600px, what stands beside the panes must leave them 320px inside the
  // margins: under that the combination is not supported. Said once, in
  // development. The observer calls this with a layout only, and the observed
  // element also changes size when the pane area crosses 320px, so a region
  // made wider inside one size class is seen. The width is the pane area's
  // layout width, as the fit query decides it: a transform on an ancestor
  // changes the rectangle and not the layout. A mounted pane area of no width
  // warns; a scaffold that is not rendered is caught before this, by the
  // observer's own test of a layout.
  let warned = false;
  const warnNarrow = (now: ScaffoldSize): void => {
    if (warned || now === "compact" || !owner.beside()) return;
    const width = measuredWidth();
    if (width >= 320) return;
    warned = true;
    warnDev("Scaffold", `the regions beside the panes leave them ${width}px; under 320px is not supported`);
  };

  // One observer, on the element the queries style: its size changes when the
  // size class or the fit changes, whatever the scaffold's own box does.
  const observer = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => {
        if (destroyed || !laidOut()) return;
        // Focus and subsequent handlers can run app code. Capture the
        // payload and commit the sampled layout before dispatching any.
        const style = getComputedStyle(state);
        const size = readSize(style);
        const fit = readFit(style);
        const pane = selected;
        const previousSize = lastSize;
        const visiblePanes = previousSize !== null && fit !== lastFit
          ? (fit ? [...order] : [pane])
          : null;
        lastSize = size;
        lastFit = fit;
        reportingWidth = true;
        try {
          if (size !== previousSize) owner.sized?.(size);
          if (destroyed) return;
          warnNarrow(size);
          followFocus(focusedPane());
          if (destroyed) return;
          if (previousSize !== null && size !== previousSize) owner.resized(size);
          if (!destroyed && visiblePanes) owner.changed(pane, visiblePanes);
        } finally {
          reportingWidth = false;
        }
      })
    : null;
  observer?.observe(state);

  return {
    getPane: () => selected,
    getVisible: visible,
    getSize: () => readSize(getComputedStyle(state)),
    show,
    dismiss: () => show(first),
    setPane(next) {
      if (!destroyed && known(next) && next !== selected) apply(next);
    },
    setSupportingPosition(next) {
      if (destroyed) return;
      if (layout !== "supporting-pane" || !(SUPPORTING_POSITIONS as readonly string[]).includes(next)) {
        warnDev("Scaffold", `no "${String(next)}" side in ${layout}`);
        return;
      }
      if (next === side) return;
      side = next;
      order = paneOrder(layout, side);
      // The order in the document is the order on screen, so one of the two
      // cells moves: the one that does not hold focus, because a node taken out
      // of the tree and put back loses the focus inside it. A moved scroller
      // loses its offset in some engines on every way of moving it, so the
      // offset is read before the move and written after it.
      const [firstName, secondName] = order as [ScaffoldPane, ScaffoldPane];
      const movingName = focusedPane() === firstName ? secondName : firstName;
      const movingNodes = paneGroup(movingName);
      const movingCell = cells.get(movingName) as HTMLElement;
      const top = movingCell.scrollTop;
      const left = movingCell.scrollLeft;
      const reference = movingName === firstName ? (paneGroup(secondName)[0] ?? null) : null;
      const move = (grid as unknown as { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
      for (const node of movingNodes) {
        if (typeof move === "function") move.call(grid, node, reference);
        else grid.insertBefore(node, reference);
      }
      movingCell.scrollTop = top;
      movingCell.scrollLeft = left;
      root.setAttribute("data-supporting", side);
    },
    destroy() {
      destroyed = true;
      observer?.disconnect();
    },
  };
};
