import type { ComponentTables } from "./token-tables";

/**
 * Toolbar. The fixture mounts floating and docked bars in standard and vibrant
 * colours; the standard-coloured floating bar carries the item cases
 * (`floating/standard/icon/{selected,unselected}/{state}/light`). The painted
 * container is the bar.
 *
 * Only the `md.comp.toolbar.standard.*` family parses: the core has no variant
 * for vibrant, no group for floating/docked/fab, and no property rule for the
 * `button.container.color`, `vibrant.*`, `floating.*`, `docked.*` or
 * `bottom-app-bar.*` tails, so those tokens are manual. The fixture also
 * disables one target per case, so the disabled label tokens are manual while
 * the disabled icon tokens read the disabled icon case.
 */
const tables: ComponentTables = {
  parts: {
    container: "bar",
    "label-text": "labelText",
    icon: "iconGlyph",
    "state-layer": "iconLayer",
    "hover.state-layer": "iconLayer",
    "focus.state-layer": "iconLayer",
    "pressed.state-layer": "iconLayer",
  },
  cases: [
    { match: { variant: "standard", state: "hover", toggle: "selected" }, fixtureCase: "floating/standard/icon/selected/hover/light" },
    { match: { variant: "standard", state: "hover" }, fixtureCase: "floating/standard/icon/unselected/hover/light" },
    { match: { variant: "standard", state: "focus-visible", toggle: "selected" }, fixtureCase: "floating/standard/icon/selected/focus/light" },
    { match: { variant: "standard", state: "focus-visible" }, fixtureCase: "floating/standard/icon/unselected/focus/light" },
    { match: { variant: "standard", state: "pressed", toggle: "selected" }, fixtureCase: "floating/standard/icon/selected/pressed/light" },
    { match: { variant: "standard", state: "pressed" }, fixtureCase: "floating/standard/icon/unselected/pressed/light" },
    { match: { variant: "standard", state: "disabled" }, fixtureCase: "floating/standard/icon/unselected/disabled/light" },
    { match: { variant: "standard", state: "rest", toggle: "selected" }, fixtureCase: "floating/standard/icon/selected/rest/light" },
    { match: { variant: "standard", state: "rest" }, fixtureCase: "floating/standard/base/light" },
  ],
  manual: [
    { suffix: "md.comp.toolbar.standard.disabled.label-text.color", reason: "the fixture's disabled case disables only its target item, so the disabled label would read the enabled label" },
    { suffix: "md.comp.toolbar.standard.disabled.label-text.opacity", reason: "the fixture's disabled case disables only its target item, so the disabled label would read the enabled label" },
    { suffix: "md.comp.bottom-app-bar.container.color", reason: "a bottom-app-bar token on the toolbars page; the bottom-app-bar fixture measures it" },
    { suffix: "md.comp.bottom-app-bar.container.elevation", reason: "a bottom-app-bar token on the toolbars page; the bottom-app-bar fixture measures it" },
    { suffix: "md.comp.bottom-app-bar.container.height", reason: "a bottom-app-bar token on the toolbars page; the bottom-app-bar fixture measures it" },
    { suffix: "md.comp.bottom-app-bar.container.shape", reason: "a bottom-app-bar token on the toolbars page; the bottom-app-bar fixture measures it" },
    { suffix: "md.comp.bottom-app-bar.container.surface-tint-layer.color", reason: "a bottom-app-bar token on the toolbars page; the bottom-app-bar fixture measures it" },
    { suffix: "md.comp.bottom-app-bar.with-fab.container.height", reason: "a bottom-app-bar token on the toolbars page; the bottom-app-bar fixture measures it" },
  ],
};

export default tables;
