import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.sheet\.side\.detached\.container\.shape$/,
      key: "side-sheet/detached",
      issue: 1237,
    },
  ],
};
