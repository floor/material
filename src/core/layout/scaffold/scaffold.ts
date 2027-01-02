// src/core/layout/scaffold/scaffold.ts
import { pipe } from "../../compose/pipe";
import { createBase, withElement } from "../../compose/component";
import { withLifecycle } from "../../compose/features/lifecycle";
import { createElementConfig } from "../../config/component";
import { PREFIX } from "../../config";
import { profileKey, watchBreakpointProfile, type BreakpointProfile } from "../breakpoints";
import { updateGeometryOf } from "./controller";
import { planLayout } from "./geometry";
import { layoutRules } from "./layout-rules";
import { notifyBreakpointProfileChange } from "./profile-events";
import { type LayoutDefinition, type PresetLayoutDefinition } from "./layouts";
import type {
  ScaffoldComponent, ScaffoldConfig, ScaffoldPane,
} from "./types";

import { prepareScaffold, readProfileFrom } from "./config";
import { withPanes } from "./features/panes";
import { withPaneBars } from "./features/bars";
import { withRegions } from "./features/regions";
import { withWidths } from "./features/widths";
import { withController } from "./features/control";
import { withResize } from "./features/resize";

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
    withWidths,
    withController,
    withResize,
  )(options);
  const { root, emitter, controller, dragHandle } = frame;
  if (!frame.early) options.container?.append(root);

  const refreshBreakpoints = (next?: BreakpointProfile): void => {
    if (frame.destroyed) return;
    const resolved = next ?? (root.isConnected ? readProfileFrom(root) : frame.breakpoints);
    if (profileKey(resolved) === profileKey(frame.breakpoints)) return;
    frame.breakpoints = resolved;
    frame.geometry = planLayout(frame.def, frame.widths, frame.breakpoints);
    updateGeometryOf(root, frame.geometry);
    frame.rules = frame.geometry.preset ? undefined : layoutRules(frame.geometry);
    frame.attachWidthRules();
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
    frame.widthAttachment?.destroy();
    emitter.clear();
    root.remove();
    originalDestroy();
  };
  frame.lifecycle.destroy = destroy;

  // A read can come in the same task as an append or move.
  const synced = <Args extends unknown[], Result>(read: (...args: Args) => Result) =>
    (...args: Args): Result => {
      refreshBreakpoints();
      frame.widthAttachment?.sync();
      return read(...args);
    };

  const api: ScaffoldComponent<Name> = {
    element: root,
    getClass: frame.getClass,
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
      if (!frame.destroyed) frame.place(region, element);
      return api;
    },
    setPaneBar(pane, edge, element) {
      if (!frame.destroyed) frame.placePaneBar(pane, edge, element);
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
