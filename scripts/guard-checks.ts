// scripts/guard-checks.ts
//
// Selects the checks a merge guard must run for a git diff (`<base> <head>` or
// `<base>..<head>`), one per line with its reason. Builds from what the
// repository already knows:
// - scripts/ci-checks.ts (GROUPS, hostGroups, SMOKE, and the components-built-on
//   rule) and the per-component check manifests scripts/ci-checks/<component>.json;
// - shared/wide changes -> the core set (hostGroups + SMOKE, 34 checks), plus
//   for shared style partials the checks of components whose stylesheets import
//   the changed partial;
// - guard-only slow-check filtering, then the trusted lane picks and
//   merge-evidence requirements are added to the executable plan;
// - shared pre-upgrade inputs -> every `*-server:check` and `*-adapters:check`;
// - scripts/conformance/matrix-inputs.ts -> `matrix:provenance` and `matrix:check`;
// - stylesheet changes -> `bun test test/styles`, `styles-package:check`,
//   `combined-stylesheet-pins:check`, and `forced-colors-edges:check`;
// - always -> `build` first, then `lint`, `ts:check`, `test:naming`, `test:types`,
//   `tooling:check`, `ids:check`, `public-names:check`, `prefix:check`,
//   `commit-messages:check`, `changelog:check`, and `bun test test/build`;
// - a check script the browser matrix does not name (STANDALONE_CHECK_SCRIPTS),
//   including one a workflow runs directly -> its standalone check or the
//   always-run suite that covers it.
// The JSON plan includes the engines for a merge into next. CI_LABELS can
// request Firefox and/or WebKit for a browser-specific fix.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import ts from "typescript";
import type { Engine as BrowserEngine } from "../browser-checks/named-engines";
import { browserSpecs } from "./browser-check-command";
import { checkExercises, checksOfScript, componentFolders, componentImports, COVERS, DISPATCH_ONLY, elementIndex, FULL_LABEL, GROUPS, hostGroups, NIGHTLY_ONLY, QUEUED_BRANCH, RELEASE_ONLY, select, SMOKE, type ElementIndex, type Imports } from "./ci-checks";
import { closedCheckScope, formatGuardCheckLabel, isGateSelectorFile, unionCheckScripts, type CheckComparison } from "./ci-check-plan";
import { mergeCheckManifests, parseCheckManifest, type CheckManifest } from "./ci-check-manifests";
import { checkCommandCoverage, coverageReviewFiles, removedCheckScripts } from "./ci-command-coverage";
import { componentStyles } from "./style-manifest";
import { entries } from "./conformance/entries";
import { compareMatrix } from "./conformance/matrix-changes";
import { sourceFiles } from "./conformance/matrix-hash";
import { matrixBindings, matrixBuildInputs, matrixFixtureInputs } from "./conformance/matrix-inputs";
import { readMatrixIndex } from "./conformance/matrix-store";
import { changedFilesBetween, fullGroupsJobs, gateReleaseType, laneCoverageJobs, loadLaneSelectionAtBase, readCommittedFile, unionGuardJobs, type GuardJob } from "./gate-log";
import { expectedCoverageJobs } from "./merge-evidence";
import type { ReleaseType } from "./release-scope";
import { PACKAGE_CHECKS, PACKAGE_JOB_CHECKS } from "./package-job-checks";

export { PACKAGE_CHECKS, PACKAGE_JOB_CHECKS } from "./package-job-checks";

export interface GuardCheck {
  check: string;
  reasons: string[];
}

/** What a pick is, for the gate script's lane placement only. */
export type GuardKind = "build" | "static" | "package" | "tests" | "browser";

export interface GuardPick {
  /** The exact command to run, runnable as printed (or through a shell). */
  command: string;
  kind: GuardKind;
  /** The selector's reasons, joined as in the printed line. */
  reason: string;
}

const FIXED_BROWSER_ENGINES = new Map<string, BrowserEngine>([
  ["carousel-layout-padding-chromium:check", "chromium"],
  ["carousel-layout-padding-webkit:check", "webkit"],
  ["carousel-layout-padding-webkit-ltr:check", "webkit"],
  ["carousel-layout-padding-webkit-rtl:check", "webkit"],
  ["carousel-behaviour-keys-firefox:check", "firefox"],
  ["carousel-behaviour-keys-webkit:check", "webkit"],
  ["carousel-fluid-sweep-firefox:check", "firefox"],
  ["carousel-fluid-sweep-webkit:check", "webkit"],
  ["conformance-firefox:check", "firefox"],
  ["scaffold-webkit-zoom:check", "webkit"],
]);

const requestedEngines = (labels: readonly string[]): BrowserEngine[] =>
  ["chromium", ...(["firefox", "webkit"] as const).filter(engine => labels.includes(`browser:${engine}`))];

export interface PackageJsonDiff {
  scriptsOnly: boolean;
  added: string[];
  changed: string[];
  removed: string[];
}

export interface CiChecksDiff {
  entriesOnly: boolean;
  checks: string[];
}

export interface GuardInput {
  files: readonly string[];
  releaseType?: ReleaseType | null;
  labels?: readonly string[];
  components: ReadonlySet<string>;
  scripts: Readonly<Record<string, string>>;
  imports: Imports;
  elements?: ElementIndex;
  exercises?: ReadonlyMap<string, ReadonlySet<string>>;
  matrixInputs: ReadonlySet<string>;
  /** Components the matrix comparison names for the compared diff, when computed. */
  matrixChanged?: readonly string[];
  /** Partial path (`src/styles/...`) -> components whose stylesheets import it. */
  styleImporters?: ReadonlyMap<string, ReadonlySet<string>>;
  packageJsonDiff?: PackageJsonDiff;
  ciChecksDiff?: CiChecksDiff;
  /** Test files present in the head tree (paths relative to the repo root). */
  testFiles?: readonly string[];
  /** Non-`test/build/` test files that read `conformance/matrix/` records (#2071). */
  matrixReadingTests?: readonly string[];
}

const MATRIX_RECORD_READ_PATTERN =
  `["'\`]((\\.\\./)+|\\./)?conformance/matrix(/|["'\`])|["']conformance["'][[:space:]]*,[[:space:]]*["']matrix["']|(^|[^A-Za-z0-9_])(readMatrix|readComponentRecords|readMatrixIndex)[[:space:]]*(<[^>]+>)?[[:space:]]*\\([[:space:]]*(resolve[[:space:]]*\\([[:space:]]*import\\.meta\\.dir|process\\.cwd\\(\\))`;

