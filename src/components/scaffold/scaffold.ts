// src/components/scaffold/scaffold.ts
import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withLifecycle } from "../../core/compose/features/lifecycle";
import { createComponentConfig, createElementConfig } from "../../core/config/component";
import { PREFIX } from "../../core/config";
import { createEmitter } from "../../core/state/emitter";
import { deepActiveElement } from "../../core/dom/focus";
import { warnDev } from "../../core/utils/warn";
import type {
  ScaffoldComponent, ScaffoldConfig, ScaffoldLayout, ScaffoldPane, ScaffoldPaneRequest, ScaffoldRegion, ScaffoldSize,
} from "./types";

/** The panes of each layout, the first one first: the pane `dismiss()` returns to. */
const PANES: Record<ScaffoldLayout, ScaffoldPane[]> = {
  "list-detail": ["list", "detail"],
  "supporting-pane": ["main", "supporting"],
  feed: ["feed"],
};

const LABELS: Record<ScaffoldPane, string> = {
  list: "List", detail: "Detail", main: "Main", supporting: "Supporting", feed: "Feed",
};

/** The regions in the order they are on screen, with the panes' area among them. */
const ORDER = ["leading", "top", "area", "trailing", "bottom"] as const;

const SIZES: ScaffoldSize[] = ["compact", "medium", "expanded", "large", "extra-large"];

/**
 * Creates a scaffold: the frame of a page. It holds bars, rails and panes and
 * arranges them by its own width. The arrangement is the stylesheet's
 * (`material/styles/scaffold`); this factory builds the tree, keeps the selected
 * pane, and asks before it changes it.
 */
