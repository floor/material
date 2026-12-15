import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  notApplicableByPage: [
    {
      cataloguePage: "time-pickers",
      pattern: /^md\.comp\.time-picker\.clock-dial\.(?:shape|color)\.ignore$/,
      reason: "Not applicable: M3 spec table marks these two clock-dial entries .ignore (https://m3.material.io/components/time-pickers/specs, read 2026-12-06).",
    },
  ],
  missingVariants: [
    {
      pattern: /^md\.comp\.time-pickers\.(?:dial\.(?!selector\.transition$)|inline\.(?:scroll-field\.items\.gap$|period-selector\.(?:width|selected\.shape)$))/,
      key: "time-pickers/expressive-dial-layout",
      issue: 1318,
    },
  ],
};