const MATRIX_RECORD_READ_RE =
  /["'`](?:(?:\.\.\/)+|\.\/)?conformance\/matrix(?:\/|["'`])|["']conformance["']\s*,\s*["']matrix["']|\b(?:readMatrix|readComponentRecords|readMatrixIndex)\s*(?:<[^>]+>)?\s*\(\s*(?:resolve\s*\(\s*import\.meta\.dir|process\.cwd\(\))/;

/**
 * Discover test files outside `test/build/` (which `ALWAYS_CHECKS` already runs)
 * whose source reads `conformance/matrix/` records directly or via matrix-store
 * readers (#2071).
 */
export const collectMatrixReadingTests = (
  testFiles: readonly string[],
  read: (path: string) => string | null,
): string[] => {
  const out: string[] = [];
  for (const file of testFiles) {
    if (!/\.test\.tsx?$/.test(file) || file.startsWith("test/build/")) continue;
    const text = read(file);
    if (text && MATRIX_RECORD_READ_RE.test(text)) out.push(file);
  }
  return out.sort();
};

export function matrixReadingTestsAtGitRef(ref: string): string[] {
  const child = Bun.spawnSync(
    ["git", "grep", "-l", "-E", MATRIX_RECORD_READ_PATTERN, ref, "--", "test", ":(exclude)test/build"],
    { stdout: "pipe", stderr: "pipe" },
  );
  if (child.exitCode === 1) return [];
  if (child.exitCode !== 0) {
    throw new Error(`Could not scan test/ for conformance/matrix reads at ${ref}: ${child.stderr.toString().trim()}`);
  }
  const prefix = `${ref}:`;
  return child.stdout
    .toString()
    .split("\n")
    .map((line) => (line.startsWith(prefix) ? line.slice(prefix.length) : line).trim())
    .filter((file) => /\.test\.tsx?$/.test(file) && !file.startsWith("test/build/"))
    .sort();
}

/**
 * Test targets that mirror the changed paths: a component's own test
 * directory (or the directory holding its `test/components/**\/<name>.test.ts`),
 * the top-level test folders for other `src/` areas (adapters use `test/ssr`),
 * and any changed test file itself. Only directories holding at least one
 * `*.test.ts`/`*.test.tsx` file in the head tree are picked.
 */
export const matchingUnitTestTargets = (files: readonly string[], testFiles: readonly string[]): string[] => {
  const tests = testFiles.filter((file) => /\.test\.tsx?$/.test(file));
  const testFileSet = new Set(tests);
  const hasTests = (dir: string): boolean => tests.some((file) => file.startsWith(`${dir}/`));
  const targets = new Set<string>();
  const addDir = (dir: string): void => {
    if (hasTests(dir)) targets.add(dir);
  };
  const dirsForComponentName = (name: string): string[] => {
    const out: string[] = [];
    for (const file of tests) {
      const match = /^(test\/components\/.+\/)([^/]+)\.test\.tsx?$/.exec(file);
      if (match && match[2] === name) out.push(match[1]!.slice(0, -1));
    }
    return out;
  };
  for (const file of files) {
    let match: RegExpExecArray | null;
    if ((match = /^src\/components\/([^/]+)\//.exec(file))) {
      const name = match[1]!;
      const direct = `test/components/${name}`;
      if (hasTests(direct)) targets.add(direct);
      else for (const dir of dirsForComponentName(name)) targets.add(dir);
      for (const testFile of tests) {
        const sibling = /^test\/components\/([^/]+)\.test\.tsx?$/.exec(testFile);
        if (sibling && (sibling[1] === name || sibling[1]!.startsWith(`${name}-`))) targets.add(testFile);
      }
    } else if (/^src\/(react|vue|svelte|solid)\//.test(file)) {
      addDir("test/ssr");
    } else if ((match = /^src\/([^/]+)\//.exec(file))) {
      const area = match[1]!;
      if (area !== "components" && area !== "styles") addDir(`test/${area}`);
    }
  }
  // Every changed test file is its own target even when a directory target
  // already covers it: merge-evidence's expectedCoverageJobs requires each
  // changed test/*.test.ts as its own row, so the gate log must be able to
  // record it (#2054).
  for (const file of files) {
    if (!/\.test\.tsx?$/.test(file) || !testFileSet.has(file)) continue;
    targets.add(file);
  }
  return [...targets].sort();
};

/**
 * The gate's core set for shared/wide changes: the host browser groups plus
 * the two smoke checks (34 checks). A full matrix runs on nightly and on
 * release candidates, not on every shared PR.
 */
export function coreSetChecks(): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const group of hostGroups()) {
    for (const check of group.checks) {
      if (seen.has(check)) continue;
      seen.add(check);
      out.push(check);
    }
  }
  for (const check of SMOKE) {
    if (seen.has(check)) continue;
    seen.add(check);
    out.push(check);
  }
  return out;
}

/** Resolve a Sass `@use` / `@forward` specifier relative to `fromFile` or `src/styles`. */
function resolveSassTarget(root: string, fromFile: string, spec: string): string | null {
  if (!spec || spec.startsWith("sass:")) return null;
  const bases = spec.startsWith(".")
    ? [posix.normalize(posix.join(posix.dirname(fromFile), spec))]
    : [
        posix.normalize(posix.join(posix.dirname(fromFile), spec)),
        posix.normalize(posix.join("src/styles", spec)),
      ];
  for (const base of bases) {
    const dir = posix.dirname(base);
    const name = posix.basename(base);
    const candidates = name.endsWith(".scss")
      ? [base, posix.join(dir, `_${name}`)]
      : [
          `${base}.scss`,
          posix.join(dir, `_${name}.scss`),
          posix.join(base, "index.scss"),
          posix.join(base, "_index.scss"),
        ];
    for (const candidate of candidates) {
      if (existsSync(join(root, candidate))) return candidate;
    }
  }
  return null;
}

/**
 * Maps each Sass partial under `src/styles/` to the components whose
 * component or element stylesheet imports it (directly or transitively).
 */
export function collectStyleImporters(
  root: string,
  components: ReadonlySet<string>,
): Map<string, Set<string>> {
  const importers = new Map<string, Set<string>>();
  const depsCache = new Map<string, string[]>();
  const depsOf = (file: string): string[] => {
    const cached = depsCache.get(file);
    if (cached) return cached;
    const found: string[] = [];
    depsCache.set(file, found);
    const full = join(root, file);
    if (!existsSync(full)) return found;
    const text = readFileSync(full, "utf8");
    for (const match of text.matchAll(/@(?:use|forward)\s+["']([^"']+)["']/g)) {
      const target = resolveSassTarget(root, file, match[1]!);
      if (target) found.push(target);
    }
    return found;
  };
  const styleDependencies = (component: string): string[] => {
    const names = new Set<string>([component]);
    const pending = [component];
    while (pending.length > 0) {
      for (const dep of componentStyles[pending.shift()!]?.dependencies ?? []) {
        if (!names.has(dep)) {
          names.add(dep);
          pending.push(dep);
        }
      }
    }
    return [...names];
  };
  for (const component of components) {
    // A component whose manifest loads another component's stylesheet (select
    // loads text-field's and menu's) is an importer of every shared partial
    // those sheets use, as if it had @use'd them itself.
    const seeds = styleDependencies(component).flatMap((name) => [
      `src/styles/components/_${name}.scss`,
      `src/styles/elements/_${name}.scss`,
    ]).filter((file) => existsSync(join(root, file)));
    const visited = new Set<string>(seeds);
    const queue = [...seeds];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const dep of depsOf(current)) {
        if (!visited.has(dep)) {
          visited.add(dep);
          queue.push(dep);
        }
        let set = importers.get(dep);
        if (!set) {
          set = new Set<string>();
          importers.set(dep, set);
        }
        set.add(component);
      }
    }
  }
  return importers;
}

const ALWAYS_CHECKS: readonly { check: string; reason: string }[] = [
  { check: "build", reason: "always (first)" },
  { check: "lint", reason: "always" },
  { check: "ts:check", reason: "always" },
  { check: "test:naming", reason: "always" },
  { check: "test:types", reason: "always" },
  { check: "tooling:check", reason: "always" },
  { check: "size:check", reason: "always" },
  { check: "ids:check", reason: "always" },
  { check: "public-names:check", reason: "always" },
  { check: "prefix:check", reason: "always" },
  { check: "commit-messages:check", reason: "always" },
  { check: "changelog:check", reason: "always" },
  { check: "bun test test/build", reason: "always" },
  { check: "bun run scripts/generate-adapters.ts --check", reason: "always" },
];

const STYLESHEET_CHECKS: readonly string[] = [
  "bun test test/styles",
  "styles-package:check",
  "combined-stylesheet-pins:check",
  "forced-colors-edges:check",
];

/**
 * Check scripts the browser matrix does not select.
 * `checksOfScript` only sees GROUPS, so an unlisted file used to select every
 * check. Each entry names the command the guard runs instead.
 * `heap-budgets:check` is the package.json command. The ceilings stay in the script
 * and the ceiling rule rewrites one in the same edit that lowers or, with a
 * stated reason, raises it.
 * The review-current reporter requires GitHub event context. Its fixtures in
 * test/build/review-current.test.ts cover the script in the local guard. The
 * helper `scripts/review-current.ts` stays on the wide path.
 */
