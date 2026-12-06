// src/components/scaffold/scaffold.ts
import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withLifecycle } from "../../core/compose/features/lifecycle";
import { createComponentConfig, createElementConfig } from "../../core/config/component";
import { createEmitter } from "../../core/state/emitter";
import { createController, labelPane, marginsOf, paneLabel, PANES, paneOrder } from "./controller";
import { paneWidths } from "./pane-widths";
import { followPaneWidths } from "./width-sheets";
import type {
  ScaffoldComponent, ScaffoldConfig, ScaffoldLayout, ScaffoldPane, ScaffoldPaneBarEdge, ScaffoldPaneRequest, ScaffoldRegion,
} from "./types";

/** The regions in the order they are on screen, with the panes' area among them. */
const ORDER = ["leading", "top", "area", "trailing", "bottom"] as const;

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
  // Demote document-level banner role on pane-local top app bars so only the
  // scaffold's full-width top bar exposes a banner landmark. The demotion is
  // recorded, so a bar moved back out of a pane region gets its role back and
  // the page keeps exactly one banner in every state.
  const paneBannerRoles = new WeakMap<HTMLElement, { node: HTMLElement; role: string | null }[]>();
  const demotePaneBanner = (node: HTMLElement): void => {
    const changes: { node: HTMLElement; role: string | null }[] = [];
    const demote = (target: HTMLElement): void => {
      const role = target.getAttribute("role");
      if (role !== "banner") return;
      changes.push({ node: target, role });
      target.setAttribute("role", "group");
    };
    demote(node);
    for (const banner of node.querySelectorAll<HTMLElement>('[role="banner"]')) demote(banner);
    const sr = node.shadowRoot;
    if (sr) {
      for (const banner of sr.querySelectorAll<HTMLElement>('[role="banner"]')) demote(banner);
    }
    if (changes.length > 0) {
      const previous = paneBannerRoles.get(node);
      paneBannerRoles.set(node, previous ? [...previous, ...changes] : changes);
    }
  };
  const restorePaneBanner = (node: HTMLElement): void => {
    const changes = paneBannerRoles.get(node);
    if (!changes) return;
    paneBannerRoles.delete(node);
    for (const change of changes) {
      if (change.role === null) change.node.removeAttribute("role");
      else change.node.setAttribute("role", change.role);
    }
  };

  // Pane-scoped bars exist in the grid only while they hold something, so a
  // default scaffold with no pane bars stays byte-identical in DOM.
  const paneBarBoxes = new Map<string, HTMLElement>();
  const paneBarElements = new Map<string, HTMLElement>();
  const placePaneBar = (pane: ScaffoldPane, edge: ScaffoldPaneBarEdge, element: HTMLElement | null): void => {
    if (!cells.has(pane)) return;
    const key = `${pane}:${edge}`;
    paneBarBoxes.get(key)?.remove();
    paneBarBoxes.delete(key);
    const previous = paneBarElements.get(key);
    paneBarElements.delete(key);
    if (previous) restorePaneBanner(previous);
    if (!element) return;
    demotePaneBanner(element);
    const box = make("__pane-bar");
    box.classList.add(cls(`__pane-bar--${edge}`), cls(`__pane-bar--${pane}`));
    box.append(element);
    paneBarBoxes.set(key, box);
    paneBarElements.set(key, element);
    const cell = cells.get(pane) as HTMLElement;
    if (edge === "top") grid.insertBefore(box, cell);
    else grid.insertBefore(box, cell.nextSibling);
  };
  if (options.paneBars) {
    for (const name of cells.keys()) {
      const bars = options.paneBars[name];
      if (bars?.top) placePaneBar(name, "top", bars.top);
      if (bars?.bottom) placePaneBar(name, "bottom", bars.bottom);
    }
  }
  if (options.alignPaneBars) root.setAttribute("data-align-pane-bars", "");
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
    // A bar that moves into a full-width region is no longer pane-local, so
    // the banner role it may have lost while pane-local comes back.
    restorePaneBanner(element);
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
  for (const region of ["leading", "top", "trailing", "bottom"] as ScaffoldRegion[]) {
    const element = options[region];
    if (element) place(region, element);
  }
  const marginMode = marginsOf(options.margins);
  if (marginMode !== "standard") root.setAttribute("data-margins", marginMode);
  if (options.safeAreas) root.setAttribute("data-safe-areas", "");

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
    setPaneBar(pane, edge, element) {
      if (!destroyed) placePaneBar(pane, edge, element);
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
