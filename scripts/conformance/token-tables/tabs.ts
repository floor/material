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
    { match: { variant: "secondary", state: "hover" }, fixtureCase: "secondary-stacked/light/ltr/unselected/hover/0" },
    { match: { variant: "secondary", state: "focus-visible" }, fixtureCase: "secondary-stacked/light/ltr/unselected/focus/0" },
    { match: { variant: "secondary", state: "pressed" }, fixtureCase: "secondary-stacked/light/ltr/unselected/pressed/0" },
    { match: { variant: "secondary", state: "rest" }, fixtureCase: "secondary-stacked/light/ltr/unselected/rest/0" },
    { match: { state: "hover" }, fixtureCase: "primary-stacked/light/ltr/unselected/hover/0" },
    { match: { state: "focus-visible" }, fixtureCase: "primary-stacked/light/ltr/unselected/focus/0" },
    { match: { state: "pressed" }, fixtureCase: "primary-stacked/light/ltr/unselected/pressed/0" },
    { match: { state: "rest" }, fixtureCase: "primary-stacked/light/ltr/unselected/rest/0" },
  ],
  manual: [
    ...["container.color", "container.elevation", "container.height", "container.shadow-color", "container.shape",
      "focus.indicator.color", "focus.indicator.outline.offset", "focus.indicator.thickness",
      "focus.label-text.color", "hover.label-text.color", "pressed.label-text.color",
      "label-text.font", "label-text.line-height", "label-text.size", "label-text.tracking", "label-text.weight",
      "with-icon.focus.icon.color", "with-icon.hover.icon.color", "with-icon.icon.size", "with-icon.pressed.icon.color",
    ].map(suffix => ({
      suffix: `md.comp.secondary-navigation-tab.${suffix}`,
      reason: "The catalogue's 'secondary navigation' set is not parsed as the secondary variant yet, so a generated row would measure the primary tab and misattribute it; the parser gap goes to batch-2 core.",
    })),
  ],
};

export default tables;
