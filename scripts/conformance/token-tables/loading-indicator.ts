import type { ComponentTables } from "../token-tables";

const tables: ComponentTables = {
  parts: { container: "root" },
  cases: [{ match: {}, fixtureCase: "default/indeterminate/light" }],
  approved: {
    "md.comp.loading-indicator.container.height": "loading-indicator/container-height",
    "md.comp.loading-indicator.container.width": "loading-indicator/container-width",
    "md.comp.loading-indicator.contained.container.color": "loading-indicator/m3/loading-indicator/contained/container/color",
  },
  declared: [
    { suffix: "md.comp.loading-indicator.container.color", reason: "The default indicator paints no separate container (m3.material.io/components/loading-indicator/guidelines, read 2026-12-20); the catalogue token has no painted surface in the default case and no paint is added." },
  ],
};

export default tables;
