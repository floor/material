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
    "pressed.state-layer.color": "ripple wave",
    "pressed.state-layer.opacity": "ripple wave",
    "state-layer.size": "state layer",
    "state-layer.width": "state layer",
    "state-layer.height": "state layer",
    "state-layer.shape": "state layer",
  },
  propertyAliases: {
    "state-layer.size": "container.size",
    "state-layer.width": "container.width",
    "state-layer.height": "container.height",
    "state-layer.shape": "container.shape",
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
      { match: { variant, state: "hover" as const }, fixtureCase: variant === "filled" ? "filled/m/hover" : `${variant}/m/ordinary/hover` },
      { match: { variant, state: "focus-visible" as const }, fixtureCase: variant === "filled" ? "filled/m/focus" : variant === "standard" ? "standard/m/focus" : `${variant}/m/ordinary/focus-visible` },
      { match: { variant, state: "pressed" as const }, fixtureCase: variant === "filled" ? "filled/m/pressed" : `${variant}/m/ordinary/pressed` },
      ...sizes.map(([, size]) => ({ match: { variant, size }, fixtureCase: `${variant}/${size}/rest` })),
      ...toggles.flatMap(toggle => [
        { match: { variant, toggle }, fixtureCase: `${variant}/m/toggle ${toggle}` },
        { match: { variant, toggle, state: "hover" as const }, fixtureCase: `${variant}/m/toggle ${toggle}/hover` },
        { match: { variant, toggle, state: "focus-visible" as const }, fixtureCase: `${variant}/m/toggle ${toggle}/focus-visible` },
        { match: { variant, toggle, state: "pressed" as const }, fixtureCase: `${variant}/m/toggle ${toggle}/pressed` },
        ...(variant === "outlined" ? [{ match: { variant, toggle, state: "disabled" as const }, fixtureCase: `outlined/m/toggle ${toggle}/disabled` }] : []),
      ]),
    ]),
    { match: { state: "hover" as const }, fixtureCase: "filled/m/hover" },
    { match: { state: "focus-visible" as const }, fixtureCase: "filled/m/focus" },
    { match: { state: "pressed" as const }, fixtureCase: "filled/m/pressed" },
    { match: { state: "disabled" as const }, fixtureCase: "filled/m/disabled" },
    ...toggles.flatMap(toggle => [
      { match: { toggle, state: "hover" as const }, fixtureCase: `filled/m/toggle ${toggle}/hover` },
      { match: { toggle, state: "focus-visible" as const }, fixtureCase: `filled/m/toggle ${toggle}/focus-visible` },
      { match: { toggle, state: "pressed" as const }, fixtureCase: `filled/m/toggle ${toggle}/pressed` },
    ]),
  ],
  approved: {
    ...approved,
    ...iconColours,
    // These catalogue tokens share a measured row. The published value matches generatedTokenSpec.
    "md.comp.icon-button.filled.container.color": "icon-button/container-colour/filled/rest",
    "md.comp.icon-button.filled.unselected.container.color": "icon-button/container-colour/filled/unselected",
    "md.comp.icon-button.filled.selected.container.color": "icon-button/container-colour/filled/selected",
    "md.comp.icon-button.tonal.container.color": "icon-button/container-colour/tonal/rest",
    "md.comp.icon-button.tonal.unselected.container.color": "icon-button/container-colour/tonal/unselected",
    "md.comp.icon-button.tonal.selected.container.color": "icon-button/container-colour/tonal/selected",
    "md.comp.icon-button.outlined.selected.container.color": "icon-button/container-colour/outlined/selected",
    "md.comp.icon-button.outlined.outline.color": "icon-button/outline-colour/outlined",
    "md.comp.icon-button.outlined.unselected.outline.color": "icon-button/outline-colour/outlined/unselected",
    "md.comp.icon-button.large.default.leading-space": "icon-button/leading-space/l/default",
    "md.comp.icon-button.large.default.trailing-space": "icon-button/trailing-space/l/default",
    "md.comp.icon-button.container.height": "icon-button/container-height/s",
    "md.comp.icon-button.icon.size": "icon-button/icon-size/size-s",
    "md.comp.icon-button.container.shape.round": "icon-button/corner/round-s",
    "md.comp.icon-button.container.shape.square": "icon-button/corner/square-s",
    "md.comp.icon-button.selected.container.shape.round": "icon-button/corner/selected-round-s",
    "md.comp.icon-button.selected.container.shape.square": "icon-button/corner/selected-square-s",
  },
  // The 12 spring motion tokens specify symbolic fast-spatial physics parameters
  // that CSS expresses as a pre-sampled linear() curve + 425ms duration rather
  // than readable spring physics properties (ExpressiveMotionTokens: stiffness
  // 800, damping 0.6 in src/styles/abstract/_variables.scss:9).
  declared: [
    {
      suffix: "pressed.container.corner-size.motion.spring.stiffness",
      reason: "CSS has no spring-physics stiffness property; border-radius transitions with the pre-sampled Expressive fast-spatial linear() curve and 425ms duration (ExpressiveMotionTokens stiffness 800, damping 0.6 in src/styles/abstract/_variables.scss:9, verified by scripts/check-icon-button-spring-motion.ts), and the pinned M3 catalogue carries symbolic md.sys.motion.spring.fast.spatial.stiffness with no resolved numeric scalar (https://m3.material.io/components/icon-buttons/specs, read 2026-12-13).",
    },
    {
      suffix: "pressed.container.corner-size.motion.spring.damping",
      reason: "CSS has no spring-physics damping property; border-radius transitions with the pre-sampled Expressive fast-spatial linear() curve and 425ms duration (ExpressiveMotionTokens stiffness 800, damping 0.6 in src/styles/abstract/_variables.scss:9, verified by scripts/check-icon-button-spring-motion.ts), and the pinned M3 catalogue carries symbolic md.sys.motion.spring.fast.spatial.damping with no resolved numeric scalar (https://m3.material.io/components/icon-buttons/specs, read 2026-12-13).",
    },
  ],
};

export default tables;
