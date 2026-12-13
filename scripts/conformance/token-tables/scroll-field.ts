import type { ComponentTables } from "../token-tables";

/**
 * The library exposes no scrollable-field component and the matrix has no
 * scroll-field fixture, so nothing on this page can be measured yet. The
 * table keeps the mapping empty and records the parseable tails as manual
 * with the missing-fixture reason; the rest fall to the shared table's rules.
 */
const tables: ComponentTables = {
  parts: {},
  cases: [],
  manual: [
    { suffix: "hovered.state-layer.opacity", reason: "No scroll-field fixture, and the library exposes no scrollable field: there is no element to measure." },
    { suffix: "container.shape", reason: "No scroll-field fixture, and the library exposes no scrollable field: there is no element to measure." },
    { suffix: "container.height", reason: "No scroll-field fixture, and the library exposes no scrollable field: there is no element to measure." },
    { suffix: "state-layer.color", reason: "No scroll-field fixture, and the library exposes no scrollable field: there is no element to measure." },
    { suffix: "container.color", reason: "No scroll-field fixture, and the library exposes no scrollable field: there is no element to measure." },
    { suffix: "container.disabled.opacity", reason: "No scroll-field fixture, and the library exposes no scrollable field: there is no element to measure." },
    { suffix: "focused.indicator.color", reason: "No scroll-field fixture, and the library exposes no scrollable field: there is no element to measure." },
    { suffix: "focused.indicator.thickness", reason: "No scroll-field fixture, and the library exposes no scrollable field: there is no element to measure." },
    { suffix: "focused.state-layer.opacity", reason: "No scroll-field fixture, and the library exposes no scrollable field: there is no element to measure." },
  ],
};

export default tables;
