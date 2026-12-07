import type { ComponentTables } from "../token-tables";

/**
 * Tooltip. The fixture mounts a plain and a rich tooltip over a target button;
 * the tooltip surface is its container.
 *
 * The core does not read this page's `plain`/`rich` token sets as variants, so
 * both families carry the same `container.*` tail and one case entry cannot
 * separate them: the rich container tokens are placed on the rich case and the
 * plain ones are listed as manual. The shared property table has no rules for
 * `supporting-text.*`, `subhead.*`, `action.*`, `padding.*`, `gap.*` or the
 * min/max box tails either, so the rest of the page is manual by design.
 */
const tables: ComponentTables = {
  parts: {
    container: "surface",
  },
  cases: [
    { match: { state: "rest" }, fixtureCase: "rich/short/light" },
  ],
  manual: [
    { suffix: "md.comp.plain-tooltip.container.color", reason: "the core does not read plain/rich as variants; the rich case measures the rich container, so the plain tone waits for a variant alias" },
    { suffix: "md.comp.plain-tooltip.container.shape", reason: "the core does not read plain/rich as variants; the rich case measures the rich container, so the plain shape waits for a variant alias" },
  ],
};

export default tables;
