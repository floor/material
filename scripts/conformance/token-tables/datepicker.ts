import type { ComponentTables } from "../token-tables";

const surfaceFamilies = [
  ["date-picker.docked", "docked"],
  ["date-picker.modal", "modal"],
  ["date-input.modal", "modal-input"],
] as const;

const tables: ComponentTables = {
  parts: { container: "surface" },
  cases: [
    { match: { variant: "docked" }, fixtureCase: "docked/single/day/light" },
    { match: { variant: "modal" }, fixtureCase: "modal/single/day/light" },
    { match: { variant: "modal-input" }, fixtureCase: "modal-input/single/day/light" },
  ],
  manual: [
    ...surfaceFamilies.flatMap(([family, variant]) =>
      ["color", "elevation", "height", "shape", "width"].map(property => ({
        suffix: `md.comp.${family}.container.${property}`,
        reason: `Needs the shared ${family} → ${variant} family rule before applying container.${property} to surface. The approved rows already measure it.`,
      })),
    ),
    { suffix: "type", reason: "The pinned date picker type entries have no comparison value. Their individual typography metrics remain distinct tokens." },
    { suffix: "surface-tint-layer.color", reason: "The fixture reads the completed surface paint without isolating an elevation tint layer." },
    { suffix: "range-selection.active-indicator.container.color", reason: "Range fill is painted on the range pseudo-elements. The approved indicator row reads that paint separately." },
    ...["shape", "height", "width"].map(property => ({
      suffix: `state-layer.${property}`,
      reason: `Needs the shared nested state-layer.${property} rule on dayLayer or yearLayer, which measures the pseudo-element separately from the cell.`,
    })),
    ...["color", "width"].map(property => ({
      suffix: `date.today.container.outline.${property}`,
      reason: `Needs the shared date.today route to todayInk with outline.${property}. The approved rows already measure the ink pseudo-element.`,
    })),
  ],
};

export default tables;
