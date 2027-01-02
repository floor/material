import type { ElementComponent } from "../../../compose/component";
import type { LifecycleComponent } from "../../../compose/features/lifecycle";
import type { Emitter } from "../../../state/emitter";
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
