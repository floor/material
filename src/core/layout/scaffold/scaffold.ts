// src/core/layout/scaffold/scaffold.ts
import { pipe } from "../../compose/pipe";
import { createBase, withElement } from "../../compose/component";
import { withLifecycle } from "../../compose/features/lifecycle";
import { createElementConfig } from "../../config/component";
import { PREFIX } from "../../config";
import { profileKey, watchBreakpointProfile, type BreakpointProfile } from "../breakpoints";
import { createController, marginsOf, paneLabel, updateGeometryOf } from "./controller";
import { createDragHandle, type DragHandleController } from "./drag-handle";
import { planLayout } from "./geometry";
import { layoutRules } from "./layout-rules";
import { notifyBreakpointProfileChange } from "./profile-events";
import { type LayoutDefinition, type PresetLayoutDefinition } from "./layouts";
import { createPaneBannerRoles, PANE_BAR_EDGES } from "./pane-bars";
import { followLayoutRules, followPaneWidths } from "./width-sheets";
import type {
  ScaffoldComponent, ScaffoldConfig, ScaffoldPane, ScaffoldPaneBarEdge, ScaffoldPaneRequest, ScaffoldRegion,
} from "./types";

import { own, prepareScaffold, readProfileFrom } from "./config";
import { withPanes } from "./features/panes";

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
  const layout = prepareScaffold(config);
  const { options } = layout;
  const frame = pipe(
    createBase,
    withElement(createElementConfig(options, { tag: "div" })),
    withLifecycle(),
    withPanes(layout),
  )(options);
  const { root, getClass, emitter, cls, make, area, panes, grid, state, cells, handleNode, identifyPane, def, widths, geometry, rules } = frame;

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
    const { geometry, rules, breakpoints } = frame;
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
        breakpoints: () => frame.breakpoints,
      },
      (detail) => emitter.emit("paneresize", detail),
    );
  }

  if (!rules && !legacyWidths) options.container?.append(root);

  const refreshBreakpoints = (next?: BreakpointProfile): void => {
    if (frame.destroyed) return;
    const resolved = next ?? (root.isConnected ? readProfileFrom(root) : frame.breakpoints);
    if (profileKey(resolved) === profileKey(frame.breakpoints)) return;
    frame.breakpoints = resolved;
    frame.geometry = planLayout(def, widths, frame.breakpoints);
    updateGeometryOf(root, frame.geometry);
    frame.rules = frame.geometry.preset ? undefined : layoutRules(frame.geometry);
    attachWidthRules();
    dragHandle?.syncLayout();
    notifyBreakpointProfileChange(root);
  };
  refreshBreakpoints();
  const stopProfileWatch = watchBreakpointProfile(root, PREFIX, frame.breakpoints, next => refreshBreakpoints(next));

  const originalDestroy = frame.lifecycle.destroy.bind(frame.lifecycle);
  const destroy = (): void => {
    if (frame.destroyed) return;
    frame.destroyed = true;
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
  frame.lifecycle.destroy = destroy;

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
    lifecycle: frame.lifecycle,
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
      if (!frame.destroyed) place(region, element);
      return api;
    },
    setPaneBar(pane, edge, element) {
      if (!frame.destroyed) placePaneBar(pane, edge, element);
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
      if (!frame.destroyed) emitter.on(event, handler as never);
      return api;
    },
    off(event, handler) {
      emitter.off(event, handler as never);
      return api;
    },
  };
  return api;
}
