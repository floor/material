import type { ComponentTables } from "../token-tables";

/**
 * The list fixture renders a leading avatar, a trailing control and one-line
 * rows. Tokens whose tails would need a size, a dragged state or the expansion
 * and reorder features stay manual.
 */
const stateCase = (toggle: "selected" | "unselected", state: string) =>
  `standard/light/${toggle}/${state}`;

const tables: ComponentTables = {
  parts: {
    container: "row",
    "menu-item.container": "row",
    "menu-item.label-text": "headline",
    "menu-item.state-layer": "layer",
    "label-text": "headline",
    "state-layer": "layer",
    "focus-visible.container": "action",
    "focus-visible.state-layer": "layer",
    "leading-icon": "leadingChild",
    "trailing-icon": "trailing",
    "overline": "overline",
    "supporting-text": "supporting",
    "trailing-supporting-text": "trailing",
    "leading-avatar": "leading",
    "leading-image": "media",
    "leading-video": "media",
    "menu-item.leading-icon": "leadingChild",
    "menu-item.trailing-icon": "trailing",
    "menu-item.overline": "overline",
    "menu-item.supporting-text": "supporting",
    "menu-item.trailing-supporting-text": "trailing",
    "menu-item.leading-avatar": "leading",
    "menu-item.leading-image": "media",
    "menu-item.leading-video": "media",
  },
  cases: [
    { match: { group: "menu-item", toggle: "selected", state: "focus-visible" }, fixtureCase: stateCase("selected", "focus") },
    { match: { group: "menu-item", toggle: "selected", state: "hover" }, fixtureCase: stateCase("selected", "hover") },
    { match: { group: "menu-item", toggle: "selected", state: "pressed" }, fixtureCase: stateCase("selected", "pressed") },
    { match: { group: "menu-item", toggle: "selected", state: "disabled" }, fixtureCase: stateCase("selected", "disabled") },
    { match: { group: "menu-item", toggle: "selected" }, fixtureCase: stateCase("selected", "rest") },
    { match: { group: "menu-item", state: "focus-visible" }, fixtureCase: stateCase("unselected", "focus") },
    { match: { group: "menu-item", state: "hover" }, fixtureCase: stateCase("unselected", "hover") },
    { match: { group: "menu-item", state: "pressed" }, fixtureCase: stateCase("unselected", "pressed") },
    { match: { group: "menu-item", state: "disabled" }, fixtureCase: stateCase("unselected", "disabled") },
    { match: { group: "menu-item" }, fixtureCase: stateCase("unselected", "rest") },
    { match: { state: "focus-visible" }, fixtureCase: stateCase("unselected", "focus") },
    { match: { state: "hover" }, fixtureCase: stateCase("unselected", "hover") },
    { match: { state: "pressed" }, fixtureCase: stateCase("unselected", "pressed") },
    { match: { state: "disabled" }, fixtureCase: stateCase("unselected", "disabled") },
    { match: { state: "rest" }, fixtureCase: stateCase("unselected", "rest") },
  ],
  manual: [
    { suffix: "list-item.dragged.state-layer.color", reason: "The fixture has no dragged case; drag-and-drop reordering is not implemented." },
    { suffix: "list-item.dragged.state-layer.opacity", reason: "The fixture has no dragged case; drag-and-drop reordering is not implemented." },
    { suffix: "list-item.dragged.container.elevation", reason: "The fixture has no dragged case; drag-and-drop reordering is not implemented." },
    { suffix: "list-item.dragged.label-text.color", reason: "The fixture has no dragged case; drag-and-drop reordering is not implemented." },
    { suffix: "list-item.selected.dragged.state-layer.color", reason: "The fixture has no dragged case; drag-and-drop reordering is not implemented." },
    { suffix: "list-item.selected.dragged.state-layer.opacity", reason: "The fixture has no dragged case; drag-and-drop reordering is not implemented." },
    { suffix: "list-item.selected.dragged.label-text.color", reason: "The fixture has no dragged case; drag-and-drop reordering is not implemented." },
    { suffix: "list-item.container.height", reason: "The row height follows its line count and density; the fixed-height probe would compare an arbitrary case, so the three-line cases stay with the existing hand rows." },
    { suffix: "list-item.container.shape", reason: "The row shape is read on the grouped and segmented layouts only; the base fixture's square row does not carry the token's role." },
    { suffix: "list-item.pressed.state-layer.color", reason: "The pressed layer is delegated to the ripple; the held-paint part is not bound for the pressed state." },
    { suffix: "list-item.pressed.state-layer.opacity", reason: "The pressed layer is delegated to the ripple; the held-paint part is not bound for the pressed state." },
    { suffix: "list-item.selected.pressed.state-layer.color", reason: "The pressed layer is delegated to the ripple; the held-paint part is not bound for the pressed state." },
    { suffix: "list-item.selected.pressed.state-layer.opacity", reason: "The pressed layer is delegated to the ripple; the held-paint part is not bound for the pressed state." },
  ],
};

export default tables;
