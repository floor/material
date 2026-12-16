import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  notMeasurable: [
    {
      pattern: /^md\.comp\.carousel-item\.container\.shadow-color$/,
      reason: "The carousel item at rest paints a surface fill with Level0 and no elevation shadow paint (src/styles/components/_carousel.scss).",
    },
  ],
};
