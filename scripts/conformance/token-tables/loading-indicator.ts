import type { ComponentTables } from "../token-tables";

const tables: ComponentTables = {
  parts: { container: "root" },
  cases: [{ match: {}, fixtureCase: "default/indeterminate/light" }],
  approved: {
    "md.comp.loading-indicator.container.height": "loading-indicator/container-height",
    "md.comp.loading-indicator.container.width": "loading-indicator/container-width",
    "md.comp.loading-indicator.contained.container.color": "loading-indicator/m3/loading-indicator/contained/container/color",
  },
  manual: [
    { suffix: "md.comp.loading-indicator.container.color", reason: "The uncontained indicator has a transparent wrapper. The pinned color has no painted surface in this case." },
    { suffix: "active-indicator.color", reason: "The indicator is painted into the canvas. Its resolved color needs a bitmap paint probe." },
    { suffix: "active-indicator.size", reason: "The active shape morphs on the canvas. The frame probe measures its painted span, independently of the wrapper size." },
  ],
};

export default tables;
