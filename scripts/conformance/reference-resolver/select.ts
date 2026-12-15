import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.(?:outlined|filled)-select\.text-field\.(?:error\.)?(?:hover\.|focus\.|disabled\.)?leading-icon\.(?:color|opacity|size)$/,
      key: "select/leading-icon",
      issue: 1168,
    },
    {
      pattern: /^md\.comp\.(?:filled|outlined)-select\.menu\.list-item\.with-trailing-icon\.trailing-icon\.(?:color|size)$/,
      key: "select/menu-trailing-icon",
      issue: 1334,
    },
  ],
};
