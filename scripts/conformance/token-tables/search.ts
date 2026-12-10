import type { ComponentTables } from "../token-tables";

/**
 * Search. Parts follow the fixture: the bar's painted container is `__container`
 * (header), the expanded view's surface is `surface`, the input, placeholder
 * label, glyphs, avatar, divider and result content have their own parts.
 * Cases route the `bar` family to the bar cases and the `view` family to the
 * docked cases; the focus ring is read on the container.
 *
 * The core keeps one `container.*` lookup per state, so the search-view
 * container colour and elevation stay manual rather than reading the collapsed
 * bar; the contained.* scopes keep whichever leaf rules apply.
 */
const tables: ComponentTables = {
  parts: {
    container: "header",
    "focus-visible.container": "header",
    surface: "surface",
    results: "results",
    "leading-icon": "leadingGlyph",
    "trailing-icon": "trailingGlyph",
    "input-text": "input",
    "supporting-text": "label",
    avatar: "avatar",
    // The avatar's own box is the 30 dp child inside the 48 dp tap target.
    "avatar.size": "avatarGlyph",
    "avatar.shape": "avatarGlyph",
    divider: "divider",
    icon: "leadingGlyph",
    "contained.avatar.target-size": "avatar",
    "contained.leading-margin": "surface",
    "contained.trailing-margin": "surface",
    "contained.docked.results.shape": "results",
    "contained.docked.bar.shape": "header",
    "full-screen.container.shape": "header",
  },
  propertyAliases: {
    "contained.avatar.target-size": "width",
    "contained.leading-space": "padding-left",
    "contained.trailing-space": "padding-right",
    "contained.leading-margin": "padding-left",
    "contained.trailing-margin": "padding-right",
    "contained.docked.results.shape": "shape",
    "contained.docked.bar.shape": "shape",
    "contained.full-screen.bar.container.height": "height",
    "full-screen.header.container.height": "height",
    "full-screen.container.shape": "shape",
  },
  approved: {
    "md.comp.search-bar.contained.no-actions.trailing-space": "search/trailing-space/contained-no-actions/enabled",
    "md.comp.search-view.docked.header.container.height": "search/docked-header-height/contained",
  },
  cases: [
    { match: { variant: "bar", scope: "avatar" }, fixtureCase: "contained/bar/light/avatar" },
    { match: { variant: "bar", state: "hover" }, fixtureCase: "contained/bar/light/hover" },
    { match: { variant: "bar", state: "focus-visible" }, fixtureCase: "contained/bar/light/focus" },
    { match: { variant: "bar", state: "pressed" }, fixtureCase: "contained/bar/light/pressed" },
    { match: { variant: "bar", state: "disabled" }, fixtureCase: "contained/bar/light/disabled" },
    { match: { variant: "bar", state: "rest" }, properties: ["contained.avatar.target-size"], fixtureCase: "contained/bar/light/avatar" },
    { match: { variant: "bar", state: "rest" }, fixtureCase: "contained/bar/light/rest" },
    // The contained full-screen backdrop is where SurfaceContainerLow is painted;
    // the docked view paints SurfaceContainerHigh on the header and results.
    { match: { variant: "view", scope: "fullscreen" }, fixtureCase: "contained/fullscreen/light/rest" },
    { match: { variant: "view", state: "rest" }, properties: ["contained.full-screen.bar.container.height"], fixtureCase: "contained/fullscreen/light/rest" },
    { match: { variant: "view", state: "rest" }, properties: ["full-screen.header.container.height", "full-screen.container.shape"], fixtureCase: "divided/fullscreen/light/rest" },
    { match: { variant: "view", state: "focus-visible" }, fixtureCase: "contained/docked/light/focus" },
    { match: { variant: "view", state: "rest" }, fixtureCase: "contained/docked/light/rest" },
  ],
  manual: [
    { suffix: "md.comp.search-view.container.elevation", reason: "the core keeps one container lookup per state, so a generated row would read the collapsed bar's header; the surface case measures the view" },
    { suffix: "md.comp.search-bar.container.elevation", reason: "The resting bar is Surface Container High with no default shadow, so Level3 is not a resting elevation; a hand check on 2026-12-07 confirmed it." },
    ...["md.comp.search-bar.supporting-text", "md.comp.search-view.header.supporting-text"].flatMap(prefix =>
      ["color", "font", "size", "line-height", "tracking", "weight", "type"].map(property => ({
        suffix: `${prefix}.${property}`,
        reason: "The fixture mounts no supporting text; its label part is the input placeholder, so a row would read the wrong element.",
      }))),
    ...["md.comp.search-bar", "md.comp.search-view"].flatMap(prefix =>
      ["leading-space", "trailing-space"].map(property => ({
        suffix: `${prefix}.${property}`,
        reason: "The M3 space measures the bar's inset from the screen edge; the fixture bar is full width and the core rule reads the container padding, so the row is manual.",
      }))),
    {
      suffix: "md.comp.search-bar.contained.no-actions.leading-space",
      reason: "The bar always paints a leading icon, so this 16 dp inset is not a separate edge; the no-actions case only clears trailing actions.",
    },
    ...["hover", "pressed"].flatMap(state =>
      ["color", "opacity"].map(property => ({
        suffix: `md.comp.search-bar.${state}.state-layer.${property}`,
        reason: "The bar mixes the state colour into the container background, so there is no separate state-layer element to read.",
      }))),
  ],
};

export default tables;
