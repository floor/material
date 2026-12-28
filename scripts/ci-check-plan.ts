// scripts/ci-check-plan.ts
//
// Shared command formatting, comparison normalization, and script-file check
// resolution across `scripts/guard-checks.ts`, `scripts/ci-checks.ts`,
// `scripts/gate-log.ts`, and `scripts/merge-evidence.ts` (#2171).
// Pure TypeScript with zero `node_modules` or filesystem dependencies so
// `merge-evidence.yml` can run it directly under `bun --no-install`.

export const CLOSED_CHECK_FILES = {
  settings: [
    ".github/repository-settings.json",
    ".github/repository-settings.md",
    ".github/workflows/repository-settings.yml",
    "scripts/repository-settings.ts",
    "test/build/repository-settings.test.ts",
    "test/build/workflow-triggers.test.ts",
  ],
  export: [
    "scripts/conformance/md3io/export-families.py",
    "scripts/conformance/md3io/export_totals.py",
    "scripts/conformance/md3io/generator_guard.py",
    "test/build/conformance-export.test.ts",
    "test/scripts/md3io-export-fault.test.ts",
    "test/scripts/md3io-export-totals.test.ts",
  ],
} as const;

const closedCheckPaths = new Set<string>([...CLOSED_CHECK_FILES.settings, ...CLOSED_CHECK_FILES.export]);
export const CLOSED_FILE_MATRIX_CHECKS = ["matrix:check", "matrix:variants:check"] as const;

export function closedCheckScope(files: readonly string[]): "only" | "mixed" | undefined {
  if (!files.some(file => closedCheckPaths.has(file))) return undefined;
  return files.every(file => closedCheckPaths.has(file)) ? "only" : "mixed";
}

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

/** Changes to any of these inputs must retain the trusted base's selection. */
export const isGateSelectorFile = (file: string): boolean =>
  file === "package.json"
  || file === "scripts/guard-checks.ts"
  || file === "scripts/package-job-checks.ts"
  || file === "scripts/ci-checks.ts"
  || file === "scripts/merge-evidence.ts"
  || file === "scripts/ci-check-plan.ts"
  || file === "scripts/ci-command-coverage.ts"
  || file === "scripts/gate-log.ts"
  || file === "scripts/release-scope.ts"
  || file.startsWith("scripts/ci-checks/");

/** A candidate script map can add checks to the trusted base's inventory. */
export const unionCheckScripts = (
  baseScripts?: Readonly<Record<string, string>>,
  headScripts?: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> | undefined =>
  baseScripts ? { ...baseScripts, ...headScripts } : headScripts;

/** Existing script names whose definition changed in the candidate. */
export function changedCheckDefinitions(
  base?: Readonly<Record<string, string>>,
  head?: Readonly<Record<string, string>>,
): string[] {
  return base && head ? Object.keys(base).filter(name =>
    /^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(name) && Object.hasOwn(head, name) && base[name] !== head[name],
  ).sort() : [];
}

/** The lane accepts plain selector commands and comparison-bound jobs need their exact inputs. */
export function laneCommands(picks: readonly string[], comparison: CheckComparison): string[] {
  return [...new Set(picks.flatMap(check => [
    formatCheckCommand(check, comparison),
    formatCheckCommand(check),
  ]))];
}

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
