import type { ComponentTables } from "../token-tables";

const colours = ["primary", "secondary", "tertiary", "primary-container", "secondary-container", "tertiary-container"] as const;

const states = [["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"]] as const;

const tables: ComponentTables = {
  parts: {
    container: "root",
    icon: "icon",
    "state-layer": "state layer",
    "pressed.state-layer": "ripple wave",
  },
  cases: [
    { match: { size: "m" }, fixtureCase: "size/medium/rest" },
    { match: { size: "l" }, fixtureCase: "size/large/rest" },
    ...colours.map(variant => ({ match: { variant }, fixtureCase: `${variant}/default/rest` })),
    ...colours.flatMap(variant => states.map(([state, fixtureState]) => ({
      match: { variant, state },
      fixtureCase: `${variant}/default/${fixtureState}`,
    }))),
    ...(["primary", "secondary", "tertiary"] as const).flatMap(variant => [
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
    "md.comp.fab.large.container.height": "fab/container-height/large",
    "md.comp.fab.large.container.width": "fab/container-width/large",
    "md.comp.fab.large.icon.size": "fab/icon-size/large",
  },
  manual: [
    { suffix: "md.comp.fab.container.shape", reason: "The regular FAB needs a case match that restricts the missing size and variant so unsupported styles cannot fall back to it." },
  ],
};

export default tables;
