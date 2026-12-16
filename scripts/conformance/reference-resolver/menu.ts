import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.menus\.(?:standard|vibrant)\.section-label-text\.color$/,
      key: "menu/section-label",
      issue: 1383,
      reason: "The menu has no section-label element.",
    },
  ],
};
