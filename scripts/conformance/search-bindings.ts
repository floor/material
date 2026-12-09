// Search rows for the probe cases the bar and view did not enter.
// Each citation is the pinned token table (search specs, read 2026-12-06).
import type { Probe, RowSpec } from "./matrix-types";

const css = (part: string, style: string): Probe => ({ part, style });
const colour = (part: string): Probe => css(part, "backgroundColor");

export const searchCoverageSpecs: RowSpec[] = [
  ["probe/bar/input-text-font", "Input text font", "typography", "probe/bar/rest", css("input-text", "fontFamily"), undefined, "bar", "md.comp.search-bar.input-text.font"],
  ["probe/view/input-text-font", "Header input text font", "typography", "probe/view/rest", css("input-text", "fontFamily"), undefined, "view", "md.comp.search-view.header.input-text.font"],
  ["probe/view/container-colour", "View container color", "colour", "probe/view/rest", colour("container"), undefined, "view", "md.comp.search-view.container.color"],
];
