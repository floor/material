import type { ComponentTables } from "../token-tables";

/**
 * Card. The fixture mounts one card per variant and interacts with it directly:
 * the card element is the container, with separate hover, drag and press
 * layers. Focus paints the outline ring on the card and does not paint the
 * state-layer pseudo. The fixture has no icon.
 */
const tables: ComponentTables = {
  parts: {
    container: "card",
    "hover.state-layer": "layer",
    "dragged.state-layer": "layer",
    "pressed.state-layer": "layer",
    "focus-visible.state-layer": "layer",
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
    { suffix: "filled-card.container.shadow-color", reason: "Rest elevation is level 0, which paints no box-shadow, so there is no shadow colour to read." },
    { suffix: "outlined-card.container.shadow-color", reason: "Rest elevation is level 0, which paints no box-shadow, so there is no shadow colour to read." },
    { suffix: "icon.size", reason: "The card paints no icon. A slotted action is content, not this icon-size token." },
  ],
};

export default tables;
