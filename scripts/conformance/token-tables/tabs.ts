import type { ComponentTables } from "../token-tables";

/**
 * Tabs. The shared navigation fixture mounts a primary or secondary tablist with
 * the first tab selected; the item part is the first tab, its label and icon sit
 * inside it, and the focus ring is drawn on the item.
 *
 * The core reads this page's sets as the primary/secondary variants, but the
 * `active`/`inactive` and `with-label-text` scopes are not parsed as toggles or
 * groups, there is no property rule for `divider.*` or `active-indicator.*`, and
 * the fixture has no state-layer part; those tokens are manual.
 */
const tables: ComponentTables = {
  parts: {
    container: "item",
    "focus-visible.container": "item",
    "label-text": "label",
    icon: "icon",
  },
  cases: [
    { match: { state: "hover" }, fixtureCase: "primary-stacked/light/ltr/unselected/hover/0" },
    { match: { state: "focus-visible" }, fixtureCase: "primary-stacked/light/ltr/unselected/focus/0" },
    { match: { state: "pressed" }, fixtureCase: "primary-stacked/light/ltr/unselected/pressed/0" },
    { match: { state: "rest" }, fixtureCase: "primary-stacked/light/ltr/unselected/rest/0" },
  ],
};

export default tables;
