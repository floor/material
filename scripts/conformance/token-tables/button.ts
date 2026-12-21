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
    // LabelLarge and TitleSmall share identical metrics (14px / 500 / 20px / 0.1px);
    // the label-role cases compile with $typescale-tokens: true so the authored
    // LabelLarge declaration resolves the tie on xs, s, and the default button.
    { match: {}, fixtureCase: "filled/s/label-role", properties: ["label-text"] },
    ...sizes.map(([, size]) => ({
      match: { size },
      fixtureCase: size === "xs" || size === "s" ? `filled/${size}/label-role` : `filled/${size}/icon rest`,
      properties: ["label-text"],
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
  // The 12 spring motion tokens specify symbolic fast-spatial physics parameters
  // that CSS expresses as a pre-sampled linear() curve + 425ms duration rather
  // than readable spring physics properties (ExpressiveMotionTokens: stiffness
  // 800, damping 0.6 in src/styles/abstract/_variables.scss:9).
  declared: [
    {
      suffix: "pressed.container.corner-size.motion.spring.stiffness",
      reason: "CSS has no spring-physics stiffness property; border-radius transitions with the pre-sampled Expressive fast-spatial linear() curve and 425ms duration (ExpressiveMotionTokens stiffness 800, damping 0.6 in src/styles/abstract/_variables.scss:9, verified by scripts/check-spring-tokens.ts), and the pinned M3 catalogue carries symbolic md.sys.motion.spring.fast.spatial.stiffness with no resolved numeric scalar (https://m3.material.io/components/buttons/specs, read 2026-12-13).",
    },
    {
      suffix: "pressed.container.corner-size.motion.spring.damping",
      reason: "CSS has no spring-physics damping property; border-radius transitions with the pre-sampled Expressive fast-spatial linear() curve and 425ms duration (ExpressiveMotionTokens stiffness 800, damping 0.6 in src/styles/abstract/_variables.scss:9, verified by scripts/check-spring-tokens.ts), and the pinned M3 catalogue carries symbolic md.sys.motion.spring.fast.spatial.damping with no resolved numeric scalar (https://m3.material.io/components/buttons/specs, read 2026-12-13).",
    },
  ],
};

export default tables;
