import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.carousel-item\.(?:hover|focus|pressed)\.state-layer\.(?:color|opacity)$/,
      key: "carousel/item-state-layer",
      issue: 1146,
    },
    {
      pattern: /^md\.comp\.carousel-item\.disabled\.container\.(?:color|elevation|opacity)$/,
      key: "carousel/disabled-item",
      issue: 1147,
    },
    {
      pattern: /^md\.comp\.carousel-item\.with-outline\.(?:(?:disabled\.)?outline\.opacity|(?:(?:disabled|pressed|focus|hover)\.)?outline\.color|outline\.width)$/,
      key: "carousel/outlined-item",
      issue: 1148,
    },
  ],
};
