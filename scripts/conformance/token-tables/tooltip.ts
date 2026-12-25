import type { ComponentTables } from "../token-tables";

/** Plain and rich tooltips render supporting text directly in the surface. */
const tables: ComponentTables = {
  parts: {
    container: "surface",
    trigger: "target",
    "supporting-text": "surface",
    "supporting-text.type": "surface",
    ...Object.fromEntries(["size", "weight", "line-height", "tracking"].map(
      metric => [`supporting-text.${metric}`, "surface"],
    )),
    subhead: "subhead",
    action: "action",
    "action.state-layer": "action-state-layer",
    "pressed.action.state-layer": "action-state-layer",
  },
  approved: {
    // Default (non-XR) M3 web/mobile context rows (m3.material.io/components/tooltips/specs, read 2026-12-09);
    // the DSDB plain-tooltip snapshot was refreshed to the same standard values (2026-12-15).
    "md.comp.plain-tooltip.container.color": "tooltip/colour/plain",
    "md.comp.plain-tooltip.container.shape": "tooltip/corner/plain",
    "md.comp.plain-tooltip.padding.horizontal": "tooltip/padding-horizontal/plain",
    "md.comp.plain-tooltip.padding.vertical": "tooltip/padding-vertical/plain",
    "md.comp.plain-tooltip.gap.trigger-tooltip": "tooltip/gap-trigger/plain/above",
    "md.comp.plain-tooltip.max-width": "tooltip/max-width/plain",
    "md.comp.plain-tooltip.min-height": "tooltip/container-height/plain",
    "md.comp.plain-tooltip.min-width": "tooltip/m3/plain-tooltip/min-width",
    "md.comp.plain-tooltip.max-height": "tooltip/m3/plain-tooltip/max-height",
    "md.comp.plain-tooltip.supporting-text.font": "tooltip/m3/plain-tooltip/supporting-text/font",
    "md.comp.rich-tooltip.supporting-text.font": "tooltip/m3/rich-tooltip/supporting-text/font",
    "md.comp.rich-tooltip.subhead.font": "tooltip/m3/rich-tooltip/subhead/font",
    "md.comp.rich-tooltip.action.label-text.font": "tooltip/m3/rich-tooltip/action/label-text/font",
  },
  cases: [
    { match: { variant: "plain", state: "rest" }, fixtureCase: "plain/short/light" },
    {
      match: { variant: "rich", state: "rest" },
      fixtureCase: "probe/rich/rest",
      properties: [
        "subhead.color", "subhead.font", "subhead.line-height", "subhead.size", "subhead.tracking", "subhead.weight",
        "action.label-text.color", "action.label-text.font", "action.label-text.line-height",
        "action.label-text.size", "action.label-text.tracking", "action.label-text.weight",
      ],
    },
    { match: { variant: "rich", state: "rest" }, fixtureCase: "rich/short/light" },
    { match: { variant: "rich", state: "hover" }, fixtureCase: "probe/rich/hover" },
    { match: { variant: "rich", state: "focus-visible" }, fixtureCase: "probe/rich/focus" },
    { match: { variant: "rich", state: "pressed" }, fixtureCase: "probe/rich/pressed" },
  ],
};

export default tables;
