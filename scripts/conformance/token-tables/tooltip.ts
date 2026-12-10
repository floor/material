import type { ComponentTables } from "../token-tables";

/** Rich tooltips render supporting text directly in the surface. */
const tables: ComponentTables = {
  parts: {
    container: "surface",
    "supporting-text.type": "surface",
    ...Object.fromEntries(["size", "weight", "line-height", "tracking"].map(
      metric => [`supporting-text.${metric}`, "surface"],
    )),
    // The structured rich content an app mounts in the tooltip root.
    subhead: "subhead",
    "supporting-text": "supporting-text",
    action: "action",
  },
  cases: [
    { match: { variant: "plain" },
      onlyProperties: ["type", ...["size", "weight", "line-height", "tracking"]].map(metric => `supporting-text.${metric}`),
      fixtureCase: "plain/short/light" },
    { match: { state: "rest" }, fixtureCase: "rich/short/light" },
    // The rich tooltip with structured content: subhead, supporting text and an
    // author action, read from their computed properties.
    {
      match: { variant: "rich" },
      onlyProperties: [
        "subhead.font", "subhead.weight", "subhead.size", "subhead.line-height", "subhead.tracking", "subhead.color",
        "supporting-text.font", "supporting-text.color",
        "action.label-text.font", "action.label-text.weight", "action.label-text.size",
        "action.label-text.line-height", "action.label-text.tracking", "action.label-text.color",
      ],
      fixtureCase: "rich/content/rest",
    },
    {
      match: { variant: "rich", state: "hover" },
      onlyProperties: ["action.label-text.color"],
      fixtureCase: "rich/content/hover",
    },
    {
      match: { variant: "rich", state: "focus-visible" },
      onlyProperties: ["action.label-text.color"],
      fixtureCase: "rich/content/focus",
    },
    {
      match: { variant: "rich", state: "pressed" },
      onlyProperties: ["action.label-text.color"],
      fixtureCase: "rich/content/pressed",
    },
  ],
  manual: [
    { suffix: "md.comp.plain-tooltip.container.color", reason: "the core does not read plain/rich as variants; the rich case measures the rich container, so the plain tone waits for a variant alias" },
    { suffix: "md.comp.plain-tooltip.container.shape", reason: "the core does not read plain/rich as variants; the rich case measures the rich container, so the plain shape waits for a variant alias" },
  ],
};

export default tables;
