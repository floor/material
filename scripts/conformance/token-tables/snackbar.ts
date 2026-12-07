import type { ComponentTables } from "../token-tables";

/** The fixture mounts the message, action, and close control. */
const tables: ComponentTables = {
  parts: {
    container: "container",
    icon: "icon",
    ...Object.fromEntries(["size", "weight", "line-height", "tracking"].flatMap(metric => [
      [`supporting-text.${metric}`, "message"],
      [`action.label-text.${metric}`, "action"],
    ])),
  },
  cases: [
    { match: { state: "rest" }, fixtureCase: "light/single/action-close" },
  ],
};

export default tables;
