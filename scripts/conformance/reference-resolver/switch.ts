import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  acceptedDeviations: [
    {
      pattern: /^md\.comp\.switch\.handle\.(?:height|width)$/,
      key: "switch/handle-size-legacy",
      issue: 1780,
      reason: "Owner decision of 2026-12-15 (the \"yes to all\" for the switch handle): the handle follows the M3 Switch page's per-state sizes of 16dp unselected, 24dp selected or with icon, and 28dp pressed (https://m3.material.io/components/switch/specs, read 2026-12-15) over the state-free 20dp catalogue token; all state-specific rows match and no 20dp handle state exists. Recorded in #1780.",
    },
  ],
};