export const STANDALONE_CHECK_SCRIPTS: Readonly<Record<string, readonly string[]>> = {
  "scripts/changelog-fragments.ts": ["bun test test/scripts/changelog-fragments.test.ts"],
  "scripts/check-drift-1040.ts": ["scripts/check-drift-1040.ts"],
  "scripts/check-prefix.ts": ["prefix:check"],
  "scripts/check-release-sync.ts": ["release-sync:check"],
  "scripts/check-review-current.ts": ["bun test test/build"],
  // Run through check-elements.ts menu-dense-padding: an edit to the helper
  // runs that check, not the whole matrix.
  "scripts/check-menu-dense-padding.ts": ["menu-dense-padding:check"],
  // Tooling for the picker itself: its tests cover it.
  "scripts/guard-checks.ts": ["bun test test/build"],
};

/** Components the matrix comparison names between `base` and `head`, read from a checkout of head. */
export async function matrixComponentsChanged(
  root: string, base: string | undefined, head: string | undefined,
): Promise<string[]> {
  if (!head || !/^[0-9a-f]{40}$/i.test(head)) {
    throw new Error("matrixComponentsChanged needs a full 40-character head commit SHA");
  }
  const rootGit = (args: string[]) => Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe" });
  if (rootGit(["cat-file", "-e", `${head}^{commit}`]).exitCode !== 0) {
    throw new Error(`Could not read matrix head ${head}`);
  }
  if (rootGit(["cat-file", "-e", `${head}:conformance/matrix/index.json`]).exitCode !== 0) return [];
  const analysis = join(root, "analysis");
  await mkdir(analysis, { recursive: true });
  const parent = await mkdtemp(join(analysis, "matrix-head-"));
  const tree = join(parent, "tree");
  try {
    const add = rootGit(["worktree", "add", "--detach", "--quiet", tree, head]);
    if (add.exitCode !== 0) {
      throw new Error(`Could not check out matrix head ${head}: ${add.stderr.toString().trim()}`);
    }
    const { components } = await readMatrixIndex(tree);
    return (await compareMatrix(tree, components, base)).components;
  } finally {
    rootGit(["worktree", "remove", "--force", tree]);
    await rm(parent, { recursive: true, force: true });
  }
}

export const isSharedPreupgradeInput = (file: string): boolean =>
  file.startsWith("src/styles/elements/") ||
  file === "src/styles/_preupgrade.scss" ||
  file === "src/styles/_element-styles.scss" ||
  file === "scripts/build-styles.ts";

export const isStylesheetChange = (file: string): boolean =>
  file.startsWith("src/styles/") ||
  file.endsWith(".scss") ||
  file.endsWith(".css") ||
  file === "scripts/build-styles.ts" ||
  file === "scripts/style-manifest.ts";

const packageJobScripts = (scripts: Readonly<Record<string, string>>): Set<string> => {
  const out = new Set<string>();
  for (const check of PACKAGE_JOB_CHECKS) {
    for (const token of (scripts[check] ?? "").split(/\s+/)) {
      if (/^scripts\/[\w./-]+\.ts$/.test(token)) out.add(token);
    }
  }
  return out;
};

const isPackageJobInput = (file: string, pkgScripts: ReadonlySet<string>): boolean =>
  file.startsWith("src/") ||
  file.startsWith("scripts/build") ||
  file === "scripts/style-manifest.ts" ||
  file === "README.md" ||
  file.startsWith("docs/") ||
  file === "NOTICE" ||
  file === "package.json" ||
  file === "bun.lock" ||
  pkgScripts.has(file) ||
  isStylesheetChange(file);

const summarizeFiles = (files: readonly string[]): string => {
  const unique = [...new Set(files)].sort();
  if (unique.length <= 3) return unique.join(", ");
  return `${unique.slice(0, 3).join(", ")} +${unique.length - 3} more`;
};

export async function collectMatrixInputPaths(root: string): Promise<Set<string>> {
  const reader = await matrixBindings(root);
  const paths = new Set<string>([
    "package.json",
    "conformance/reference.json",
    "conformance/spec-values.json",
    "scripts/conformance/matrix-bindings.ts",
  ]);
  const overridesDir = join(root, "conformance/overrides");
  if (existsSync(overridesDir)) {
    for (const name of readdirSync(overridesDir)) paths.add(`conformance/overrides/${name}`);
  }
  for (const file of await sourceFiles(root)) paths.add(file);
  const build = await matrixBuildInputs(async (path) => {
    const file = Bun.file(join(root, path));
    return await file.exists() ? Buffer.from(await file.arrayBuffer()) : null;
  });
  for (const [path] of build) paths.add(path);
  for (const path of await matrixFixtureInputs(root, reader)) paths.add(path);
  for (const binding of reader.bindings) {
    const entry = entries.get(binding.fixture) ?? binding.fixture;
    paths.add(`scripts/conformance/${entry}.ts`);
  }
  return paths;
}

const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
};

export function diffPackageJson(
  base: Record<string, unknown>,
  head: Record<string, unknown>,
): PackageJsonDiff {
  const withoutScripts = (obj: Record<string, unknown>) => {
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(obj)) {
      if (key !== "scripts") copy[key] = obj[key];
    }
    return copy;
  };
  const scriptsOnly = canonicalJson(withoutScripts(base)) === canonicalJson(withoutScripts(head));
  const baseScripts = (base.scripts && typeof base.scripts === "object" && !Array.isArray(base.scripts))
    ? base.scripts as Record<string, unknown>
    : {};
  const headScripts = (head.scripts && typeof head.scripts === "object" && !Array.isArray(head.scripts))
    ? head.scripts as Record<string, unknown>
    : {};
  const added: string[] = [];
  const changed: string[] = [];
  const removed: string[] = [];
  for (const name of Object.keys(headScripts).sort()) {
    if (!(name in baseScripts)) added.push(name);
    else if (baseScripts[name] !== headScripts[name]) changed.push(name);
  }
  for (const name of Object.keys(baseScripts).sort()) {
    if (!(name in headScripts)) removed.push(name);
  }
  return { scriptsOnly, added, changed, removed };
}

interface ParsedGroup {
  group: string;
  browsers: string;
  checks: string[];
  args?: string;
}

const parseStringLiteral = (node: ts.Expression): string | null =>
  ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : null;

const parseStringArray = (node: ts.Expression): string[] | null => {
  if (!ts.isArrayLiteralExpression(node)) return null;
  const out: string[] = [];
  for (const el of node.elements) {
    const str = parseStringLiteral(el);
    if (str === null) return null;
    out.push(str);
  }
  return out;
};

const parseGroupsLiteral = (node: ts.Expression): ParsedGroup[] | null => {
  if (!ts.isArrayLiteralExpression(node)) return null;
  const groups: ParsedGroup[] = [];
  for (const el of node.elements) {
    if (!ts.isObjectLiteralExpression(el)) return null;
    let group: string | null = null;
    let browsers: string | null = null;
    let checks: string[] | null = null;
    let args: string | undefined;
    for (const prop of el.properties) {
      if (!ts.isPropertyAssignment(prop)) return null;
      const key = ts.isIdentifier(prop.name) ? prop.name.text : parseStringLiteral(prop.name as ts.Expression);
      if (key === "group") group = parseStringLiteral(prop.initializer);
      else if (key === "browsers") browsers = parseStringLiteral(prop.initializer);
      else if (key === "checks") checks = parseStringArray(prop.initializer);
      else if (key === "args") {
        const val = parseStringLiteral(prop.initializer);
        if (val === null) return null;
        args = val;
      } else {
        return null;
      }
    }
    if (group === null || browsers === null || checks === null) return null;
    groups.push(args === undefined ? { group, browsers, checks } : { group, browsers, checks, args });
  }
  return groups;
};

