import { expect, test } from "bun:test";
import { statSync } from "node:fs";
import { basename, extname } from "node:path";
import { CLOSED_CHECK_FILES, closedCheckScope } from "../../scripts/ci-check-plan";
import { select } from "../../scripts/ci-checks";
import { selectGuardChecks } from "../../scripts/guard-checks";
import { expectedCoverageJobs } from "../../scripts/merge-evidence";
import { renderGateLog, verifyGateLogCoverage } from "../../scripts/gate-log";
import rules from "../../.github/merge-evidence-rules.json";

const matrix = ["matrix:check", "matrix:variants:check"];
const settings = "test/build/workflow-triggers.test.ts";
const exporter = "scripts/conformance/md3io/export-families.py";
const comparison = { base: "a".repeat(40), head: "b".repeat(40), branch: "next" };
const input = { components: new Set<string>(), imports: new Map(), scripts: {}, matrixInputs: new Set<string>() };

test("closed-file changes select both matrix checks without expanding browser selection", () => {
  for (const files of [[settings], [exporter], [settings, exporter]]) {
    const selection = select({ ...input, files, base: "main", fastTier: true });
    expect(selection.full).toBe(false);
    expect(selection.forced).toBe(true);
    expect([...selection.checks].sort()).toEqual(matrix);
    const guard = selectGuardChecks({ ...input, files }).map(pick => pick.check);
    expect(guard).toEqual(expect.arrayContaining(["build", "lint", "bun test", ...matrix]));
    expect(guard).not.toContain("core:check");
    const expected = expectedCoverageJobs(files, comparison);
    expect(expected.map(job => job.check)).toEqual(expect.arrayContaining(["build", "lint", "bun test", ...matrix]));
    expect([...new Set(expected.filter(job => job.engine).map(job => job.check))].sort()).toEqual(matrix);
  }
});

test("one unrelated file or an explicit full request restores the full selection", () => {
  for (const other of ["README.md", "test/build/unrelated.test.ts", settings + ".backup"]) {
    const files = [exporter, other];
    expect(select({ ...input, files, base: "main", fastTier: true }).full).toBe(true);
    expect(selectGuardChecks({ ...input, files }).map(job => job.check))
      .toEqual(expect.arrayContaining(["bun test", "core:check", ...matrix]));
  }
  expect(select({ ...input, files: [settings], labels: ["full-ci"], base: "main", fastTier: true }).full).toBe(true);
});

test("gate verification requires the matrix rows and the whole unit suite for an exact closed path", () => {
  const changedFiles = [settings];
  const jobs = expectedCoverageJobs(changedFiles, comparison);
  const omit = new Set(["matrix:variants:check", "bun test"]);
  const recorded = jobs.filter(job => !omit.has(job.check));
  const log = renderGateLog({
    base: comparison.base, head: comparison.head, lane: "fast", jobs: recorded,
    records: recorded.map(job => ({ command: job.command, exitCode: 0, seconds: 1 })),
    size: "own 0 B", signature: "**Agent:** Gemini Neon 4 · reviewer",
  });
  const result = verifyGateLogCoverage(log, [], rules, { comparison, changedFiles });
  expect(result.ok).toBe(false);
  expect(result.missing).toContain("bun test");
  expect(result.missing).toContain("bun run matrix:variants:check");
});

