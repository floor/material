import type { ComponentTables, TokenState } from "../token-tables";

/**
 * Tabs. The shared navigation fixture mounts a primary or secondary tablist;
 * the item part is the first tab, its label and icon sit inside it, the
 * indicator and divider have their own parts and the focus ring is drawn on the
 * item. Active/inactive tokens now parse as the selected/unselected toggle, and
 * with-label-text as a group, so each variant has a case per state and toggle.
 *
 * The primary and secondary catalogue sets each use their own fixture cases.
 * The fixture adds no state-layer part (measureNavigation exposes item,
 * interaction and focusVisible only), so the state-layer rows stay manual.
 */
const variants = ["primary", "secondary"] as const;
const states: ReadonlyArray<readonly [TokenState, string]> = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"],
];

const labelMetrics = ["size", "weight", "line-height", "tracking"].map(metric => `label-text.${metric}`);

const tables: ComponentTables = {
  parts: {
    container: "item",
    "focus-visible.container": "item",
    "active-indicator": "indicator",
    "active-indicator.color": "indicator",
    divider: "divider",
    "label-text": "label",
    icon: "icon",
    "with-label-text.label-text": "label",
    "with-label-text.icon": "icon",
    "with-icon.icon": "icon",
  },
  cases: [
    { match: { variant: "primary", group: "with-label-text" }, onlyProperties: labelMetrics,
      fixtureCase: "primary-text/light/ltr/selected/rest/0" },
    { match: { variant: "secondary" }, onlyProperties: labelMetrics,
      fixtureCase: "secondary-text/light/ltr/selected/rest/0" },
    ...variants.flatMap(variant => [
      ...states.flatMap(([state, fixtureState]) => [
        // A token with no toggle stays off the tablist: every stacked fixture
        // case is a selected or an unselected tab, and scoring a toggle-agnostic
        // token there publishes the selected state's value as a drift (#1118).
        { match: { variant, state, toggle: "selected" as const }, fixtureCase: `${variant}-stacked/light/ltr/selected/${fixtureState}/0` },
        { match: { variant, state, toggle: "unselected" as const }, fixtureCase: `${variant}-stacked/light/ltr/unselected/${fixtureState}/0` },
      ]),
    ]),
  ],
  approved: {
    "md.comp.secondary-navigation-tab.container.color": "tabs/container-colour/secondary/selected",
    "md.comp.secondary-navigation-tab.container.height": "tabs/container-height/secondary-text",
    "md.comp.secondary-navigation-tab.label-text.line-height": "tabs/label-line-height/secondary/rest",
  },
  manual: [
    { suffix: "state-layer.color", reason: "the tabs fixture adds no state-layer part; measureNavigation exposes item, interaction and focusVisible only" },
    { suffix: "state-layer.opacity", reason: "the tabs fixture adds no state-layer part; measureNavigation exposes item, interaction and focusVisible only" },
    { suffix: "secondary-navigation-tab.container.shadow-color", reason: "The secondary tab container at rest has no elevation shadow paint." },
  ],
};

export default tables;
