// src/components/scaffold/scaffold.ts
import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withLifecycle } from "../../core/compose/features/lifecycle";
import { createComponentConfig, createElementConfig } from "../../core/config/component";
import { createEmitter } from "../../core/state/emitter";
import { PREFIX } from "../../core/config";
import { DEFAULT_BREAKPOINT_PROFILE, profileKey, readBreakpointProfile, watchBreakpointProfile, type BreakpointProfile } from "../../core/layout/breakpoints";
import { warnDev } from "../../core/utils/warn";
import { createController, labelPane, marginsOf, paneLabel, paneOrder, updateGeometryOf } from "./controller";
import { createDragHandle, defaultHandleLabel, type DragHandleController } from "./drag-handle";
import { planLayout } from "./geometry";
import { layoutRules, ORDINAL_ATTRIBUTE, PANE_NAME_ATTRIBUTE } from "./layout-rules";
import { notifyBreakpointProfileChange } from "./profile-events";
import { resolveLayout, type LayoutDefinition, type PresetLayoutDefinition } from "./layouts";
import { createPaneBannerRoles, PANE_BAR_EDGES } from "./pane-bars";
import { extraWidthOption, paneWidth, paneWidths } from "./pane-widths";
import { followLayoutRules, followPaneWidths } from "./width-sheets";
import type {
  ScaffoldComponent, ScaffoldConfig, ScaffoldPane, ScaffoldPaneBarEdge, ScaffoldPaneRequest, ScaffoldRegion,
} from "./types";

/** The regions in the order they are on screen, with the panes' area among them. */
const ORDER = ["leading", "top", "top-rail", "area", "trailing", "bottom-rail", "bottom"] as const;

type ExtraFor<Layout> = Layout extends LayoutDefinition
  ? Layout extends PresetLayoutDefinition ? "extra" : never
  : "extra";

/**
 * Creates a scaffold: the frame of a page. It holds bars, rails and panes and
 * arranges them by its own width. The arrangement is the stylesheet's
 * (`material/styles/scaffold`); this factory builds the tree, and the
 * controller keeps the selected pane and asks before it changes it.
 */
export default function createScaffold<
  const Name extends string = ScaffoldPane,
  const Layout extends ScaffoldConfig<Name>["layout"] = ScaffoldConfig<Name>["layout"],
