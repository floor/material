import type { ComponentTables } from "../token-tables";

const colours = ["primary", "secondary", "tertiary", "primary-container", "secondary-container", "tertiary-container", "surface"] as const;

const states = [["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"]] as const;

const tables: ComponentTables = {
  parts: {
    container: "root",
    icon: "icon",
    "state-layer": "state layer",
    "pressed.state-layer": "ripple wave",
  },
  cases: [
    { match: { size: "s" }, fixtureCase: "size/small/rest" },
    { match: { size: "m" }, fixtureCase: "size/medium/rest" },
    { match: { size: "l" }, fixtureCase: "size/large/rest" },
    ...colours.map(variant => ({ match: { variant }, fixtureCase: `${variant}/default/rest` })),
    ...colours.flatMap(variant => states.map(([state, fixtureState]) => ({
      match: { variant, state },
      fixtureCase: `${variant}/default/${fixtureState}`,
    }))),
    ...(["primary", "secondary", "tertiary", "surface"] as const).flatMap(variant => [
      { match: { variant, emphasis: "lowered" as const }, fixtureCase: `${variant}/lowered/rest` },
      ...states.map(([state, fixtureState]) => ({
        match: { variant, state, emphasis: "lowered" as const },
        fixtureCase: `${variant}/lowered/${fixtureState}`,
      })),
    ]),
  ],
  approved: {
    "md.comp.fab.container.height": "fab/container-height/default",
    "md.comp.fab.container.width": "fab/container-width/default",
    "md.comp.fab.icon.size": "fab/icon-size/default",
    "md.comp.fab.medium.container.height": "fab/container-height/medium",
    "md.comp.fab.medium.container.width": "fab/container-width/medium",
    "md.comp.fab.medium.icon.size": "fab/icon-size/medium",
    "md.comp.fab.container.shape": "fab/container-corner/default",
    "md.comp.fab.large.container.height": "fab/container-height/large",
    "md.comp.fab.large.container.width": "fab/container-width/large",
    "md.comp.fab.large.icon.size": "fab/icon-size/large",
  },
  manual: [
    {
      suffix: "container.surface-tint-layer.color",
      reason: "The shared accepted-deviation rule covers the surface tint (#1239): the library paints no separate tint layer, using the surface-container roles directly.",
    },
  ],
};

export default tables;
