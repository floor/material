import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.menus\.horizontal\./,
      key: "menu/horizontal",
      issue: 1134,
    },
    {
      pattern: /^md\.comp\.menus\.(?:[\w-]+\.)*icon-button\./,
      key: "menu/owned-icon-button",
      issue: 1135,
    },
    {
      pattern: /^(?:md\.comp\.menus\.(?:[\w-]+\.)*menu-item\.(?:[\w-]+\.)*trailing-icon\.|md\.comp\.menu\.list-item\.with-trailing-icon\.)/,
      key: "menu/trailing-icon-slot",
      issue: 1136,
    },
    {
      pattern: /^md\.comp\.menus\.(?:standard|vibrant)\.section-label-text\.color$/,
      key: "menu/section-label",
      issue: 1383,
      reason: "The menu has no section-label element.",
    },
  ],
};
