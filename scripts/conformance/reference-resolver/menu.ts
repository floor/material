import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.menus\.horizontal\./,
      key: "menu/horizontal",
      issue: 1134,
    },
  ],
};
