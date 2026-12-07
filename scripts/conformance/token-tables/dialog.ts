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
      reason: `Needs a shared full-screen-dialog → fullscreen family rule before applying container.${property} to dialog in 360/fullscreen/light/rest.`,
    })),
    { suffix: "type", reason: "The pinned dialog type entries have no comparison value. Their individual typography metrics remain distinct tokens." },
    ...["color", "font", "size", "weight", "line-height", "tracking"].map(property => ({
      suffix: `md.comp.dialog.subhead.${property}`,
      reason: `Needs the 900/medium/light/subhead fixture case from ba0bfdbd1 and a shared subhead.${property} property route.`,
    })),
    { suffix: "with-divider.divider.color", reason: "Needs a shared with-divider.divider route to the divider background. The basic case with the divider is 900/medium/light/rest." },
    { suffix: "md.comp.full-screen-dialog.with-divider.divider.height", reason: "Needs a shared full-screen-dialog family rule and a with-divider.divider route to the divider height." },
    { suffix: "header.icon.size", reason: "Needs a shared full-screen header.icon route to closeIcon in 360/fullscreen/light/rest. The approved color row already measures this icon." },
    { suffix: "with-icon.icon.color", reason: "The basic dialog fixture does not mount a leading icon." },
    { suffix: "with-icon.icon.size", reason: "The basic dialog fixture does not mount a leading icon." },
    { suffix: "on-scroll.container.elevation", reason: "The full-screen fixture does not measure a settled scrolled action bar or header." },
    { suffix: "on-scroll.container.color", reason: "The full-screen fixture does not measure a settled scrolled header." },
  ],
};

export default tables;
