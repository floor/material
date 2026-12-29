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

export interface GateStepMatchContext {
  /** Log `Next:` SHA for `{next}` prefix placeholders and the commit-messages base argument. */
  next?: string;
  /** Log `Head:` SHA for `{head}` prefix placeholders. */
  head?: string;
  /** Exact allowed env-prefix templates for this check from `scripts/gate-full-steps.json`. */
  prefixes?: readonly string[];
}

const RELEASE_TAG_PATTERN = "v\\d+\\.\\d+\\.\\d+";

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const prefixTemplateMatches = (template: string, command: string, context: GateStepMatchContext): boolean => {
  const parts = template.split(/(\{next\}|\{head\}|\{release-tag\})/);
  let pattern = "";
  for (const part of parts) {
    if (part === "{next}") {
      if (!context.next) return false;
      pattern += escapeRegExp(context.next);
    } else if (part === "{head}") {
      if (!context.head) return false;
      pattern += escapeRegExp(context.head);
    } else if (part === "{release-tag}") {
      pattern += RELEASE_TAG_PATTERN;
    } else {
      pattern += escapeRegExp(part);
    }
  }
  return new RegExp(`^${pattern}$`).test(command);
};

/**
 * Shared matching rule for recorded gate-log commands against a step 1-4 check.
 * Exact commands always match. Environment prefixes are NOT stripped generally:
 * only a closed list of exact prefix templates per check (from
 * `scripts/gate-full-steps.json`) may precede the exact command; `{next}` and
 * `{head}` must equal the log's own Next and Head, and `{release-tag}` must be
 * a release tag. `commit-messages:check <base>` must use the log's Next.
 */
export const commandMatchesGateStep = (
  command: string,
  stepCheck: string,
  context: GateStepMatchContext = {},
): boolean => {
  const trimmed = command.trim();
  if (stepCheck === "bun test") {
    return trimmed === "bun test" || trimmed === "bun test --isolate";
  }
  if (stepCheck.startsWith("bun ")) {
    return trimmed === stepCheck;
  }
  const base = `bun run ${stepCheck}`;
  if (trimmed === base) return true;
  if (stepCheck === "commit-messages:check") {
    const match = /^bun run commit-messages:check\s+([0-9a-f]{7,40})$/.exec(trimmed);
    return Boolean(match && context.next && match[1] === context.next);
  }
  for (const template of context.prefixes ?? []) {
    if (prefixTemplateMatches(`${template} ${base}`, trimmed, context)) return true;
  }
  return false;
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
