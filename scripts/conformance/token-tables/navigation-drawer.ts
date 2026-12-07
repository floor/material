import type { ComponentTables } from "../token-tables";

/** The docked drawer fixture: one active item, one plain item, a divider and a section. */
const tables: ComponentTables = {
  parts: {
    container: "container",
    "menu-item.container": "container",
    "label-text": "label",
    icon: "icon",
    "state-layer": "layer",
    // The focus indicator paints on the item, not the drawer container.
    "focus-visible.container": "item",
    "focus-visible.state-layer": "layer",
    "active-indicator": "indicator",
  },
  cases: [
    { match: { state: "focus-visible" }, fixtureCase: "standard/light/ltr/selected/focus/0" },
    { match: { state: "hover" }, fixtureCase: "standard/light/ltr/unselected/hover/0" },
    { match: { state: "pressed" }, fixtureCase: "standard/light/ltr/unselected/pressed/0" },
    { match: { variant: "standard", state: "rest" }, fixtureCase: "standard/light/ltr/selected/rest/0" },
    { match: { state: "rest" }, fixtureCase: "standard/light/ltr/selected/rest/0" },
  ],
  approved: {
    "md.comp.navigation-drawer.active-indicator.width": "navigation-drawer/indicator-width/standard/selected",
    "md.comp.navigation-drawer.active-indicator.height": "navigation-drawer/indicator-height",
    "md.comp.navigation-drawer.active-indicator.color": "navigation-drawer/indicator-colour",
    "md.comp.navigation-drawer.container.width": "navigation-drawer/container-width/modal",
    "md.comp.navigation-drawer.active.label-text.weight": "navigation-drawer/label-weight/standard/selected",
  },
  manual: [
    { suffix: "container.height", reason: "The container height is 100% of the drawer root; the fixture has no height-ratio probe." },
  ],
};

export default tables;
