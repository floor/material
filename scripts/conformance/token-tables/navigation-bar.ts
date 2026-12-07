import type { ComponentTables } from "../token-tables";

/**
 * Navigation bar. The fixture mounts the vertical and horizontal item layouts
 * and measures the first item; the indicator's `::after` is the state layer and
 * its `::before` the fill, the focus ring sits on the item.
 *
 * The M3 catalogue carries two families on this page: `md.comp.navigation-bar.*`
 * (80dp) and `md.comp.nav-bar.*` (64dp, with active/inactive item tokens). The
 * shared core parses neither `active`/`inactive` as toggles nor `item`,
 * `vertical`/`horizontal` or `active-indicator` as groups or rules, so those
 * tails are left to the generator's manual list with its own reasons.
 */
const tables: ComponentTables = {
  parts: {
    container: "container",
    "focus-visible.container": "focusVisible",
    "label-text": "label",
    icon: "icon",
    "state-layer": "layer",
    "hover.state-layer": "layer",
    "focus.state-layer": "layer",
    "pressed.state-layer": "layer",
  },
  cases: [
    { match: { state: "hover" }, fixtureCase: "vertical/light/ltr/selected/hover/0" },
    { match: { state: "focus-visible" }, fixtureCase: "vertical/light/ltr/selected/focus/0" },
    { match: { state: "pressed" }, fixtureCase: "vertical/light/ltr/selected/pressed/0" },
    { match: { state: "disabled" }, fixtureCase: "vertical/light/ltr/unselected/disabled/0" },
    { match: { state: "rest" }, fixtureCase: "vertical/light/ltr/selected/rest/0" },
  ],
  manual: [
    { suffix: "container.shadow-color", reason: "The navigation bar at rest has no elevation shadow paint." },
  ],
};

export default tables;
