// scripts/ci-check-plan.ts
//
// Shared command formatting, comparison normalization, and script-file check
// resolution across `scripts/guard-checks.ts`, `scripts/ci-checks.ts`,
// `scripts/gate-log.ts`, and `scripts/merge-evidence.ts` (#2171).
// Pure TypeScript with zero `node_modules` or filesystem dependencies so
// `merge-evidence.yml` can run it directly under `bun --no-install`.

export interface CheckComparison {
  base: string;
  branch: string;
  head: string;
}

const COMPARISON_BOUND_CHECKS: ReadonlySet<string> = new Set([
  "commit-messages:check",
  "changelog:check",
  "matrix:check",
  "bottom-app-bar-toolbar:check",
  "tokens:catalogue:check",
]);

const ENV_PREFIX_RE = /^(?:[A-Z_][A-Z0-9_]*=\S+\s+)*/;

/**
 * Shared matching rule for recorded gate-log commands against a step 1-4 check
 * (accepts env-prefixed forms such as `MTRL_SIZE_TAG=... bun run size:report`,
 * comparison-bound `changelog:check` / `commit-messages:check <sha>`, and both
 * `bun test` and `bun test --isolate`).
 */
export const commandMatchesGateStep = (command: string, stepCheck: string): boolean => {
  const normalized = command.trim().replace(ENV_PREFIX_RE, "");
  if (stepCheck === "bun test") {
    return normalized === "bun test" || normalized === "bun test --isolate";
  }
  if (stepCheck.startsWith("bun ")) {
    return normalized === stepCheck;
  }
  if (stepCheck === "commit-messages:check") {
    return normalized === "bun run commit-messages:check" || /^bun run commit-messages:check\s+[0-9a-f]{7,40}$/.test(normalized);
  }
  return normalized === `bun run ${stepCheck}`;
};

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
  if (!comparison || !COMPARISON_BOUND_CHECKS.has(check)) return check;
  return formatCheckCommand(check, comparison);
};

/**
 * Format an ordered list of selected check picks into their exact runnable
 * commands (prefixes included) for a verified `(base, branch, head)`.
 */
export const formatPlanCommands = (
  picks: readonly string[],
  comparison: CheckComparison,
): string[] => {
  const resolved: CheckComparison = { ...comparison, branch: comparison.branch || "next" };
  return picks.map((pick) => formatCheckCommand(pick, resolved));
};

/**
 * Normalize an expected job command when verifying a gate log against a
 * caller-supplied trusted comparison ref:
 * - fills an empty `CHANGELOG_BASE_REF= ` with `comparison.branch || "next"`;
 * - upgrades a bare comparison-bound command (e.g. `bun run matrix:check` or
 *   `bun run bottom-app-bar-toolbar:check`) to its canonical `formatCheckCommand`
 *   form so a log recording `MATRIX_BASE_SHA=<base> bun run matrix:check`
 *   matches while a wrong SHA is still rejected.
 *
 * When `comparison` is omitted, bare comparison-bound commands are NEVER
 * rewritten from untrusted log headers.
 */
export const normalizeExpectedCommand = (
  check: string,
  command: string,
  comparison?: CheckComparison,
): string => {
  if (!comparison) {
    return command.replace("CHANGELOG_BASE_REF= ", "CHANGELOG_BASE_REF=next ");
  }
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

/**
 * Find every `:check` (or explicitly known) package.json script whose command
 * tokens reference `file` (e.g. `browser-checks/tooltip-rtl.pw.ts` ->
 * `tooltip-rtl:check`). Pure and dependency-free for `merge-evidence.ts`.
 */
export const checksReferencingFile = (
  file: string,
  scripts: Readonly<Record<string, string>>,
  knownChecks?: ReadonlySet<string>,
): string[] => {
  const out: string[] = [];
  for (const [name, cmd] of Object.entries(scripts)) {
    if (!name.endsWith(":check") && !knownChecks?.has(name)) continue;
    const tokens = cmd.split(/[\s"'`]+/).map((token) => token.replace(/^\.\//, ""));
    if (tokens.includes(file)) out.push(name);
  }
  return out.sort();
};

/**
 * Files that require `matrix:check` (and `matrix:provenance`) in both
 * `scripts/guard-checks.ts` and `scripts/merge-evidence.ts`.
 */
export const isMatrixInputFile = (file: string, matrixInputs?: ReadonlySet<string>): boolean =>
  file.startsWith("src/") ||
  file.startsWith("conformance/") ||
  file.startsWith("scripts/conformance/") ||
  Boolean(matrixInputs?.has(file));
