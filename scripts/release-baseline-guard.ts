// scripts/release-baseline-guard.ts
//
// sass-config-release-baseline.json is release-owned: release preparation,
// backport and the forward merge refresh it; ordinary pull requests must not
// edit it. The decision is the PR branch alone: release/X.Y.Z and
// forward-merge/vX.Y.Z are the release workflows; a backport runs on a release
// branch. Commit subjects are not inspected.
export const RELEASE_BASELINE_PATH = "scripts/fixtures/sass-config-release-baseline.json";

export const RELEASE_BASELINE_EDIT_REFUSAL =
  "scripts/fixtures/sass-config-release-baseline.json is release-owned; only release preparation, backport and the forward merge may edit it.";

const RELEASE_BRANCH = /^(?:refs\/heads\/)?release\/\d+\.\d+\.\d+$/;
const FORWARD_MERGE_BRANCH = /^(?:refs\/heads\/)?forward-merge\/v\d+\.\d+\.\d+$/;

export function releaseBaselineEditRefusal(branch: string): string | null {
  const name = branch.trim();
  if (RELEASE_BRANCH.test(name) || FORWARD_MERGE_BRANCH.test(name)) return null;
  return RELEASE_BASELINE_EDIT_REFUSAL;
}
