// scripts/guard-checks.ts
//
// Selects the checks a merge guard must run for a git diff (`<base> <head>` or
// `<base>..<head>`), one per line with its reason. Builds from what the
// repository already knows:
// - scripts/ci-checks.ts (GROUPS and the components-built-on rule) and the per-component
//   check manifests scripts/ci-checks/<component>.json (COVERS, NO_CHECK_OF_ITS_OWN);
// - shared pre-upgrade inputs -> every `*-server:check` and `*-adapters:check`;
// - scripts/conformance/matrix-inputs.ts -> `matrix:provenance` and `matrix:check`;
// - stylesheet changes -> `bun test test/styles`, `styles-package:check`,
//   and `combined-stylesheet-pins:check`;
// - always -> `build` first, then `lint`, `ts:check`, `tooling:check`,
//   `ids:check`, `public-names:check`, `changelog:check`, and `bun test test/build`;
// - a check script the browser matrix does not name (STANDALONE_CHECK_SCRIPTS),
//   including one a workflow runs directly -> its standalone check or the
//   always-run suite that covers it.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { componentFolders, componentImports, QUEUED_BRANCH, select, type Imports } from "./ci-checks";
import { mergeCheckManifests, parseCheckManifest, type CheckManifest } from "./ci-check-manifests";
import { entries } from "./conformance/entries";
import { sourceFiles } from "./conformance/matrix-hash";
import { matrixBindings, matrixBuildInputs, matrixFixtureInputs } from "./conformance/matrix-inputs";

export interface GuardCheck {
  check: string;
  reasons: string[];
}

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
  components: ReadonlySet<string>;
  scripts: Readonly<Record<string, string>>;
  imports: Imports;
  matrixInputs: ReadonlySet<string>;
  packageJsonDiff?: PackageJsonDiff;
  ciChecksDiff?: CiChecksDiff;
}

const ALWAYS_CHECKS: readonly { check: string; reason: string }[] = [
  { check: "build", reason: "always (first)" },
  { check: "lint", reason: "always" },
  { check: "ts:check", reason: "always" },
  { check: "tooling:check", reason: "always" },
  { check: "ids:check", reason: "always" },
  { check: "public-names:check", reason: "always" },
  { check: "changelog:check", reason: "always" },
  { check: "bun test test/build", reason: "always" },
];

const STYLESHEET_CHECKS: readonly string[] = [
  "bun test test/styles",
  "styles-package:check",
  "combined-stylesheet-pins:check",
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
  "scripts/check-release-sync.ts": ["release-sync:check"],
  "scripts/check-review-current.ts": ["bun test test/build"],
  // Run through check-elements.ts menu-dense-padding: an edit to the helper
  // runs that check, not the whole matrix.
  "scripts/check-menu-dense-padding.ts": ["menu-dense-padding:check"],
  // Tooling for the picker itself: its tests cover it.
  "scripts/guard-checks.ts": ["bun test test/build"],
};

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
  if (canonicalJson(withoutScripts(base)) !== canonicalJson(withoutScripts(head))) {
    return { scriptsOnly: false, added: [], changed: [], removed: [] };
  }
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
  return { scriptsOnly: true, added, changed, removed };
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

export function selectGuardChecks({ files, components, scripts, imports, matrixInputs, packageJsonDiff, ciChecksDiff }: GuardInput): GuardCheck[] {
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

  const narrowPackageJson = files.includes("package.json") &&
    packageJsonDiff?.scriptsOnly === true &&
    packageJsonDiff.removed.length === 0;
  const manifestFiles = files.filter((file) => /^scripts\/ci-checks\/[a-z0-9-]+\.json$/.test(file));
  const narrowCiChecks = (files.includes("scripts/ci-checks.ts") || manifestFiles.length > 0) && ciChecksDiff?.entriesOnly === true;
  const coveredCheckScripts = new Set<string>();
  if (narrowPackageJson && packageJsonDiff) {
    for (const name of packageJsonDiff.added) {
      add(name, `package.json script ${name} added`);
      for (const token of (scripts[name] ?? "").split(/\s+/)) {
        if (/^scripts\/check-[\w.-]+\.ts$/.test(token)) coveredCheckScripts.add(token);
      }
    }
    for (const name of packageJsonDiff.changed) {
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

  const matrixFiles = effectiveFiles.filter((file) => file.startsWith("src/") || matrixInputs.has(file));
  if (matrixFiles.length > 0) {
    const reason = `conformance matrix input (${summarizeFiles(matrixFiles)})`;
    add("matrix:provenance", reason);
    add("matrix:check", reason);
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
      files: effectiveFiles,
      fastTier: true,
      base: QUEUED_BRANCH,
      components,
      scripts,
      imports,
    });
    for (const check of ci.checks) add(check, `ci-checks (${ci.reason})`);
  }

  return ordered;
}

