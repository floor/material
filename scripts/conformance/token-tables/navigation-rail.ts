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
    label: "label",
    "label-text": "label",
    "state-layer": "layer",
    "active-indicator": "indicator",
    "active-indicator.color": "indicatorFill",
    item: "item",
    badge: "badge",
    "large-badge": "badge",
    "menu.icon.color": "toggle",
    "item.container": "item",
    "item.icon": "icon",
    "item.label-text": "label",
    "item.active-indicator": "indicator",
    "item.active-indicator.color": "indicatorFill",
    "item.state-layer": "layer",
    "item.pressed.state-layer": "layer",
  },
  cases: [
    ...modes.flatMap(variant => [
      { match: { variant }, fixtureCase: `${variant}/light/ltr/selected/rest/0` },
      ...states.flatMap(([state, fixtureState]) => toggles.map(toggle => ({
        match: { variant, state, toggle },
        fixtureCase: `${variant}/light/ltr/${toggle}/${fixtureState}/0`,
      }))),
    ]),
    // Common item tokens use the labelled vertical rail; orientation-specific tokens select their own fixture.
    { match: { group: "item" }, fixtureCase: "collapsed/light/ltr/selected/rest/0" },
    ...states.flatMap(([state, fixtureState]) => toggles.map(toggle => ({
      match: { group: "item", state, toggle },
      fixtureCase: `collapsed/light/ltr/${toggle}/${fixtureState}/0`,
    }))),
    { match: { group: "item", orientation: "vertical" }, fixtureCase: "collapsed/light/ltr/selected/rest/0" },
    { match: { group: "item", orientation: "horizontal" }, fixtureCase: "expanded/light/ltr/selected/rest/0" },
    { match: { group: "item", scope: "short" }, fixtureCase: "expanded/light/ltr/selected/rest/0" },
    // Tokens that name no rail mode or group read the collapsed rail; the
    // selected and unselected item cases carry both toggles.
    { match: { state: "rest" }, fixtureCase: "collapsed/light/ltr/selected/rest/0" },
    ...toggles.map(toggle => ({
      match: { state: "rest" as const, toggle },
      fixtureCase: `collapsed/light/ltr/${toggle}/rest/0`,
    })),
    ...states.flatMap(([state, fixtureState]) => [
      { match: { group: "menu", state }, fixtureCase: `collapsed/light/ltr/selected/${fixtureState}/0` },
      ...(state === "rest" ? [] : [
        { match: { state }, fixtureCase: `collapsed/light/ltr/unselected/${fixtureState}/0` },
        ...toggles.map(toggle => ({
          match: { state, toggle },
          fixtureCase: `collapsed/light/ltr/${toggle}/${fixtureState}/0`,
        })),
      ]),
    ]),
    { match: { variant: "expanded", scope: "modal" }, fixtureCase: "modal/light/ltr/selected/rest/0" },
    { match: { variant: "collapsed", group: "item", state: "rest" }, fixtureCase: "collapsed/light/ltr/selected/rest/0" },
    { match: { variant: "expanded", group: "minimum" }, fixtureCase: "minimum/light/ltr/selected/rest/0" },
    { match: { variant: "expanded", group: "maximum" }, fixtureCase: "maximum/light/ltr/selected/rest/0" },
  ],
  approved,
  manual: [
    ...["item.vertical", "item.horizontal.full-width"].flatMap(scope =>
      ["leading-space", "trailing-space"].map(space => ({
        suffix: `${scope}.${space}`,
        reason: "Approved rows read the icon and indicator edges. The shared spacing probe reads CSS padding.",
      })),
    ),
    { suffix: "collapsed.narrow.container.width", reason: "The public rail does not expose the 80 dp collapsed configuration." },
    { suffix: "expanded.vertical.trailing-space", reason: "The published token gives a value without identifying the two geometry edges." },
    { suffix: "item.active-indicator.trailing-space", reason: "The supplied expanded indicator spans its available width. The content-width indicator is unavailable." },
  ],
};

export default tables;
