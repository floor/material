import type { ComponentTables } from "../token-tables";

const variants = ["filled", "outlined"] as const;
const fieldStates = [["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["disabled", "disabled"]] as const;

const tables: ComponentTables = {
  parts: {
    container: "input", "container.height": "field", "label-text": "label",
    "supporting-text": "helper", "input-text": "input", "trailing-icon": "indicatorIcon",
    "active-indicator": "indicator", "disabled.trailing-icon": "trailing",
    "outline.color": "outline", "outline.width": "outline", "outline.opacity": "outline",
    "popup.container": "popup", "menu-item.container": "option",
    "menu-item.label-text": "optionText",
  },
  cases: variants.flatMap(variant => [
    ...fieldStates.flatMap(([state, fixture]) => [
      { match: { variant, state }, fixtureCase: `${variant}/light/${fixture}` },
      ...(state !== "disabled" ? [{ match: { variant, state, scope: "error" as const }, fixtureCase: `${variant}/light/error-${fixture}` }] : []),
    ]),
    { match: { variant, scope: "popup" }, fixtureCase: `${variant}/light/popup` },
    { match: { variant, scope: "popup", group: "menu-item" }, fixtureCase: `${variant}/light/popup` },
  ]),
  manual: [
    ...["menu.list-item.label-text.size", "menu.list-item.label-text.line-height",
      "menu.list-item.label-text.tracking", "menu.list-item.label-text.weight",
    ].map(suffix => ({
      suffix,
      reason: "The popup option paints a different typescale role than the token names; a scalar comparison would publish a scaled-typography drift, so the row is manual.",
    })),
  ],
};

export default tables;