function parseCiChecksFile(source: string): {
  skeleton: string[];
  groups: ParsedGroup[];
} | null {
  const sf = ts.createSourceFile("ci-checks.ts", source, ts.ScriptTarget.Latest, true);
  let groupsInit: ts.Expression | null = null;

  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
      if (decl.name.text === "GROUPS") groupsInit = decl.initializer;
    }
  }
  if (!groupsInit) return null;
  const groups = parseGroupsLiteral(groupsInit);
  if (!groups) return null;

  // Only GROUPS is masked. Every other line of ci-checks.ts, the COVERS
  // initializer and the manifest loader call included, stays in the skeleton,
  // so an edit there fails wide instead of narrowing to no checks.
  const skeleton: string[] = [];
  const walk = (node: ts.Node): void => {
    if (node === groupsInit) {
      skeleton.push("<GROUPS>");
      return;
    }
    skeleton.push(String(node.kind));
    if (
      ts.isIdentifier(node) ||
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isNumericLiteral(node) ||
      ts.isRegularExpressionLiteral(node)
    ) {
      skeleton.push(node.text);
    }
    ts.forEachChild(node, walk);
  };
  for (const stmt of sf.statements) walk(stmt);
  return { skeleton, groups };
}

export interface CiChecksManifestDiff {
  /** Manifest texts at the base, keyed by component, for the manifests that changed. */
  base?: Readonly<Record<string, string>>;
  /** Manifest texts at the head, keyed by component, for the manifests that changed. */
  head?: Readonly<Record<string, string>>;
}

const parseManifests = (texts: Readonly<Record<string, string>>): Map<string, CheckManifest> | null => {
  const manifests = new Map<string, CheckManifest>();
  try {
    for (const [component, text] of Object.entries(texts)) {
      manifests.set(component, parseCheckManifest(`scripts/ci-checks/${component}.json`, JSON.parse(text) as unknown));
    }
  } catch {
    return null;
  }
  return manifests;
};

export function diffCiChecks(baseSource: string, headSource: string, manifestDiff: CiChecksManifestDiff = {}): CiChecksDiff {
  const base = parseCiChecksFile(baseSource);
  const head = parseCiChecksFile(headSource);
  if (!base || !head) return { entriesOnly: false, checks: [] };
  if (base.skeleton.length !== head.skeleton.length || base.skeleton.some((t, i) => t !== head.skeleton[i])) {
    return { entriesOnly: false, checks: [] };
  }

  const changed = new Set<string>();
  const baseGroups = new Map(base.groups.map((g) => [g.group, g]));
  const headGroups = new Map(head.groups.map((g) => [g.group, g]));
  for (const g of base.groups) {
    if (!headGroups.has(g.group)) return { entriesOnly: false, checks: [] };
  }
  for (const g of head.groups) {
    const prev = baseGroups.get(g.group);
    if (!prev) {
      for (const c of g.checks) changed.add(c);
      continue;
    }
    if (prev.browsers !== g.browsers || prev.args !== g.args) {
      return { entriesOnly: false, checks: [] };
    }
    const prevChecks = new Set(prev.checks);
    const headChecks = new Set(g.checks);
    for (const c of prev.checks) {
      if (!headChecks.has(c)) return { entriesOnly: false, checks: [] };
    }
    for (const c of g.checks) {
      if (!prevChecks.has(c)) changed.add(c);
    }
  }

  const baseManifests = parseManifests(manifestDiff.base ?? {});
  const headManifests = parseManifests(manifestDiff.head ?? {});
  if (!baseManifests || !headManifests) return { entriesOnly: false, checks: [] };
  for (const [component, manifest] of baseManifests) {
    const next = headManifests.get(component);
    if (!next) return { entriesOnly: false, checks: [] };
    if (Boolean(manifest.noCheckOfItsOwn) !== Boolean(next.noCheckOfItsOwn)) return { entriesOnly: false, checks: [] };
  }
  for (const [component, manifest] of headManifests) {
    if (baseManifests.has(component)) continue;
    if (manifest.noCheckOfItsOwn) return { entriesOnly: false, checks: [] };
    for (const check of manifest.checks) changed.add(check);
  }
  const baseCovers = mergeCheckManifests(baseManifests).covers;
  const headCovers = mergeCheckManifests(headManifests).covers;
  for (const check of Object.keys(baseCovers)) {
    if (!(check in headCovers)) return { entriesOnly: false, checks: [] };
  }
  for (const [check, comps] of Object.entries(headCovers)) {
    if (!(check in baseCovers) || canonicalJson(baseCovers[check]) !== canonicalJson(comps)) {
      changed.add(check);
    }
  }

  return { entriesOnly: true, checks: [...changed].sort() };
}

