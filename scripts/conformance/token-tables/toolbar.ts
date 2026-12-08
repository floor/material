import type { ComponentTables } from "../token-tables";

const variants = ["standard", "vibrant"] as const;
const interactions = [
  ["hover", "hover", "hovered"],
  ["focus-visible", "focus", "focused"],
  ["pressed", "pressed", "pressed"],
] as const;

const tables: ComponentTables = {
  parts: {
    container: "bar",
    "label-text": "labelText",
    icon: "iconGlyph",
    "button-icon": "iconGlyph",
    "fab.icon": "fabIcon",
    "state-layer": "iconLayer",
    "pressed.state-layer": "iconRipple",
  },
  cases: [
    ...variants.flatMap(variant => [
      { match: { variant }, fixtureCase: `floating/${variant}/base/light` },
      { match: { variant, toggle: "selected" as const }, fixtureCase: `floating/${variant}/icon/selected/rest/light` },
      { match: { variant, state: "disabled" as const }, fixtureCase: `floating/${variant}/icon/unselected/disabled/light` },
      { match: { variant, scope: "floating" as const, group: "fab" }, fixtureCase: `floating/${variant}/fab-default/light` },
      ...interactions.flatMap(([state, fixtureState]) => [
        { match: { variant, state }, fixtureCase: `floating/${variant}/icon/unselected/${fixtureState}/light` },
        { match: { variant, state, toggle: "selected" as const }, fixtureCase: `floating/${variant}/icon/selected/${fixtureState}/light` },
      ]),
    ]),
    ...(["selected", "unselected"] as const).map(toggle => ({
      match: { variant: "vibrant", scope: "floating" as const, toggle },
      fixtureCase: `floating/vibrant/icon/${toggle}/rest/light`,
    })),
  ],
  manual: [
    { suffix: "disabled.label-text.color", reason: "The case disables the icon action. The disabled label needs its own case." },
    { suffix: "disabled.label-text.opacity", reason: "The case disables the icon action. The disabled label needs its own case." },
    ...interactions.flatMap(([, , state]) => [
      ...variants.map(variant => ({
        suffix: `md.comp.toolbar.${variant}.${state}.label-text.color`,
        reason: "The case acts on the icon. Label interaction colour needs the label case.",
      })),
      {
        suffix: `md.comp.toolbar.vibrant.selected.${state}.label-text.color`,
        reason: "The case acts on the icon. Label interaction colour needs the label case.",
      },
    ]),
  ],
};

export default tables;
