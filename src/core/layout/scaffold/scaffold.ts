// src/core/layout/scaffold/scaffold.ts
import { pipe } from "../../compose/pipe";
import { createBase, withElement } from "../../compose/component";
import { withLifecycle } from "../../compose/features/lifecycle";
import { createElementConfig } from "../../config/component";
import { PREFIX } from "../../config";
import { profileKey, watchBreakpointProfile, type BreakpointProfile } from "../breakpoints";
import { createController, paneLabel, updateGeometryOf } from "./controller";
import { createDragHandle, type DragHandleController } from "./drag-handle";
import { planLayout } from "./geometry";
import { layoutRules } from "./layout-rules";
import { notifyBreakpointProfileChange } from "./profile-events";
import { type LayoutDefinition, type PresetLayoutDefinition } from "./layouts";
import { followLayoutRules, followPaneWidths } from "./width-sheets";
import type {
  ScaffoldComponent, ScaffoldConfig, ScaffoldPane, ScaffoldPaneRequest,
} from "./types";

import { own, prepareScaffold, readProfileFrom } from "./config";
import { withPanes } from "./features/panes";
import { withPaneBars } from "./features/bars";
import { withRegions } from "./features/regions";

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
    withPaneBars,
    withRegions,
  )(options);
  const { root, getClass, emitter, panes, grid, state, cells, handleNode, regions, place, placePaneBar, def, widths, geometry, rules } = frame;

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
  frame.regionObserver = controller.observeRegion;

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
    frame.destroyBars();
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
