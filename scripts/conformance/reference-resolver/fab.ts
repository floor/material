import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.fab\.branded\./,
      key: "fab/branded",
      issue: 1125,
    },
  ],
};
