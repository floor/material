import type { ComponentTables } from "../token-tables";

/**
 * Tabs. The shared navigation fixture mounts a primary or secondary tablist with
 * the first tab selected; the item part is the first tab, its label and icon sit
 * inside it, and the focus ring is drawn on the item.
 *
 * The primary and secondary catalogue sets each use their own fixture cases.
 * The table does not supply selected-state or state-layer probes.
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
    { match: { variant: "primary", state: "hover" }, fixtureCase: "primary-stacked/light/ltr/unselected/hover/0" },
    { match: { variant: "primary", state: "focus-visible" }, fixtureCase: "primary-stacked/light/ltr/unselected/focus/0" },
    { match: { variant: "primary", state: "pressed" }, fixtureCase: "primary-stacked/light/ltr/unselected/pressed/0" },
    { match: { variant: "primary", state: "rest" }, fixtureCase: "primary-stacked/light/ltr/unselected/rest/0" },
  ],
  approved: {
    "md.comp.secondary-navigation-tab.container.color": "tabs/container-colour/secondary/selected",
    "md.comp.secondary-navigation-tab.container.height": "tabs/container-height/secondary-text",
    "md.comp.secondary-navigation-tab.label-text.line-height": "tabs/label-line-height/secondary/rest",
  },
  manual: [
    { suffix: "secondary-navigation-tab.container.shadow-color", reason: "The secondary tab container at rest has no elevation shadow paint." },
  ],
};

export default tables;
