import type { RowSpec } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

// Pre-Expressive bare md.comp.icon-button.selected.{hover,focus}.{icon,state-layer}.color
// tokens belong to the standard icon button (Primary) before Expressive moved
// standard to md.comp.icon-button.standard.* and repurposed bare
// md.comp.icon-button.* (.hovered./.focused.) for filled (OnPrimary).
const legacyStandardSelected: readonly [
  key: string,
  property: string,
  fixture: string,
  part: "icon" | "state layer",
  style: "color" | "backgroundColor",
  m3Token: string,
][] = [
  [
    "m3/icon-button/selected/hover/icon/color",
    "Selected hover icon colour",
    "standard/m/toggle selected/hover",
    "icon",
    "color",
    "md.comp.icon-button.selected.hover.icon.color",
  ],
  [
    "m3/icon-button/selected/hover/state-layer/color",
    "Selected hover state layer colour",
    "standard/m/toggle selected/hover",
    "state layer",
    "backgroundColor",
    "md.comp.icon-button.selected.hover.state-layer.color",
  ],
  [
    "m3/icon-button/selected/focus/icon/color",
    "Selected focus icon colour",
    "standard/m/toggle selected/focus-visible",
    "icon",
    "color",
    "md.comp.icon-button.selected.focus.icon.color",
  ],
  [
    "m3/icon-button/selected/focus/state-layer/color",
    "Selected focus state layer colour",
    "standard/m/toggle selected/focus-visible",
    "state layer",
    "backgroundColor",
    "md.comp.icon-button.selected.focus.state-layer.color",
  ],
];

export const iconButtonBindings: RowSpec[] = legacyStandardSelected.map(
  ([key, property, fixture, part, style, m3Token]): RowSpec => [
    key,
    property,
    "colour",
    fixture,
    { part, style },
    undefined,
    "standard",
    m3Token,
    generatedTokenSpec("icon-button", m3Token),
  ],
);
