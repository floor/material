import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.slider\.(?:disabled\.)?(?:stop-indicator\.color-selected|active\.stop-indicator\.container\.(?:color|opacity))$/,
      key: "slider/active-stop-indicator",
      issue: 1166,
    },
    {
      pattern: /^md\.comp\.slider\.with-overlap\.handle\.outline\.(?:width|color)$/,
      key: "slider/overlap-handle-outline",
      issue: 1167,
    },
  ],
};
