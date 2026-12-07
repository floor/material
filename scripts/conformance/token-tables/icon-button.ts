import type { ComponentTables } from "../token-tables";

const sizes = [["xsmall", "xs"], ["small", "s"], ["medium", "m"], ["large", "l"], ["xlarge", "xl"]] as const;
const variants = ["filled", "tonal", "outlined", "standard"] as const;
const toggles = ["selected", "unselected"] as const;
const widths = ["narrow", "wide"] as const;

const geometry = [
  ["container.height", "container-height/"],
  ["icon.size", "icon-size/size-"],
  ["container.shape.round", "corner/round-"],
  ["container.shape.square", "corner/square-"],
  ["selected.container.shape.round", "corner/selected-round-"],
  ["selected.container.shape.square", "corner/selected-square-"],
] as const;
const approved = Object.fromEntries(sizes.flatMap(([long, size]) =>
  geometry.map(([token, row]) => [`md.comp.icon-button.${long}.${token}`, `icon-button/${row}${size}`])
));

const iconColours = Object.fromEntries(variants.flatMap(variant => [
  [`md.comp.icon-button.${variant}.icon.color`, `icon-button/icon-colour/${variant}/rest`],
  ...toggles.map(toggle => [
    `md.comp.icon-button.${variant}.${toggle}.icon.color`, `icon-button/icon-colour/${variant}/${toggle}`,
  ]),
]));

const tables: ComponentTables = {
  parts: {
    container: "root",
    icon: "icon",
    "state-layer": "state layer",
  },
  cases: [
    { match: { group: "default" }, fixtureCase: "filled/s/rest" },
    { match: { state: "pressed" as const }, fixtureCase: "filled/s/square pressed", properties: ["container.shape"] as const },
    { match: {}, fixtureCase: "filled/s/rest" },
    { match: { group: "square" }, fixtureCase: "filled/s/square rest" },
    { match: { group: "round", toggle: "selected" }, fixtureCase: "filled/s/toggle selected corner" },
    { match: { group: "square", toggle: "selected" }, fixtureCase: "filled/s/square toggle selected" },
    ...toggles.map(toggle => ({ match: { toggle }, fixtureCase: `filled/m/toggle ${toggle}` })),
    ...widths.map(group => ({ match: { group }, fixtureCase: `filled/s/width ${group}` })),
    ...sizes.flatMap(([, size]) => [
      { match: { size }, fixtureCase: `filled/${size}/rest` },
      { match: { size, group: "default" }, fixtureCase: `filled/${size}/rest` },
      { match: { size, state: "pressed" as const }, fixtureCase: `filled/${size}/square pressed`, properties: ["container.shape"] as const },
      { match: { size, group: "round" }, fixtureCase: `filled/${size}/rest` },
      { match: { size, group: "square" }, fixtureCase: `filled/${size}/square rest` },
      { match: { size, group: "round", toggle: "selected" as const }, fixtureCase: `filled/${size}/toggle selected corner` },
      { match: { size, group: "square", toggle: "selected" as const }, fixtureCase: `filled/${size}/square toggle selected` },
      ...widths.map(group => ({ match: { size, group }, fixtureCase: `filled/${size}/width ${group}` })),
    ]),
    ...variants.flatMap(variant => [
      { match: { variant }, fixtureCase: `${variant}/m/rest` },
      { match: { variant, state: "disabled" as const }, fixtureCase: `${variant}/m/disabled` },
      ...sizes.map(([, size]) => ({ match: { variant, size }, fixtureCase: `${variant}/${size}/rest` })),
      ...toggles.map(toggle => ({ match: { variant, toggle }, fixtureCase: `${variant}/m/toggle ${toggle}` })),
    ]),
    { match: { variant: "filled", state: "hover" }, fixtureCase: "filled/m/hover" },
    { match: { variant: "filled", state: "focus-visible" }, fixtureCase: "filled/m/focus" },
    { match: { variant: "filled", state: "pressed" }, fixtureCase: "filled/m/pressed" },
    { match: { variant: "standard", state: "focus-visible" }, fixtureCase: "standard/m/focus" },
  ],
  approved: {
    ...approved,
    ...iconColours,
    "md.comp.icon-button.container.height": "icon-button/container-height/s",
    "md.comp.icon-button.icon.size": "icon-button/icon-size/size-s",
    "md.comp.icon-button.container.shape.round": "icon-button/corner/round-s",
    "md.comp.icon-button.container.shape.square": "icon-button/corner/square-s",
    "md.comp.icon-button.selected.container.shape.round": "icon-button/corner/selected-round-s",
    "md.comp.icon-button.selected.container.shape.square": "icon-button/corner/selected-square-s",
  },
  manual: [
    { suffix: "pressed.state-layer.color", reason: "The ripple paint is read in a separate case that does not contain the regular press case's parts." },
    { suffix: "pressed.state-layer.opacity", reason: "The hover layer and held ripple paint simultaneously. The wave opacity alone does not establish a composite opacity." },
  ],
};

export default tables;
