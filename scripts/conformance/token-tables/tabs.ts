import type { ComponentTables } from "../token-tables";

const variants = ["primary", "secondary"] as const;
const toggles = [undefined, "selected", "unselected"] as const;
const states = [["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"]] as const;

const tables: ComponentTables = {
  parts: {
    container: "item", "container.color": "container", "focus-visible.container": "item",
    "label-text": "label", icon: "icon", "active-indicator": "indicator", divider: "divider",
    "hover.state-layer": "item", "focus-visible.state-layer": "item", "pressed.state-layer": "item",
  },
  cases: variants.flatMap(variant => [
    ...toggles.flatMap(toggle => states.map(([state, fixture]) => ({
      match: { variant, state, toggle },
      fixtureCase: `${variant}-stacked/light/ltr/${toggle ?? "unselected"}/${fixture}/0`,
    }))),
    { match: { variant, group: "with-label-text" }, fixtureCase: `${variant}-text/light/ltr/selected/rest/0` },
    { match: { variant, group: "with-icon-and-label-text" }, fixtureCase: `${variant}-stacked/light/ltr/unselected/rest/0` },
  ]),
  approved: {
    "md.comp.secondary-navigation-tab.container.color": "tabs/container-colour/secondary/selected",
    "md.comp.secondary-navigation-tab.container.height": "tabs/container-height/secondary-text",
    "md.comp.secondary-navigation-tab.label-text.line-height": "tabs/label-line-height/secondary/rest",
  },
};

export default tables;
