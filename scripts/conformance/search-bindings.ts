// Search rows for the probe cases the bar and view did not enter.
// Each citation is the pinned token table (search specs, read 2026-12-06).
import type { Probe, RowSpec } from "./matrix-types";

const css = (part: string, style: string): Probe => ({ part, style });
const colour = (part: string): Probe => css(part, "backgroundColor");
const elevation = (part: string): Probe => ({ part, read: "elevation" });

export const searchCoverageSpecs: RowSpec[] = [
  ["probe/bar/input-text-font", "Input text font", "typography", "probe/bar/rest", css("input-text", "fontFamily"), undefined, "bar", "md.comp.search-bar.input-text.font"],
  ["probe/view/input-text-font", "Header input text font", "typography", "probe/view/rest", css("input-text", "fontFamily"), undefined, "view", "md.comp.search-view.header.input-text.font"],
  ["probe/view/container-colour", "View container color", "colour", "probe/view/rest", colour("container"), undefined, "view", "md.comp.search-view.container.color"],
  // The container colour rows already carry the tonal surface. These rows record
  // the resting containers as no shadow: the measured box shadow is none.
  ["probe/bar/container-elevation", "No shadow, tonal surface, Level0", "elevation", "probe/bar/rest", elevation("header"), undefined, "bar"],
  ["probe/view/container-elevation", "No shadow, tonal surface, Level0", "elevation", "probe/view/rest", elevation("container"), undefined, "view"],
];
