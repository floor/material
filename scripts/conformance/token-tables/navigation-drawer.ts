import type { ComponentTables } from "../token-tables";

/** The docked drawer fixture: one active item, one plain item, a divider and a section. */
const tables: ComponentTables = {
  parts: {
    root: "root",
    container: "container",
    "menu-item.container": "container",
    "label-text": "label",
    headline: "headline",
    "headline.color": "headline",
    "large-badge-label": "badge",
    icon: "icon",
    "divider.color": "divider",
    "scrim.opacity": "backdrop",
    "state-layer": "layer",
    // The focus indicator paints on the item, not the drawer container.
    "focus-visible.container": "item",
    "focus-visible.state-layer": "layer",
    "pressed.state-layer": "layer",
    "active-indicator": "indicator",
  },
  propertyAliases: {
    "divider.color": "container.color",
    "headline.color": "label-text.color",
    "scrim.opacity": "container.opacity",
  },
  cases: [
    { match: { variant: "modal", state: "rest" }, fixtureCase: "literal/modal-surface/rest" },
    { match: { state: "rest" }, properties: ["scrim.opacity"], fixtureCase: "literal/modal-surface/rest" },
    { match: { state: "rest" }, properties: ["label-text.weight"], fixtureCase: "probe-gap/destination/unselected/rest" },
    { match: { state: "focus-visible" }, fixtureCase: "standard/light/ltr/selected/focus/0" },
    { match: { state: "hover" }, fixtureCase: "probe-gap/destination/selected/hover" },
    { match: { state: "pressed" }, fixtureCase: "probe-gap/destination/selected/pressed" },
    { match: { variant: "standard", state: "rest" }, fixtureCase: "standard/light/ltr/selected/rest/0" },
    { match: { state: "rest" }, fixtureCase: "standard/light/ltr/selected/rest/0" },
    ...(["selected", "unselected"] as const).flatMap(toggle => ([
      ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"],
    ] as const).map(([state, fixtureState]) => ({
      match: { state, toggle },
      fixtureCase: `probe-gap/destination/${toggle}/${fixtureState}`,
    }))),
  ],
  approved: {
    "md.comp.navigation-drawer.active-indicator.width": "navigation-drawer/indicator-width/standard/selected",
    "md.comp.navigation-drawer.active-indicator.height": "navigation-drawer/indicator-height",
    "md.comp.navigation-drawer.active-indicator.color": "navigation-drawer/indicator-colour",
    "md.comp.navigation-drawer.container.width": "navigation-drawer/container-width/modal",
    "md.comp.navigation-drawer.active.label-text.weight": "navigation-drawer/label-weight/standard/selected",
  },
  declared: [
    { suffix: "scrim.color", reason: "The pinned M3 token names palette leaf md.ref.palette.neutral-variant20 rather than a theme colour role." },
  ],
};

export default tables;
