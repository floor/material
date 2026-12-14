import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  superseded: [
    {
      prefix: "md.comp.navigation-rail.",
      replacement: "md.comp.nav-rail",
    },
  ],
  missingVariants: [
    {
      pattern: /^md\.comp\.nav-rail\.collapsed\.narrow\.container\.width$/,
      key: "navigation-rail/narrow",
      issue: 1162,
    },
    {
      pattern: /^md\.comp\.nav-rail\.item\.active-indicator\.trailing-space$/,
      key: "navigation-rail/content-width-indicator",
      issue: 1163,
    },
  ],
};
