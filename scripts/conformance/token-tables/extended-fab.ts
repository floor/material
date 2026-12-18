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
    // The branded lowered container is its own part so the Surface Container
    // Low colour reads the branded case, not the tone variants' ladder.
    "branded.lowered.container": "root",
  },
  cases: [
    // Material 3 baseline extended FAB (not recommended in Expressive):
    // 12dp icon-label gap, 20dp trailing padding, LabelLarge typography (#1671).
    {
      match: {},
      fixtureCase: "size/baseline/rest",
      properties: ["icon-label-space", "trailing-space"],
    },
    ...(["primary", "secondary", "tertiary"] as const).map(variant => ({
      match: { variant },
      fixtureCase: `${variant}/baseline/rest`,
      properties: ["label-text.size", "label-text.line-height", "label-text.tracking"],
    })),
    // Baseline Surface color style (#1154): the surface tokens name the
    // baseline extended FAB geometry and LabelLarge typography.
    { match: { variant: "surface" }, fixtureCase: "surface/baseline/rest" },
    ...states.map(([state, fixtureState]) => ({
      match: { variant: "surface", state },
      fixtureCase: `surface/baseline/${fixtureState}`,
    })),
    { match: { variant: "surface", emphasis: "lowered" as const }, fixtureCase: "surface/baseline/lowered/rest" },
    ...states.map(([state, fixtureState]) => ({
      match: { variant: "surface", state, emphasis: "lowered" as const },
      fixtureCase: `surface/baseline/lowered/${fixtureState}`,
    })),
    // Branded style (#1126): Surface Container High rest, Surface Container
    // Low lowered, 36px icon, LabelLarge label and primary interaction states.
    { match: { variant: "branded" }, fixtureCase: "branded/small/rest" },
    ...states.map(([state, fixtureState]) => ({
      match: { variant: "branded", state },
      fixtureCase: `branded/small/${fixtureState}`,
    })),
    { match: { variant: "branded", emphasis: "lowered" as const }, fixtureCase: "branded/small/lowered/rest" },
    ...states.map(([state, fixtureState]) => ({
      match: { variant: "branded", state, emphasis: "lowered" as const },
      fixtureCase: `branded/small/lowered/${fixtureState}`,
    })),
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
    // Composite LabelLarge token bound manually in extended-fab-bindings.ts with
    // requireFont so it evaluates against both font family and the four metrics
    // (LabelLarge and TitleSmall share identical 14/500/20/0.1 metrics).
    { suffix: "md.comp.extended-fab.label-text", reason: "Composite LabelLarge token bound in extended-fab-bindings.ts with requireFont alongside the individual LabelLarge metrics." },
    {
      suffix: "container.surface-tint-layer.color",
      reason: "The shared accepted-deviation rule covers the surface tint (#1239): the library paints no separate tint layer, using the surface-container roles directly.",
    },
  ],
};

export default tables;
