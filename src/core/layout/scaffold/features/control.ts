import { createController } from "../controller";
import type { ScaffoldPaneRequest } from "../types";
import type { ControlFrame, WidthsFrame } from "./frame";

export function withController<Name extends string>(frame: WidthsFrame<Name>): ControlFrame<Name> {
  const { root, panes, grid, state, cells, options, regions, emitter } = frame;
  const controller = createController(
    { root, panes, grid, state, cells, regions: Object.fromEntries(regions) },
    frame.geometry,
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
    },
  );
  frame.regionObserver = controller.observeRegion;

  return Object.assign(frame, { controller });
}