interface ChangelogComparison {
  base: string;
  branch: string;
  head: string;
}

export const formatGuardChecks = (checks: readonly GuardCheck[], changelog?: ChangelogComparison): string =>
  checks.map(({ check, reasons }) => {
    const command = check === "changelog:check" && changelog
      ? `CHANGELOG_BASE=${changelog.base} CHANGELOG_BASE_REF=${changelog.branch} CHANGELOG_HEAD=${changelog.head} bun run ${check}`
      : check;
    return `${command}  # ${reasons.join("; ")}`;
  }).join("\n");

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

function changedFilesFromGit(range: string): string[] {
  const child = Bun.spawnSync(["git", "diff", "--name-only", range], { stdout: "pipe", stderr: "pipe" });
  if (child.exitCode !== 0) {
    const err = child.stderr.toString().trim();
    throw new Error(`git diff --name-only ${range} failed: ${err || `exit ${child.exitCode}`}`);
  }
  return child.stdout.toString().split("\n").map((line) => line.trim()).filter(Boolean);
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

function resolveRangeRefs(args: readonly string[]): { range: string; baseRef: string; headRef: string; requestedBase: string } {
  if (args.length === 2) {
    const [baseRef, headRef] = args as readonly [string, string];
    return { range: `${baseRef}..${headRef}`, baseRef, headRef, requestedBase: baseRef };
  }
  const arg = args[0]!;
  if (arg.includes("...")) {
    const [left = "HEAD", right = "HEAD"] = arg.split("...");
    const mb = Bun.spawnSync(["git", "merge-base", left || "HEAD", right || "HEAD"], { stdout: "pipe", stderr: "pipe" });
    const baseRef = mb.exitCode === 0 ? mb.stdout.toString().trim() : (left || "HEAD");
    return { range: arg, baseRef, headRef: right || "HEAD", requestedBase: left || "HEAD" };
  }
  if (arg.includes("..")) {
    const [left = "HEAD", right = "HEAD"] = arg.split("..");
    return { range: arg, baseRef: left || "HEAD", headRef: right || "HEAD", requestedBase: left || "HEAD" };
  }
  return { range: `${arg}..HEAD`, baseRef: arg, headRef: "HEAD", requestedBase: arg };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length < 1 || args.length > 2) {
    console.error("Usage: bun scripts/guard-checks.ts <base> <head> | <base>..<head>");
    process.exit(1);
  }
  const { range, baseRef, headRef, requestedBase } = resolveRangeRefs(args);
  const files = changedFilesFromGit(range);
  const baseCommit = revParse(`${baseRef}^{commit}`);
  const headCommit = revParse(`${headRef}^{commit}`);
  if (!baseCommit || !headCommit) throw new Error(`Invalid comparison range: ${range}`);
  const changelog = {
    base: baseCommit,
    branch: changelogBaseBranch(requestedBase, requestedBase === baseRef ? baseCommit : revParse(`${requestedBase}^{commit}`)),
    head: headCommit,
  };
  let packageJsonDiff: PackageJsonDiff | undefined;
  let headScripts: Record<string, string> | undefined;
  if (files.includes("package.json")) {
    const basePkg = readJsonAtGitRef(baseRef, "package.json");
    const headPkg = readJsonAtGitRef(headRef, "package.json");
    if (basePkg && headPkg) packageJsonDiff = diffPackageJson(basePkg, headPkg);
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
  const root = process.cwd();
  const [localPkg, components, matrixInputs] = await Promise.all([
    Bun.file(join(root, "package.json")).json() as Promise<{ scripts: Record<string, string> }>,
    componentFolders(),
    collectMatrixInputPaths(root),
  ]);
  const scripts = headScripts ?? localPkg.scripts;
  const imports = await componentImports(components);
  const checks = selectGuardChecks({ files, components, scripts, imports, matrixInputs, packageJsonDiff, ciChecksDiff });
  console.log(formatGuardChecks(checks, changelog));
}
