import type { ComponentTables, TokenState } from "../token-tables";

const interactions = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"],
  ["pressed", "pressed"], ["disabled", "disabled"],
] as const satisfies readonly (readonly [TokenState, string])[];

export default {
  parts: {
    icon: "circle",
    "state-layer": "ripple",
    "pressed.state-layer": "ripple",
  },
  propertyAliases: {
    "icon.color": "stroke.color",
    "icon.opacity": "stroke.opacity",
  },
  cases: [
    // A token with no toggle does not use the unselected rest fixture.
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
} satisfies ComponentTables;
