import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  missingVariants: [
    {
      pattern: /^md\.comp\.(?:filled|outlined|elevated)-card\.icon\.size$/,
      key: "card/owned-icon",
      issue: 1378,
      reason: "Card paints no token-sized icon of its own. Header and footer actions append caller-supplied content (src/components/card/content.ts:187–197 and 257–267).",
    },
    {
      pattern: /^md\.comp\.(?:elevated|filled|outlined)-card\.icon\.color$/,
      key: "card/icon",
      issue: 1155,
    },
  ],
};
