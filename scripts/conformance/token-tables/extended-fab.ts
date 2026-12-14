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
    ...(["primary", "secondary", "tertiary"] as const).flatMap(variant => [
      { match: { variant, emphasis: "lowered" as const }, fixtureCase: `${variant}/lowered/rest` },
      ...states.map(([state, fixtureState]) => ({
        match: { variant, state, emphasis: "lowered" as const },
        fixtureCase: `${variant}/lowered/${fixtureState}`,
      })),
    ]),
  ],
  approved: Object.fromEntries(sizes.flatMap(([, size]) => [
    [`md.comp.extended-fab.${size}.container.height`, `extended-fab/container-height/${size}`],
    [`md.comp.extended-fab.${size}.icon.size`, `extended-fab/icon-size/${size}`],
    [`md.comp.extended-fab.${size}.icon-label-space`, `extended-fab/icon-label-gap/${size}`],
  ])),
  manual: [
    // Deprecated pre-Expressive baseline extended FAB layout and LabelLarge typography tokens (#1671).
    { suffix: "md.comp.extended-fab.icon-label-space", reason: "Deprecated baseline extended FAB spacing (12dp) is not implemented; M3 Expressive small extended FAB uses 8dp (#1671)." },
    { suffix: "md.comp.extended-fab.trailing-space", reason: "Deprecated baseline extended FAB trailing padding (20dp) is not implemented; M3 Expressive small extended FAB uses 16dp (#1671)." },
    { suffix: "md.comp.extended-fab.label-text", reason: "Deprecated baseline extended FAB LabelLarge typography is not implemented; M3 Expressive small extended FAB uses TitleMedium (#1671)." },
    ...(["primary", "secondary", "tertiary"] as const).flatMap(colour =>
      (["size", "line-height", "tracking"] as const).map(metric => ({
        suffix: `md.comp.extended-fab.${colour}.label-text.${metric}`,
        reason: "Deprecated baseline extended FAB LabelLarge typography metric is not implemented; M3 Expressive small extended FAB uses TitleMedium (#1671).",
      })),
    ),
  ],
};

export default tables;