export function selectGuardChecks({ files, releaseType, labels = [], components, scripts, imports, elements, exercises, matrixInputs, matrixChanged, styleImporters, packageJsonDiff, ciChecksDiff, testFiles, matrixReadingTests }: GuardInput): GuardCheck[] {
  const ordered: GuardCheck[] = [];
  const byCheck = new Map<string, GuardCheck>();
  const add = (check: string, reason: string): void => {
    let entry = byCheck.get(check);
    if (!entry) {
      entry = { check, reasons: [] };
      byCheck.set(check, entry);
      ordered.push(entry);
    }
    if (!entry.reasons.includes(reason)) entry.reasons.push(reason);
  };

  for (const { check, reason } of ALWAYS_CHECKS) add(check, reason);
  const closed = closedCheckScope(files, releaseType);
  if (closed) add("bun test", "required for closed-list changes");

  const narrowPackageJson = files.includes("package.json") &&
    packageJsonDiff?.scriptsOnly === true &&
    packageJsonDiff.removed.length === 0;
  const manifestFiles = files.filter((file) => /^scripts\/ci-checks\/[a-z0-9-]+\.json$/.test(file));
  const narrowCiChecks = (files.includes("scripts/ci-checks.ts") || manifestFiles.length > 0) && ciChecksDiff?.entriesOnly === true;
  const coveredCheckScripts = new Set<string>();
  if (packageJsonDiff) {
    for (const name of packageJsonDiff.added) {
      if (!isGuardCheckScript(name)) continue;
      add(name, `package.json script ${name} added`);
      for (const token of (scripts[name] ?? "").split(/\s+/)) {
        if (/^scripts\/check-[\w.-]+\.ts$/.test(token)) coveredCheckScripts.add(token);
      }
    }
    for (const name of packageJsonDiff.changed) {
      if (!isGuardCheckScript(name)) continue;
      add(name, `package.json script ${name} changed`);
      for (const token of (scripts[name] ?? "").split(/\s+/)) {
        if (/^scripts\/check-[\w.-]+\.ts$/.test(token)) coveredCheckScripts.add(token);
      }
    }
  }
  if (narrowCiChecks && ciChecksDiff) {
    for (const check of ciChecksDiff.checks) {
      add(check, `scripts/ci-checks ${check} added/changed`);
    }
    if (!testFiles || testFiles.some((file) => /^test\/scripts\/.*\.test\.tsx?$/.test(file))) {
      add("bun test test/scripts", "scripts/ci-checks entries changed");
    }
  }
  for (const file of files) {
    const checks = STANDALONE_CHECK_SCRIPTS[file];
    if (!checks) continue;
    for (const check of checks) add(check, file);
  }
  const effectiveFiles = files.filter((file) => {
    if (file in STANDALONE_CHECK_SCRIPTS) return false;
    if (narrowPackageJson && (file === "package.json" || coveredCheckScripts.has(file))) return false;
    if (narrowCiChecks && (file === "scripts/ci-checks.ts" || manifestFiles.includes(file))) return false;
    return true;
  });

  const stylesheetFiles = effectiveFiles.filter(isStylesheetChange);
  if (stylesheetFiles.length > 0) {
    const reason = `stylesheet change (${summarizeFiles(stylesheetFiles)})`;
    for (const check of STYLESHEET_CHECKS) add(check, reason);
  }

  const touchSelectionFiles = effectiveFiles.filter((file) =>
    file.startsWith("src/components/") ||
    file.startsWith("src/elements/") ||
    file.startsWith("src/styles/"),
  );
  if (touchSelectionFiles.length > 0) {
    add("touch-selection:check", `touch-selection (${summarizeFiles(touchSelectionFiles)})`);
  }

  const pkgScripts = packageJobScripts(scripts);
  const packageFiles = effectiveFiles.filter((file) => isPackageJobInput(file, pkgScripts));
  if (packageFiles.length > 0) {
    const reason = `package job (${summarizeFiles(packageFiles)})`;
    for (const check of PACKAGE_JOB_CHECKS) add(check, reason);
  }

  // Select and text field colour drift check (#1040-#1048): select and
  // text-field components and their stylesheets (including the shared field
  // baseline partial) carry the rules the drift script measures.
  const driftFiles = effectiveFiles.filter((file) =>
    /^src\/components\/(?:select|text-field)\//.test(file) ||
    /^src\/styles\/components\/_(?:select|text-field)\.scss$/.test(file) ||
    /^src\/styles\/elements\/_(?:select|text-field)(?:-group)?\.scss$/.test(file) ||
    file === "src/styles/abstract/_text-field-baseline.scss");
  if (driftFiles.length > 0) {
    add("scripts/check-drift-1040.ts", `select/text-field drift (${summarizeFiles(driftFiles)})`);
  }
  if (testFiles) {
    for (const target of matchingUnitTestTargets(files, testFiles)) {
      add(`bun test ${target}`, `matching unit tests (${target})`);
    }
  }

  const matrixFiles = effectiveFiles.filter(file =>
    file.startsWith("src/") || file.startsWith("conformance/") ||
    file.startsWith("scripts/conformance/") || matrixInputs.has(file));
  if (matrixFiles.length > 0) {
    const reason = `conformance matrix input (${summarizeFiles(matrixFiles)})`;
    add("matrix:provenance", reason);
    add("matrix:check", reason);
  }
  const matrixRecordFiles = effectiveFiles.filter((file) => file.startsWith("conformance/matrix/"));
  if (matrixRecordFiles.length > 0 && matrixReadingTests) {
    const reason = `reads conformance/matrix (${summarizeFiles(matrixRecordFiles)})`;
    for (const testFile of matrixReadingTests) add(`bun test ${testFile}`, reason);
  }
  if (matrixChanged && matrixChanged.length > 0) {
    add("matrix:check", `matrix comparison names components (${summarizeFiles(matrixChanged)})`);
  }

  const preupgradeFiles = effectiveFiles.filter(isSharedPreupgradeInput);
  if (preupgradeFiles.length > 0) {
    const reason = `shared pre-upgrade input (${summarizeFiles(preupgradeFiles)})`;
    const serverAndAdapterChecks = Object.keys(scripts)
      .filter((name) => name.endsWith("-server:check") || name.endsWith("-adapters:check"))
      .sort();
    for (const check of serverAndAdapterChecks) add(check, reason);
  }

  if (effectiveFiles.length > 0 || files.length === 0) {
    const ci = select({
      files: closed ? files : effectiveFiles,
      labels: closed ? labels : undefined,
      releaseType: releaseType === "docs" ? releaseType : undefined,
      fastTier: true,
      base: QUEUED_BRANCH,
      components,
      scripts,
      imports,
      elements,
      exercises,
    });
    if (ci.full) {
      const selected = closed ? ci.checks : coreSetChecks();
      for (const check of selected) add(check, `${closed ? "full selection" : "core set"} (${ci.reason})`);
      const componentFiles = effectiveFiles.filter((file) => {
        const compMatch = /^src\/components\/([^/]+)\//.exec(file);
        if (compMatch) return components.has(compMatch[1]!);
        const styleMatch = /^src\/styles\/components\/_([^/]+)\.scss$/.exec(file);
        if (styleMatch) return components.has(styleMatch[1]!);
        if (elements?.byFile.has(file)) return true;
        return false;
      });
      if (componentFiles.length > 0) {
        const componentCi = select({
          files: componentFiles,
          fastTier: true,
          base: QUEUED_BRANCH,
          components,
          scripts,
          imports,
          elements,
          exercises,
        });
        if (!componentCi.full) {
          for (const check of componentCi.checks) add(check, "changed component beside a shared file");
        }
      }
      // Shared style change: also run the checks of components whose
      // stylesheets import the changed partial (directly or transitively).
      if (stylesheetFiles.length > 0 && styleImporters) {
        const affected = new Set<string>();
        for (const file of stylesheetFiles) {
          const users = styleImporters.get(file);
          if (!users) continue;
          for (const component of users) affected.add(component);
        }
        if (affected.size > 0) {
          const reason = `shared style importer (${summarizeFiles(stylesheetFiles)})`;
          for (const [check, covered] of Object.entries(COVERS)) {
            if (covered.some((c) => affected.has(c))) add(check, reason);
          }
        }
      }
    } else {
      for (const check of ci.checks) add(check, `ci-checks (${ci.reason})`);
    }
  }

  // Slow-check rule (merge-gate-workflow.md section 3):
  // - `matrix:variants:check` has no component scope today -> nightly / RC only,
  //   unless explicitly edited.
  // - `forced-colors-edges:check` runs when the diff touches a stylesheet (or
  //   its own script/registration was edited); otherwise nightly / RC only.
  // - `matrix:check` (scoped) and `core:check` (smoke) stay.
  const explicitlyNamed = new Set<string>();
  for (const file of files) {
    for (const check of checksOfScript(file, scripts)) explicitlyNamed.add(check);
    // Include direct edits even for fixed-engine checks outside browser groups.
    for (const check of FIXED_BROWSER_ENGINES.keys()) {
      if (!(scripts[check] ?? "").split(/\s+/).includes(file)) continue;
      explicitlyNamed.add(check);
      add(check, file);
    }
  }
  // A browser check the PR itself adds is not in the base GROUPS, so
  // `checksOfScript` cannot see it (this selector runs the base's code during
  // gate verify). Map a changed or added browser-checks file through the
  // head tree's package.json scripts — independent of GROUPS.
  for (const file of files) {
    if (!/^browser-checks\/(?:on-demand\/)?[\w.-]+\.pw\.ts$/.test(file)) continue;
    for (const [name, command] of Object.entries(scripts)) {
      if (!isGuardCheckScript(name)) continue;
      if (!(command ?? "").split(/\s+/).includes(file)) continue;
      explicitlyNamed.add(name);
      add(name, `browser check file ${file} in the head's package.json scripts`);
    }
  }
  if (packageJsonDiff) {
    for (const name of [...packageJsonDiff.added, ...packageJsonDiff.changed]) {
      if (isGuardCheckScript(name)) explicitlyNamed.add(name);
    }
  }
  if (narrowCiChecks && ciChecksDiff) {
    for (const check of ciChecksDiff.checks) explicitlyNamed.add(check);
  }

  const engines = requestedEngines(labels);
  return ordered.filter(({ check }) => {
    const engine = FIXED_BROWSER_ENGINES.get(check);
    if (!closed && engine && !engines.includes(engine) && !explicitlyNamed.has(check)) return false;
    if (check.startsWith("bun test test/benchmarks/") || /(?:^|\s)MTRL_BENCH=1(?:\s|$)/.test(scripts[check] ?? "")) return false;
    if (check === "matrix:variants:check" && !closed && !explicitlyNamed.has(check)) return false;
    if (!closed && check === "forced-colors-edges:check" && stylesheetFiles.length === 0 && !explicitlyNamed.has(check)) return false;
    return true;
  });
}

