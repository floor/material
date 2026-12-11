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
  ],
};

export default tables;
