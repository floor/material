import type { ComponentTables } from "../token-tables";

const tables: ComponentTables = {
  parts: { container: "surface" },
  cases: [
    { match: { variant: "docked" }, fixtureCase: "docked/single/day/light" },
    { match: { variant: "modal" }, fixtureCase: "modal/single/day/light" },
    { match: { variant: "modal-input" }, fixtureCase: "modal-input/single/day/light" },
  ],
  manual: [
    { suffix: "surface-tint-layer.color", reason: "The fixture reads the completed surface paint without isolating an elevation tint layer." },
    { suffix: "range-selection.active-indicator.container.color", reason: "Range fill is painted on the range pseudo-elements. The approved indicator row reads that paint separately." },
    { suffix: "state-layer.shape", reason: "Calendar interaction layers are pseudo-elements. Their corners need a layer probe rather than the day button's corner." },
    { suffix: "state-layer.height", reason: "The calendar interaction layer uses a pseudo-element. Its rendered size is separate from the day button's box." },
    { suffix: "state-layer.width", reason: "The calendar interaction layer uses a pseudo-element. Its rendered size is separate from the day button's box." },
  ],
};

export default tables;
