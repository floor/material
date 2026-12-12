import type { ComponentTables, TokenState } from "../token-tables";

/**
 * Tabs. The shared navigation fixture mounts a primary or secondary tablist;
 * the item part is the first tab, its label and icon sit inside it, the
 * indicator and divider have their own parts and the focus ring is drawn on the
 * item. Active/inactive tokens now parse as the selected/unselected toggle, and
 * with-label-text as a group, so each variant has a case per state and toggle.
 *
 * The ripple-free tab paints the interaction layer on the item background.
 * The primary catalogue assigns these layers to selected and unselected cases.
 */
const variants = ["primary", "secondary"] as const;
const states: ReadonlyArray<readonly [TokenState, string]> = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"],
];

const labelMetrics = ["size", "weight", "line-height", "tracking"].map(metric => `label-text.${metric}`);

const tables: ComponentTables = {
  parts: {
    container: "item",
    "state-layer": "item",
    "pressed.state-layer": "item",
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
    // Toggle-agnostic geometry, divider, container, focus-indicator and active-indicator tokens.
    { match: { variant: "primary", state: "rest" }, properties: ["container.height"],
      fixtureCase: "primary-text/light/ltr/selected/rest/0" },
    { match: { variant: "primary", state: "rest" },
      properties: ["with-icon-and-label-text.container.height", "divider.height", "divider.color", "container.elevation", "container.shape"],
      fixtureCase: "primary-stacked/light/ltr/selected/rest/0" },
    { match: { variant: "primary", state: "rest", partGroup: "active-indicator" },
      fixtureCase: "primary-stacked/light/ltr/selected/rest/0" },
    { match: { variant: "primary", state: "rest", group: "with-icon" },
      fixtureCase: "primary-icon/light/ltr/selected/rest/0" },
    { match: { variant: "primary", state: "focus-visible" },
      properties: ["indicator.outline.offset", "indicator.thickness", "indicator.color"],
      fixtureCase: "primary-stacked/light/ltr/selected/focus/0" },
    { match: { variant: "secondary", state: "rest" },
      properties: ["divider.height", "divider.color", "container.elevation", "container.shape"],
      fixtureCase: "secondary-stacked/light/ltr/selected/rest/0" },
    { match: { variant: "secondary", state: "rest", partGroup: "active-indicator" },
      fixtureCase: "secondary-stacked/light/ltr/selected/rest/0" },
    { match: { variant: "secondary", state: "rest", group: "with-icon" },
      fixtureCase: "secondary-icon/light/ltr/selected/rest/0" },
    ...states.filter(([state]) => state !== "rest").flatMap(([state, fixtureState]) => [
      { match: { variant: "secondary", state }, fixtureCase: `secondary-stacked/light/ltr/selected/${fixtureState}/0` },
      { match: { variant: "secondary", state, group: "with-icon" }, fixtureCase: `secondary-icon/light/ltr/selected/${fixtureState}/0` },
    ]),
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
    "md.comp.primary-navigation-tab.container.color": "tabs/container-colour/primary/selected",
    "md.comp.secondary-navigation-tab.container.color": "tabs/container-colour/secondary/selected",
    "md.comp.secondary-navigation-tab.container.height": "tabs/container-height/secondary-text",
    "md.comp.secondary-navigation-tab.label-text.line-height": "tabs/label-line-height/secondary/rest",
  },
  declared: [
    { suffix: "secondary-navigation-tab.container.shadow-color", reason: "The secondary tab container at rest has no elevation shadow paint." },
  ],
};

export default tables;
