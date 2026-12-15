import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.loading-indicator\.container\.color$/,
      key: "loading-indicator/default-container-paint",
      issue: 1150,
    },
  ],
};
