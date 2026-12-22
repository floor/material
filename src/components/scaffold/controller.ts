// src/components/scaffold/controller.ts
import { PREFIX } from "../../core/config";
import { shadowHost } from "../../core/dom/shadow-host";
import { warnDev } from "../../core/utils/warn";
import { isFlippableLayout, isSplitLayout, isUnnamedDefaultLayout, paneWidthOf, PRESET_LAYOUTS, resolveLayout } from "./layouts";
import type { ScaffoldLayout, ScaffoldMargins, ScaffoldPane, ScaffoldRegion, ScaffoldRulers, ScaffoldSize } from "./types";

/** Where the supporting pane can sit. */
export const SUPPORTING_POSITIONS = ["leading", "trailing"] as const;

/** Margin density options. */
export const MARGINS = ["compact", "standard", "wide"] as const;

export const marginsOf = (value: string | null | undefined): ScaffoldMargins =>
  (MARGINS as readonly string[]).includes(value ?? "") ? (value as ScaffoldMargins) : "standard";

/** The panes of each layout, the first one first: the pane `dismiss()` returns to. */
export const PANES: Record<ScaffoldLayout, ScaffoldPane[]> = Object.fromEntries(
  (Object.keys(PRESET_LAYOUTS) as ScaffoldLayout[]).map((key) => [
    key,
    PRESET_LAYOUTS[key].panes.map((pane) => pane.name),
  ]),
) as Record<ScaffoldLayout, ScaffoldPane[]>;

const SIZES: ScaffoldSize[] = ["compact", "medium", "expanded", "large", "extra-large"];

/** A pane's default name for assistive technology: "List", "Detail", "Main", "Supporting", "Feed". */
export const paneLabel = (layout: ScaffoldLayout, pane: ScaffoldPane, label?: string | null): string | null =>
  pane === "extra"
    ? label ?? "Side sheet"
    : isUnnamedDefaultLayout(resolveLayout(layout))
      ? (label?.trim() ? label : null)
      : label ?? (pane[0] as string).toUpperCase() + pane.slice(1);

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
export const paneOrder = (layout: ScaffoldLayout, side: "leading" | "trailing"): ScaffoldPane[] => {
  const def = resolveLayout(layout);
  const names = def.panes.map((pane) => pane.name);
  return isFlippableLayout(def) && side === "leading" ? names.reverse() : names;
};

// The CSS flags carry the fit independently of zoom and probe padding.
export const readFit = (style: CSSStyleDeclaration): boolean =>
  style.getPropertyValue(`--${PREFIX}-scaffold-fit`).trim() === "1px";