export type GuardComparison = CheckComparison;

export const formatGuardChecks = (checks: readonly GuardCheck[], comparison?: GuardComparison): string =>
  checks.map(({ check, reasons }) => `${formatGuardCheckLabel(check, comparison)}  # ${reasons.join("; ")}`).join("\n");

/** Checks the static set runs. */
const STATIC_CHECKS: ReadonlySet<string> = new Set([
  "lint",
  "ts:check",
  "test:naming",
  "test:types",
  "ids:check",
  "public-names:check",
  "prefix:check",
  "commit-messages:check",
  "changelog:check",
  "matrix:provenance",
  "scripts/generate-adapters.ts --check",
]);

/** Known non-`:check` scripts that are runnable guard checks. */
const KNOWN_CHECK_SCRIPTS: ReadonlySet<string> = new Set([
  "build",
  ...STATIC_CHECKS,
  ...PACKAGE_CHECKS,
  ...GROUPS.flatMap((group) => group.checks),
  ...Object.keys(COVERS),
  ...Object.keys(RELEASE_ONLY),
  ...Object.keys(NIGHTLY_ONLY),
  ...Object.keys(DISPATCH_ONLY),
  ...SMOKE,
  ...FIXED_BROWSER_ENGINES.keys(),
]);

/** True when a `package.json` script name is a runnable guard check, not a CLI tool. */
export const isGuardCheckScript = (name: string): boolean =>
  name.endsWith(":check") ||
  name.includes(":check:") ||
  name.startsWith("check:") ||
  name.endsWith(":floor") ||
  KNOWN_CHECK_SCRIPTS.has(name);
/**
 * The kind of a printed check or command: build, static, package, tests or
 * browser. Browser is the default: a check a PR adds is picked from
 * package.json before the base branch knows it, and a browser check classed as
 * package would run outside the browser slots; a wrong browser only costs a slot.
 */
export const guardKind = (check: string): GuardKind => {
  const normalized = check.trim().replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+/, "");
  if (/^bun test(?:\s|$)/.test(normalized)) return "tests";
  const name = normalized.startsWith("bun run ") ? normalized.slice("bun run ".length).trim() : normalized;
  if (name === "build") return "build";
  if (STATIC_CHECKS.has(name) || name.startsWith("commit-messages:check ")) return "static";
  if (PACKAGE_CHECKS.has(name)) return "package";
  return "browser";
};

/** The runnable command for a guard check: a bare check name becomes `bun run <name>`. */
export const guardCommand = (check: string, comparison?: GuardComparison): string => {
  const printed = formatGuardCheckLabel(check, comparison);
  return printed === check && !/\s/.test(check) ? `bun run ${check}` : printed;
};

/** Machine-readable picks for the gate script: command, kind and reason for each check. */
export const guardPicks = (checks: readonly GuardCheck[], comparison?: GuardComparison): GuardPick[] =>
  checks.map(({ check, reasons }) => ({
    command: guardCommand(check, comparison),
    kind: guardKind(check),
    reason: reasons.join("; "),
  }));

/** Attach execution engines to the picks without duplicating engine-independent jobs. */
export function guardJobs(
  checks: readonly GuardCheck[],
  labels: readonly string[],
  comparison?: GuardComparison,
  scripts: Readonly<Record<string, string>> = {},
) {
  const engines = requestedEngines(labels);
  return checks.flatMap(({ check }) => {
    const command = guardCommand(check, comparison);
    const fixed = FIXED_BROWSER_ENGINES.get(check);
    const required = [...(scripts[check] ?? "").matchAll(/\s--project=(chromium|firefox|webkit)(?=\s|$)/g)]
      .map(([, engine]) => engine as BrowserEngine);
    const jobEngines = guardKind(check) === "browser"
      ? new Set([...(fixed ? [fixed] : engines), ...required])
      : [null];
    const specs = browserSpecs(check, command, scripts[check]);
    return [...jobEngines].map(engine => ({ check, command, engine, ...(engine && specs ? { specs } : {}) }));
  });
}

