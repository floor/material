import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.app-bar\.(?:small|medium|large)\.subtitle\.font$/,
      key: "app-bar/subtitle",
      issue: 1236,
    },
  ],
};
