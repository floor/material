import type { ComponentTables } from "../token-tables";

const states = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"], ["disabled", "disabled"],
] as const;
// A token with no toggle is not the unselected row. Selection tokens name selected or unselected.
const toggles = ["selected", "unselected"] as const;
const lineScopes = ["one-line", "two-line", "three-line"] as const;

const tables: ComponentTables = {
  parts: {
    container: "row", "menu-item.container": "row",
    "menu-item.label-text": "headline", "menu-item.state-layer": "layer",
    "menu-item.pressed.state-layer": "layer", "menu-item.leading-icon": "leading",
    "menu-item.trailing-icon": "trailing", "menu-item.overline": "overline",
    "menu-item.supporting-text": "supporting", "menu-item.trailing-supporting-text": "trailing",
    "menu-item.leading-avatar": "leading", "menu-item.leading-avatar-label": "leadingChild",
    "menu-item.leading-image": "leading", "menu-item.leading-video": "leading",
    "label-text": "headline", "state-layer": "layer", "pressed.state-layer": "layer",
    "focus-visible.container": "action", "focus-visible.state-layer": "layer",
    divider: "divider", gap: "content",
  },
  cases: [
    {
      match: { group: "menu-item" },
      onlyProperties: ["label-text", "supporting-text"].flatMap(part =>
        ["size", "weight", "line-height", "tracking"].map(metric => `${part}.${metric}`),
      ),
      fixtureCase: "standard/lines-2/density-0",
    },
    ...[undefined, "segmented" as const].flatMap(scope => toggles.flatMap(toggle => states.map(([state, name]) => ({
      match: { group: "menu-item", toggle, state, scope },
      fixtureCase: `${scope ?? "standard"}/light/${toggle}/${name}`,
    })))),
    ...lineScopes.map((scope, index) => ({
      match: { group: "menu-item", scope }, fixtureCase: `standard/lines-${index + 1}/density-0`,
    })),
    { match: { group: "menu-item", scope: "with-avatar" }, fixtureCase: "standard/light/avatar" },
    { match: { group: "menu-item", scope: "metadata" }, fixtureCase: "standard/light/metadata" },
    { match: { group: "menu-item", scope: "metadata", toggle: "selected" }, fixtureCase: "standard/light/metadata-selected" },
    { match: { group: "menu-item", scope: "metadata", toggle: "selected", state: "disabled" }, fixtureCase: "standard/light/metadata-disabled-selected" },
    { match: { group: "menu-item", scope: "image" }, fixtureCase: "standard/image" },
    { match: { group: "menu-item", scope: "segmented-image" }, fixtureCase: "segmented/image" },
    { match: { group: "menu-item", scope: "segmented-video" }, fixtureCase: "segmented/video" },
    { match: { group: "menu-item", scope: "video" }, fixtureCase: "standard/video" },
    { match: { group: "menu-item", scope: "video", size: "s" }, fixtureCase: "standard/video" },
    { match: { group: "menu-item", scope: "video", size: "l" }, fixtureCase: "standard/video-tall" },
  ],
  propertyAliases: {
    "container.expressive.shape": "container.shape",
    "leading-image.expressive.shape": "leading-image.shape",
    "leading-icon.expressive.size": "leading-icon.size",
    "trailing-icon.expressive.size": "trailing-icon.size",
  },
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
  ],
};

export default tables;
