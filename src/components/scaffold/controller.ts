// src/components/scaffold/controller.ts
import { PREFIX } from "../../core/config";
import { shadowHost } from "../../core/dom/shadow-host";
import { warnDev } from "../../core/utils/warn";
import type { ScaffoldAdapt, ScaffoldLayout, ScaffoldMargins, ScaffoldPane, ScaffoldRegion, ScaffoldRulers, ScaffoldSize } from "./types";

/** Where the supporting pane can sit. */
export const SUPPORTING_POSITIONS = ["leading", "trailing"] as const;

/** Margin density options. */
export const MARGINS = ["compact", "standard", "wide"] as const;

export const marginsOf = (value: string | null | undefined): ScaffoldMargins =>
  (MARGINS as readonly string[]).includes(value ?? "") ? (value as ScaffoldMargins) : "standard";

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
  /** Optional region elements observed on the same ResizeObserver for bar/rail rulers. */
  regions?: Partial<Record<ScaffoldRegion, HTMLElement>>;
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
  getRulers: () => ScaffoldRulers;
  setMeasureRulers: (enabled: boolean) => void;
  setAdapt: (adapt: ScaffoldAdapt) => void;
  observeRegion: (region: ScaffoldRegion, element: HTMLElement | null) => void;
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
  start: { pane?: ScaffoldPane; supporting?: "leading" | "trailing"; measureRulers?: boolean; adapt?: ScaffoldAdapt },
  owner: ScaffoldOwner,
): ScaffoldController => {
  const { root, panes, grid, state, cells } = tree;
  const regionNodes: Partial<Record<ScaffoldRegion, HTMLElement>> = { ...tree.regions };
  const names = PANES[layout];
  const first = names[0] as ScaffoldPane;
  let destroyed = false;

  let selected: ScaffoldPane = start.pane && names.includes(start.pane) ? start.pane : first;
  let side: "leading" | "trailing" = start.supporting === "leading" ? "leading" : "trailing";
  const wasStacked = root.getAttribute("data-reflow-mode") === "stacked";
  let order = paneOrder(layout, wasStacked ? "trailing" : side);
  let reflows = start.adapt === "reflow";
  let stacked: boolean | null = null;
  const scrollOffsets = new Map<HTMLElement, { top: number; left: number }>();
  if (reflows) root.setAttribute("data-adapt", "reflow");
  else root.removeAttribute("data-adapt");
  root.removeAttribute("data-reflow-mode");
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

  // The pane that holds focus, through slots and shadow hosts: a field inside
  // a custom element in a pane is not found by contains().
  const focusedPane = (): ScaffoldPane | null => {
    for (let node: Node | null = active(); node; ) {
      for (const [name, cell] of cells) if (node === cell) return name;
      node = (node as Element).assignedSlot ?? node.parentNode ?? shadowHost(node);
    }
    return null;
  };

  const orderPanes = (next: ScaffoldPane[]): void => {
    if (order[0] === next[0]) return;
    order = next;
    // Move the pane without focus and put its offsets back. Older engines
    // lose a scroller's position when insertBefore detaches it.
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
  };

  if (!reflows && wasStacked) orderPanes(paneOrder(layout, side));

  const updateReflow = (fit: boolean): void => {
    if (names.length !== 2) return;
    const previous = stacked;
    const next = reflows ? !fit : null;
    if (previous === next) return;

    // CSS provides the first-paint mode. Once connected, hold the old mode
    // until the observer can capture the pane offsets before its layout changes.
    const anchor = cells.get(focusedPane() ?? selected);
    if (next && previous !== null) {
      for (const cell of cells.values()) scrollOffsets.set(cell, { top: cell.scrollTop, left: cell.scrollLeft });
    }
    stacked = next;
    if (next === null) root.removeAttribute("data-reflow-mode");
    else root.setAttribute("data-reflow-mode", next ? "stacked" : "columns");
    orderPanes(paneOrder(layout, next ? "trailing" : side));

    if (next && anchor && scrollOffsets.size) {
      if (!getComputedStyle(grid).getPropertyValue(`--${PREFIX}-scaffold-reflow-rows`).trim()) {
        const rect = anchor.getBoundingClientRect();
        panes.scrollTop += rect.top - panes.getBoundingClientRect().top + (scrollOffsets.get(anchor)?.top ?? 0);
      } else {
        for (const [cell, offset] of scrollOffsets) cell.scrollTo(offset.left, offset.top);
      }
    } else if (previous) {
      panes.scrollTop = 0;
      for (const [cell, offset] of scrollOffsets) cell.scrollTo(offset.left, offset.top);
      scrollOffsets.clear();
    }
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

  const parsePx = (value: string, fallback = 0): number => {
    const val = Number.parseFloat(value);
    return Number.isFinite(val) ? Math.round(val * 100) / 100 : fallback;
  };
  const paneColsFor = (size: ScaffoldSize, fit: boolean, pane: ScaffoldPane): number => {
    const total = size === "compact" ? 4 : (size === "medium" || size === "expanded") ? 8 : 12;
    if (!fit || names.length < 2) return total;
    if (layout === "split-pane") return size === "large" || size === "extra-large" ? 6 : 4;
    if (pane === "list" || pane === "supporting") return 4;
    return size === "large" || size === "extra-large" ? 8 : 4;
  };

  let barTopHeight = 0;
  let barBottomHeight = 0;
  let railEdge = 0;
  let cachedMarginStart = 16;
  let cachedMarginEnd = 16;
  let cachedSafeTop = 0;
  let cachedSafeBottom = 0;
  let cachedSafeLeft = 0;
  let cachedSafeRight = 0;
  let cachedRtl = false;
  let cachedColumns = 4;
  const cachedPaneWidths = new Map<ScaffoldPane, number>(names.map((n) => [n, 0]));
  let measureRulers = start.measureRulers ?? false;
  let sampledRulers = false;
  const published = new Map<HTMLElement, Map<string, string>>();

  const writeRuler = (node: HTMLElement, name: string, value: string): void => {
    const property = `--${PREFIX}-scaffold-${name}`;
    let values = published.get(node);
    if (!values) published.set(node, values = new Map());
    if (values.get(property) === value) return;
    node.style.setProperty(property, value);
    values.set(property, value);
  };

  const publishRulers = (): void => {
    if (!measureRulers || !sampledRulers) return;
    writeRuler(root, "bar-top", `calc(${barTopHeight}px + var(--${PREFIX}-scaffold-safe-top))`);
    writeRuler(root, "bar-bottom", `calc(${barBottomHeight}px + var(--${PREFIX}-scaffold-safe-bottom))`);
    writeRuler(root, "rail-edge", `${railEdge}px`);
    writeRuler(root, "safe-start", `var(--${PREFIX}-scaffold-safe-${cachedRtl ? "right" : "left"})`);
    writeRuler(root, "safe-end", `var(--${PREFIX}-scaffold-safe-${cachedRtl ? "left" : "right"})`);
    for (const [pane, cell] of cells) {
      writeRuler(cell, "pane-width", `${cachedPaneWidths.get(pane) ?? 0}px`);
    }
  };

  const clearPublishedRulers = (): void => {
    for (const [node, values] of published) {
      for (const [property, value] of values) {
        if (node.style.getPropertyValue(property) === value) node.style.removeProperty(property);
      }
      if (node.style.length === 0) node.removeAttribute("style");
    }
    published.clear();
  };

  const buildRulers = (size: ScaffoldSize, fit: boolean): ScaffoldRulers => {
    const safeStart = cachedRtl ? cachedSafeRight : cachedSafeLeft;
    const safeEnd = cachedRtl ? cachedSafeLeft : cachedSafeRight;
    const paneMap: Partial<Record<ScaffoldPane, { readonly columns: number; readonly width: number }>> = {};
    for (const name of names) {
      paneMap[name] = Object.freeze({
        columns: paneColsFor(size, fit, name),
        width: cachedPaneWidths.get(name) ?? 0,
      });
    }
    return Object.freeze({
      size,
      marginStart: cachedMarginStart,
      marginEnd: cachedMarginEnd,
      spacer: 24,
      safeTop: cachedSafeTop,
      safeBottom: cachedSafeBottom,
      safeLeft: cachedSafeLeft,
      safeRight: cachedSafeRight,
      safeStart,
      safeEnd,
      barTop: Math.round((barTopHeight + cachedSafeTop) * 100) / 100,
      barBottom: Math.round((barBottomHeight + cachedSafeBottom) * 100) / 100,
      railEdge,
      titleRuler: Math.round((railEdge + cachedMarginStart) * 100) / 100,
      columns: cachedColumns,
      panes: Object.freeze(paneMap),
    });
  };
  let cachedRulers: ScaffoldRulers = buildRulers("compact", false);

  const cellByNode = new Map<Element, ScaffoldPane>();
  for (const [name, cell] of cells) cellByNode.set(cell, name);

  // One observer, on the element the queries style plus the region/pane boxes:
  // updates cached rulers from ResizeObserverEntry without forcing layout.
  const observer = typeof ResizeObserver === "function"
    ? new ResizeObserver((entries) => {
        if (destroyed || !laidOut()) return;
        let stateSeen = lastSize === null;
        for (const entry of entries) {
          const target = entry.target;
          if (target === state) {
            stateSeen = true;
            continue;
          }
          const box = entry.borderBoxSize?.[0];
          const inlineSize = Math.round((box ? box.inlineSize : entry.contentRect.width) * 100) / 100;
          const blockSize = Math.round((box ? box.blockSize : entry.contentRect.height) * 100) / 100;
          if (target === regionNodes.top) {
            barTopHeight = blockSize;
          } else if (target === regionNodes.bottom) {
            barBottomHeight = blockSize;
          } else if (target === regionNodes.leading) {
            railEdge = blockSize > 0 ? inlineSize : 0;
          } else {
            const paneName = cellByNode.get(target);
            if (paneName !== undefined && cachedPaneWidths.get(paneName) !== inlineSize) {
              cachedPaneWidths.set(paneName, inlineSize);
            }
          }
        }
        // Focus and subsequent handlers can run app code. Capture the
        // payload and commit the sampled layout before dispatching any.
        const style = getComputedStyle(state);
        const areaStyle = panes.parentElement ? getComputedStyle(panes.parentElement) : null;
        const size = readSize(style);
        const fit = readFit(style);
        updateReflow(fit);
        const fallbackMargin = size === "compact" ? 16 : 24;
        cachedMarginStart = areaStyle ? parsePx(areaStyle.paddingInlineStart, fallbackMargin) : fallbackMargin;
        cachedMarginEnd = areaStyle ? parsePx(areaStyle.paddingInlineEnd, fallbackMargin) : fallbackMargin;
        cachedSafeTop = parsePx(style.borderTopWidth, 0);
        cachedSafeBottom = parsePx(style.borderBottomWidth, 0);
        cachedSafeLeft = parsePx(style.borderLeftWidth, 0);
        cachedSafeRight = parsePx(style.borderRightWidth, 0);
        cachedRtl = style.direction === "rtl";
        cachedColumns = size === "compact" ? 4 : (size === "medium" || size === "expanded") ? 8 : 12;
        cachedRulers = buildRulers(size, fit);
        sampledRulers = true;
        publishRulers();
        if (!stateSeen) return;
        const pane = selected;
        const previousSize = lastSize;
        const visiblePanes = previousSize !== null && fit !== lastFit
          ? (fit || stacked ? [...order] : [pane])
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
  observer?.observe(state, { box: "border-box" });
  for (const r of ["top", "bottom", "leading"] as const) {
    if (regionNodes[r]) observer?.observe(regionNodes[r]!, { box: "border-box" });
  }
  for (const cell of cells.values()) observer?.observe(cell, { box: "border-box" });

  return {
    getPane: () => selected,
    getVisible: visible,
    getSize: () => readSize(getComputedStyle(state)),
    getRulers: () => cachedRulers,
    setAdapt(adapt) {
      const enabled = adapt === "reflow";
      if (enabled === reflows) return;
      const held = focusedPane();
      reflows = enabled;
      if (enabled) root.setAttribute("data-adapt", "reflow");
      else root.removeAttribute("data-adapt");
      if (!enabled || laidOut()) updateReflow(enabled && readFit(getComputedStyle(state)));
      followFocus(held);
    },
    setMeasureRulers(enabled) {
      measureRulers = enabled;
      if (enabled) publishRulers();
      else clearPublishedRulers();
    },
    observeRegion(region, element) {
      const prev = regionNodes[region];
      if (prev && prev !== element) observer?.unobserve(prev);
      if (element) {
        regionNodes[region] = element;
        if (region === "top" || region === "bottom" || region === "leading") observer?.observe(element, { box: "border-box" });
      } else {
        delete regionNodes[region];
        if (region === "top") barTopHeight = 0;
        else if (region === "bottom") barBottomHeight = 0;
        else if (region === "leading") railEdge = 0;
        cachedRulers = buildRulers(lastSize ?? "compact", lastFit);
        publishRulers();
      }
    },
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
      orderPanes(paneOrder(layout, stacked ? "trailing" : side));
      root.setAttribute("data-supporting", side);
    },
    destroy() {
      destroyed = true;
      observer?.disconnect();
      clearPublishedRulers();
    },
  };
};
