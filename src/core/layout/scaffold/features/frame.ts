import type { BreakpointProfile } from "../../breakpoints";
import type { ElementComponent } from "../../../compose/component";
import type { LifecycleComponent } from "../../../compose/features/lifecycle";
import type { Emitter } from "../../../state/emitter";
import type { ScaffoldPaneBarEdge, ScaffoldRegion } from "../types";
import type { ScaffoldController } from "../controller";
import type { DragHandleController } from "../drag-handle";
import type { prepareScaffold } from "../config";

export type PreparedLayout<Name extends string> = ReturnType<typeof prepareScaffold<Name>>;
export type ScaffoldBase = ElementComponent & LifecycleComponent;

export type PanesFrame<Name extends string> = PreparedLayout<Name> & {
  getClass: ScaffoldBase["getClass"];
  lifecycle: ScaffoldBase["lifecycle"];
  emitter: Emitter;
  destroyed: boolean;
  make: (part: string) => HTMLElement;
  area: HTMLElement;
  parts: {
    root: HTMLElement;
    panes: HTMLElement;
    grid: HTMLElement;
    state: HTMLElement;
    cells: Map<Name | "extra", HTMLElement>;
  };
  handleNode: HTMLElement | null;
};

export type BarsFrame<Name extends string> = PanesFrame<Name> & {
  placePaneBar: (pane: Name | "extra", edge: ScaffoldPaneBarEdge, element: HTMLElement | null) => void;
  syncPaneBars: () => void;
  destroyBars: () => void;
  regionObserver?: (region: ScaffoldRegion, element: HTMLElement | null) => void;
};

export type RegionsFrame<Name extends string> = BarsFrame<Name> & {
  regions: Map<ScaffoldRegion, HTMLElement>;
  widthAttachment?: { sync: () => void; destroy: () => void };
  place: (region: ScaffoldRegion, element: HTMLElement | null) => void;
};

export type WidthsFrame<Name extends string> = RegionsFrame<Name> & {
  attachWidthRules: () => void;
};

export type ControlFrame<Name extends string> = WidthsFrame<Name> & {
  controller: ScaffoldController<Name>;
};

export type ResizeFrame<Name extends string> = ControlFrame<Name> & {
  dragHandle: DragHandleController | null;
};

export type BreakpointsFrame<Name extends string> = ResizeFrame<Name> & {
  refreshBreakpoints: (next?: BreakpointProfile) => void;
  stopProfileWatch: () => void;
};
