import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.fab\.branded\./,
      key: "fab/branded",
      issue: 1125,
    },
    {
      pattern: /^md\.comp\.fab\.small\./,
      key: "fab/small",
      issue: 1662,
      reason: "3.0.0 removed the 40dp small FAB size (deprecated in M3 Expressive: \"Small FAB — Not recommended. Use a larger size\", https://m3.material.io/components/floating-action-button/specs, read 2026-12-13).",
    },
  ],
};
