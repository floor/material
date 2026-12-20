// scripts/release-scope.ts
//
// Classifies a release pull request into `main` (`release/*` or `next` -> `main`
// promotion) by release type per the release-flow policy (2026-12-20).
// Order: the version decides first:
// 1. `minor` (or major, `full-ci` label, or unreadable version): always takes
//    the full browser set in three engines plus speed readings, even when only
//    CHANGELOG.md and package.json change.
// 2. Within a `patch` bump only:
//    - `docs`: docs-only or changelog-only release; static checks only, no
//      browser checks, no speed readings.
//    - `patch`: changed component closure in three engines; speed readings only
//      when the diff touches a hot path (`src/core/`, `src/elements/`,
//      `src/theme/`, `src/styles/`).
import { appendFileSync, existsSync, readFileSync } from "node:fs";

export type ReleaseType = "minor" | "patch" | "docs";

export const HOT_PATH_PREFIXES = [
  "src/core/",
  "src/elements/",
  "src/theme/",
  "src/styles/",
] as const;

export interface ReleaseScopeInput {
  files: readonly string[];
  oldVersion?: string | null;
  newVersion?: string | null;
  packageJsonVersionOnly?: boolean;
  labels?: readonly string[];
}

export interface ReleaseScopeResult {
  releaseType: ReleaseType;
  hotPath: boolean;
  speedReadings: boolean;
  docsOnly: boolean;
  runAll: boolean;
  library: boolean;
  checks: boolean;
  packageJsonVersionOnly: boolean;
  reason: string;
}

export interface Semver {
  major: number;
  minor: number;
  patch: number;
}

