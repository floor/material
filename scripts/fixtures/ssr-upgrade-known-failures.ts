type Direction = "ltr" | "rtl";
type Engine = "chromium" | "webkit";

interface KnownUpgradeFailure {
  issue: string;
  mode: "geometry" | "preupgrade";
  component: string;
  name: string;
  samples: readonly `${Direction}/${Engine}`[];
  findings: readonly string[];
}

// Match the complete diagnostic list so new regressions on an already-red
// fixture still fail CI. A passing row must also remove its entry.
export const knownUpgradeFailures: readonly KnownUpgradeFailure[] = [];
