import type { ComponentTables } from "../token-tables";

/**
 * The menu fixture renders the baseline, standard and vibrant presentations
 * (vertical), with selected and unselected items and a submenu. The horizontal
 * layout and the vibrant token set's qualifiers are left to the core's alias
 * handling; tokens the fixture has no case for stay manual.
 */
const tables: ComponentTables = {
  parts: {
    container: "root",
    "menu-item.container": "item",
    "menu-item.label-text": "label",
    "menu-item.state-layer": "layer",
    "label-text": "label",
    "state-layer": "layer",
    icon: "icon",
    "focus-visible.container": "item",
    "focus-visible.state-layer": "layer",
    "menu-item.between-space": "root",
    "leading-icon": "icon",
    "menu-item.icon": "icon",
    "menu-item.leading-icon": "icon",
    "supporting-text": "support",
    "menu-item.supporting-text": "support",
    "cascading-menu-indicator": "submenuArrow",
    divider: "divider",
  },
  cases: [
    { match: { toggle: "selected" }, fixtureCase: "standard/light/selected/rest" },
    { match: { toggle: "unselected" }, fixtureCase: "standard/light/unselected/rest" },
    { match: { variant: "vibrant", group: "menu-item", toggle: "selected", state: "hover" }, fixtureCase: "vibrant/light/selected/hover" },
    { match: { variant: "vibrant", group: "menu-item", toggle: "selected", state: "pressed" }, fixtureCase: "vibrant/light/selected/pressed" },
    { match: { variant: "vibrant", group: "menu-item", toggle: "selected" }, fixtureCase: "vibrant/light/selected/rest" },
    { match: { variant: "vibrant", group: "menu-item", state: "hover" }, fixtureCase: "vibrant/light/unselected/hover" },
    { match: { variant: "vibrant", group: "menu-item", state: "focus-visible" }, fixtureCase: "vibrant/light/unselected/focus" },
    { match: { variant: "vibrant", group: "menu-item", state: "pressed" }, fixtureCase: "vibrant/light/unselected/pressed" },
    { match: { variant: "vibrant", group: "menu-item" }, fixtureCase: "vibrant/light/unselected/rest" },
    { match: { variant: "vibrant", state: "hover" }, fixtureCase: "vibrant/light/unselected/hover" },
    { match: { variant: "vibrant", state: "pressed" }, fixtureCase: "vibrant/light/unselected/pressed" },
    { match: { variant: "vibrant" }, fixtureCase: "vibrant/light/unselected/rest" },
    { match: { variant: "standard", group: "menu-item", toggle: "selected", state: "focus-visible" }, fixtureCase: "standard/light/selected/focus" },
    { match: { variant: "standard", group: "menu-item", toggle: "selected", state: "hover" }, fixtureCase: "standard/light/selected/hover" },
    { match: { variant: "standard", group: "menu-item", toggle: "selected", state: "pressed" }, fixtureCase: "standard/light/selected/pressed" },
    { match: { variant: "standard", group: "menu-item", toggle: "selected", state: "disabled" }, fixtureCase: "standard/light/selected/disabled" },
    { match: { variant: "standard", group: "menu-item", toggle: "selected" }, fixtureCase: "standard/light/selected/rest" },
    { match: { variant: "standard", group: "menu-item", state: "focus-visible" }, fixtureCase: "standard/light/unselected/focus" },
    { match: { variant: "standard", group: "menu-item", state: "hover" }, fixtureCase: "standard/light/unselected/hover" },
    { match: { variant: "standard", group: "menu-item", state: "pressed" }, fixtureCase: "standard/light/unselected/pressed" },
    { match: { variant: "standard", group: "menu-item", state: "disabled" }, fixtureCase: "standard/light/unselected/disabled" },
    { match: { variant: "standard", group: "menu-item" }, fixtureCase: "standard/light/unselected/rest" },
    { match: { group: "menu-item", toggle: "selected" }, fixtureCase: "standard/light/selected/rest" },
    { match: { group: "menu-item", state: "focus-visible" }, fixtureCase: "standard/light/unselected/focus" },
    { match: { group: "menu-item", state: "hover" }, fixtureCase: "standard/light/unselected/hover" },
    { match: { group: "menu-item", state: "pressed" }, fixtureCase: "standard/light/unselected/pressed" },
    { match: { group: "menu-item", state: "disabled" }, fixtureCase: "standard/light/unselected/disabled" },
    { match: { group: "menu-item" }, fixtureCase: "standard/light/unselected/rest" },
    { match: { state: "focus-visible" }, fixtureCase: "standard/light/unselected/focus" },
    { match: { state: "hover" }, fixtureCase: "standard/light/unselected/hover" },
    { match: { state: "pressed" }, fixtureCase: "standard/light/unselected/pressed" },
    { match: { state: "disabled" }, fixtureCase: "standard/light/unselected/disabled" },
    { match: { state: "rest" }, fixtureCase: "standard/light/unselected/rest" },
  ],
  approved: {
    "md.comp.menus.menu-item.container.elevation": "menu/container-elevation/baseline/rest",
    "md.comp.menus.menu-item.leading-space": "menu/item-padding-left/baseline/rest",
    "md.comp.menus.menu-item.trailing-space": "menu/item-padding-right/baseline/rest",
  },
  manual: [
    { suffix: "horizontal", reason: "The fixture renders the vertical menu; the horizontal set is not exercised." },
    { suffix: "group.padding", reason: "The segmented menu group's padding is not read; the group part is present but the padding probe is not in the shared table." },
    { suffix: "group.shape", reason: "The segmented menu group's shape is not read; the group part is present but the shape probe is not in the shared table." },
    { suffix: "menu-item.pressed.state-layer.color", reason: "The pressed layer is delegated to the ripple; the fixture reads the layer part, not the ripple paint." },
    { suffix: "menu-item.pressed.state-layer.opacity", reason: "The pressed layer is delegated to the ripple; the fixture reads the layer part, not the ripple paint." },
    { suffix: "menu-item.selected.pressed.state-layer.color", reason: "The pressed layer is delegated to the ripple; the fixture reads the layer part, not the ripple paint." },
    { suffix: "menu-item.selected.pressed.state-layer.opacity", reason: "The pressed layer is delegated to the ripple; the fixture reads the layer part, not the ripple paint." },
  ],
};

export default tables;
