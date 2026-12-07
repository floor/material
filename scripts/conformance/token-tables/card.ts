import type { ComponentTables } from "../token-tables";

/**
 * Card. The fixture mounts one card per variant and interacts with it directly:
 * the card element is the container, with separate hover, drag and press
 * layers. Focus draws the card's outline. The fixture has no icon.
 */
const tables: ComponentTables = {
  parts: {
    container: "card",
    "hover.state-layer": "layer",
    "dragged.state-layer": "layer",
    "pressed.state-layer": "layer",
  },
  cases: [
    { match: { variant: "elevated", state: "hover" }, fixtureCase: "elevated/light/hover" },
    { match: { variant: "elevated", state: "focus-visible" }, fixtureCase: "elevated/light/focus" },
    { match: { variant: "elevated", state: "pressed" }, fixtureCase: "elevated/light/pressed" },
    { match: { variant: "elevated", state: "disabled" }, fixtureCase: "elevated/light/disabled" },
    { match: { variant: "elevated", state: "dragged" }, fixtureCase: "elevated/light/dragged" },
    { match: { variant: "elevated", state: "rest" }, fixtureCase: "elevated/light/rest" },
    { match: { variant: "filled", state: "hover" }, fixtureCase: "filled/light/hover" },
    { match: { variant: "filled", state: "focus-visible" }, fixtureCase: "filled/light/focus" },
    { match: { variant: "filled", state: "pressed" }, fixtureCase: "filled/light/pressed" },
    { match: { variant: "filled", state: "disabled" }, fixtureCase: "filled/light/disabled" },
    { match: { variant: "filled", state: "dragged" }, fixtureCase: "filled/light/dragged" },
    { match: { variant: "filled", state: "rest" }, fixtureCase: "filled/light/rest" },
    { match: { variant: "outlined", state: "hover" }, fixtureCase: "outlined/light/hover" },
    { match: { variant: "outlined", state: "focus-visible" }, fixtureCase: "outlined/light/focus" },
    { match: { variant: "outlined", state: "pressed" }, fixtureCase: "outlined/light/pressed" },
    { match: { variant: "outlined", state: "disabled" }, fixtureCase: "outlined/light/disabled" },
    { match: { variant: "outlined", state: "dragged" }, fixtureCase: "outlined/light/dragged" },
    { match: { variant: "outlined", state: "rest" }, fixtureCase: "outlined/light/rest" },
  ],
  manual: [
    { suffix: "filled-card.container.shadow-color", reason: "The filled card at rest has no elevation shadow paint." },
    { suffix: "outlined-card.container.shadow-color", reason: "The outlined card at rest has no elevation shadow paint." },
    { suffix: "focus.state-layer.color", reason: "Keyboard focus draws a ring without a separate painted state layer." },
    { suffix: "focus.state-layer.opacity", reason: "Keyboard focus draws a ring without a separate painted state layer." },
  ],
};

export default tables;
