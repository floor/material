import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.extended-fab\.branded\./,
      key: "extended-fab/branded",
      issue: 1126,
    },
  ],
};
