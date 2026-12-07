import type { ComponentTables } from "../token-tables";

const colours = ["primary", "secondary", "tertiary", "primary-container", "secondary-container", "tertiary-container"] as const;
const sizes = [["s", "small"], ["m", "medium"], ["l", "large"]] as const;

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
    { match: { variant: "primary-container", state: "hover" }, fixtureCase: "primary-container/small/hover" },
    { match: { variant: "primary-container", state: "focus-visible" }, fixtureCase: "primary-container/small/focus" },
    { match: { variant: "primary-container", state: "pressed" }, fixtureCase: "primary-container/small/pressed" },
  ],
  approved: Object.fromEntries(sizes.flatMap(([, size]) => [
    [`md.comp.extended-fab.${size}.container.height`, `extended-fab/container-height/${size}`],
    [`md.comp.extended-fab.${size}.icon.size`, `extended-fab/icon-size/${size}`],
    [`md.comp.extended-fab.${size}.icon-label-space`, `extended-fab/icon-label-gap/${size}`],
  ])),
  manual: [
    { suffix: "label-text.font", reason: "The fixture reads the label size, line height, weight and tracking. A standalone font-family token needs a font-family reading." },
  ],
};

export default tables;
