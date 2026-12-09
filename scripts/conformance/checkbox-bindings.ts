import type { Probe } from "./matrix-types";
import { pinnedRows } from "./pinned-token-bindings";

const outline = (part: string): Probe => ({ part, style: "borderTopWidth" });
const iconOpacity: Probe = { part: "icon svg", read: "opacity", paint: "color" };

// The unselected checkbox paints no check glyph, so disabled unselected icon
// opacity stays a declared gap and has no row here.
export const checkboxTailSpecs = pinnedRows("checkbox", [
  ["md.comp.checkbox.unselected.error.pressed.outline.width", "Unselected error pressed outline width", "size", "unselected/error/pressed", outline("icon"), "unselected"],
  ["md.comp.checkbox.unselected.error.focus.outline.width", "Unselected error focus outline width", "size", "unselected/error/focus", outline("icon"), "unselected"],
  ["md.comp.checkbox.unselected.error.hover.outline.width", "Unselected error hover outline width", "size", "unselected/error/hover", outline("icon"), "unselected"],
  ["md.comp.checkbox.selected.error.pressed.outline.width", "Selected error pressed outline width", "size", "selected/error/pressed", outline("icon"), "selected"],
  ["md.comp.checkbox.selected.error.focus.outline.width", "Selected error focus outline width", "size", "selected/error/focus", outline("icon"), "selected"],
  ["md.comp.checkbox.selected.error.hover.outline.width", "Selected error hover outline width", "size", "selected/error/hover", outline("icon"), "selected"],
  ["md.comp.checkbox.disabled.selected.icon.opacity", "Disabled selected check opacity", "other", "selected/disabled", iconOpacity, "selected"],
]);
