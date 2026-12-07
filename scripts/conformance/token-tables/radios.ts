import type { ComponentTables, TokenState } from "../token-tables";

const interactions = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"],
  ["pressed", "pressed"], ["disabled", "disabled"],
] as const satisfies readonly (readonly [TokenState, string])[];

export default {
  parts: {
    "icon.size": "circle",
    "state-layer": "ripple",
    "pressed.state-layer": "ripple",
  },
  cases: [
    { match: {}, fixtureCase: "unselected/rest" },
    ...(["selected", "unselected"] as const).flatMap(toggle =>
      interactions.map(([state, fixture]) => ({
        match: { toggle, state }, fixtureCase: `${toggle}/${fixture}`,
      })),
    ),
  ],
  approved: {
    "md.comp.radio-button.icon.size": "radios/icon-size",
    "md.comp.radio-button.selected.icon.color": "radios/selected-colour",
  },
  manual: [
    { suffix: "icon.color", reason: "Radio icon paint requires the circle's border and, when selected, the dot's background." },
    { suffix: "icon.opacity", reason: "Disabled radio opacity is encoded in the circle's border paint and, when selected, the dot's background." },
  ],
} satisfies ComponentTables;
