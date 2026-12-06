// src/components/scaffold/scaffold.ts
import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withLifecycle } from "../../core/compose/features/lifecycle";
import { createComponentConfig, createElementConfig } from "../../core/config/component";
import { createEmitter } from "../../core/state/emitter";
import { alignOf, createController, labelPane, marginsOf, paneLabel, PANES, paneOrder } from "./controller";
import { paneWidths } from "./pane-widths";
import { followPaneWidths } from "./width-sheets";
import type {
  ScaffoldComponent, ScaffoldConfig, ScaffoldLayout, ScaffoldPane, ScaffoldPaneRequest, ScaffoldRegion,
} from "./types";

/** The regions in the order they are on screen (and Tab order: FAB after panes, before bottom bar). */
const ORDER = ["leading", "top", "top-rail", "area", "trailing", "bottom-rail", "fab", "bottom"] as const;

/**
 * Creates a scaffold: the frame of a page. It holds bars, rails and panes and
 * arranges them by its own width. The arrangement is the stylesheet's
 * (`material/styles/scaffold`); this factory builds the tree, and the
 * controller keeps the selected pane and asks before it changes it.
 */
export default function createScaffold(config: ScaffoldConfig = {}): ScaffoldComponent {
  const options = createComponentConfig({} as ScaffoldConfig, config, "scaffold") as ScaffoldConfig;
  // Read after the merge: an explicit undefined replaces a default there. A
  // layout that does not exist is taken as the default one.
  const layout: ScaffoldLayout = Object.hasOwn(PANES, options.layout as string) ? (options.layout as ScaffoldLayout) : "list-detail";

  const component = pipe(createBase, withElement(createElementConfig(options, { tag: "div" })), withLifecycle())(options);
  const root: HTMLElement = component.element;
  const getClass: (name: string) => string = component.getClass;
  const cls = (part: string): string => getClass(`scaffold${part}`);
  const emitter = createEmitter();
  let destroyed = false;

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
  const cells = new Map<ScaffoldPane, HTMLElement>();
  for (const name of paneOrder(layout, options.supportingPosition === "leading" ? "leading" : "trailing")) {
    const cell = make(`__pane`);
    cell.classList.add(cls(`__pane--${name}`));
    cell.tabIndex = -1;
    labelPane(cell, paneLabel(layout, name, options.labels?.[name]));
    const content = options.panes?.[name];
    if (content) cell.append(content);
    cells.set(name, cell);
    grid.append(cell);
  }
  root.append(area);

  // Regions exist in the tree only while they hold something.
  const regions = new Map<ScaffoldRegion, HTMLElement>();
  let regionObserver: ((region: ScaffoldRegion, element: HTMLElement | null) => void) | null = null;
  const place = (region: ScaffoldRegion, element: HTMLElement | null): void => {
    regions.get(region)?.remove();
    regions.delete(region);
    if (!element) {
      regionObserver?.(region, null);
      return;
    }
    const box = make(`__${region}`);
    box.append(element);
    regions.set(region, box);
    // Before the first part that comes after it on screen and is in the tree.
    const after = ORDER.slice(ORDER.indexOf(region) + 1)
      .map((name) => (name === "area" ? area : regions.get(name as ScaffoldRegion)))
      .find((node) => node?.parentNode === root);
    root.insertBefore(box, after ?? null);
    regionObserver?.(region, box);
  };
  const initialRegions: readonly [ScaffoldRegion, HTMLElement | undefined][] = [
    ["leading", options.leading],
    ["top", options.top],
    ["top-rail", options.topRail],
    ["trailing", options.trailing],
    ["bottom-rail", options.bottomRail],
    ["fab", options.fab],
    ["bottom", options.bottom],
  ];
  for (const [region, element] of initialRegions) {
    if (element) place(region, element);
  }
  const marginMode = marginsOf(options.margins);
  if (marginMode !== "standard") root.setAttribute("data-margins", marginMode);
  if (options.safeAreas) root.setAttribute("data-safe-areas", "");
  const fabPos = alignOf(options.fabPosition);
  if (fabPos !== "end") root.setAttribute("data-fab-position", fabPos);
  const bottomAlign = alignOf(options.bottomRailAlign);
  if (bottomAlign !== "end") root.setAttribute("data-bottom-rail-align", bottomAlign);

  const widths = options.twoPaneMinWidth === undefined && options.fixedPaneWidth === undefined
    ? undefined : paneWidths(options.twoPaneMinWidth, options.fixedPaneWidth);
  const geometry = cells.size > 1 ? widths : undefined;
  // Connect early only when the width rules need a root before the controller observes it.
  if (geometry) options.container?.append(root);
  const widthAttachment = geometry && followPaneWidths(root, state, geometry);

  const controller = createController(
    { root, panes, grid, state, cells, regions: Object.fromEntries(regions) },
    layout,
    { pane: options.pane, supporting: options.supportingPosition, measureRulers: options.measureRulers },
    {
    filled: (name) => !!(cells.get(name) as HTMLElement).firstChild,
    beside: () => regions.has("leading") || regions.has("trailing"),
    ask(pane, from) {
      const asked: ScaffoldPaneRequest = {
        pane,
        from,
        defaultPrevented: false,
        preventDefault: () => {
          asked.defaultPrevented = true;
        },
      };
      emitter.emit("panerequest", asked);
      return !asked.defaultPrevented;
    },
    changed: (pane, visible) => emitter.emit("panechange", { pane, visible }),
    resized: (size) => emitter.emit("sizechange", { size }),
  });
  regionObserver = controller.observeRegion;

  if (!geometry) options.container?.append(root);

  const originalDestroy = component.lifecycle.destroy.bind(component.lifecycle);
  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    controller.destroy();
    widthAttachment?.destroy();
    emitter.clear();
    root.remove();
    originalDestroy();
  };
  component.lifecycle.destroy = destroy;

  // A read can come in the same task as an append or move.
  const synced = <Args extends unknown[], Result>(read: (...args: Args) => Result) =>
    widthAttachment ? (...args: Args): Result => {
      widthAttachment.sync();
      return read(...args);
    } : read;

  const api: ScaffoldComponent = {
    element: root,
    getClass,
    lifecycle: component.lifecycle,
    destroy,
    getPane: controller.getPane,
    getVisible: synced(controller.getVisible),
    getSize: synced(controller.getSize),
    getRulers: controller.getRulers,
    show: synced(controller.show),
    dismiss: synced(controller.dismiss),
    setPane(next) {
      controller.setPane(next);
      return api;
    },
    setRegion(region, element) {
      if (!destroyed) place(region, element);
      return api;
    },
    setSupportingPosition(next) {
      controller.setSupportingPosition(next);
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
