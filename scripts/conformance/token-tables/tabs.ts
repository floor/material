import type { ComponentTables, TokenState } from "../token-tables";

/**
 * Tabs. The shared navigation fixture mounts a primary or secondary tablist;
 * the item part is the first tab, its label and icon sit inside it, the
 * indicator and divider have their own parts and the focus ring is drawn on the
 * item. Active/inactive tokens now parse as the selected/unselected toggle, and
 * with-label-text as a group, so each variant has a case per state and toggle.
 *
 * The fixture adds no state-layer part (measureNavigation exposes item,
 * interaction and focusVisible only), so the state-layer rows stay manual.
 */
const variants = ["primary", "secondary"] as const;
const states: ReadonlyArray<readonly [TokenState, string]> = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"],
];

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
    ...variants.flatMap(variant => [
      ...states.flatMap(([state, fixtureState]) => [
        { match: { variant, state }, fixtureCase: `${variant}-stacked/light/ltr/unselected/${fixtureState}/0` },
        { match: { variant, state, toggle: "selected" as const }, fixtureCase: `${variant}-stacked/light/ltr/selected/${fixtureState}/0` },
        { match: { variant, state, toggle: "unselected" as const }, fixtureCase: `${variant}-stacked/light/ltr/unselected/${fixtureState}/0` },
      ]),
    ]),
  ],
  manual: [
    { suffix: "state-layer.color", reason: "the tabs fixture adds no state-layer part; measureNavigation exposes item, interaction and focusVisible only" },
    { suffix: "state-layer.opacity", reason: "the tabs fixture adds no state-layer part; measureNavigation exposes item, interaction and focusVisible only" },
  ],
};

export default tables;
