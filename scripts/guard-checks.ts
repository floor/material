// scripts/guard-checks.ts
//
// Selects the checks a merge guard must run for a git diff (`<base> <head>` or
// `<base>..<head>`), one per line with its reason. Builds from what the
// repository already knows:
// - scripts/ci-checks.ts (COVERS, GROUPS and the components-built-on rule);
// - shared pre-upgrade inputs -> every `*-server:check` and `*-adapters:check`;
// - scripts/conformance/matrix-inputs.ts -> `matrix:provenance` and `matrix:check`;
// - stylesheet changes -> `bun test test/styles`, `styles-package:check`,
//   and `combined-stylesheet-pins:check`;
// - always -> `build` first, then `lint`, `ts:check`, `tooling:check`,
//   `ids:check`, `public-names:check`, and `bun test test/build`.
import { join } from "node:path";
import { componentFolders, componentImports, QUEUED_BRANCH, select, type Imports } from "./ci-checks";
import { entries } from "./conformance/entries";
import { sourceFiles } from "./conformance/matrix-hash";
import { matrixBindings, matrixBuildInputs, matrixFixtureInputs } from "./conformance/matrix-inputs";

export interface GuardCheck {
  check: string;
  reasons: string[];
}

export interface GuardInput {
  files: readonly string[];
  components: ReadonlySet<string>;
  scripts: Readonly<Record<string, string>>;
  imports: Imports;
  matrixInputs: ReadonlySet<string>;
}

const ALWAYS_CHECKS: readonly { check: string; reason: string }[] = [
  { check: "build", reason: "always (first)" },
  { check: "lint", reason: "always" },
  { check: "ts:check", reason: "always" },
  { check: "tooling:check", reason: "always" },
  { check: "ids:check", reason: "always" },
  { check: "public-names:check", reason: "always" },
  { check: "bun test test/build", reason: "always" },
];

const STYLESHEET_CHECKS: readonly string[] = [
  "bun test test/styles",
  "styles-package:check",
  "combined-stylesheet-pins:check",
];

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
    "conformance/overrides.json",
    "conformance/spec-values.json",
    "scripts/conformance/matrix-bindings.ts",
  ]);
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

export function selectGuardChecks({ files, components, scripts, imports, matrixInputs }: GuardInput): GuardCheck[] {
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

  const stylesheetFiles = files.filter(isStylesheetChange);
  if (stylesheetFiles.length > 0) {
    const reason = `stylesheet change (${summarizeFiles(stylesheetFiles)})`;
    for (const check of STYLESHEET_CHECKS) add(check, reason);
  }

  const matrixFiles = files.filter((file) => file.startsWith("src/") || matrixInputs.has(file));
  if (matrixFiles.length > 0) {
    const reason = `conformance matrix input (${summarizeFiles(matrixFiles)})`;
    add("matrix:provenance", reason);
    add("matrix:check", reason);
  }

  const preupgradeFiles = files.filter(isSharedPreupgradeInput);
  if (preupgradeFiles.length > 0) {
    const reason = `shared pre-upgrade input (${summarizeFiles(preupgradeFiles)})`;
    const serverAndAdapterChecks = Object.keys(scripts)
      .filter((name) => name.endsWith("-server:check") || name.endsWith("-adapters:check"))
      .sort();
    for (const check of serverAndAdapterChecks) add(check, reason);
  }

  const ci = select({
    files,
    fastTier: true,
    base: QUEUED_BRANCH,
    components,
    scripts,
    imports,
  });
  for (const check of ci.checks) add(check, `ci-checks (${ci.reason})`);

  return ordered;
}

export const formatGuardChecks = (checks: readonly GuardCheck[]): string =>
  checks.map(({ check, reasons }) => `${check}  # ${reasons.join("; ")}`).join("\n");

function changedFilesFromGit(range: string): string[] {
  const child = Bun.spawnSync(["git", "diff", "--name-only", range], { stdout: "pipe", stderr: "pipe" });
  if (child.exitCode !== 0) {
    const err = child.stderr.toString().trim();
    throw new Error(`git diff --name-only ${range} failed: ${err || `exit ${child.exitCode}`}`);
  }
  return child.stdout.toString().split("\n").map((line) => line.trim()).filter(Boolean);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length < 1 || args.length > 2) {
    console.error("Usage: bun scripts/guard-checks.ts <base> <head> | <base>..<head>");
    process.exit(1);
  }
  const range = args.length === 2 ? `${args[0]}..${args[1]}` : (args[0]!.includes("..") ? args[0]! : `${args[0]}..HEAD`);
  const files = changedFilesFromGit(range);
  const root = process.cwd();
  const [{ scripts }, components, matrixInputs] = await Promise.all([
    Bun.file(join(root, "package.json")).json() as Promise<{ scripts: Record<string, string> }>,
    componentFolders(),
    collectMatrixInputPaths(root),
  ]);
  const imports = await componentImports(components);
  const checks = selectGuardChecks({ files, components, scripts, imports, matrixInputs });
  console.log(formatGuardChecks(checks));
}
