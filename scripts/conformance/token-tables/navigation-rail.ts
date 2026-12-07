import approvedSpecs from "../../../conformance/spec-values.json";
import type { ComponentTables } from "../token-tables";

const states = [
  ["rest", "rest"],
  ["hover", "hover"],
  ["focus-visible", "focus"],
  ["pressed", "pressed"],
] as const;
const toggles = ["selected", "unselected"] as const;
const modes = ["collapsed", "expanded"] as const;

const approved: Record<string, string> = {
  "md.comp.nav-rail.expanded.between-item-space": "navigation-rail/item-gap/expanded",
};
for (const [row, spec] of Object.entries(approvedSpecs)) {
  if (!row.startsWith("navigation-rail/")) continue;
  const token = spec.section.split(" · ").at(-1);
  if (token?.startsWith("md.comp.nav-rail.")) approved[token] ??= row;
}

const tables: ComponentTables = {
  parts: {
    container: "container",
    icon: "icon",
    "label-text": "label",
    "state-layer": "layer",
    "active-indicator": "indicator",
    "active-indicator.color": "indicatorFill",
  },
  cases: [
    ...modes.flatMap(variant => [
      { match: { variant }, fixtureCase: `${variant}/light/ltr/selected/rest/0` },
      ...states.flatMap(([state, fixtureState]) => toggles.map(toggle => ({
        match: { variant, state, toggle },
        fixtureCase: `${variant}/light/ltr/${toggle}/${fixtureState}/0`,
      }))),
    ]),
    { match: { variant: "modal" }, fixtureCase: "modal/light/ltr/selected/rest/0" },
    { match: { variant: "expanded", group: "minimum" }, fixtureCase: "minimum/light/ltr/selected/rest/0" },
    { match: { variant: "expanded", group: "maximum" }, fixtureCase: "maximum/light/ltr/selected/rest/0" },
  ],
  approved,
  manual: [
    { suffix: "collapsed.narrow.container.width", reason: "The public rail does not expose the 80 dp collapsed configuration." },
    { suffix: "expanded.vertical.trailing-space", reason: "The published token gives a value without identifying the two geometry edges." },
    { suffix: "item.active-indicator.trailing-space", reason: "The supplied expanded indicator spans its available width. The content-width indicator is unavailable." },
  ],
};

export default tables;
