import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  noValue: [
    {
      pattern: /^md\.comp\.rich-tooltip\.(?:supporting-text|subhead|action\.label-text)\.type$/,
      whenNull: true,
      reason: "Composite typography token has no resolved M3 typescale value.",
    },
  ],
};
