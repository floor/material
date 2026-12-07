import type { ComponentTables } from "../token-tables";

/**
 * Snackbar. The fixture shows the snackbar with a message, an action and a
 * close control; the container is the surface and the close glyph is the icon.
 *
 * The core has no property rules for the `supporting-text.*`, `action.*`,
 * `with-single-line`/`with-two-lines` or `icon.<state>.icon.*` tails, and no
 * value resolution for the state-layer opacities, so only the container and the
 * resting icon tokens are placeable.
 */
const tables: ComponentTables = {
  parts: {
    container: "container",
    icon: "icon",
  },
  cases: [
    { match: { state: "rest" }, fixtureCase: "light/single/action-close" },
  ],
};

export default tables;
