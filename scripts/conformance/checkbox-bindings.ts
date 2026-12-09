import type { Probe } from "./matrix-types";
import { pinnedRows } from "./pinned-token-bindings";

const outline = (part: string): Probe => ({ part, style: "borderTopWidth" });

// The unselected checkbox paints no check glyph, so disabled unselected icon
// opacity stays a declared gap and has no row here. Selected error outline
// tokens carry a unit and no magnitude, and disabled selected icon opacity is
// ancestor paint rather than the SVG element's opacity, so those rows are absent.
export const checkboxTailSpecs = pinnedRows("checkbox", [
  ["md.comp.checkbox.unselected.error.pressed.outline.width", "Unselected error pressed outline width", "size", "unselected/error/pressed", outline("icon"), "unselected"],
  ["md.comp.checkbox.unselected.error.focus.outline.width", "Unselected error focus outline width", "size", "unselected/error/focus", outline("icon"), "unselected"],
  ["md.comp.checkbox.unselected.error.hover.outline.width", "Unselected error hover outline width", "size", "unselected/error/hover", outline("icon"), "unselected"],
]);
