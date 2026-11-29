// src/components/scaffold/controller.ts
import { PREFIX } from "../../core/config";
import { warnDev } from "../../core/utils/warn";
import type { ScaffoldLayout, ScaffoldPane, ScaffoldSize } from "./types";

/** The panes of each layout, the first one first: the pane `dismiss()` returns to. */
export const PANES: Record<ScaffoldLayout, ScaffoldPane[]> = {
  "list-detail": ["list", "detail"],
  "supporting-pane": ["main", "supporting"],
  feed: ["feed"],
};

const SIZES: ScaffoldSize[] = ["compact", "medium", "expanded", "large", "extra-large"];

/** A pane's default name for assistive technology: "List", "Detail", "Main", "Supporting", "Feed". */
export const paneLabel = (pane: ScaffoldPane): string => (pane[0] as string).toUpperCase() + pane.slice(1);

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
  setSupporting: (side: "leading" | "trailing") => void;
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
  const size = (): ScaffoldSize => {
    const read = getComputedStyle(state).getPropertyValue(`--${PREFIX}-scaffold-size`).trim() as ScaffoldSize;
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
    while (!found && (scope as ShadowRoot).host) {
      scope = (scope as ShadowRoot).host.getRootNode() as Document | ShadowRoot;
      found = scope.activeElement ?? null;
    }
    while (found?.shadowRoot?.activeElement) found = found.shadowRoot.activeElement;
    return found;
  };

  // The pane that holds focus, through slots and shadow hosts: a field inside
  // a custom element in a pane is not found by contains().
  const focusedPane = (): ScaffoldPane | null => {
    for (let node: Node | null = active(); node; ) {
      for (const [name, cell] of cells) if (node === cell) return name;
      node = (node as Element).assignedSlot ?? node.parentNode ?? (node as ShadowRoot).host ?? null;
    }
    return null;
  };

  // When the pane that holds focus is no longer rendered, focus goes to the
  // pane now selected. Nothing else moves focus.
  const followFocus = (held: ScaffoldPane | null): void => {
    if (!held || held === selected || rendered(held)) return;
    (cells.get(selected) as HTMLElement).focus({ preventScroll: true });
  };

  // The size and the visible panes last seen, for the width's reports. Every
  // call that changes the visible panes leaves them current here, so the
  // width never reports a change a call already made.
  let lastSize: ScaffoldSize | null = null;
  let lastVisible = "";

  const apply = (next: ScaffoldPane): void => {
    const held = focusedPane();
    selected = next;
    // From the first change on, a pane that enters slides in. Never before:
    // the panes a page loads with do not move.
    root.setAttribute("data-moved", "");
    root.setAttribute("data-pane", next);
    followFocus(held);
    lastVisible = visible().join(" ");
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
    if (!owner.ask(next, selected) || destroyed) return false;
    apply(next);
    owner.changed(selected, visible());
    return true;
  };

  // From 600px, what stands beside the panes must leave them 320px inside the
  // margins: under that the combination is not supported. Said once, in
  // development. The observer calls this with a layout only, and the observed
  // element also changes size when the pane area crosses 320px, so a region
  // made wider inside one size class is seen.
  let warned = false;
  const warnNarrow = (now: ScaffoldSize): void => {
    if (warned || now === "compact" || !owner.beside()) return;
    const width = panes.getBoundingClientRect().width;
    if (width >= 320) return;
    warned = true;
    warnDev("Scaffold", `the regions beside the panes leave them ${width}px; under 320px is not supported`);
  };

  // One observer, on the element the queries style: its size changes when the
  // size class or the fit changes, whatever the scaffold's own box does.
  const observer = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => {
        if (destroyed) return;
        // With no layout (not in a document, or not rendered) there is nothing
        // to report, and the layout that comes next is a first one again.
        if (!state.getClientRects().length) {
          lastSize = null;
          return;
        }
        const nowSize = size();
        warnNarrow(nowSize);
        // A pane hidden by the width: focus inside it goes to the pane shown.
        followFocus(focusedPane());
        // A first layout reports nothing: it is what the scaffold starts from.
        if (lastSize === null) {
          lastSize = nowSize;
          lastVisible = visible().join(" ");
          return;
        }
        const sizeChanged = lastSize !== nowSize;
        lastSize = nowSize;
        if (sizeChanged) owner.resized(nowSize);
        if (destroyed) return;
        // Read after the size's listeners: one of them may have changed the
        // pane, and that call has reported it.
        const nowVisible = visible();
        if (nowVisible.join(" ") === lastVisible) return;
        lastVisible = nowVisible.join(" ");
        owner.changed(selected, nowVisible);
      })
    : null;
  observer?.observe(state);

  return {
    getPane: () => selected,
    getVisible: visible,
    getSize: size,
    show,
    dismiss: () => show(first),
    setPane(next) {
      if (!destroyed && known(next) && next !== selected) apply(next);
    },
    setSupporting(next) {
      if (destroyed) return;
      if (layout !== "supporting-pane" || (next !== "leading" && next !== "trailing")) {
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
      const [before, after] = order.map((name) => cells.get(name) as HTMLElement) as [HTMLElement, HTMLElement];
      const moving = focusedPane() === order[0] ? after : before;
      const top = moving.scrollTop;
      const left = moving.scrollLeft;
      const reference = moving === before ? after : null;
      const move = (grid as unknown as { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
      if (typeof move === "function") move.call(grid, moving, reference);
      else grid.insertBefore(moving, reference);
      moving.scrollTop = top;
      moving.scrollLeft = left;
      root.setAttribute("data-supporting", side);
      lastVisible = visible().join(" ");
    },
    destroy() {
      destroyed = true;
      observer?.disconnect();
    },
  };
};
