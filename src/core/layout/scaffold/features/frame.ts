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
  root: HTMLElement;
  getClass: ScaffoldBase["getClass"];
  lifecycle: ScaffoldBase["lifecycle"];
  emitter: Emitter;
  destroyed: boolean;
  cls: (part: string) => string;
  make: (part: string) => HTMLElement;
  area: HTMLElement;
  panes: HTMLElement;
  grid: HTMLElement;
  state: HTMLElement;
  cells: Map<Name | "extra", HTMLElement>;
  handleNode: HTMLElement | null;
  identifyPane: (node: HTMLElement, part: "pane" | "pane-bar", name: Name | "extra") => void;
};

export type BarsFrame<Name extends string> = PanesFrame<Name> & {
  placePaneBar: (pane: Name | "extra", edge: ScaffoldPaneBarEdge, element: HTMLElement | null) => void;
  syncPaneBars: () => void;
  destroyBars: () => void;
};

export type RegionsFrame<Name extends string> = BarsFrame<Name> & {
  regions: Map<ScaffoldRegion, HTMLElement>;
  place: (region: ScaffoldRegion, element: HTMLElement | null) => void;
  regionObserver: ((region: ScaffoldRegion, element: HTMLElement | null) => void) | null;
};

export type WidthsFrame<Name extends string> = RegionsFrame<Name> & {
  widthAttachment: { sync: () => void; destroy: () => void } | undefined;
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
