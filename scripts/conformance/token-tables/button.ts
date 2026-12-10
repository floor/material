import type { ComponentTables, TokenMatch } from "../token-tables";

const sizes = [["xsmall", "xs"], ["small", "s"], ["medium", "m"], ["large", "l"], ["xlarge", "xl"]] as const;
const variants = ["filled", "elevated", "tonal", "outlined", "text"] as const;
const interactions = [["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"], ["disabled", "disabled"]] as const;
const toggles = ["selected", "unselected"] as const;
const shapes = ["round", "square"] as const;
type CaseRule = ComponentTables["cases"][number];

function casesFor(variant: string, size: string, match: TokenMatch): CaseRule[] {
  return [
    { match, fixtureCase: `${variant}/${size}/icon rest` },
    ...interactions.map(([state, fixtureState]): CaseRule =>
      ({ match: { ...match, state }, fixtureCase: `${variant}/${size}/icon ${fixtureState}` })),
    ...(variant === "text" ? [] : toggles.flatMap(toggle => [
      { match: { ...match, toggle }, fixtureCase: `${variant}/${size}/${toggle} toggle rest` },
      ...interactions.filter(([state]) => state !== "disabled" || variant === "outlined").map(([state, fixtureState]): CaseRule =>
        ({ match: { ...match, state, toggle }, fixtureCase: `${variant}/${size}/${toggle} toggle ${fixtureState}` })),
    ])),
  ];
}

const tables: ComponentTables = {
  parts: {
    container: "root",
    icon: "icon",
    "label-text": "text",
    "state-layer": "state layer",
    // The wave is the pressed layer. The resting ::before is cleared while it is held.
    "pressed.state-layer": "ripple wave",
    "pressed.state-layer.color": "ripple wave",
  },
  cases: [
    // The per-size padding tokens describe a label-only button. The small
    // button reduces its leading padding when it carries an icon. The common
    // leading/trailing-space tokens (space300 = 24dp) match the medium button.
    { match: {}, fixtureCase: "filled/m/rest", properties: ["leading-space", "trailing-space"] },
    ...sizes.map(([, size]) => ({
      match: { size }, fixtureCase: `filled/${size}/rest`, properties: ["leading-space", "trailing-space"],
    })),
    // Filled and tonal buttons have Level0 at rest and paint a Level1 shadow on hover,
    // so container.shadow-color reads the painted hover shadow colour (elevated paints Level1 at rest).
    { match: {}, fixtureCase: "filled/s/icon hover", properties: ["container.shadow-color"] },
    { match: { variant: "filled" }, fixtureCase: "filled/s/icon hover", properties: ["container.shadow-color"] },
    { match: { variant: "tonal" }, fixtureCase: "tonal/s/icon hover", properties: ["container.shadow-color"] },
    { match: { variant: "elevated" }, fixtureCase: "elevated/s/icon rest", properties: ["container.shadow-color"] },
    ...variants.flatMap(variant => [
      ...casesFor(variant, "s", { variant }),
      ...sizes.flatMap(([, size]) => casesFor(variant, size, { variant, size })),
    ]),
    ...casesFor("filled", "s", {}),
    ...sizes.flatMap(([, size]) => casesFor("filled", size, { size })),
    ...sizes.flatMap(([, size]) => shapes.flatMap(group => [
      { match: { size, group }, fixtureCase: group === "square" ? `filled/${size}/square rest` : `filled/${size}/icon rest` },
      { match: { size, group, toggle: "selected" as const }, fixtureCase: `filled/${size}/selected (${group} toggle)` },
    ])),
    ...shapes.flatMap(group => [
      { match: { group }, fixtureCase: group === "square" ? "filled/s/square rest" : "filled/s/icon rest" },
      { match: { group, toggle: "selected" as const }, fixtureCase: `filled/s/selected (${group} toggle)` },
    ]),
  ],
  manual: [
    // LabelLarge and TitleSmall share 14px / 500 / 20px / 0.1px, so a role row
    // has no unique role and the record stays without a comparable value.
    ...["label-text", "small.label-text", "xsmall.label-text"].map(token => ({
      suffix: `md.comp.button.${token}`,
      reason: "The measured LabelLarge and TitleSmall metrics coincide. The fixture cannot identify the role from them alone.",
    })),
  ],
};

export default tables;
