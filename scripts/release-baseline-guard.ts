// scripts/release-baseline-guard.ts
//
// sass-config-release-baseline.json is release-owned: release preparation,
// backport and the forward merge refresh it; ordinary pull requests must not
// edit it. This check reads the changed path's commits and the PR branch.
export const RELEASE_BASELINE_PATH = "scripts/fixtures/sass-config-release-baseline.json";

export const RELEASE_BASELINE_EDIT_REFUSAL =
  "scripts/fixtures/sass-config-release-baseline.json is release-owned; only release preparation, backport and the forward merge may edit it.";

const RELEASE_BRANCH = /^(?:refs\/heads\/)?release\/\d+\.\d+\.\d+$/;
const FORWARD_MERGE_BRANCH = /^(?:refs\/heads\/)?forward-merge\/v\d+\.\d+\.\d+$/;
const ALLOWED_SUBJECTS: readonly RegExp[] = [
  /^release: bump material to \d+\.\d+\.\d+(?:-next\.\d+)?$/,
  /^chore\(release\): \d+\.\d+\.\d+$/,
  /^chore\(release\): forward-merge v\d+\.\d+\.\d+ from main into next$/,
  /^chore\(conformance\): refresh generated files after backport$/,
];

export function releaseBaselineEditRefusal(input: {
  readonly branch: string;
  readonly commitSubjects: readonly string[];
}): string | null {
  const branch = input.branch.trim();
  if (RELEASE_BRANCH.test(branch) || FORWARD_MERGE_BRANCH.test(branch)) return null;
  const subjects = input.commitSubjects.map(subject => subject.trim()).filter(Boolean);
  if (subjects.length > 0 && subjects.every(subject => ALLOWED_SUBJECTS.some(pattern => pattern.test(subject)))) return null;
  return RELEASE_BASELINE_EDIT_REFUSAL;
}
