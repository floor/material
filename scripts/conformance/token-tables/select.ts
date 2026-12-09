import type { ComponentTables } from "../token-tables";

const variants = ["filled", "outlined"] as const;
const fieldStates = [["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["disabled", "disabled"]] as const;

const tables: ComponentTables = {
  parts: {
    container: "input", "container.height": "field", "label-text": "label",
    "supporting-text": "helper", "input-text": "input", "trailing-icon": "indicatorIcon",
    "active-indicator": "indicator", "state-layer": "input", "disabled.trailing-icon": "trailing",
    "outline.color": "outline", "outline.width": "outline", "outline.opacity": "outline",
    "popup.container": "popup", "menu-item.container": "option",
    "menu-item.label-text": "optionText",
  },
  manual: [
    "md.comp.filled-select.text-field.hover.state-layer.color",
    "md.comp.filled-select.text-field.hover.state-layer.opacity",
    "md.comp.filled-select.text-field.error.hover.state-layer.color",
    "md.comp.filled-select.text-field.error.hover.state-layer.opacity",
  ].map(suffix => ({
    suffix,
    reason: "hover layer painted as a background-image gradient on the input; the probe cannot read it yet",
  })),
  approved: Object.fromEntries(variants.flatMap(variant => [
    [`md.comp.${variant}-select.text-field.input-text.font`, `select/m3/${variant}-select/text-field/input-text/font`],
    [`md.comp.${variant}-select.text-field.label-text.font`, `select/m3/${variant}-select/text-field/label-text/font`],
    [`md.comp.${variant}-select.text-field.supporting-text.font`, `select/m3/${variant}-select/text-field/supporting-text/font`],
    [`md.comp.${variant}-select.menu.list-item.label-text.font`, `select/m3/${variant}-select/menu/list-item/label-text/font`],
    [`md.comp.${variant}-select.menu.divider.color`, `select/m3/${variant}-select/menu/divider/color`],
    [`md.comp.${variant}-select.menu.divider.height`, `select/m3/${variant}-select/menu/divider/height`],
    [`md.comp.${variant}-select.menu.cascading-menu-indicator.icon.color`, `select/m3/${variant}-select/menu/cascading-menu-indicator/icon/color`],
    [`md.comp.${variant}-select.menu.cascading-menu-indicator.icon.size`, `select/m3/${variant}-select/menu/cascading-menu-indicator/icon/size`],
  ])),
  cases: variants.flatMap(variant => [
    ...fieldStates.flatMap(([state, fixture]) => [
      { match: { variant, state }, fixtureCase: `${variant}/light/${fixture}` },
      ...(state !== "disabled" ? [{ match: { variant, state, scope: "error" as const }, fixtureCase: `${variant}/light/error-${fixture}` }] : []),
    ]),
    { match: { variant, scope: "popup" }, fixtureCase: `${variant}/light/popup` },
    { match: { variant, scope: "popup", group: "menu-item" }, fixtureCase: `${variant}/light/popup` },
  ]),
};

export default tables;