export function parseSemver(version: string | null | undefined): Semver | null {
  if (!version) return null;
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.exec(version.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

export function isHotPath(file: string): boolean {
  return HOT_PATH_PREFIXES.some((prefix) => file.startsWith(prefix));
}

export function isDocOrChangelogFile(file: string, packageJsonVersionOnly: boolean): boolean {
  if (file === "package.json") return packageJsonVersionOnly;
  if (file === "CHANGELOG.md" || file.startsWith(".changes/")) return true;
  if (file === "README.md") return false;
  if (file === "CHARTER.md" || file === "AGENTS.md") return true;
  if (file.startsWith("docs/") || file.startsWith(".github/ISSUE_TEMPLATE/")) return true;
  if (file.endsWith(".md")) return true;
  return false;
}

export function isPackageJsonVersionOnly(
  oldPkg: Record<string, unknown> | null,
  newPkg: Record<string, unknown> | null,
): boolean {
  if (!oldPkg || !newPkg) return false;
  const strip = (pkg: Record<string, unknown>): Record<string, unknown> => {
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(pkg).sort()) {
      if (key === "version") continue;
      copy[key] = pkg[key];
    }
    return copy;
  };
  return JSON.stringify(strip(oldPkg)) === JSON.stringify(strip(newPkg));
}

function isLibraryFile(file: string, packageJsonVersionOnly: boolean): boolean {
  if (file === "package.json") return !packageJsonVersionOnly;
  return (
    file.startsWith("src/") ||
    file === "bun.lock" ||
    file === "bun.lockb" ||
    file.startsWith("tsconfig") ||
    file === "scripts/build.ts" ||
    file.startsWith("scripts/build-") ||
    file === "scripts/style-manifest.ts" ||
    file === "scripts/button-style-profile.ts" ||
    file === "scripts/optional-style-profiles.ts" ||
    file === "scripts/bottom-app-bar-toolbar-style.ts" ||
    file === "scripts/generate-token-catalogue.ts" ||
    file === "scripts/generate-themes.ts" ||
    file.startsWith("scripts/token-catalogue/") ||
    file === "scripts/svelte-package.ts" ||
    file === "scripts/consolidate-declarations.ts" ||
    file === "scripts/prune-declarations.ts" ||
    file === "scripts/strip-internal-declaration-docs.ts" ||
    file === "scripts/dist-modules.ts" ||
    file === "scripts/element-modules.ts" ||
    file === "scripts/package-styles.ts" ||
    file === "scripts/component-exports.ts"
  );
}

function isCheckFile(file: string): boolean {
  return (
    file === "README.md" ||
    file.startsWith("test/") ||
    file.startsWith("scripts/check-") ||
    file === "scripts/generate-adapters.ts" ||
    file.startsWith("scripts/fixtures/") ||
    file.startsWith("scripts/conformance/") ||
    file.startsWith("scripts/comparators/") ||
    file.startsWith(".github/workflows/") ||
    file.startsWith(".github/actions/")
  );
}

export function classifyReleasePr({
  files,
  oldVersion,
  newVersion,
  packageJsonVersionOnly = false,
  labels = [],
}: ReleaseScopeInput): ReleaseScopeResult {
  const hotPath = files.some(isHotPath);
  if (labels.includes("full-ci")) {
    return {
      releaseType: "minor",
      hotPath,
      speedReadings: true,
      docsOnly: false,
      runAll: true,
      library: true,
      checks: true,
      packageJsonVersionOnly,
      reason: "release PR carries full-ci label: full set + speed readings",
    };
  }

  if (files.length === 0) {
    return {
      releaseType: "minor",
      hotPath: false,
      speedReadings: true,
      docsOnly: false,
      runAll: true,
      library: true,
      checks: true,
      packageJsonVersionOnly,
      reason: "empty release diff: fail closed to full set + speed readings",
    };
  }

  const prev = parseSemver(oldVersion);
  const next = parseSemver(newVersion);
  const isPatchBump =
    prev !== null &&
    next !== null &&
    next.major === prev.major &&
    next.minor === prev.minor &&
    next.patch > prev.patch;

  // Version decides first: a minor/major bump (or unclassifiable version)
  // always takes the full set + speed readings, even when only CHANGELOG.md
  // and package.json change. Docs-only applies only within a patch.
  if (!isPatchBump) {
    return {
      releaseType: "minor",
      hotPath,
      speedReadings: true,
      docsOnly: false,
      runAll: true,
      library: true,
      checks: true,
      packageJsonVersionOnly,
      reason: prev && next
        ? `minor/major release (${oldVersion} -> ${newVersion}): full set + speed readings`
        : "release version bump could not be classified as patch: fail closed to full set + speed readings",
    };
  }

  const allDocsOrChangelog = files.every((file) => isDocOrChangelogFile(file, packageJsonVersionOnly));
  if (allDocsOrChangelog) {
    return {
      releaseType: "docs",
      hotPath: false,
      speedReadings: false,
      docsOnly: true,
      runAll: false,
      library: false,
      checks: false,
      packageJsonVersionOnly,
      reason: `docs-only or changelog-only patch release (${oldVersion} -> ${newVersion}): static checks only`,
    };
  }

  let library = false;
  let checks = false;
  for (const file of files) {
    if (isDocOrChangelogFile(file, packageJsonVersionOnly)) continue;
    if (isLibraryFile(file, packageJsonVersionOnly)) library = true;
    else if (isCheckFile(file)) checks = true;
    else checks = true;
  }
  return {
    releaseType: "patch",
    hotPath,
    speedReadings: hotPath,
    docsOnly: false,
    runAll: false,
    library,
    checks,
    packageJsonVersionOnly,
    reason: hotPath
      ? `patch release (${oldVersion} -> ${newVersion}) on hot path: changed closure in three engines + speed readings`
      : `patch release (${oldVersion} -> ${newVersion}): changed closure in three engines`,
  };
}

function readJsonAtRef(ref: string, path: string): Record<string, unknown> | null {
  const child = Bun.spawnSync(["git", "show", `${ref}:${path}`], { stdout: "pipe", stderr: "pipe" });
  if (child.exitCode !== 0) return null;
  try {
    const parsed = JSON.parse(child.stdout.toString()) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

if (import.meta.main) {
  const baseSha = process.env.BASE_SHA || "";
  const listPath = process.env.CI_CHANGED_FILES || "";
  const files = listPath && existsSync(listPath)
    ? readFileSync(listPath, "utf8").split("\n").map((line) => line.trim()).filter(Boolean)
    : [];
  const labels = (process.env.CI_LABELS ?? "").split(/\s+/).filter(Boolean);
  const oldPkg = baseSha ? readJsonAtRef(baseSha, "package.json") : null;
  const newPkg = readJsonAtRef("HEAD", "package.json");
  const oldVersion = typeof oldPkg?.version === "string" ? oldPkg.version : null;
  const newVersion = typeof newPkg?.version === "string" ? newPkg.version : null;
  const packageJsonVersionOnly = isPackageJsonVersionOnly(oldPkg, newPkg);

  const result = classifyReleasePr({
    files,
    oldVersion,
    newVersion,
    packageJsonVersionOnly,
    labels,
  });

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(result));
  } else {
    console.log(result.reason);
    console.log(`release_type=${result.releaseType} hot_path=${result.hotPath} speed_readings=${result.speedReadings} docs_only=${result.docsOnly} run_all=${result.runAll}`);
  }

  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      [
        `release_type=${result.releaseType}`,
        `hot_path=${result.hotPath}`,
        `speed_readings=${result.speedReadings}`,
        `docs_only=${result.docsOnly}`,
        `run_all=${result.runAll}`,
        `library=${result.library}`,
        `checks=${result.checks}`,
        `package_json_version_only=${result.packageJsonVersionOnly}`,
      ].join("\n") + "\n",
    );
  }
}
