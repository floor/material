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
    divider: "divider",
  },
  cases: [
    { match: { variant: "bar", state: "hover" }, fixtureCase: "contained/bar/light/hover" },
    { match: { variant: "bar", state: "focus-visible" }, fixtureCase: "contained/bar/light/focus" },
    { match: { variant: "bar", state: "pressed" }, fixtureCase: "contained/bar/light/pressed" },
    { match: { variant: "bar", state: "disabled" }, fixtureCase: "contained/bar/light/disabled" },
    { match: { variant: "bar", state: "rest" }, fixtureCase: "contained/bar/light/rest" },
    { match: { variant: "view", state: "focus-visible" }, fixtureCase: "contained/docked/light/focus" },
    { match: { variant: "view", state: "rest" }, fixtureCase: "contained/docked/light/rest" },
  ],
  manual: [
    { suffix: "md.comp.search-view.container.color", reason: "the core keeps one container lookup per state, so a generated row would read the collapsed bar's header; the surface case measures the view" },
    { suffix: "md.comp.search-view.container.elevation", reason: "the core keeps one container lookup per state, so a generated row would read the collapsed bar's header; the surface case measures the view" },
  ],
};

export default tables;
