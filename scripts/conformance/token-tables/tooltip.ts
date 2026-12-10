import type { ComponentTables } from "../token-tables";

/** Rich tooltips render supporting text directly in the surface. */
const subheadGap = "The rich tooltip paints its text on the surface and mounts no subhead.";
const actionGap = "The rich tooltip mounts no action, so it paints no action label or action state layer.";
const tables: ComponentTables = {
  parts: {
    container: "surface",
    trigger: "target",
    "supporting-text": "surface",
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
    { match: { variant: "plain" }, fixtureCase: "plain/short/light" },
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
  declared: [
    ...["font", "weight", "size", "line-height", "tracking", "color"].map(suffix => ({
      suffix: `subhead.${suffix}`, reason: subheadGap,
    })),
    ...["font", "weight", "size", "line-height", "tracking"].map(suffix => ({
      suffix: `action.label-text.${suffix}`, reason: actionGap,
    })),
    ...["", "hover.", "focus.", "pressed."].map(state => ({
      suffix: `action.${state}label-text.color`, reason: actionGap,
    })),
    ...["hover", "focus", "pressed"].flatMap(state => ["color", "opacity"].map(suffix => ({
      suffix: `action.${state}.state-layer.${suffix}`, reason: actionGap,
    }))),
    {
      suffix: "container.surface-tint-layer.color",
      reason: "The rich tooltip paints surface-container directly and has no separate surface-tint layer.",
    },
  ],
};

export default tables;
