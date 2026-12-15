import type { ComponentRules } from "../reference-resolver";

export const rules: ComponentRules = {
  acceptedDeviations: [
    {
      pattern: /^md\.comp\.switch\.handle\.(?:height|width)$/,
      key: "switch/handle-size-legacy",
      issue: 1780,
      reason: "Accepted deviation: the state-free 20dp catalogue token conflicts with M3 Switch Measurements (https://m3.material.io/components/switch/specs, read 2026-12-15) and Compose SwitchTokens.kt at pin 08ec699d: the handle is 16dp unselected, 24dp selected or with icon, and 28dp pressed, all matching their own state-specific rows; no 20dp handle state exists.",
    },
  ],
};
