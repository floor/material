import type { ComponentTables } from "../token-tables";

/**
 * The select fixture renders the filled and outlined selects across the rest,
 * hover, focus and disabled states, with the popup behind them. The M3 select
 * family writes its token tails under the field and menu sets
 * (`…select.text-field.label-text.color`, `…select.menu.container.color`),
 * which the shared parser keeps, so no tail reaches a property rule until the
 * core strips that family segment. The table is ready for that alias.
 */
const tables: ComponentTables = {
  parts: {
    container: "field",
    "label-text": "label",
    "trailing-icon": "indicatorIcon",
    "active-indicator": "indicator",
    "state-layer": "field",
    outline: "outline",
  },
  cases: [
    { match: { variant: "filled", state: "hover" }, fixtureCase: "filled/light/hover" },
    { match: { variant: "filled", state: "focus-visible" }, fixtureCase: "filled/light/focus" },
    { match: { variant: "filled", state: "disabled" }, fixtureCase: "filled/light/disabled" },
    { match: { variant: "filled", state: "rest" }, fixtureCase: "filled/light/rest" },
    { match: { variant: "outlined", state: "hover" }, fixtureCase: "outlined/light/hover" },
    { match: { variant: "outlined", state: "focus-visible" }, fixtureCase: "outlined/light/focus" },
    { match: { variant: "outlined", state: "disabled" }, fixtureCase: "outlined/light/disabled" },
    { match: { variant: "outlined", state: "rest" }, fixtureCase: "outlined/light/rest" },
    { match: { state: "rest" }, fixtureCase: "filled/light/rest" },
  ],
};

export default tables;
