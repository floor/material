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
    "pressed.state-layer.color": "ripple wave",
  },
  cases: [
    // The per-size padding tokens describe a label-only button. The small
    // button reduces its leading padding when it carries an icon.
    ...sizes.map(([, size]) => ({
      match: { size }, fixtureCase: `filled/${size}/rest`, properties: ["leading-space", "trailing-space"],
    })),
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
    { suffix: "pressed.state-layer.opacity", reason: "The held ripple and hover layer paint simultaneously. The wave opacity alone does not establish a composite opacity." },
    ...["md.comp.button.container.shadow-color", "filled.container.shadow-color", "tonal.container.shadow-color"].map(suffix => ({
      suffix,
      reason: "The default fixture has no outer shadow at rest. The elevated variant has a painted shadow.",
    })),
    ...["label-text", "small.label-text", "xsmall.label-text"].map(token => ({
      suffix: `md.comp.button.${token}`,
      reason: "The measured LabelLarge and TitleSmall metrics coincide. The fixture cannot identify the role from them alone.",
    })),
    ...["leading-space", "trailing-space"].map(token => ({
      suffix: `md.comp.button.${token}`,
      reason: "The common inset and the size-specific insets differ. The shared case uses an icon and cannot stand in for the label-only baseline.",
    })),
  ],
};

export default tables;