export const readExtra = (style: CSSStyleDeclaration): boolean =>
  style.getPropertyValue(`--${PREFIX}-scaffold-third-fit`).trim() === "1px";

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
  setExtraOpen: (open: boolean) => void;
  observeExtra: (cell: HTMLElement) => void;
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
  start: { pane?: ScaffoldPane; supporting?: "leading" | "trailing"; measureRulers?: boolean },
  owner: ScaffoldOwner,
): ScaffoldController => {
  const { root, panes, grid, state, cells } = tree;
  const def = resolveLayout(layout);
  const regionNodes: Partial<Record<ScaffoldRegion, HTMLElement>> = { ...tree.regions };
  const names = def.panes.map((pane) => pane.name);
  const first = def.home;
  let destroyed = false;

  let selected: ScaffoldPane = start.pane && names.includes(start.pane) ? start.pane : first;
  let side: "leading" | "trailing" = start.supporting === "leading" ? "leading" : "trailing";
  let order = paneOrder(layout, side);
  root.setAttribute("data-layout", layout);
  root.setAttribute("data-pane", selected);
  if (isFlippableLayout(def)) root.setAttribute("data-supporting", side);

  const rendered = (name: ScaffoldPane): boolean => !!cells.get(name)?.getClientRects().length;
  const visible = (): ScaffoldPane[] => {
    const renderedPanes = order.filter(rendered);
    if (rendered("extra")) renderedPanes.push("extra");
    return renderedPanes;
  };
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

  const laidOut = (): boolean => state.getClientRects().length > 0;
  let lastSize: ScaffoldSize | null = null;
  let lastFit = false;
  let lastExtra = false;
  let lastVisible: ScaffoldPane[] | null = null;
  let reportingWidth = false;

  const samePanes = (a: readonly ScaffoldPane[], b: readonly ScaffoldPane[] | null): boolean =>
    b !== null && a.length === b.length && a.every((pane, i) => pane === b[i]);

  const measuredWidth = (): number => {
    const width = Number.parseFloat(getComputedStyle(panes).width);
    return Number.isFinite(width) ? width : 0;
  };

  // Resolve the third-pane fit from the unzoomed layout width of __panes so
  // WebKit's CSS zoom double-scaling of 100cqw cannot shift the extra-pane
  // cutoff (#982).
  const syncExtraDelay = (): void => {
    if (!root.hasAttribute("data-extra-open")) {
      grid.style.removeProperty(`--${PREFIX}-scaffold-extra-delay`);
      return;
    }
    const panesWidth = measuredWidth();
    if (panesWidth <= 0) return;
    const gridStyle = getComputedStyle(grid);
    const extraSize = parsePx(gridStyle.getPropertyValue(`--${PREFIX}-scaffold-extra-size`), 400);
    const extraFixed = isSplitLayout(def)
      ? 320
      : parsePx(gridStyle.getPropertyValue(`--${PREFIX}-scaffold-extra-fixed`), 412);
    const extraMin = extraFixed + 24 + 320 + 24 + extraSize;
    grid.style.setProperty(`--${PREFIX}-scaffold-extra-delay`, panesWidth >= extraMin ? "-1s" : "0s");
  };

  const apply = (next: ScaffoldPane, report = false): void => {
    selected = next;
    // The first selection change enables the entering pane's transition.
    root.setAttribute("data-moved", "");
    root.setAttribute("data-pane", next);
    const shown = report && visible();
    if (shown && !reportingWidth && observer && laidOut()) {
      const style = getComputedStyle(state);
      lastFit = readFit(style);
      lastExtra = readExtra(style);
    }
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
  const paneColsFor = (size: ScaffoldSize, fit: boolean, extra: boolean, pane: ScaffoldPane): number => {
    if (extra) return 4;
    if (pane === "extra") return 0;
    const total = size === "compact" ? 4 : (size === "medium" || size === "expanded") ? 8 : 12;
    if (!fit || names.length < 2) return total;
    if (isSplitLayout(def)) return size === "large" || size === "extra-large" ? 6 : 4;
    if (paneWidthOf(def, pane) !== "flex") return 4;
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

  // A rebuild that moves no value keeps the cached object, so a pane-only
  // change (a pane bar appearing, for example) never replaces the snapshot.
  const sameRulers = (a: ScaffoldRulers, b: ScaffoldRulers): boolean => {
    if (a.size !== b.size || a.marginStart !== b.marginStart || a.marginEnd !== b.marginEnd ||
        a.spacer !== b.spacer || a.safeTop !== b.safeTop || a.safeBottom !== b.safeBottom ||
        a.safeLeft !== b.safeLeft || a.safeRight !== b.safeRight || a.safeStart !== b.safeStart ||
        a.safeEnd !== b.safeEnd || a.barTop !== b.barTop || a.barBottom !== b.barBottom ||
        a.railEdge !== b.railEdge || a.titleRuler !== b.titleRuler || a.columns !== b.columns) {
      return false;
    }
    const names = Object.keys(a.panes) as ScaffoldPane[];
    for (const name of names) {
      const left = a.panes[name];
      const right = b.panes[name];
      if (!left || !right || left.columns !== right.columns || left.width !== right.width) return false;
    }
    return Object.keys(b.panes).length === names.length;
  };
  const buildRulers = (size: ScaffoldSize, fit: boolean, extra = false): ScaffoldRulers => {
    const safeStart = cachedRtl ? cachedSafeRight : cachedSafeLeft;
    const safeEnd = cachedRtl ? cachedSafeLeft : cachedSafeRight;
    const paneMap: Partial<Record<ScaffoldPane, { readonly columns: number; readonly width: number }>> = {};
    for (const name of cells.keys()) {
      paneMap[name] = Object.freeze({
        columns: paneColsFor(size, fit, extra, name),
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
          if (target === state || target === panes) {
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
        syncExtraDelay();
        const style = getComputedStyle(state);
        const areaStyle = panes.parentElement ? getComputedStyle(panes.parentElement) : null;
        const size = readSize(style);
        const extra = readExtra(style);
        const fit = extra || readFit(style);
        const fallbackMargin = size === "compact" ? 16 : 24;
        cachedMarginStart = areaStyle ? parsePx(areaStyle.paddingInlineStart, fallbackMargin) : fallbackMargin;
        cachedMarginEnd = areaStyle ? parsePx(areaStyle.paddingInlineEnd, fallbackMargin) : fallbackMargin;
        if (isSplitLayout(def)) {
          const halfOffset = Math.round(((railEdge + cachedMarginStart - cachedMarginEnd) / 2) * 100) / 100;
          root.style.setProperty(`--${PREFIX}-scaffold-split-secondary`, `calc(50% + ${halfOffset}px - 12px)`);
        }
        cachedSafeTop = parsePx(style.borderTopWidth, 0);
        cachedSafeBottom = parsePx(style.borderBottomWidth, 0);
        cachedSafeLeft = parsePx(style.borderLeftWidth, 0);
        cachedSafeRight = parsePx(style.borderRightWidth, 0);
        cachedRtl = style.direction === "rtl";
        cachedColumns = size === "compact" ? 4 : (size === "medium" || size === "expanded") ? 8 : 12;
        const rebuilt = buildRulers(size, fit, extra);
        if (!sameRulers(rebuilt, cachedRulers)) cachedRulers = rebuilt;
        sampledRulers = true;
        publishRulers();
        if (!stateSeen) return;
        const pane = selected;
        const previousSize = lastSize;
        // The event's visible list comes from the same function as
        // getVisible(), and is compared before dispatch: the event fires only
        // when what is rendered actually changed (#2114). Fit stays a separate
        // value, for the drag handle.
        const nextVisible = visible();
        const visiblePanes = previousSize !== null && !samePanes(nextVisible, lastVisible)
          ? nextVisible
          : null;
        lastSize = size;
        lastFit = fit;
        lastExtra = extra;
        lastVisible = nextVisible;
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
  observer?.observe(panes, { box: "border-box" });
  for (const r of ["top", "bottom", "leading"] as const) {
    if (regionNodes[r]) observer?.observe(regionNodes[r]!, { box: "border-box" });
  }
  for (const cell of cells.values()) observer?.observe(cell, { box: "border-box" });

  return {
    getPane: () => selected,
    getVisible: visible,
    getSize: () => readSize(getComputedStyle(state)),
    getRulers: () => cachedRulers,
    setMeasureRulers(enabled) {
      measureRulers = enabled;
      if (enabled) publishRulers();
      else clearPublishedRulers();
    },
    setExtraOpen(open) {
      if (destroyed || !cells.has("extra")) return;
      const held = focusedPane();
      root.toggleAttribute("data-extra-open", open);
      syncExtraDelay();
      followFocus(held);
    },
    observeExtra(cell) {
      if (destroyed || cells.has("extra")) return;
      cells.set("extra", cell);
      cellByNode.set(cell, "extra");
      observer?.observe(cell, { box: "border-box" });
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
        const rebuilt = buildRulers(lastSize ?? "compact", lastFit, lastExtra);
        if (!sameRulers(rebuilt, cachedRulers)) cachedRulers = rebuilt;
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
      if (!isFlippableLayout(def) || !(SUPPORTING_POSITIONS as readonly string[]).includes(next)) {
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
      const second = paneGroup(secondName)[0] ?? null;
      const reference = movingName === firstName ? second : cells.get("extra") ?? null;
      const moveBefore = (grid as unknown as { moveBefore?: (node: Node, child: Node | null) => void }).moveBefore;
      const move = (node: HTMLElement, before: HTMLElement | null) => {
        if (typeof moveBefore === "function") moveBefore.call(grid, node, before);
        else grid.insertBefore(node, before);
      };
      for (const node of movingNodes) move(node, reference);
      const handle = grid.querySelector<HTMLElement>(`:scope > .${PREFIX}-scaffold__handle`);
      if (handle && handle.nextElementSibling !== second) {
        const keepFocus = active() === handle;
        move(handle, second);
        if (keepFocus && active() !== handle) handle.focus({ preventScroll: true });
      }
      movingCell.scrollTop = top;
      movingCell.scrollLeft = left;
      root.setAttribute("data-supporting", side);
    },
    destroy() {
      destroyed = true;
      observer?.disconnect();
      clearPublishedRulers();
    },
  };
};
