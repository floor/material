import type { ComponentTables } from "../token-tables";

/**
 * Scroll field. The component and its matrix fixture exist; these tokens are
 * measured by the hand probes in the timepicker fixture (input/scroll and the
 * standalone scroll-field cases), so the table records only the conflicts and
 * token-level exceptions that the generated rows cannot express.
 */
const manualReason = "Measured by the hand probe in the timepicker fixture; kept manual here to avoid a duplicate generated row.";

const tables: ComponentTables = {
  parts: {},
  cases: [],
  declared: [
    { suffix: "container.height", reason: "The pinned md.comp.scroll-field.container.height token is 200dp, while the component keeps the Specs 120dp minimum measured by timepicker/probe/scroll-field/container-height (120px). The conflict is recorded here and the measured value stays 120." },
  ],
  manual: [
    { suffix: "hovered.state-layer.opacity", reason: manualReason },
    { suffix: "container.shape", reason: manualReason },
    { suffix: "state-layer.color", reason: manualReason },
    { suffix: "container.color", reason: manualReason },
    { suffix: "container.disabled.opacity", reason: manualReason },
    { suffix: "focused.indicator.color", reason: manualReason },
    { suffix: "focused.indicator.thickness", reason: manualReason },
    { suffix: "focused.state-layer.opacity", reason: manualReason },
  ],
};

export default tables;
