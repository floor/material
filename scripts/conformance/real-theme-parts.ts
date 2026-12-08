import type { State } from "./state-driver";

export type BoundPart = {
  path: string;
  identity: readonly { tag: string; classes: readonly string[] }[];
  property: string;
  /** The binder may use a structural ancestor of the painted SVG node. */
  bindingElement: string;
  bindingProperty: string;
  state: State;
  interaction?: { path: string; selector: string };
};

export type StockParts = Readonly<Record<string, Readonly<Record<string, BoundPart>>>>;
