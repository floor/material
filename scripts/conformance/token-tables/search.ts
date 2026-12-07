import type { ComponentTables } from "../token-tables";

/**
 * Search. The fixture mounts the bar and the expanded docked/full-screen view;
 * the bar's painted container is `__container` (the header part), the leading
 * glyph is the icon, and the bar's focus ring is drawn on the container.
 *
 * The core has no property rules for the `input-text.*`, `supporting-text.*`,
 * `leading-icon.*`, `trailing-icon.*`, `avatar.*`, `divider.*` or the
 * `container.surface-tint-layer.*` tails, and the search families share their
 * `container.*` tails, so the search-view container tokens are listed as manual
 * to keep them off the bar element.
 */
const tables: ComponentTables = {
  parts: {
    container: "header",
    "focus-visible.container": "header",
    icon: "leadingGlyph",
  },
  cases: [
    { match: { state: "focus-visible" }, fixtureCase: "contained/bar/light/focus" },
    { match: { state: "rest" }, fixtureCase: "contained/bar/light/rest" },
  ],
  manual: [
    { suffix: "md.comp.search-view.container.color", reason: "the core does not separate search-bar and search-view; the bar case measures the collapsed bar" },
    { suffix: "md.comp.search-view.container.elevation", reason: "the core does not separate search-bar and search-view; the bar case measures the collapsed bar" },
  ],
};

export default tables;
