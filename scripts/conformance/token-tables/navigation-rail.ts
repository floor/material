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
  if (token?.startsWith("md.comp.nav-rail.") || token?.startsWith("md.comp.navigation-rail.")) approved[token] ??= row;
}

const tables: ComponentTables = {
  parts: {
    container: "container",
    icon: "icon",
    "label-text": "label",
    "state-layer": "layer",
    "active-indicator": "indicator",
    "active-indicator.color": "indicatorFill",
    "item.container": "item",
    "item.icon": "icon",
    "item.label-text": "label",
    "item.active-indicator": "indicator",
    "item.active-indicator.color": "indicatorFill",
    "item.state-layer": "layer",
    "item.pressed.state-layer": "layer",
    "pressed.state-layer": "layer",
    "item": "item", "next-item": "second", header: "header",
    "item.item": "item", "item.next-item": "second", "item.header": "header",
    "large-badge": "badge", "large-badge-label": "badge",
    badge: "dot",
  },
  cases: [
    ...modes.flatMap(variant => [
      { match: { variant }, fixtureCase: `${variant}/light/ltr/selected/rest/0` },
      ...states.flatMap(([state, fixtureState]) => toggles.map(toggle => ({
        match: { variant, state, toggle },
        fixtureCase: `${variant}/light/ltr/${toggle}/${fixtureState}/0`,
      }))),
    ]),
    { match: {}, fixtureCase: "collapsed/light/ltr/selected/rest/0" },
    ...states.flatMap(([state, fixtureState]) => [undefined, ...toggles].map(toggle => ({
      match: { state, toggle },
      fixtureCase: `collapsed/light/ltr/${toggle ?? "selected"}/${fixtureState}/0`,
    }))),
    { match: { group: "item", variant: "collapsed" }, fixtureCase: "collapsed/light/ltr/selected/rest/0" },
    { match: { group: "item", orientation: "horizontal", scope: "full-width" }, fixtureCase: "expanded-unbadged/light/ltr/selected/rest/0" },
    // Common item tokens use the labelled vertical rail; orientation-specific tokens select their own fixture.
    { match: { group: "item" }, fixtureCase: "collapsed/light/ltr/selected/rest/0" },
    ...states.flatMap(([state, fixtureState]) => toggles.map(toggle => ({
      match: { group: "item", state, toggle },
      fixtureCase: `collapsed/light/ltr/${toggle}/${fixtureState}/0`,
    }))),
    { match: { group: "item", orientation: "vertical" }, fixtureCase: "collapsed/light/ltr/selected/rest/0" },
    { match: { group: "item", orientation: "horizontal" }, fixtureCase: "expanded/light/ltr/selected/rest/0" },
    { match: { group: "item", scope: "short" }, fixtureCase: "expanded/light/ltr/selected/rest/0" },
    { match: { variant: "expanded", scope: "modal" }, fixtureCase: "modal/light/ltr/selected/rest/0" },
    { match: { variant: "expanded", group: "minimum" }, fixtureCase: "minimum/light/ltr/selected/rest/0" },
    { match: { variant: "expanded", group: "maximum" }, fixtureCase: "maximum/light/ltr/selected/rest/0" },
  ],
  approved,
  manual: [
    { suffix: "collapsed.narrow.container.width", reason: "The public rail does not expose the 80 dp collapsed configuration." },
    { suffix: "expanded.vertical.trailing-space", reason: "The published token gives a value without identifying the two geometry edges." },
    { suffix: "item.active-indicator.trailing-space", reason: "The supplied expanded indicator spans its available width. The content-width indicator is unavailable." },
    // #1118: the toggle guard reads token names, so an inactive token bound to
    // the unselected fixture cannot be certified even though the parser maps it
    // to the unselected toggle.
    ...["icon.color", "label-text.color", "focus.icon.color", "focus.label-text.color",
      "focus.state-layer.color", "hover.icon.color", "hover.label-text.color",
      "hover.state-layer.color", "pressed.icon.color", "pressed.label-text.color",
      "pressed.state-layer.color"].map(tail => ({
      suffix: `md.comp.navigation-rail.inactive.${tail}`,
      reason: "The toggle guard cannot certify an inactive token bound to the unselected fixture; the row is manual.",
    })),
  ],
};

export default tables;
