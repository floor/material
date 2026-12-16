// Search rows for the probe cases the bar and view did not enter.
// Each citation is the pinned token table (search specs, read 2026-12-06).
import type { Probe, RowSpec, SpecReference } from "./matrix-types";
import { generatedTokenSpec } from "./token-generator";

const css = (part: string, style: string): Probe => ({ part, style });
const colour = (part: string, style = "color"): Probe => ({ part, style });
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

const barRest = "probe/bar/rest";
const barStateLayers = (["hover", "pressed"] as const).flatMap(state => {
  const token = `md.comp.search-bar.${state}.state-layer`;
  const fixture = `probe/bar/${state}`;
  const opacity = Number(cite(`${token}.opacity`).value);
  const paint = state === "pressed" ? "paintedBackgroundColor" : "backgroundColor";
  return [
    cited(`probe/bar/${state}-layer-color`, `Bar ${state} blend layer color`, "colour", fixture,
      { part: "container", style: paint, blendedOver: { restCase: barRest, opacity } },
      "bar", `${token}.color`),
    cited(`probe/bar/${state}-layer-opacity`, `Bar ${state} blend layer opacity`, "colour", fixture,
      { part: "container", read: "opacity", paint: "backgroundColor", blendedOver: { restCase: barRest, layerRole: "OnSurface" } },
      "bar", `${token}.opacity`),
  ];
});

// Only the ink is set on ::placeholder. The originating input supplies
// the whole BodyLarge typography tuple, including the painted line box.
const placeholderLineBox: Probe = { part: "input", style: "lineHeight", requireFont: "Roboto" };

export const searchCoverageSpecs: RowSpec[] = [
  ...barStateLayers,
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
  // Supporting text (placeholder) colour and typography on empty bar and empty view header.
  cited("probe/bar/supporting-text-color", "Supporting text color", "colour", "probe/bar/rest", colour("label"), "bar", "md.comp.search-bar.supporting-text.color"),
  cited("probe/bar/supporting-text-font", "Supporting text font", "typography", "probe/bar/rest", css("input", "fontFamily"), "bar", "md.comp.search-bar.supporting-text.font"),
  cited("probe/bar/supporting-text-size", "Supporting text size", "typography", "probe/bar/rest", css("input", "fontSize"), "bar", "md.comp.search-bar.supporting-text.size"),
  cited("probe/bar/supporting-text-weight", "Supporting text weight", "typography", "probe/bar/rest", css("input", "fontWeight"), "bar", "md.comp.search-bar.supporting-text.weight"),
  cited("probe/bar/supporting-text-line-height", "Supporting text line height", "typography", "probe/bar/rest", placeholderLineBox, "bar", "md.comp.search-bar.supporting-text.line-height"),
  cited("probe/bar/supporting-text-tracking", "Supporting text tracking", "typography", "probe/bar/rest", css("input", "letterSpacing"), "bar", "md.comp.search-bar.supporting-text.tracking"),
  cited("probe/view/supporting-text-color", "Header supporting text color", "colour", "probe/view/empty", colour("label"), "view", "md.comp.search-view.header.supporting-text.color"),
  cited("probe/view/supporting-text-font", "Header supporting text font", "typography", "probe/view/empty", css("input", "fontFamily"), "view", "md.comp.search-view.header.supporting-text.font"),
  cited("probe/view/supporting-text-size", "Header supporting text size", "typography", "probe/view/empty", css("input", "fontSize"), "view", "md.comp.search-view.header.supporting-text.size"),
  cited("probe/view/supporting-text-weight", "Header supporting text weight", "typography", "probe/view/empty", css("input", "fontWeight"), "view", "md.comp.search-view.header.supporting-text.weight"),
  cited("probe/view/supporting-text-line-height", "Header supporting text line height", "typography", "probe/view/empty", placeholderLineBox, "view", "md.comp.search-view.header.supporting-text.line-height"),
  cited("probe/view/supporting-text-tracking", "Header supporting text tracking", "typography", "probe/view/empty", css("input", "letterSpacing"), "view", "md.comp.search-view.header.supporting-text.tracking"),
  // Leading and trailing glyph insets inside the bar and view header (4dp padding + 12dp inside 48dp target = 16dp).
  cited("probe/bar/leading-space", "Leading space", "spacing", "probe/bar/rest", inset("leadingGlyph", "header", "left"), "bar", "md.comp.search-bar.leading-space"),
  cited("probe/bar/trailing-space", "Trailing space", "spacing", "probe/bar/rest", inset("trailingGlyph", "header", "right"), "bar", "md.comp.search-bar.trailing-space"),
  cited("probe/view/leading-space", "Leading space", "spacing", "probe/view/empty", inset("leadingGlyph", "header", "left"), "view", "md.comp.search-view.leading-space"),
  cited("probe/view/trailing-space", "Trailing space", "spacing", "probe/view/empty", inset("trailingGlyph", "header", "right"), "view", "md.comp.search-view.trailing-space"),
  cited("probe/bar/contained-no-actions-leading-space", "Leading space without trailing actions", "spacing", "contained/bar/light/no-actions", inset("leadingGlyph", "header", "left"), "bar", "md.comp.search-bar.contained.no-actions.leading-space"),
];
