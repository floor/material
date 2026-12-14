import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.sheet\.side\.detached\.container\.shape$/,
      key: "side-sheet/detached",
      issue: 1237,
    },
    {
      pattern: /^md\.comp\.sheet\.side\.docked\.divider\.color$/,
      key: "side-sheet/docked-divider",
      issue: 1379,
      reason: "The docked side sheet does not paint a divider.",
    },
  ],
};
