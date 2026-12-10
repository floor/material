// Search rows for the probe cases the bar and view did not enter.
// Each citation is the pinned token table (search specs, read 2026-12-06).
import type { Probe, RowSpec, SpecReference } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const css = (part: string, style: string): Probe => ({ part, style });
const elevation = (part: string): Probe => ({ part, read: "elevation" });
const gap = (part: string, relativeTo: string, edge: "right" | "bottom"): Probe => ({ part, relativeTo, gap: edge });
const inset = (part: string, relativeTo: string, edge: "left" | "right"): Probe => ({ part, relativeTo, inset: edge });

const cite = (token: string): SpecReference => {
  const spec = generatedTokenSpec("search", token);
  if (!spec?.value) throw new Error(`search: ${token} has no pinned value`);
  return spec;
};

const cited = (
  key: string, property: string, aspect: RowSpec[2], fixtureCase: string, probe: Probe, variant: string, token: string,
): RowSpec => [key, property, aspect, fixtureCase, probe, undefined, variant, token, cite(token)];

// The glyph sits in a 48 dp target with 12 dp of the target on either side, and
// the input wrapper adds 4 dp, so the glyph edge to the text is 16 dp (space200).
// The wrapper's own margin is the 4 dp icon-to-label gap (space50). The trailing
// cluster uses the bar's 4 dp end padding and a 4 dp gap before it; two trailing
// actions sit flush (space0). The contained docked results sit 2 dp under the
// header (space25). The divided docked header rounds only its top corners to
// extra-large; the results panel carries the bottom corners, so the probe reads
// the two top corners.
const topCorners: Probe = {
  part: "header", style: "borderTopLeftRadius",
  corners: ["borderTopLeftRadius", "borderTopRightRadius"],
};

export const searchCoverageSpecs: RowSpec[] = [
  ["probe/bar/input-text-font", "Input text font", "typography", "probe/bar/rest", css("input-text", "fontFamily"), undefined, "bar", "md.comp.search-bar.input-text.font"],
  ["probe/view/input-text-font", "Header input text font", "typography", "probe/view/rest", css("input-text", "fontFamily"), undefined, "view", "md.comp.search-view.header.input-text.font"],
  // The container colour rows already carry the tonal surface. These rows record
  // the resting containers as no shadow: the measured box shadow is none.
  ["probe/bar/container-elevation", "No shadow, tonal surface, Level0", "elevation", "probe/bar/rest", elevation("header"), undefined, "bar"],
  ["probe/view/container-elevation", "No shadow, tonal surface, Level0", "elevation", "probe/view/rest", elevation("container"), undefined, "view"],
  cited("probe/bar/leading-icon-label-space", "Leading glyph to input", "spacing", "probe/bar/rest", gap("leadingGlyph", "input", "right"), "bar", "md.comp.search-bar.leading-icon.leading-icon-label-space"),
  cited("probe/view/leading-icon-label-space", "Leading glyph to input", "spacing", "probe/view/empty", gap("leadingGlyph", "input", "right"), "view", "md.comp.search-view.leading-icon.leading-icon-label-space"),
  cited("probe/bar/label-trailing-icon-space", "Input to trailing glyph", "spacing", "probe/bar/rest", gap("input", "trailingGlyph", "right"), "bar", "md.comp.search-bar.trailing-icon.label-trailing-icon-space"),
  cited("probe/view/label-trailing-icon-space", "Input to trailing glyph", "spacing", "probe/view/empty", gap("input", "trailingGlyph", "right"), "view", "md.comp.search-view.trailing-icon.label-trailing-icon-space"),
  cited("probe/bar/icon-label-gap", "Leading target to input", "spacing", "probe/bar/rest", gap("leading", "inputWrap", "right"), "bar", "md.comp.search-bar.contained.icon-label.gap"),
  cited("probe/view/icon-label-gap", "Leading target to input", "spacing", "probe/view/rest", gap("leading", "inputWrap", "right"), "view", "md.comp.search-view.contained.icon-label.gap"),
  cited("probe/view/bar-results-gap", "Header to results", "spacing", "probe/view/rest", gap("header", "results", "bottom"), "view", "md.comp.search-view.contained.docked.bar-results.gap"),
  cited("probe/bar/trailing-actions-leading-space", "Space before trailing actions", "spacing", "probe/bar/rest", gap("inputWrap", "trailing", "right"), "bar", "md.comp.search-bar.contained.trailing-actions.leading-space"),
  cited("probe/bar/trailing-actions-trailing-space", "Space after trailing actions", "spacing", "probe/bar/rest", inset("trailing", "header", "right"), "bar", "md.comp.search-bar.contained.trailing-actions.trailing-space"),
  cited("probe/bar/trailing-actions-gap", "Gap between trailing actions", "spacing", "probe/bar/trailing-pair", gap("trailing", "trailingNext", "right"), "bar", "md.comp.search-bar.contained.trailing-actions.gap"),
  cited("probe/view/docked-container-shape", "Docked header top corners", "shape", "divided/docked/light/rest", topCorners, "view", "md.comp.search-view.docked.container.shape"),
  // The contained surface padding is the bar's inset from the component edge.
  // The core leading-space rule reads the header's 4px padding instead.
  cited("probe/bar/leading-space", "Bar inset from the surface start", "spacing", "contained/bar/light/rest", css("surface", "paddingLeft"), "bar", "md.comp.search-bar.leading-space"),
  cited("probe/bar/trailing-space", "Bar inset from the surface end", "spacing", "contained/bar/light/rest", css("surface", "paddingRight"), "bar", "md.comp.search-bar.trailing-space"),
  cited("probe/view/leading-space", "View inset from the surface start", "spacing", "contained/docked/light/rest", css("surface", "paddingLeft"), "view", "md.comp.search-view.leading-space"),
  cited("probe/view/trailing-space", "View inset from the surface end", "spacing", "contained/docked/light/rest", css("surface", "paddingRight"), "view", "md.comp.search-view.trailing-space"),
];
