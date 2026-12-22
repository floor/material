import type { ComponentTables, TokenState } from "../token-tables";

/**
 * Navigation bar. The library implements the M3 Expressive 64 dp bar
 * (`md.comp.nav-bar.*`); the deprecated `md.comp.navigation-bar.*` baseline
 * namespace is routed to manual by the generator. The fixture mounts the
 * vertical and horizontal item layouts and measures the first item; the
 * indicator's `::after` is the state layer and its `::before` the fill, the
 * focus ring sits on the item.
 */
const variants = ["vertical", "horizontal"] as const;
const states: ReadonlyArray<readonly [TokenState, string]> = [
  ["rest", "rest"], ["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"],
];

const tables: ComponentTables = {
  parts: {
    container: "container",
    "focus-visible.container": "focusVisible",
    "label-text": "label",
    icon: "icon",
    "state-layer": "layer",
    "item.container": "content",
    "item.label-text": "label",
    "item.icon": "icon",
    "item.state-layer": "layer",
    "item.hover.state-layer": "layer",
    "item.focus.state-layer": "layer",
    "item.pressed.state-layer": "layer",
    indicator: "indicator",
    "active-indicator": "indicator",
    "item.indicator": "indicator",
    "item.active-indicator": "indicator",
  },
  propertyAliases: {
    "indicator.color": "active-indicator.color",
    "indicator.shape": "active-indicator.shape",
    "indicator.height": "active-indicator.height",
    "indicator.width": "active-indicator.width",
  },
  approved: {
    "md.comp.nav-bar.item.active-indicator.icon-label-space": "navigation-bar/indicator-label-gap/vertical",
    "md.comp.nav-bar.item.active.indicator.color": "navigation-bar/indicator-colour",
    "md.comp.nav-bar.item.between-space": "navigation-bar/item-spacing/vertical",
    "md.comp.nav-bar.item.horizontal.active-indicator.icon-label-space": "navigation-bar/icon-label-gap/horizontal",
    "md.comp.nav-bar.item.horizontal.active-indicator.leading-space": "navigation-bar/indicator-leading-space/horizontal/selected",
    "md.comp.nav-bar.item.horizontal.active-indicator.trailing-space": "navigation-bar/indicator-trailing-space/horizontal/token",
    "md.comp.nav-bar.item.vertical.active-indicator.icon-label-space": "navigation-bar/indicator-label-spacing/vertical",
    "md.comp.nav-bar.item.vertical.container.between-space": "navigation-bar/container-padding-block-start/vertical",
  },
  cases: [
    // Container tokens (no group or orientation).
    { match: {}, fixtureCase: "vertical/light/ltr/selected/rest/0" },
    ...states.flatMap(([state, fixtureState]) => [{ match: { state }, fixtureCase: `vertical/light/ltr/selected/${fixtureState}/0` }]),
    // Item tokens without an orientation.
    ...states.flatMap(([state, fixtureState]) => [
      { match: { group: "item", state }, fixtureCase: `vertical/light/ltr/selected/${fixtureState}/0` },
      { match: { group: "item", state, toggle: "selected" as const }, fixtureCase: `vertical/light/ltr/selected/${fixtureState}/0` },
      { match: { group: "item", state, toggle: "unselected" as const }, fixtureCase: `vertical/light/ltr/unselected/${fixtureState}/0` },
    ]),
    // Orientation-specific item tokens.
    ...variants.flatMap(variant => states.flatMap(([state, fixtureState]) => [
      { match: { group: "item", orientation: variant, state }, fixtureCase: `${variant}/light/ltr/selected/${fixtureState}/0` },
      { match: { group: "item", orientation: variant, state, toggle: "selected" as const }, fixtureCase: `${variant}/light/ltr/selected/${fixtureState}/0` },
      { match: { group: "item", orientation: variant, state, toggle: "unselected" as const }, fixtureCase: `${variant}/light/ltr/unselected/${fixtureState}/0` },
    ])),
  ],
};

export default tables;
