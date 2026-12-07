import type { ComponentTables } from "../token-tables";

/**
 * The text-field fixture renders the filled and outlined fields across the
 * rest, hover, focus and disabled states, with the error states behind them.
 * The M3 page's autocomplete family carries a `text-field.` prefix in its
 * token tails (and `menu.` for the popup), which the shared parser keeps, so
 * those tokens stay manual until the core strips the family segment; the
 * error-qualified tails likewise stay manual.
 */
const tables: ComponentTables = {
  parts: {
    container: "field",
    "label-text": "label",
    "leading-icon": "leadingIcon",
    "trailing-icon": "trailingIcon",
    "state-layer": "field",
    "active-indicator": "indicator",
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
  manual: [
    { suffix: "input-text.color", reason: "The shared table has no input-text rule; the M3 autocomplete family's tail also carries a text-field prefix." },
    { suffix: "caret.color", reason: "The shared table has no caret rule; the caret paint is read through the input part." },
    { suffix: "supporting-text.color", reason: "The shared table has no supporting-text rule; the supporting text is read through the support part." },
    { suffix: "input-text.font", reason: "The shared table has no input-text type rule." },
    { suffix: "supporting-text.font", reason: "The shared table has no supporting-text type rule." },
  ],
};

export default tables;