test("closed paths are not inputs to browser checks, pages or package scripts", async () => {
  const paths = [...CLOSED_CHECK_FILES.settings, ...CLOSED_CHECK_FILES.export];
  const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
  // Scan shared source and helpers too, since browser entry points import and
  // launch them. Standalone settings/export inputs can reference each other.
  const excluded = [...paths, "scripts/ci-check-plan.ts", "test/build/closed-file-selection.test.ts"]
    .map(file => `:(exclude)${file}`);
  const roots = [".github/workflows", "browser-checks", "test", "scripts", "src", "playwright.config.ts"];
  const reviewedReferences: Record<string, readonly string[]> = {
    "test/build/workflow-triggers.test.ts": ["test/scripts/fixtures/release-gate-log-7899660925.md"],
    "scripts/conformance/md3io/export-families.py": [
      ".github/workflows/conformance-export.yml",
      "scripts/conformance/md3io/README.md",
    ],
    "scripts/conformance/md3io/export_totals.py": ["scripts/conformance/md3io/README.md"],
    "test/scripts/md3io-export-totals.test.ts": [
      "test/build/guard-checks.test.ts",
      "test/scripts/fixtures/merge-evidence/pr-2225-gate-log.md",
    ],
  };
  const failures: string[] = [];
  for (const file of paths) {
    // Match the name with or without its extension and parent directories,
    // including Python imports and shell invocations from another directory.
    const name = basename(file, extname(file)).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = `(^|[^[:alnum:]_-])${name}([^[:alnum:]_-]|$)`;
    const result = Bun.spawnSync(["git", "grep", "-l", "-E", pattern, "--", ...roots, ...excluded], {
      stdout: "pipe", stderr: "pipe",
    });
    if (result.exitCode !== 0 && result.exitCode !== 1) throw new Error(result.stderr.toString());
    for (const consumer of result.stdout.toString().trim().split("\n").filter(Boolean)) {
      if (!reviewedReferences[file]?.includes(consumer)) {
        failures.push(`${file} is referenced by ${consumer}`);
      }
    }
    const scriptPattern = new RegExp(pattern.replaceAll("[:alnum:]", "A-Za-z0-9"));
    for (const [script, command] of Object.entries(scripts)) {
      if (scriptPattern.test(command)) failures.push(`${file} is referenced by the ${script} package script`);
    }
  }
  expect(failures).toEqual([]);
});

// The list is deliberately repeated here so that selecting fewer checks
// requires an explicit review of each new path and why it qualifies.
const reviewedPaths = {
  settings: {
    "test/build/workflow-triggers.test.ts": "Unit coverage of workflow event and permission rules.",
  },
  export: {
    "scripts/conformance/md3io/export-families.py": "Standalone conformance export workflow entry point.",
    "scripts/conformance/md3io/export_totals.py": "Computes totals for that export.",
    "scripts/conformance/md3io/generator_guard.py": "Reports generator failures to that export.",
    "test/build/conformance-export.test.ts": "Unit coverage for the standalone workflow and export entry point.",
    "test/scripts/md3io-export-fault.test.ts": "Unit coverage for exporter error handling.",
    "test/scripts/md3io-export-totals.test.ts": "Unit coverage for exporter aggregate counts.",
  },
};

test("closed lists contain only reviewed, existing files outside protected paths", () => {
  for (const list of ["settings", "export"] as const) {
    const files = CLOSED_CHECK_FILES[list];
    expect([...files].sort()).toEqual(Object.keys(reviewedPaths[list]).sort());
    for (const file of files) {
      expect(statSync(file).isFile(), file).toBe(true);
      expect(file).not.toMatch(/^(?:src|conformance|browser-checks|scripts\/ci-checks)\/|(?:^|\/)(?:package\.json|[^/]*[-.]lock(?:\.[^/]+)?|bun\.lockb|npm-shrinkwrap\.json)$/);
    }
  }
});

test("docs releases bypass closed-list selection and coverage", () => {
  const files = [settings, "package.json", "CHANGELOG.md"];
  expect(closedCheckScope(files, "docs")).toBeUndefined();
  expect(select({ ...input, files, releaseType: "docs" }).checks).toEqual([]);
  const guard = selectGuardChecks({ ...input, files, releaseType: "docs" });
  expect(guard.map(job => job.check)).not.toContain("bun test");
  const jobs = expectedCoverageJobs(files, comparison, { releaseType: "docs" });
  expect(jobs.map(job => job.check)).not.toContain("bun test");
  const staticJobs = jobs.filter(job => job.check === "lint");
  const log = renderGateLog({
    base: comparison.base, head: comparison.head, lane: "core", jobs: staticJobs,
    records: staticJobs.map(job => ({ command: job.command, exitCode: 0, seconds: 1 })),
    size: "own 0 B", signature: "**Agent:** Gemini Neon 4 · reviewer",
  });
  const result = verifyGateLogCoverage(log, staticJobs, rules, {
    comparison, changedFiles: files, releaseType: "docs", requireFullGroups: false,
  });
  expect(result.missing).toEqual([]);
});
