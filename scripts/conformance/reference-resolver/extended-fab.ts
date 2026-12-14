import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.extended-fab\.branded\./,
      key: "extended-fab/branded",
      issue: 1126,
    },
    {
      pattern: /^md\.comp\.extended-fab\.(?:icon-label-space|trailing-space|label-text|(?:primary|secondary|tertiary)\.label-text\.(?:font|size|line-height|tracking))$/,
      key: "extended-fab/baseline",
      issue: 1671,
      reason: "The library implements M3 Expressive small, medium and large extended FABs (TitleMedium, 16dp padding, 8dp gap), not the deprecated baseline extended FAB (LabelLarge, 20dp trailing padding, 12dp gap; https://m3.material.io/components/extended-fab/specs, read 2026-12-13).",
    },
  ],
};
