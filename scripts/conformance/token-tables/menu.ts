import type { ComponentTables } from "../token-tables";

const states = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"], ["disabled", "disabled"],
] as const;
// #1118: a token with no toggle never lands on an unselected fixture; it
// reads the selected menu item, where the default styling is painted.
const toggles = [undefined, "selected", "unselected"] as const;
const colours = [undefined, "standard", "vibrant"] as const;

const tables: ComponentTables = {
  parts: {
    container: "root", label: "label", "label-text": "label", icon: "icon",
    "state-layer": "layer", "focus-visible.container": "item", "focus-visible.state-layer": "layer",
    "menu-item.container": "item", "menu-item.label-text": "label",
    "menu-item.leading-icon": "icon", "menu-item.leading-icon.size": "iconSvg",
    "menu-item.icon": "icon", "menu-item.supporting-text": "itemSupport",
    "menu-item.trailing-supporting-text": "shortcut",
    "menu-item.with-leading-icon.icon": "icon",
    "menu-item.state-layer": "layer", "menu-item.pressed.state-layer": "pressedLayer",
    "menu-item.between-space": "root",
    "menu-item.first-child": "item", "menu-item.last-child": "third",
    group: "group", divider: "divider", chevron: "submenuArrow",
  },
  cases: [
    ...colours.flatMap(variant => toggles.flatMap(toggle => states.map(([state, name]) => ({
      match: { variant, toggle, state, group: "menu-item" },
      fixtureCase: `${variant ?? "standard"}/light/${toggle ?? "selected"}/${name}`,
    })))),
    ...colours.flatMap(variant => toggles.flatMap(toggle => states.map(([state, name]) => ({
      match: { variant, toggle, state, group: "menu-item", scope: "supporting" as const },
      fixtureCase: `${variant ?? "standard"}/coverage/${toggle ?? "selected"}/${name}`,
    })))),
    ...toggles.flatMap(toggle => states.map(([state, name]) => ({
      match: { variant: "baseline", toggle, state, group: "menu-item", scope: "with-leading-icon" as const },
      fixtureCase: `baseline/light/${toggle ?? "selected"}/${name}`,
    }))),
  ],
  approved: {
    "md.comp.menus.menu-item.container.elevation": "menu/container-elevation/baseline/rest",
    "md.comp.menus.menu-item.leading-space": "menu/item-padding-left/baseline/rest",
    "md.comp.menus.menu-item.trailing-space": "menu/item-padding-right/baseline/rest",
  },
  manual: [
    { suffix: "horizontal", reason: "The fixture renders the vertical menu; the horizontal set is not exercised." },
    ...["menu-item.label-text.size", "menu-item.label-text.line-height",
      "menu-item.label-text.tracking", "menu-item.label-text.weight",
      "list-item.label-text.size", "list-item.label-text.line-height",
      "list-item.label-text.tracking", "list-item.label-text.weight",
      "menu-item.supporting-text.size", "menu-item.supporting-text.line-height",
      "menu-item.supporting-text.tracking",
      "menu-item.trailing-supporting-text.size", "menu-item.trailing-supporting-text.line-height",
      "menu-item.trailing-supporting-text.tracking", "menu-item.trailing-supporting-text.weight",
    ].map(suffix => ({
      suffix,
      reason: "The measured part paints a different typescale role than the token names; a scalar comparison would publish a scaled-typography drift, so the row is manual.",
    })),
  ],
};

export default tables;
