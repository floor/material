import type { ScaffoldComponent } from "../types";
import type { BreakpointsFrame } from "./frame";

export function withAPI<Name extends string>(frame: BreakpointsFrame<Name>): ScaffoldComponent<Name> {
  const { emitter, controller, dragHandle } = frame;
  const { root } = frame.parts;
  const originalDestroy = frame.lifecycle.destroy.bind(frame.lifecycle);
  const destroy = (): void => {
    if (frame.destroyed) return;
    frame.destroyed = true;
    frame.stopProfileWatch();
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
      frame.refreshBreakpoints();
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