function revParse(ref: string, ...options: string[]): string {
  const child = Bun.spawnSync(["git", "rev-parse", ...options, "--verify", "--end-of-options", ref], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return child.exitCode === 0 ? child.stdout.toString().trim() : "";
}

function changelogBaseBranch(ref: string, commit: string): string {
  const branchRefs = ["refs/heads/", "refs/remotes/origin/"];
  const branches = ["main", "next"];
  const symbolicRef = revParse(ref, "--symbolic-full-name");
  const named = branches.find(branch => branchRefs.some(prefix => symbolicRef === prefix + branch));
  if (named) return named;
  // A commit alone carries no destination branch. Infer it only from a
  // unique matching tip; ancestry cannot distinguish main from next.
  const matching = branches.filter(branch => branchRefs.some(prefix => revParse(prefix + branch) === commit));
  return matching.length === 1 ? matching[0]! : "";
}

function testFilesAtGitRef(ref: string): string[] {
  const tree = Bun.spawnSync(["git", "ls-tree", "-r", "--name-only", "-z", ref, "--", "test"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (tree.exitCode !== 0) {
    throw new Error(`Could not list tests at ${ref}: ${tree.stderr.toString().trim()}`);
  }
  return tree.stdout.toString().split("\0").filter(file => /\.test\.tsx?$/.test(file));
}

function readTextAtGitRef(ref: string, path: string): string | null {
  const child = Bun.spawnSync(["git", "show", `${ref}:${path}`], { stdout: "pipe", stderr: "pipe" });
  return child.exitCode === 0 ? child.stdout.toString() : null;
}

function readManifestsAtGitRef(ref: string): Record<string, string> {
  const listing = Bun.spawnSync(["git", "ls-tree", "-r", "--name-only", ref, "--", "scripts/ci-checks"], { stdout: "pipe", stderr: "pipe" });
  const manifests: Record<string, string> = {};
  if (listing.exitCode !== 0) return manifests;
  for (const path of listing.stdout.toString().split("\n")) {
    const match = /^scripts\/ci-checks\/([a-z0-9-]+)\.json$/.exec(path.trim());
    if (!match) continue;
    const text = readTextAtGitRef(ref, path.trim());
    if (text !== null) manifests[match[1]!] = text;
  }
  return manifests;
}

function readJsonAtGitRef(ref: string, path: string): Record<string, unknown> | null {
  const text = readTextAtGitRef(ref, path);
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function resolveRangeRefs(args: readonly string[]): { baseRef: string; headRef: string; requestedBase: string } {
  if (args.length === 2) {
    const [baseRef, headRef] = args as readonly [string, string];
    return { baseRef, headRef, requestedBase: baseRef };
  }
  const arg = args[0]!;
  if (arg.includes("...")) {
    const [left, right] = arg.split("...");
    const requestedBase = left || "HEAD";
    const headRef = right || "HEAD";
    const mb = Bun.spawnSync(["git", "merge-base", requestedBase, headRef], { stdout: "pipe", stderr: "pipe" });
    if (mb.exitCode !== 0) throw new Error(mb.stderr.toString().trim() || "could not resolve merge base");
    return { baseRef: mb.stdout.toString().trim(), headRef, requestedBase };
  }
  if (arg.includes("..")) {
    const [left, right] = arg.split("..");
    const baseRef = left || "HEAD";
    return { baseRef, headRef: right || "HEAD", requestedBase: baseRef };
  }
  return { baseRef: arg, headRef: "HEAD", requestedBase: arg };
}

export const isSelectorFile = isGateSelectorFile;

export function mergeBaseSelectorChecks(
  headChecks: readonly GuardCheck[],
  baseCheckNames: readonly string[],
): GuardCheck[] {
  const merged = headChecks.map((entry) => ({ check: entry.check, reasons: [...entry.reasons] }));
  const present = new Set(merged.map((entry) => entry.check));
  for (const check of baseCheckNames) {
    if (present.has(check)) continue;
    present.add(check);
    merged.push({ check, reasons: ["picked by the base selector"] });
  }
  return merged;
}

function runBaseSelectorChecks(repoRoot: string, baseCommit: string, headCommit: string): string[] {
  // Historical commits that predate scripts/guard-checks.ts have no base selector to run.
  const hasBaseSelector = Bun.spawnSync(
    ["git", "-C", repoRoot, "cat-file", "-e", `${baseCommit}:scripts/guard-checks.ts`],
    { stdout: "pipe", stderr: "pipe" },
  );
  if (hasBaseSelector.exitCode !== 0) return [];

  const gitDirRes = Bun.spawnSync(
    ["git", "-C", repoRoot, "rev-parse", "--absolute-git-dir"],
    { stdout: "pipe", stderr: "pipe" },
  );
  if (gitDirRes.exitCode !== 0) {
    const err = gitDirRes.stderr.toString().trim() || gitDirRes.stdout.toString().trim();
    throw new Error(`Failed to run base selector at ${baseCommit.slice(0, 9)}: rev-parse --absolute-git-dir failed: ${err}`);
  }
  const gitDir = gitDirRes.stdout.toString().trim();

  const tempDir = mkdtempSync(join(tmpdir(), "guard-checks-base."));
  const tarPath = join(tempDir, ".base-archive.tar");
  try {
    // Extract the base tree via `git archive` instead of `git worktree add` so
    // parallel runs never contend on `.git/worktrees` locks or leave worktree entries.
    const archive = Bun.spawnSync(["git", "-C", repoRoot, "archive", "-o", tarPath, baseCommit], {
      stdout: "pipe",
      stderr: "pipe",
    });
    if (archive.exitCode !== 0) {
      const err = archive.stderr.toString().trim() || archive.stdout.toString().trim();
      throw new Error(`Failed to run base selector at ${baseCommit.slice(0, 9)}: git archive failed: ${err}`);
    }
    const untar = Bun.spawnSync(["tar", "-xf", tarPath, "-C", tempDir], {
      stdout: "pipe",
      stderr: "pipe",
    });
    rmSync(tarPath, { force: true });
    if (untar.exitCode !== 0) {
      const err = untar.stderr.toString().trim() || untar.stdout.toString().trim();
      throw new Error(`Failed to run base selector at ${baseCommit.slice(0, 9)}: tar extract failed: ${err}`);
    }

    const repoNodeModules = join(repoRoot, "node_modules");
    const wtNodeModules = join(tempDir, "node_modules");
    if (existsSync(repoNodeModules) && !existsSync(wtNodeModules)) {
      symlinkSync(repoNodeModules, wtNodeModules, "dir");
    }
    const baseScript = join(tempDir, "scripts/guard-checks.ts");
    if (!existsSync(baseScript)) {
      throw new Error(`Failed to run base selector at ${baseCommit.slice(0, 9)}: scripts/guard-checks.ts is missing`);
    }
    // Pair an ephemeral nonce file in tempDir with an env token so only this
    // inner invocation can suppress recursion; external callers cannot skip the union.
    const nonce = randomUUID();
    writeFileSync(join(tempDir, ".guard-checks-inner-nonce"), nonce);
    const childEnv: Record<string, string | undefined> = { ...process.env, GIT_DIR: gitDir, GUARD_CHECKS_BASE_UNION_NONCE: nonce };
    delete childEnv.GUARD_CHECKS_SKIP_BASE_UNION;
    const child = Bun.spawnSync(
      ["bun", "run", baseScript, baseCommit, headCommit, "--json"],
      {
        cwd: tempDir,
        env: childEnv,
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    if (child.exitCode !== 0) {
      const err = child.stderr.toString().trim() || child.stdout.toString().trim();
      throw new Error(`Failed to run base selector at ${baseCommit.slice(0, 9)} (exit ${child.exitCode}): ${err}`);
    }
    let parsed: { jobs?: Array<{ check?: string; command?: string }>; picks?: Array<{ command?: string }> };
    try {
      parsed = JSON.parse(child.stdout.toString().trim()) as typeof parsed;
    } catch (err) {
      throw new Error(`Failed to parse base selector JSON at ${baseCommit.slice(0, 9)}: ${String(err)}`);
    }
    if (!parsed || (!Array.isArray(parsed.jobs) && !Array.isArray(parsed.picks))) {
      throw new Error(`Base selector at ${baseCommit.slice(0, 9)} returned no jobs or picks`);
    }
    const names: string[] = [];
    const seen = new Set<string>();
    const addName = (name: string) => {
      if (!name || seen.has(name)) return;
      seen.add(name);
      names.push(name);
    };
    if (Array.isArray(parsed.jobs) && parsed.jobs.length > 0) {
      for (const job of parsed.jobs) {
        if (typeof job.check === "string" && job.check.trim()) {
          addName(job.check.trim());
        } else if (typeof job.command === "string") {
          const stripped = job.command.trim().replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+/, "");
          addName(stripped.startsWith("bun run ") ? stripped.slice("bun run ".length).trim() : stripped);
        }
      }
    } else if (Array.isArray(parsed.picks)) {
      for (const pick of parsed.picks) {
        if (typeof pick.command !== "string") continue;
        const stripped = pick.command.trim().replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+/, "");
        addName(stripped.startsWith("bun run ") ? stripped.slice("bun run ".length).trim() : stripped);
      }
    }
    if (names.length === 0) {
      throw new Error(`Base selector at ${baseCommit.slice(0, 9)} returned no check names`);
    }
    return names;
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

function consumeInnerBaseUnionNonce(root: string): boolean {
  if (process.env.GUARD_CHECKS_SKIP_BASE_UNION !== undefined) {
    throw new Error("GUARD_CHECKS_SKIP_BASE_UNION is not supported; base selector union cannot be skipped from the environment");
  }
  const envNonce = process.env.GUARD_CHECKS_BASE_UNION_NONCE;
  if (envNonce === undefined) return false;
  const noncePath = join(root, ".guard-checks-inner-nonce");
  if (!existsSync(noncePath)) {
    throw new Error("GUARD_CHECKS_BASE_UNION_NONCE is set without a matching inner nonce file");
  }
  const fileNonce = readFileSync(noncePath, "utf8").trim();
  rmSync(noncePath, { force: true });
  if (!fileNonce || fileNonce !== envNonce) {
    throw new Error("GUARD_CHECKS_BASE_UNION_NONCE does not match the inner nonce file");
  }
  return true;
}

if (import.meta.main) {
  const rawArgs = process.argv.slice(2);
  const json = rawArgs.includes("--json");
  const args = rawArgs.filter((arg) => arg !== "--json");
  if (args.length < 1 || args.length > 2 || args.some((arg) => arg.startsWith("--"))) {
    console.error("Usage: bun scripts/guard-checks.ts <base> <head> | <base>..<head> [--json]");
    process.exit(1);
  }
  const { baseRef, headRef, requestedBase } = resolveRangeRefs(args);
  const baseCommit = revParse(`${baseRef}^{commit}`);
  const headCommit = revParse(`${headRef}^{commit}`);
  if (!baseCommit || !headCommit) throw new Error(`Invalid comparison range: ${baseRef}...${headRef}`);
  const files = changedFilesBetween(baseCommit, headCommit);
  const comparison = {
    base: baseCommit,
    branch: process.env.CI_GUARD_BASE_REF || changelogBaseBranch(requestedBase, requestedBase === baseRef ? baseCommit : revParse(`${requestedBase}^{commit}`)) || "next",
    head: headCommit,
  };
  if (!/^[a-zA-Z0-9._/-]+$/.test(comparison.branch)) throw new Error("Invalid gate comparison branch");
  // Read changed package scripts and CI definitions/manifests from the candidate's
  // Git tree. The test inventory below also comes from the candidate.
  let packageJsonDiff: PackageJsonDiff | undefined;
  let headScripts: Record<string, string> | undefined;
  // Head scripts also matter when only a browser-checks file changed: a PR
  // can add `browser-checks/x.pw.ts` plus its package.json script, and the
  // base's GROUPS cannot name that script.
  const headScriptsNeeded = files.includes("package.json")
    || files.some((file) => /^browser-checks\/(?:on-demand\/)?[\w.-]+\.pw\.ts$/.test(file));
  if (headScriptsNeeded) {
    const basePkg = readJsonAtGitRef(baseRef, "package.json");
    const headPkg = readJsonAtGitRef(headRef, "package.json");
    if (files.includes("package.json") && basePkg && headPkg) packageJsonDiff = diffPackageJson(basePkg, headPkg);
    if (headPkg?.scripts && typeof headPkg.scripts === "object" && !Array.isArray(headPkg.scripts)) {
      headScripts = headPkg.scripts as Record<string, string>;
    }
  }
  let ciChecksDiff: CiChecksDiff | undefined;
  const manifestPaths = files.filter((file) => /^scripts\/ci-checks\/[a-z0-9-]+\.json$/.test(file));
  if (files.includes("scripts/ci-checks.ts") || manifestPaths.length > 0) {
    const baseCi = readTextAtGitRef(baseRef, "scripts/ci-checks.ts");
    const headCi = readTextAtGitRef(headRef, "scripts/ci-checks.ts");
    if (baseCi !== null && headCi !== null) {
      let base: Record<string, string> = {};
      let head: Record<string, string> = {};
      if (manifestPaths.length > 0) {
        base = readManifestsAtGitRef(baseRef);
        head = readManifestsAtGitRef(headRef);
      }
      ciChecksDiff = diffCiChecks(baseCi, headCi, { base, head });
    }
  }
  // Unchanged package scripts, component folders, imports, Sass importers and
  // known conformance inputs come from the base working tree.
  const root = process.cwd();
  const isInnerBaseRun = consumeInnerBaseUnionNonce(root);
  const [localPkg, components, matrixInputs, matrixChanged] = await Promise.all([
    Bun.file(join(root, "package.json")).json() as Promise<{ scripts: Record<string, string> }>,
    componentFolders(),
    collectMatrixInputPaths(root),
    matrixComponentsChanged(root, baseCommit, headCommit),
  ]);
  const trustedScripts = (readJsonAtGitRef(baseCommit, "package.json") as { scripts?: Record<string, string> } | null)?.scripts;
  const scripts = isInnerBaseRun ? trustedScripts ?? localPkg.scripts
    : unionCheckScripts(trustedScripts, headScripts ?? localPkg.scripts) ?? localPkg.scripts;
  const [imports, elements] = await Promise.all([
    componentImports(components),
    existsSync(join(root, "src/elements")) ? elementIndex(components) : Promise.resolve(undefined),
  ]);
  const exercises = elements ? await checkExercises(scripts, components, elements) : undefined;
  const styleImporters = collectStyleImporters(root, components);
  const testFiles = testFilesAtGitRef(headCommit);
  const matrixReadingTests = files.some((file) => file.startsWith("conformance/matrix/"))
    ? matrixReadingTestsAtGitRef(headCommit)
    : undefined;
  const labels = (process.env.CI_LABELS ?? "").split(/\s+/);
  const releaseType = gateReleaseType(comparison, files, labels);
  let checks = selectGuardChecks({ files, releaseType, labels, components, scripts, imports, elements, exercises, matrixInputs, matrixChanged, styleImporters, packageJsonDiff, ciChecksDiff, testFiles, matrixReadingTests });
  if (files.some(isSelectorFile) && !isInnerBaseRun) {
    const baseCheckNames = runBaseSelectorChecks(root, baseCommit, headCommit);
    checks = mergeBaseSelectorChecks(checks, baseCheckNames);
  }
  // The inner selector contributes its own guard picks. The outer plan adds
  // the lane and merge-evidence requirements once, after guard-only filters.
  const reasons = new Map(guardPicks(checks, comparison).map(pick => [pick.command, pick.reason]));
  const docs = releaseType === "docs";
  let jobs: GuardJob[] = guardJobs(checks, labels, comparison, scripts);
  const closed = closedCheckScope(files, releaseType);
  if (closed === "mixed" || (closed && labels.includes(FULL_LABEL))) {
    const allBrowserJobs = fullGroupsJobs(comparison, scripts).map(job => {
      const specs = browserSpecs(job.check, job.command, scripts[job.check]);
      return specs ? { ...job, specs } : job;
    });
    jobs = unionGuardJobs(jobs, allBrowserJobs);
  }
  if (!isInnerBaseRun) {
    const removedFiles = files.filter(file => file.endsWith(".test.ts") && !testFiles.includes(file));
    const laneSelection = loadLaneSelectionAtBase(baseCommit, headCommit, root, docs ? "docs" : null, {
      comparison, removedFiles, labels,
    });
    const laneJobs = laneCoverageJobs(laneSelection, comparison).map(job => {
      const specs = job.engine && browserSpecs(job.check, job.command, scripts[job.check]);
      return specs ? { ...job, specs } : job;
    });
    for (const { command } of laneJobs) {
      if (!reasons.has(command)) reasons.set(command, "merge lane selector");
    }
    const coverage = expectedCoverageJobs(files, comparison, {
      baseScripts: trustedScripts,
      headScripts: scripts,
      releaseType,
      removedFiles,
    });
    for (const { command } of [...coverage, ...(laneSelection.baseCoverage ?? [])]) {
      if (!reasons.has(command)) reasons.set(command, "merge evidence coverage");
    }
    jobs = unionGuardJobs(jobs, laneJobs, laneSelection.baseCoverage ?? [], coverage);
    if (trustedScripts && headScripts) {
      const removed = new Set(removedCheckScripts(trustedScripts, headScripts));
      const commandGaps = checkCommandCoverage({
        baseScripts: trustedScripts,
        headScripts,
        baseEngines: laneSelection.engines,
        changedFiles: files,
        readBaseSpec: file => readCommittedFile(baseCommit, file, root),
        readHeadSpec: file => readCommittedFile(headCommit, file, root),
      }, new Set(jobs.map(job => job.check)));
      if (commandGaps.length) throw new Error(commandGaps.join("\n"));
      jobs = jobs.filter(job => !removed.has(job.check));
    }
  }
  if (docs) jobs = jobs.filter(job => job.engine === null);
  const picks = [...new Map(jobs.map(job => [job.command, {
    command: job.command,
    kind: job.engine ? "browser" : guardKind(job.check),
    reason: reasons.get(job.command)!,
  }])).values()];
  const coverageReview = isInnerBaseRun ? [] : coverageReviewFiles(files,
    file => readCommittedFile(baseCommit, file, root), file => readCommittedFile(headCommit, file, root));
  if (json) {
    console.log(JSON.stringify({ base: baseCommit, head: headCommit, picks, jobs,
      ...(coverageReview.length ? { coverageReview } : {}) }));
  } else {
    const names = new Map(jobs.map(job => [
      job.command,
      job.command === guardCommand(job.check, comparison)
        ? formatGuardCheckLabel(job.check, comparison)
        : job.command,
    ]));
    console.log([
      ...picks.map(({ command, reason }) => `${names.get(command)}  # ${reason}`),
      ...coverageReview.map(file => `# Coverage review — look here: ${file}`),
    ].join("\n"));
  }
}
