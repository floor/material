import type { ComponentTables } from "../token-tables";

const variants = ["filled", "outlined"] as const;
const fieldStates = [["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["disabled", "disabled"]] as const;

const tables: ComponentTables = {
  parts: {
    container: "input", "container.height": "field", "label-text": "label", "input-text": "input", "supporting-text": "helper",
    "leading-icon": "leadingIcon", "trailing-icon": "trailingIcon",
    "disabled.leading-icon": "leading", "disabled.trailing-icon": "trailing",
    "active-indicator": "indicator", "outline.color": "outline", "outline.width": "outline", "outline.opacity": "outline",
    "popup.container": "popup", "menu-item.container": "container", "menu-item.label-text": "label-text",
    "popup.divider.color": "divider", "popup.divider.height": "divider",
    "popup.cascading-menu-indicator.icon.color": "submenuArrow",
  },
  propertyAliases: {
    "divider.color": "container.color",
    "divider.height": "container.height",
    "cascading-menu-indicator.icon.color": "container.color",
  },
  approved: {
    "md.comp.filled-autocomplete.text-field.container.shape": "text-field/container-shape/filled/rest",
    "md.comp.filled-autocomplete.menu.cascading-menu-indicator.icon.size": "text-field/m3/filled-autocomplete/menu/cascading-menu-indicator/icon/size",
    "md.comp.outlined-autocomplete.menu.cascading-menu-indicator.icon.size": "text-field/m3/outlined-autocomplete/menu/cascading-menu-indicator/icon/size",
  },
  manual: [
    { suffix: "state-layer.color", reason: "The fixture has no independent field state-layer paint probe. Filled hover paints a CSS gradient." },
    { suffix: "state-layer.opacity", reason: "The fixture has no independent field state-layer opacity probe. Filled hover paints a CSS gradient." },
    ...["outlined-autocomplete.text-field", "outlined-text-field"].flatMap(prefix =>
      ["size", "line-height"].map(metric => ({
        suffix: `md.comp.${prefix}.label-text.populated.${metric}`,
        reason: "The probe reads the unscaled 16px/24px typography. The outlined label scales by 0.75, so compare painted metrics separately, including the 18px scaled line height against the 16px spec.",
      })),
    ),
  ],
  cases: variants.flatMap(variant => [
    ...fieldStates.flatMap(([state, fixture]) => [
      { match: { variant, state }, fixtureCase: `${variant}/coverage/${fixture}` },
      ...(state !== "disabled" ? [{ match: { variant, state, scope: "error" as const }, fixtureCase: `${variant}/coverage/error-${fixture}` }] : []),
    ]),
    { match: { variant, scope: "populated" }, fixtureCase: `${variant}/coverage/rest` },
    { match: { variant, scope: "popup" }, fixtureCase: `${variant}/probe/popup` },
    { match: { variant, scope: "popup", group: "menu-item" }, fixtureCase: `${variant}/probe/popup/item` },
    { match: { variant, scope: "popup", group: "menu-item", toggle: "selected" }, fixtureCase: `${variant}/probe/popup/item/selected` },
  ]),
};

export default tables;
