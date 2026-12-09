import type { Probe, RowSpec, SpecReference } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const opacity = (part: string): Probe => ({ part, read: "opacity", paint: "backgroundColor" });

const cited = (token: string): SpecReference => {
  const spec = generatedTokenSpec("side-sheet", token);
  if (!spec?.value) throw new Error(`side-sheet: no generated spec for ${token}`);
  return spec;
};

const row = (key: string, property: string, fixtureCase: string, token: string): RowSpec =>
  [key, property, "colour", fixtureCase, opacity("action.state-layer"), undefined, "standard", token, cited(token)];

// The action colour rows already name the paint channel. These rows read that
// channel's opacity on the same probe cases.
export const sideSheetCoverageSpecs: RowSpec[] = [
  row("action-layer-opacity/hover", "Action hover layer opacity", "standard/probe/action/hover", "md.comp.sheet.side.docked.action.hover.state-layer.opacity"),
  row("action-layer-opacity/focus", "Action focus layer opacity", "standard/probe/action/focus", "md.comp.sheet.side.docked.action.focus.state-layer.opacity"),
  row("action-layer-opacity/pressed", "Action pressed layer opacity", "standard/probe/action/pressed", "md.comp.sheet.side.docked.action.pressed.state-layer.opacity"),
];
