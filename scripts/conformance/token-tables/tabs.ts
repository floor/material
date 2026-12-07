import type { ComponentTables } from "../token-tables";

/**
 * Tabs. The shared navigation fixture mounts a primary or secondary tablist with
 * the first tab selected; the item part is the first tab, its label and icon sit
 * inside it, and the focus ring is drawn on the item.
 *
 * The primary and secondary catalogue sets each use their own fixture cases.
 * Every stacked case id is an unselected tab, so a token with no toggle does not use it.
 */
const tables: ComponentTables = {
  parts: {
    container: "item",
    "focus-visible.container": "item",
    "label-text": "label",
    icon: "icon",
  },
  cases: [],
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
