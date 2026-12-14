import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.rich-tooltip\.subhead\./,
      key: "tooltip/subhead",
      issue: 1158,
    },
    {
      pattern: /^md\.comp\.rich-tooltip\.action\./,
      key: "tooltip/action",
      issue: 1159,
    },
  ],
  noValue: [
    {
      pattern: /^md\.comp\.rich-tooltip\.(?:supporting-text|subhead|action\.label-text)\.type$/,
      whenNull: true,
      reason: "Composite typography token has no resolved M3 typescale value.",
    },
  ],
};
