import type { ComponentTables } from "../token-tables";

const tables: ComponentTables = {
  parts: { container: "dialog" },
  cases: [{ match: {}, fixtureCase: "900/medium/light/basic-geometry" }],
  approved: {
    "md.comp.dialog.container.color": "dialog/colour/basic",
    "md.comp.dialog.container.shape": "dialog/corner/basic",
    "md.comp.dialog.supporting-text.tracking": "dialog/body-tracking/basic",
    "md.comp.dialog.with-divider.divider.height": "dialog/divider-height/basic",
    "md.comp.full-screen-dialog.header.icon.color": "dialog/close-icon-colour/full-screen/rest",
  },
  manual: [
    ...["color", "elevation", "shape"].map(property => ({
      suffix: `md.comp.full-screen-dialog.container.${property}`,
      reason: "The full-screen dialog needs its own case. The shared parser currently gives both dialog token families the same container match.",
    })),
    { suffix: "with-icon.icon.color", reason: "The basic dialog fixture does not mount a leading icon." },
    { suffix: "with-icon.icon.size", reason: "The basic dialog fixture does not mount a leading icon." },
    { suffix: "on-scroll.container.elevation", reason: "The full-screen fixture does not measure a settled scrolled action bar or header." },
    { suffix: "on-scroll.container.color", reason: "The full-screen fixture does not measure a settled scrolled header." },
  ],
};

export default tables;
