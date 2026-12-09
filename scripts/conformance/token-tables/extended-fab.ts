import type { ComponentTables } from "../token-tables";

const colours = ["primary", "secondary", "tertiary", "primary-container", "secondary-container", "tertiary-container"] as const;
const sizes = [["s", "small"], ["m", "medium"], ["l", "large"]] as const;

const states = [["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"]] as const;

const tables: ComponentTables = {
  parts: {
    container: "root",
    icon: "icon",
    "label-text": "text",
    "state-layer": "state layer",
    "pressed.state-layer": "ripple wave",
  },
  cases: [
    ...sizes.flatMap(([size, name]) => [
      ...colours.map(variant => ({ match: { size, variant }, fixtureCase: `${variant}/${name}/rest` })),
      { match: { size }, fixtureCase: `size/${name}/rest` },
    ]),
    ...colours.map(variant => ({ match: { variant }, fixtureCase: `${variant}/small/rest` })),
    ...colours.flatMap(variant => states.map(([state, fixtureState]) => ({
      match: { variant, state },
      fixtureCase: `${variant}/small/${fixtureState}`,
    }))),
    ...(["rest", "hover", "focus-visible", "pressed"] as const).flatMap(state => [
      { match: { variant: "surface", state }, fixtureCase: `surface/small/${state}` },
      { match: { variant: "surface", emphasis: "lowered" as const, state }, fixtureCase: `surface/small/lowered/${state}` },
    ]),
  ],
  approved: Object.fromEntries(sizes.flatMap(([, size]) => [
    [`md.comp.extended-fab.${size}.container.height`, `extended-fab/container-height/${size}`],
    [`md.comp.extended-fab.${size}.icon.size`, `extended-fab/icon-size/${size}`],
    [`md.comp.extended-fab.${size}.icon-label-space`, `extended-fab/icon-label-gap/${size}`],
  ])),
  manual: [
    { suffix: "label-text.font", reason: "The fixture reads the label size, line height, weight and tracking. A standalone font-family token needs a font-family reading." },
    { suffix: "md.comp.extended-fab.label-text", reason: "The composite type token names a role without resolved metrics and the part paints another role; its individual typography metrics are measured by their own tokens (#1119)." },
  ],
};

export default tables;
