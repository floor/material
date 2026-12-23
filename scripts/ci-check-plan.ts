// scripts/ci-check-plan.ts
//
// Shared command formatting and normalization for check selection across
// `scripts/guard-checks.ts`, `scripts/ci-checks.ts`, `scripts/gate-log.ts`,
// and `scripts/merge-evidence.ts` (#2171).

export interface CheckComparison {
  base: string;
  branch: string;
  head: string;
}

/**
 * Format a check identifier into its canonical runnable command, binding
 * comparison inputs (`MATRIX_BASE_SHA`, `PROTOTYPE_BASE_SHA`, `CHANGELOG_*`,
 * `MTRL_CATALOGUE_COMMIT`, `commit-messages:check <base>`) in one place.
 */
export const formatCheckCommand = (check: string, comparison?: CheckComparison): string => {
  if (comparison) {
    if (check === "commit-messages:check") {
      return `bun run ${check} ${comparison.base}`;
    }
    if (check === "changelog:check") {
      return `CHANGELOG_BASE=${comparison.base} CHANGELOG_BASE_REF=${comparison.branch} CHANGELOG_HEAD=${comparison.head} bun run ${check}`;
    }
    if (check === "matrix:check") {
      return `MATRIX_BASE_SHA=${comparison.base} bun run ${check}`;
    }
    if (check === "bottom-app-bar-toolbar:check") {
      return `PROTOTYPE_BASE_SHA=${comparison.base} bun run ${check}`;
    }
    if (check === "tokens:catalogue:check") {
      return `MTRL_CATALOGUE_COMMIT=${comparison.head} bun run ${check}`;
    }
  }
  return check.startsWith("bun ") ? check : `bun run ${check}`;
};

/**
 * Print-form command used by `guard-checks.ts` human output: comparison-bound
 * checks expand to their full runnable command; plain script names stay bare.
 */
export const formatGuardCheckLabel = (check: string, comparison?: CheckComparison): string => {
  if (!comparison) return check;
  if (
    check === "commit-messages:check" ||
    check === "changelog:check" ||
    check === "matrix:check" ||
    check === "bottom-app-bar-toolbar:check" ||
    check === "tokens:catalogue:check"
  ) {
    return formatCheckCommand(check, comparison);
  }
  return check;
};

const COMPARISON_BOUND_CHECKS: ReadonlySet<string> = new Set([
  "commit-messages:check",
  "changelog:check",
  "matrix:check",
  "bottom-app-bar-toolbar:check",
  "tokens:catalogue:check",
]);

/**
 * Normalize an expected job command when verifying a gate log against a known
 * comparison ref:
 * - fills an empty `CHANGELOG_BASE_REF= ` with `comparison.branch || "next"`;
 * - upgrades a bare comparison-bound command (e.g. `bun run matrix:check` or
 *   `bun run bottom-app-bar-toolbar:check`) to its canonical `formatCheckCommand`
 *   form so a log recording `MATRIX_BASE_SHA=<base> bun run matrix:check`
 *   matches while a wrong SHA is still rejected.
 */
export const normalizeExpectedCommand = (
  check: string,
  command: string,
  comparison?: CheckComparison,
): string => {
  if (!comparison) return command;
  const branch = comparison.branch || "next";
  const resolvedComparison: CheckComparison = { ...comparison, branch };
  if (COMPARISON_BOUND_CHECKS.has(check)) {
    const bare = `bun run ${check}`;
    if (command === check || command === bare) {
      return formatCheckCommand(check, resolvedComparison);
    }
  }
  return command.replace("CHANGELOG_BASE_REF= ", `CHANGELOG_BASE_REF=${branch} `);
};
