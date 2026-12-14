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
    {
      pattern: /^md\.comp\.slider\.(?:with-tick-marks\.|label\.(?:container\.|label-text\.(?!type$))|handle\.(?:elevation|shadow-color)$)/,
      key: "slider/baseline",
      issue: 1680,
      reason: "Pre-Expressive Material 3 baseline slider (28dp Primary teardrop label, 2dp 0.38-opacity tick marks, elevated circular handle) is not implemented; the library implements the Material 3 Expressive slider.",
    },
  ],
};
