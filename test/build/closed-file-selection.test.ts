import { expect, test } from "bun:test";
import { basename, extname } from "node:path";
import { CLOSED_CHECK_FILES } from "../../scripts/ci-check-plan";
import { select } from "../../scripts/ci-checks";
import { selectGuardChecks } from "../../scripts/guard-checks";
import { expectedCoverageJobs } from "../../scripts/merge-evidence";
import { renderGateLog, verifyGateLogCoverage } from "../../scripts/gate-log";
import rules from "../../.github/merge-evidence-rules.json";

const matrix = ["matrix:check", "matrix:variants:check"];
const settings = ".github/repository-settings.json";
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
  const excluded = [...paths, "scripts/ci-check-plan.ts", "scripts/**/*.md"].map(file => `:(exclude)${file}`);
  const roots = ["browser-checks", "test/pages", "test/fixtures", "scripts", "src", "playwright.config.ts"];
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
      failures.push(`${file} is referenced by ${consumer}`);
    }
    const scriptPattern = new RegExp(pattern.replaceAll("[:alnum:]", "A-Za-z0-9"));
    for (const [script, command] of Object.entries(scripts)) {
      if (scriptPattern.test(command)) failures.push(`${file} is referenced by the ${script} package script`);
    }
  }
  expect(failures).toEqual([]);
});
