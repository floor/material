import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.navigation-drawer\.bottom\.container\.shape$/,
      key: "navigation-drawer/bottom",
      issue: 1161,
    },
  ],
};
