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
  },
  cases: [
    { match: { variant: "plain" },
      onlyProperties: ["type", ...["size", "weight", "line-height", "tracking"]].map(metric => `supporting-text.${metric}`),
      fixtureCase: "plain/short/light" },
    { match: { variant: "plain" }, fixtureCase: "plain/short/light" },
    { match: { state: "rest" }, fixtureCase: "rich/short/light" },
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
