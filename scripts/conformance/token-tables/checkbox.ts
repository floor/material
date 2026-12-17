import type { ComponentTables, TokenState } from "../token-tables";

const interactions = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"],
  ["pressed", "pressed"], ["disabled", "disabled"],
] as const satisfies readonly (readonly [TokenState, string])[];

export default {
  parts: {
    container: "icon",
    icon: "icon svg",
    "state-layer": "state layer",
    "pressed.state-layer": "state layer",
    "indicator.color": "state layer",
    "indicator.thickness": "state layer",
    "indicator.outline.offset": "state layer",
  },
  cases: [
    { match: {}, fixtureCase: "selected/rest" },
    { match: { state: "focus-visible" }, fixtureCase: "unselected/focus" },
    ...(["selected", "unselected"] as const).flatMap(toggle =>
      interactions.map(([state, fixture]) => ({
        match: { toggle, state }, fixtureCase: `${toggle}/${fixture}`,
      })),
    ),
    { match: { toggle: "unselected", state: "pressed", scope: "error" }, fixtureCase: "unselected/error/pressed" },
    { match: { toggle: "unselected", state: "focus-visible", scope: "error" }, fixtureCase: "unselected/error/focus" },
    { match: { toggle: "unselected", state: "hover", scope: "error" }, fixtureCase: "unselected/error/hover" },
  ],
  approved: {
    "md.comp.checkbox.container.height": "checkbox/box-height/default",
    "md.comp.checkbox.container.width": "checkbox/box-width/default",
  },
  declared: [
    { suffix: "unselected.icon.color", reason: "The unselected checkbox has an outline and no visible checkmark to sample." },
    { suffix: "unselected.hover.icon.color", reason: "The unselected checkbox has an outline and no visible checkmark to sample." },
    { suffix: "unselected.focus.icon.color", reason: "The unselected checkbox has an outline and no visible checkmark to sample." },
    { suffix: "unselected.pressed.icon.color", reason: "The unselected checkbox has an outline and no visible checkmark to sample." },
    { suffix: "disabled.unselected.icon.color", reason: "The unselected checkbox has an outline and no visible checkmark to sample." },
    { suffix: "disabled.unselected.icon.opacity", reason: "The unselected checkbox has an outline and no visible checkmark to sample." },
    { suffix: "disabled.selected.icon.color", reason: "The catalogue's disabled-first token cites Primary. The approved selected-disabled token cites Surface for the same glyph." },
    { suffix: "disabled.selected.icon.opacity", reason: "The disabled-first token assigns opacity to the checkmark. The approved disabled opacity applies to the box fill." },
    { suffix: "selected.error.pressed.outline.width", reason: "The catalogue's DIPS entry has no numeric magnitude." },
    { suffix: "selected.error.focus.outline.width", reason: "The catalogue's DIPS entry has no numeric magnitude." },
    { suffix: "selected.error.hover.outline.width", reason: "The catalogue's DIPS entry has no numeric magnitude." },
  ],
  manual: [
    { suffix: "unselected.disabled.container.opacity", reason: "The existing outline opacity probe reads border paint. The shared container opacity probe reads background paint." },
  ],
} satisfies ComponentTables;
