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

const geometry = [
  ["container.height", "container-height/filled"],
  ["icon.size", "icon-size"],
  ["icon-label-space", "icon-label-gap"],
  ["leading-space", "padding-start"],
  ["trailing-space", "padding-end"],
  ["container.shape.round", "round-corner"],
  ["container.shape.square", "square-corner"],
] as const;
const approved = Object.fromEntries(sizes.flatMap(([long, size]) => [
  ...geometry.map(([token, row]) => [`md.comp.button.${long}.${token}`, `button/${row}/${size}`]),
  [`md.comp.button.${long}.selected.container.shape.square`, `button/selected-corner/square-${size}/selected`],
  ...(size === "s" ? [] : [[`md.comp.button.${long}.selected.container.shape.round`, `button/selected-corner/round-${size}/selected`]]),
]));

const tables: ComponentTables = {
  parts: {
    container: "root",
    icon: "icon",
    "label-text": "text",
    "state-layer": "state layer",
    "pressed.state-layer.color": "ripple wave",
  },
  cases: [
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
  approved: {
    ...approved,
    "md.comp.button.container.height": "button/container-height/baseline/rest",
    "md.comp.button.icon.size": "button/icon-size/baseline/rest",
    "md.comp.button.icon-label-space": "button/icon-label-gap/baseline/rest",
    "md.comp.button.container.shape.round": "button/round-corner/baseline/rest",
    "md.comp.button.container.shape.square": "button/square-corner/baseline/rest",
    "md.comp.button.selected.container.shape.round": "button/selected-corner/baseline-round/selected",
    "md.comp.button.selected.container.shape.square": "button/selected-corner/baseline-square/selected",
  },
  manual: [
    { suffix: "pressed.state-layer.opacity", reason: "The held ripple and hover layer paint simultaneously. The wave opacity alone does not establish a composite opacity." },
    { suffix: "container.shadow-color", reason: "The fixture reads shadow geometry. A separate shadow paint probe is needed to compare its role." },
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
