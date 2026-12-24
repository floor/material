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
    { suffix: "container-3-digits.min-width", reason: "Reference conflict recorded: the pinned md.comp.scroll-field.container-3-digits.min-width token is 120dp on https://m3.material.io/components/scroll-fields/specs (Tokens & specs, read 2026-12-06; live re-read 2026-12-22, TOKEN_TABLE snapshot 2026-12-17_12-20-16), while the same site's Guidelines say Medium (3 digits) 144dp on https://m3.material.io/components/scroll-fields/guidelines (read 2026-12-22). The component follows the specs token 120dp; the measured value stays 120px." },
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
