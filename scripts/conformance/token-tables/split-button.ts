import type { ComponentTables } from "../token-tables";

const splitSizes = ["xs", "s", "m", "l", "xl"] as const;
type CaseRule = ComponentTables["cases"][number];

const variants = ["filled", "tonal", "outlined", "elevated"] as const;
const pointerStates = [
  ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"],
] as const;

const manual: ComponentTables["manual"] = [
  {
    suffix: "container.shape",
    reason: "The whole split shape spans two half boxes and needs a probe of both outer edges.",
  },
  {
    suffix: "pressed.state-layer.opacity",
    reason: "The held ripple and hover layer paint simultaneously. The wave opacity alone does not establish a composite opacity.",
  },
  ...["filled.container.shadow-color", "tonal.container.shadow-color"].map(suffix => ({
    suffix,
    reason: "Filled and tonal split buttons paint no outer shadow at rest or on hover. The elevated variant has a painted shadow.",
  })),
];

const geometry = "md.comp.split-button.";

const tables: ComponentTables = {
  parts: {
    "container.color": "leading",
    "container.opacity": "leading",
    "container.elevation": "leading",
    "container.shadow-color": "leading",
    "container.height": "root",
    "outline.color": "leading",
    "between-space": "root",
    // Unqualified corners use the leading half as the sample of the common size token.
    "inner-corner.corner-size": "leading",
    "outer-corner.corner-size": "leading",
    "leading-button": "leading",
    "trailing-button": "trailing",
    "trailing-button.inner-corner.corner-size": "trailing",
    "trailing-button.icon.size": "chevron",
    "label-text": "leading label",
    icon: "leading icon",
    "state-layer": "leading state layer",
    "pressed.state-layer.color": "ripple wave",
  },
  cases: [
    ...splitSizes.flatMap((size): CaseRule[] => [
      { match: { size }, fixtureCase: `filled/${size}/rest` },
      { match: { size, group: "trailing-button", toggle: "selected" }, fixtureCase: `filled/${size}/selected (trailing)` },
      ...pointerStates.map(([state, fixtureState]) => ({
        match: { size, state }, fixtureCase: `filled/${size}/${fixtureState} (leading icon)`,
      })),
    ]),
    // Elevated paints Level1 at rest; filled and tonal split buttons paint no shadow.
    { match: { variant: "elevated" }, fixtureCase: "elevated/m/icon rest", properties: ["container.shadow-color"] },
    ...variants.flatMap((variant): CaseRule[] => [
      { match: { variant }, fixtureCase: `${variant}/m/icon rest` },
      { match: { variant, state: "disabled" }, fixtureCase: `${variant}/m/disabled (icon)` },
      ...pointerStates.map(([state, fixtureState]) => ({
        match: { variant, state }, fixtureCase: `${variant}/m/${fixtureState} (leading icon)`,
      })),
    ]),
  ],
  manual,
  approved: {
    [geometry + "large.container.height"]: "split-button/container-height/l",
    [geometry + "large.inner-corner.corner-size"]: "split-button/inner-corner/filled-l/rest",
    [geometry + "medium.between-space"]: "split-button/gap/size-m",
    [geometry + "medium.container.height"]: "split-button/container-height/m",
    [geometry + "medium.inner-corner.corner-size"]: "split-button/inner-corner/filled-m/rest",
    [geometry + "medium.trailing-button.icon.size"]: "split-button/trailing-icon/size-m",
    [geometry + "small.container.height"]: "split-button/container-height/s",
    [geometry + "xlarge.container.height"]: "split-button/container-height/xl",
    [geometry + "xlarge.inner-corner.corner-size"]: "split-button/inner-corner/filled-xl/rest",
    [geometry + "xsmall.container.height"]: "split-button/container-height/xs",
  },
};
export default tables;
