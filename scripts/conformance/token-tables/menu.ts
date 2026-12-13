import type { ComponentTables } from "../token-tables";

const states = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"], ["disabled", "disabled"],
] as const;
// Expressive tokens without a toggle read the selected fixture (#1118).
// Baseline tokens name selection explicitly and otherwise read the default item.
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
    "menu-item.with-leading-icon.trailing-icon": "trailingCheck",
    "menu-item.state-layer": "layer", "menu-item.pressed.state-layer": "pressedLayer",
    "menu-item.between-space": "root",
    "menu-item.first-child": "item", "menu-item.last-child": "third",
    group: "group", divider: "divider", chevron: "submenuArrow",
  },
  cases: [
    { match: { state: "rest" }, fixtureCase: "baseline/light/unselected/rest" },
    { match: { state: "rest", variant: "standard" }, fixtureCase: "standard/light/unselected/rest" },
    { match: { state: "rest", scope: "submenu" }, fixtureCase: "baseline/light/unselected/rest" },
    { match: { state: "focus-visible" }, fixtureCase: "probe-gap/baseline/focus-indicator" },
    // Standard and vibrant state-layer tokens declare selected states separately.
    ...(["standard", "vibrant"] as const).flatMap(variant => states.map(([state, name]) => ({
      match: { variant, state, group: "menu-item" },
      properties: ["state-layer.color", "state-layer.opacity"],
      fixtureCase: `${variant}/light/unselected/${name}`,
    }))),
    ...colours.flatMap(variant => toggles.flatMap(toggle => states.map(([state, name]) => ({
      match: { variant, toggle, state, group: "menu-item" },
      fixtureCase: `${variant ?? "standard"}/light/${toggle ?? "selected"}/${name}`,
    })))),
    ...colours.flatMap(variant => toggles.flatMap(toggle => states.map(([state, name]) => ({
      match: { variant, toggle, state, group: "menu-item", scope: "supporting" as const },
      fixtureCase: `${variant ?? "standard"}/coverage/${toggle ?? "selected"}/${name}`,
    })))),
    ...([undefined, "with-leading-icon"] as const).flatMap(scope =>
      toggles.flatMap(toggle => states.map(([state, name]) => ({
        match: { variant: "baseline", toggle, state, group: "menu-item", scope },
        fixtureCase: `baseline/light/${toggle ?? "unselected"}/${name}`,
      })))),
  ],
  approved: {
    "md.comp.menus.menu-item.container.elevation": "menu/container-elevation/baseline/rest",
    "md.comp.menus.menu-item.leading-space": "menu/item-padding-left/baseline/rest",
    "md.comp.menus.menu-item.trailing-space": "menu/item-padding-right/baseline/rest",
    "md.comp.menu.divider.height": "menu/divider-height/baseline/rest",
  },
  manual: [
    { suffix: "horizontal", reason: "The fixture renders the vertical menu; the horizontal set is not exercised." },
    { suffix: "section-label-text.color", reason: "The menu has no section-label element." },
    { suffix: "list-item.label-text.type", reason: "The token has no resolved M3 value." },
  ],
};

export default tables;