export default function createScaffold(config: ScaffoldConfig = {}): ScaffoldComponent {
  const options = createComponentConfig({ layout: "list-detail", supporting: "trailing" } as ScaffoldConfig, config, "scaffold") as ScaffoldConfig;
  const layout = options.layout as ScaffoldLayout;
  const names = PANES[layout];
  const first = names[0] as ScaffoldPane;

  const component = pipe(createBase, withElement(createElementConfig(options, { tag: "div" })), withLifecycle())(options);
  const root: HTMLElement = component.element;
  const getClass: (name: string) => string = component.getClass;
  const cls = (part: string): string => getClass(`scaffold${part}`);
  const emitter = createEmitter();
  let destroyed = false;

  let selected: ScaffoldPane = options.pane && names.includes(options.pane) ? options.pane : first;
  root.setAttribute("data-layout", layout);
  root.setAttribute("data-pane", selected);
  if (layout === "supporting-pane") root.setAttribute("data-supporting", options.supporting === "leading" ? "leading" : "trailing");

  // The panes' area: the margins are its padding, and the query container for
  // the fit sits inside them (`__panes`), with the grid and the element the
  // queries style (`__state`) inside that.
  const make = (part: string): HTMLElement => {
    const node = document.createElement("div");
    node.className = cls(part);
    return node;
  };
  const area = make("__area");
  const panes = make("__panes");
  const grid = make("__grid");
  const state = make("__state");
  grid.append(state);
  panes.append(grid);
  area.append(panes);

  // The supporting pane at the leading side comes first in the tree, so the
  // order in the document is the order on screen.
  let side = options.supporting === "leading" ? "leading" : "trailing";
  const ordered = (): ScaffoldPane[] => (layout === "supporting-pane" && side === "leading" ? [...names].reverse() : names);
  let order = ordered();
  const cells = new Map<ScaffoldPane, HTMLElement>();
  for (const name of order) {
    const cell = make(`__pane`);
    cell.classList.add(cls(`__pane--${name}`));
    cell.tabIndex = -1;
    cell.setAttribute("role", "group");
    cell.setAttribute("aria-label", options.labels?.[name] ?? LABELS[name]);
    const content = options.panes?.[name];
    if (content) cell.append(content);
    cells.set(name, cell);
    grid.append(cell);
  }
  root.append(area);

  // Regions exist in the tree only while they hold something.
  const regions = new Map<ScaffoldRegion, HTMLElement>();
  const place = (region: ScaffoldRegion, element: HTMLElement | null): void => {
    regions.get(region)?.remove();
    regions.delete(region);
    if (!element) return;
    const box = make(`__${region}`);
    box.append(element);
    regions.set(region, box);
    // Before the first part that comes after it on screen and is in the tree.
    const after = ORDER.slice(ORDER.indexOf(region) + 1)
      .map((name) => (name === "area" ? area : regions.get(name as ScaffoldRegion)))
      .find((node) => node?.parentNode === root);
    root.insertBefore(box, after ?? null);
  };
  for (const region of ["leading", "top", "trailing", "bottom"] as ScaffoldRegion[]) {
    const element = options[region];
    if (element) place(region, element);
  }

  const rendered = (name: ScaffoldPane): boolean => (cells.get(name) as HTMLElement).getClientRects().length > 0;
  const visible = (): ScaffoldPane[] => order.filter(rendered);
  const size = (): ScaffoldSize => {
    const read = getComputedStyle(state).getPropertyValue(`--${PREFIX}-scaffold-size`).trim() as ScaffoldSize;
    return SIZES.includes(read) ? read : "compact";
  };

  // The pane that holds focus, through slots and shadow hosts: a field inside
  // a custom element in a pane is not found by contains().
  const focusedPane = (): ScaffoldPane | null => {
    for (let node: Node | null = deepActiveElement(); node; ) {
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

  const apply = (next: ScaffoldPane): void => {
    const held = focusedPane();
    selected = next;
    // From the first change on, a pane that enters slides in. Never before:
    // the panes a page loads with do not move.
    root.setAttribute("data-moved", "");
    root.setAttribute("data-pane", next);
    followFocus(held);
  };

  const request = (next: ScaffoldPane): boolean => {
    if (destroyed) return false;
    if (!names.includes(next)) {
      warnDev("Scaffold", `the ${layout} layout has no "${String(next)}" pane`);
      return false;
    }
    if (next === selected) return false;
    if (!(cells.get(next) as HTMLElement).firstChild) {
      warnDev("Scaffold", `the "${next}" pane has nothing in it`);
      return false;
    }
    const asked: ScaffoldPaneRequest = {
      pane: next,
      from: selected,
      defaultPrevented: false,
      preventDefault: () => {
        asked.defaultPrevented = true;
      },
    };
    emitter.emit("panerequest", asked);
    if (asked.defaultPrevented || destroyed) return false;
    apply(next);
    emitter.emit("panechange", { pane: selected, visible: visible() });
    return true;
  };

  // From 600px, what stands beside the panes must leave them 320px inside the
  // margins: under that the combination is not supported. Said once, in
  // development, when the scaffold is laid out and when its size class or its
  // fit changes: a region made wider later is not looked at until then.
  let warned = false;
  const warnNarrow = (now: ScaffoldSize): void => {
    if (warned || now === "compact" || !(regions.has("leading") || regions.has("trailing"))) return;
    const width = panes.clientWidth;
    if (width === 0 || width >= 320) return;
    warned = true;
    warnDev("Scaffold", `the regions beside the panes leave them ${width}px; under 320px this combination is not supported`);
  };

  // One observer, on the element the queries style: its size changes when the
  // size class or the fit changes, whatever the scaffold's own box does.
  let lastSize: ScaffoldSize | null = null;
  let lastVisible = "";
  const observer = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => {
        if (destroyed) return;
        const nowSize = size();
        const before = lastVisible;
        warnNarrow(nowSize);
        // A pane hidden by the width: focus inside it goes to the pane shown.
        followFocus(focusedPane());
        const nowVisible = visible();
        const first = lastSize === null;
        const sizeChanged = lastSize !== nowSize;
        lastSize = nowSize;
        lastVisible = nowVisible.join(" ");
        if (first) return;
        if (sizeChanged) emitter.emit("sizechange", { size: nowSize });
        if (before !== lastVisible) emitter.emit("panechange", { pane: selected, visible: nowVisible });
      })
    : null;
  observer?.observe(state);

  if (options.container) options.container.append(root);

  const originalDestroy = component.lifecycle.destroy.bind(component.lifecycle);
  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    observer?.disconnect();
    emitter.clear();
    root.remove();
    originalDestroy();
  };
  component.lifecycle.destroy = destroy;

  const api: ScaffoldComponent = {
    element: root,
    getClass,
    lifecycle: component.lifecycle,
    destroy,
    getPane: () => selected,
    getVisible: visible,
    getSize: size,
    show: request,
    dismiss: () => request(first),
    setPane(next) {
      if (destroyed) return api;
      if (!names.includes(next)) {
        warnDev("Scaffold", `the ${layout} layout has no "${String(next)}" pane`);
        return api;
      }
      if (next !== selected) apply(next);
      return api;
    },
    setRegion(region, element) {
      if (!destroyed) place(region, element);
      return api;
    },
    setSupporting(next) {
      if (destroyed) return api;
      if (layout !== "supporting-pane" || (next !== "leading" && next !== "trailing")) {
        warnDev("Scaffold", layout !== "supporting-pane" ? `the ${layout} layout has no supporting pane to move` : `"${String(next)}" is not a side`);
        return api;
      }
      if (next === side) return api;
      side = next;
      order = ordered();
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
      return api;
    },
    on(event, handler) {
      if (!destroyed) emitter.on(event, handler as never);
      return api;
    },
    off(event, handler) {
      emitter.off(event, handler as never);
      return api;
    },
  };
  return api;
}
