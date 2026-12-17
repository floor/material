import type { ComponentTables } from "../token-tables";

const states = [["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"]] as const;

/** The fixture mounts the message, action, and close control. */
const tables: ComponentTables = {
  parts: {
    container: "container",
    "supporting-text": "message",
    action: "action",
    "action.state-layer": "action.state-layer",
    "pressed.action.state-layer": "action.state-layer",
    icon: "icon",
    "icon.icon.color": "icon",
    "icon.state-layer": "icon.state-layer",
    "icon.state-layer.color": "icon.state-layer",
    "icon.state-layer.opacity": "icon.state-layer",
    "pressed.icon.state-layer.color": "icon.state-layer",
    "pressed.icon.state-layer.opacity": "icon.state-layer",
    ...Object.fromEntries(["size", "weight", "line-height", "tracking"].flatMap(metric => [
      [`supporting-text.${metric}`, "message"],
      [`action.label-text.${metric}`, "action"],
    ])),
  },
  propertyAliases: {
    "with-single-line.container.height": "container.height",
    "with-two-lines.container.height": "container.height",
    "icon.icon.color": "icon.color",
    "icon.state-layer.color": "state-layer.color",
    "icon.state-layer.opacity": "state-layer.opacity",
  },
  cases: [
    { match: { state: "rest" }, properties: ["with-two-lines.container.height"], fixtureCase: "light/wrapped/action-close" },
    { match: { state: "rest" }, fixtureCase: "light/single/action-close" },
    ...states.flatMap(([state, fixtureState]) => [
      { match: { state }, properties: ["icon.icon.color", "icon.state-layer.color", "icon.state-layer.opacity"], fixtureCase: `light/close/${fixtureState}` },
      { match: { state }, fixtureCase: `light/action/${fixtureState}` },
    ]),
  ],
};

export default tables;
