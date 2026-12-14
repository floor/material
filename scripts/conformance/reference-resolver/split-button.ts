import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  notApplicableByPage: [
    {
      cataloguePage: "split-button",
      pattern: /^md\.comp\.button\.[^.]+\.(?:selected|unselected)\./,
      reason: "Not applicable to split button: unlike toggle buttons, the split button color doesn't change when selected; only a state layer is applied (https://m3.material.io/components/split-button/specs, read 2026-12-09).",
    },
  ],
};