>(config?: ScaffoldConfig<Name, ExtraFor<NoInfer<Layout>>> & { layout?: Layout }): ScaffoldComponent<Name, ExtraFor<Layout>>;
export default function createScaffold<const Name extends string = ScaffoldPane>(config: ScaffoldConfig<Name> = {}): ScaffoldComponent<Name> {
  const options = createComponentConfig({} as ScaffoldConfig<Name>, config, "scaffold");
  // Read after the merge: an explicit undefined replaces a default there. A
  // layout that does not exist is taken as the default one.
  const def = resolveLayout(options.layout) as LayoutDefinition<Name>;
  const hasLegacyWidths = options.twoPaneMinWidth !== undefined || options.fixedPaneWidth !== undefined;
  const widths = hasLegacyWidths ? paneWidths(options.twoPaneMinWidth, options.fixedPaneWidth) : undefined;
  const readProfileFrom = (element: Element): BreakpointProfile => readBreakpointProfile(element, PREFIX).profile;
  const initialProfileTarget = options.container?.isConnected ? options.container : document.documentElement;
  let breakpoints = initialProfileTarget ? readProfileFrom(initialProfileTarget) : DEFAULT_BREAKPOINT_PROFILE;
  let geometry = planLayout(def, widths, breakpoints);
  if (!geometry.preset && hasLegacyWidths) warnDev("Scaffold", "custom pane widths and thresholds come from defineLayout()");
  let rules = geometry.preset ? undefined : layoutRules(geometry);
  const own = <Value>(values: Partial<Record<Name | "extra", Value>> | undefined, pane: Name | "extra"): Value | undefined =>
    values && Object.hasOwn(values, pane) ? values[pane] : undefined;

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
  const cells = new Map<Name | "extra", HTMLElement>();
  const ordered = paneOrder(geometry, options.supportingPosition === "leading" ? "leading" : "trailing");
  const extra = !!geometry.preset && ordered.length === 2 && !!options.panes?.extra;
  const names: (Name | "extra")[] = extra ? [...ordered, "extra"] : ordered;
  const identifyPane = (node: HTMLElement, part: "pane" | "pane-bar", name: Name | "extra"): void => {
    if (geometry.preset) node.classList.add(cls(`__${part}--${name}`));
    else {
      node.setAttribute(ORDINAL_ATTRIBUTE, String(geometry.ordinals.get(name)));
      node.setAttribute(PANE_NAME_ATTRIBUTE, name);
    }
  };
  let handleNode: HTMLElement | null = null;
  for (const [i, name] of names.entries()) {
    const cell = make(`__pane`);
    identifyPane(cell, "pane", name);
    cell.tabIndex = -1;
    labelPane(cell, paneLabel(geometry, name, (geometry.ordinals.has(name) ? undefined : options.extraLabel) ?? own(options.labels, name)));
    const content = own(options.panes, name);
    if (content) cell.append(content);
    cells.set(name, cell);
    grid.append(cell);
    if (i === 0 && geometry.resize && options.resizable) {
      const controlled = geometry.controlledPane!;
      const controlledLabel = paneLabel(geometry, controlled, own(options.labels, controlled));
      handleNode = make("__handle");
      handleNode.setAttribute("role", "separator");
      handleNode.tabIndex = 0;
      handleNode.setAttribute("aria-orientation", "vertical");
      handleNode.setAttribute("aria-label", options.handleLabel?.trim() || defaultHandleLabel(geometry, controlledLabel));
      const pill = document.createElement("span");
      pill.className = cls("__handle-pill");
      pill.setAttribute("aria-hidden", "true");
      handleNode.append(pill);
      grid.append(handleNode);
    }
  }
  if (extra) {
    if (options.extraOpen) root.setAttribute("data-extra-open", "");
    const width = paneWidth(options.extraWidth);
    if (width !== undefined) root.style.setProperty(extraWidthOption(), `${width}px`);
  }

  const declared = new Set<string>(options.paneBars);
  const paneBarBoxes = new Map<string, HTMLElement>();
  const paneBanners = createPaneBannerRoles();
  let paneBarObserver: MutationObserver | undefined;
  const observePaneBars = (): void => {
    paneBarObserver?.disconnect();
    if (!paneBarBoxes.size || typeof MutationObserver !== "function") return;
    paneBarObserver ??= new MutationObserver(syncPaneBars);
    for (const box of paneBarBoxes.values()) paneBarObserver.observe(box, { childList: true, subtree: true });
  };
  function syncPaneBars(): void {
    const active = new Set<Element>();
    let removed = false;
    for (const [name, box] of paneBarBoxes) {
      for (const child of box.children) active.add(child);
      if (!box.firstChild && !declared.has(name)) {
        box.remove();
        paneBarBoxes.delete(name);
        removed = true;
      }
    }
    paneBanners.sync(active);
    if (removed) observePaneBars();
  }

  const placePaneBar = (pane: Name | "extra", edge: ScaffoldPaneBarEdge, element: HTMLElement | null): void => {
    const cell = cells.get(pane);
    if (!cell) return;
    const name = `${pane}-${edge}`;
    let box = paneBarBoxes.get(name);
    if (!box && (element || declared.has(name))) {
      box = make("__pane-bar");
      box.classList.add(cls(`__pane-bar--${edge}`));
      identifyPane(box, "pane-bar", pane);
      paneBarBoxes.set(name, box);
      grid.insertBefore(box, edge === "top" ? cell : cell.nextSibling);
      observePaneBars();
    }
    if (!box) return;
    box.replaceChildren(...(element ? [element] : []));
    syncPaneBars();
  };
  if (declared.size) {
    for (const pane of cells.keys()) {
      if (!geometry.ordinals.has(pane)) continue;
      for (const edge of PANE_BAR_EDGES) {
        if (declared.has(`${pane}-${edge}`)) placePaneBar(pane, edge, null);
      }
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
    const box = make(`__${region}`);
    box.append(element);
    if (paneBarBoxes.size) syncPaneBars();
    regions.set(region, box);
    // Before the first part that comes after it on screen and is in the tree.
    const after = ORDER.slice(ORDER.indexOf(region) + 1)
      .map((name) => (name === "area" ? area : regions.get(name as ScaffoldRegion)))
      .find((node) => node?.parentNode === root);
    root.insertBefore(box, after ?? null);
    regionObserver?.(region, box);
  };
  for (const [region, element] of [
    ["leading", options.leading],
    ["top", options.top],
    ["top-rail", options.topRail],
    ["trailing", options.trailing],
    ["bottom-rail", options.bottomRail],
    ["bottom", options.bottom],
  ] as const) {
    if (element) place(region, element);
  }
  const marginMode = marginsOf(options.margins);
  if (marginMode !== "standard") root.setAttribute("data-margins", marginMode);
  if (options.safeAreas) root.setAttribute("data-safe-areas", "");
  if (options.reflow) root.setAttribute("data-reflow", "");

  const legacyWidths = geometry.preset && geometry.resize ? widths : undefined;
  // Connect early only when the width rules need a root before the controller observes it.
  if (rules || legacyWidths) options.container?.append(root);
  type WidthAttachment = { sync: () => void; destroy: () => void };
  let widthAttachment: WidthAttachment | undefined;
  const attachWidthRules = (): void => {
    widthAttachment?.destroy();
    const currentLegacy = geometry.preset && geometry.resize ? widths : undefined;
    widthAttachment = rules ? followLayoutRules(root, state, rules) : currentLegacy ? followPaneWidths(root, state, currentLegacy, breakpoints) : undefined;
  };
  attachWidthRules();

  const controller = createController(
    { root, panes, grid, state, cells, regions: Object.fromEntries(regions) },
    geometry,
    { pane: options.pane, supporting: options.supportingPosition, measureRulers: options.measureRulers },
    {
    filled: (name) => !!(cells.get(name) as HTMLElement).firstChild,
    beside: () => regions.has("leading") || regions.has("trailing"),
    ask(pane, from) {
      const asked: ScaffoldPaneRequest<Name> = {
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

  let dragHandle: DragHandleController | null = null;
  if (handleNode) {
    const controlled = geometry.controlledPane;
    const controlledPaneLabel = controlled ? paneLabel(geometry, controlled, own(options.labels, controlled)) : null;
    dragHandle = createDragHandle(
      { root, panes, grid, state, cells, handle: handleNode },
      geometry,
      {
        resizable: options.resizable,
        resizeMode: options.resizeMode,
        paneWidth: options.paneWidth,
        snapAnchors: options.snapAnchors,
        resizeToggle: options.resizeToggle,
        handleLabel: options.handleLabel,
        controlledPaneLabel,
        breakpoints: () => breakpoints,
      },
      (detail) => emitter.emit("paneresize", detail),
    );
  }

  if (!rules && !legacyWidths) options.container?.append(root);

  const refreshBreakpoints = (next?: BreakpointProfile): void => {
    if (destroyed) return;
    const resolved = next ?? (root.isConnected ? readProfileFrom(root) : breakpoints);
    if (profileKey(resolved) === profileKey(breakpoints)) return;
    breakpoints = resolved;
    geometry = planLayout(def, widths, breakpoints);
    updateGeometryOf(root, geometry);
    rules = geometry.preset ? undefined : layoutRules(geometry);
    attachWidthRules();
    dragHandle?.syncLayout();
    notifyBreakpointProfileChange(root);
  };
  refreshBreakpoints();
  const stopProfileWatch = watchBreakpointProfile(root, PREFIX, breakpoints, next => refreshBreakpoints(next));

  const originalDestroy = component.lifecycle.destroy.bind(component.lifecycle);
  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    stopProfileWatch();
    dragHandle?.destroy();
    controller.destroy();
    paneBarObserver?.disconnect();
    paneBanners.clear();
    widthAttachment?.destroy();
    emitter.clear();
    root.remove();
    originalDestroy();
  };
  component.lifecycle.destroy = destroy;

  // A read can come in the same task as an append or move.
  const synced = <Args extends unknown[], Result>(read: (...args: Args) => Result) =>
    (...args: Args): Result => {
      refreshBreakpoints();
      widthAttachment?.sync();
      return read(...args);
    };

  const api: ScaffoldComponent<Name> = {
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
    setExtraOpen(open) {
      controller.setExtraOpen(open);
      dragHandle?.syncLayout();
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
      dragHandle?.syncLayout();
      return api;
    },
    getPaneWidth: () => dragHandle?.getPaneWidth() ?? null,
    setPaneWidth(width) {
      dragHandle?.setPaneWidth(width);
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
