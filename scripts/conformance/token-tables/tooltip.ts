import type { ComponentTables } from "../token-tables";

/** Rich tooltips render supporting text directly in the surface. */
const tables: ComponentTables = {
  parts: {
    container: "surface",
    "supporting-text.type": "surface",
    ...Object.fromEntries(["size", "weight", "line-height", "tracking"].map(
      metric => [`supporting-text.${metric}`, "surface"],
    )),
  },
  cases: [
    { match: { variant: "plain" },
      onlyProperties: ["type", ...["size", "weight", "line-height", "tracking"]].map(metric => `supporting-text.${metric}`),
      fixtureCase: "plain/short/light" },
    { match: { state: "rest" }, fixtureCase: "rich/short/light" },
  ],
  manual: [
    { suffix: "md.comp.plain-tooltip.container.color", reason: "the core does not read plain/rich as variants; the rich case measures the rich container, so the plain tone waits for a variant alias" },
    { suffix: "md.comp.plain-tooltip.container.shape", reason: "the core does not read plain/rich as variants; the rich case measures the rich container, so the plain shape waits for a variant alias" },
  ],
};

export default tables;
