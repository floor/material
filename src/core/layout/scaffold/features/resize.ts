import { own } from "../config";
import { paneLabel } from "../controller";
import { createDragHandle, type DragHandleController } from "../drag-handle";
import type { ControlFrame, ResizeFrame } from "./frame";

export function withResize<Name extends string>(frame: ControlFrame<Name>): ResizeFrame<Name> {
  const { handleNode, geometry, options } = frame;
  let dragHandle: DragHandleController | null = null;
  if (handleNode) {
    const { root, panes, grid, state, cells } = frame;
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
        breakpoints: () => frame.geometry.breakpoints,
      },
      (detail) => frame.emitter.emit("paneresize", detail),
    );
  }

  return Object.assign(frame, { dragHandle });
}
