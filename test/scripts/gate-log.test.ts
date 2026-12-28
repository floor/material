import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  declaredEnginesOfCheck,
  fullCiJobForGateCommand,
  fullGroupsJobs,
  gateOfJob,
  isReleaseGateLog,
  parseRunRecords,
  renderGateLog as rawRenderGateLog,
  verifyFullCiRun,
  verifyGateLogCoverage as rawVerifyGateLogCoverage,
  withFullGroups,
  type GuardComparisonRef,
  type GuardJob,
  type GuardPlan,
  type RenderGateLogOptions,
  type RunRecord,
  type VerifyGateLogOptions,
} from "../../scripts/gate-log";
import { GROUPS } from "../../scripts/ci-checks";
import { guardKind, PACKAGE_CHECKS } from "../../scripts/guard-checks";
import { parseGateLog, type MergeEvidenceRules } from "../../scripts/merge-evidence";

const RULES = JSON.parse(
  readFileSync(resolve(import.meta.dir, "../../.github/merge-evidence-rules.json"), "utf8"),
) as MergeEvidenceRules;

const RELEASE_LOG_7899660925 = readFileSync(
  resolve(import.meta.dir, "fixtures/release-gate-log-7899660925.md"),
  "utf8",
);
const RELEASE_LOG_8074796122 = readFileSync(
  resolve(import.meta.dir, "fixtures/release-gate-log-8074796122.md"),
  "utf8",
);
const RELEASE_LOG_8072682274 = readFileSync(
  resolve(import.meta.dir, "fixtures/release-gate-log-8072682274.md"),
  "utf8",
);

type JobFixture = { name: string; status: string; conclusion: string; run_attempt?: number };
const CI_RUN_JOBS = JSON.parse(
  readFileSync(resolve(import.meta.dir, "fixtures/ci-run-jobs.json"), "utf8"),
) as Record<string, JobFixture[]>;
const FULL_CI_RUN = "52285261398";
const SMALL_CI_RUN = "52332584396";
const FULL_CI_JOBS = CI_RUN_JOBS[FULL_CI_RUN]!;
const SMALL_CI_JOBS = CI_RUN_JOBS[SMALL_CI_RUN]!;
const COMPLETE_CI_JOBS: JobFixture[] = [
  ...FULL_CI_JOBS,
  { name: "browser (forced-colors-edges-firefox)", status: "completed", conclusion: "success", run_attempt: 1 },
  { name: "browser (ssr-upgrade-webkit)", status: "completed", conclusion: "success", run_attempt: 1 },
];

const fullCiVerifier = (runId: string, jobs: readonly JobFixture[]) =>
  (id: string, head: string) => ({
    ok: id === runId && head === HEAD,
    ...(id === runId && head === HEAD ? { jobs, runAttempt: 1 } : {}),
  });

const BASE = "393aaf84e0ed5358f4f2b5039437176b56566611";
const HEAD = "305f4d2042eabf27b380ec4775adbab92aacff98";
const WORKSPACE_CI_FILES = (() => {
  const repoRoot = resolve(import.meta.dir, "../..");
  const manifestsDir = join(repoRoot, "scripts/ci-checks");
  return {
    ciChecksSource: readFileSync(join(repoRoot, "scripts/ci-checks.ts"), "utf8"),
    manifests: Object.fromEntries(
      readdirSync(manifestsDir)
        .filter((name) => name.endsWith(".json"))
        .map((name) => [name, readFileSync(join(manifestsDir, name), "utf8")]),
    ),
  };
})();
const renderGateLog = (options: RenderGateLogOptions): string =>
  rawRenderGateLog({
    headCiFiles: WORKSPACE_CI_FILES,
    rules: RULES,
    changedFiles: options.lane === "fast" ? ["README.extra.md"] : ["src/core/theme/index.ts"],
    ...options,
  });
const verifyGateLogCoverage = (
  body: string,
  expectedJobs: readonly GuardJob[],
  rules: MergeEvidenceRules,
  options: VerifyGateLogOptions = {},
): ReturnType<typeof rawVerifyGateLogCoverage> =>
  rawVerifyGateLogCoverage(body, expectedJobs, rules, { headCiFiles: WORKSPACE_CI_FILES, ...options });
const checkoutHead = (cwd = process.cwd()): string =>
  Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd, stdout: "pipe" }).stdout.toString().trim();
const CHANGELOG_CMD = `CHANGELOG_BASE=${BASE} CHANGELOG_BASE_REF=next CHANGELOG_HEAD=${HEAD} bun run changelog:check`;

const SAMPLE_JOBS: GuardJob[] = [
  { check: "build", command: "bun run build", engine: null },
  { check: "lint", command: "bun run lint", engine: null },
  { check: "ts:check", command: "bun run ts:check", engine: null },
  { check: "size:check", command: "bun run size:check", engine: null },
  { check: "changelog:check", command: CHANGELOG_CMD, engine: null },
  { check: "bun test --isolate test/build", command: "bun test --isolate test/build", engine: null },
  { check: "elements:check:a", command: "bun run elements:check:a", engine: "chromium" },
];

const SAMPLE_RECORDS: RunRecord[] = [
  { command: "bun run build", exitCode: 0, seconds: 42 },
  { command: "bun run lint", exitCode: 0, seconds: 15 },
  { command: "bun run ts:check", exitCode: 0, seconds: 25 },
  { command: "bun run size:check", exitCode: 0, seconds: 6 },
  { command: CHANGELOG_CMD, exitCode: 0, seconds: 0 },
  { command: "bun test --isolate test/build", exitCode: 0, seconds: 70 },
  { command: "bun run elements:check:a", exitCode: 0, seconds: 200, declaredEngines: ["chromium", "webkit"] },
];

describe("scripts/gate-log.ts", () => {
  test("maps guard-checks jobs to gate-log categories and reads declared engines from GROUPS", () => {
    expect(gateOfJob({ check: "build", engine: null })).toBe("build");
    expect(gateOfJob({ check: "bun test --isolate test/build", engine: null })).toBe("tests");
    expect(gateOfJob({ check: "size:check", engine: null })).toBe("package");
    expect(gateOfJob({ check: "lint", engine: null })).toBe("static");
    expect(gateOfJob({ check: "elements:check:a", engine: "chromium" })).toBe("browser");
    expect(gateOfJob({ check: "release-sync:check", engine: null })).toBe("package");
    for (const check of PACKAGE_CHECKS) {
      expect(gateOfJob({ check, engine: null })).toBe("package");
      expect(guardKind(check)).toBe("package");
    }
    expect(declaredEnginesOfCheck("elements:check:a")).toContain("chromium");
    expect(declaredEnginesOfCheck("lint")).toEqual([]);
  });

  test("renderGateLog builds a valid v1 log from guard-checks jobs and actual run outputs", () => {
    const markdown = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: SAMPLE_JOBS,
      records: SAMPLE_RECORDS,
      size: "1,150,050 B packed (+11,834 B since v3.20.2); own 0 B over next 393aaf84e.",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });

    const parsed = parseGateLog(markdown, RULES);
    expect(parsed.gaps).toEqual([]);
    expect(parsed.head).toBe(HEAD);
    expect(parsed.next).toBe(BASE);
    expect(parsed.lane).toBe("core");
    expect(parsed.engines).toBe("chromium webkit");
    expect(parsed.result).toBe("pass");
    expect(parsed.total).toBe(358);

    const coverage = verifyGateLogCoverage(markdown, SAMPLE_JOBS, RULES);
    expect(coverage.ok).toBe(true);
    expect(coverage.missing).toEqual([]);
    expect(coverage.gaps).toEqual([]);
  });

  test("renderGateLog refuses to emit a log when any guard-checks pick lacks a recorded run", () => {
    const withoutBuildTests = SAMPLE_RECORDS.filter((r) => r.command !== "bun test --isolate test/build");
    expect(() =>
      renderGateLog({
        base: BASE,
        head: HEAD,
        lane: "core",
        jobs: SAMPLE_JOBS,
        records: withoutBuildTests,
        size: "own 0 B",
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      }),
    ).toThrow(/bun test --isolate test\/build/);
  });

  test("renderGateLog marks Result: fail when a recorded run exited non-zero", () => {
    const withFailure = SAMPLE_RECORDS.map((r) =>
      r.command === "bun run lint" ? { ...r, exitCode: 1 } : r,
    );
    const markdown = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "fast",
      jobs: SAMPLE_JOBS,
      records: withFailure,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(markdown).toContain("| static | `bun run lint` | fail | 15 |");
    expect(markdown).toContain("Result: fail");
    const coverage = verifyGateLogCoverage(markdown, SAMPLE_JOBS, RULES);
    expect(coverage.ok).toBe(false);
    expect(coverage.failed).toEqual(["bun run lint"]);
  });

  test("rejects recorded stderr lines longer than 240 characters", () => {
    const record = { ...SAMPLE_RECORDS[0]!, exitCode: 2, firstStderrLine: "x".repeat(240) };
    expect(parseRunRecords(JSON.stringify(record))).toEqual([record]);
    expect(() => parseRunRecords(JSON.stringify({ ...record, firstStderrLine: `${record.firstStderrLine}x` })))
      .toThrow("invalid stderr line");
  });

  test("redacts stderr when rendering older run records", () => {
    const token = `ghp_${"a".repeat(36)}`;
    const markdown = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "fast",
      jobs: [SAMPLE_JOBS[0]!],
      records: [{ ...SAMPLE_RECORDS[0]!, exitCode: 2, firstStderrLine: `Rejected ${token}` }],
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(markdown).toContain("Rejected [REDACTED]");
    expect(markdown).not.toContain(token);
  });

  test("renderGateLog and verifyGateLogCoverage enforce Full CI run verification when fullCiCheck is supplied", () => {
    const nonBrowserOnly = SAMPLE_RECORDS.filter((r) => !r.declaredEngines);
    expect(() =>
      renderGateLog({
        base: BASE,
        head: HEAD,
        lane: "core",
        jobs: SAMPLE_JOBS,
        records: nonBrowserOnly,
        fullCi: "50649580466",
        fullCiCheck: () => ({ ok: false, reason: "Full CI 50649580466 status is in_progress (expected completed)" }),
        size: "own 0 B",
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      }),
    ).toThrow(/in_progress/);

    const markdown = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: SAMPLE_JOBS,
      records: nonBrowserOnly,
      fullCi: "50649580466",
      fullCiCheck: fullCiVerifier("50649580466", FULL_CI_JOBS),
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(markdown).toContain("Full CI: 50649580466");
    expect(markdown).toContain("| browser | `bun run elements:check:a` | n/a: covered by Full CI 50649580466 | 0 |");
    expect(markdown).toContain("Engines: chromium firefox webkit");

    const ok = verifyGateLogCoverage(markdown, SAMPLE_JOBS, RULES, {
      fullCiCheck: fullCiVerifier("50649580466", FULL_CI_JOBS),
    });
    expect(ok.ok).toBe(true);

    const badCi = verifyGateLogCoverage(markdown, SAMPLE_JOBS, RULES, {
      fullCiCheck: () => ({ ok: false, reason: "Full CI 50649580466 conclusion is failure (expected success)" }),
    });
    expect(badCi.ok).toBe(false);
    expect(badCi.gaps.some((g) => g.includes("conclusion is failure"))).toBe(true);
  });

  test("real Full CI run 52285261398 proves covered rows across its browser shards", () => {
    const matrixCmd = `MATRIX_BASE_SHA=${BASE} bun run matrix:check`;
    const toolbarCmd = `PROTOTYPE_BASE_SHA=${BASE} bun run bottom-app-bar-toolbar:check`;
    const jobs: GuardJob[] = [
      ...SAMPLE_JOBS,
      { check: "matrix:check", command: "bun run matrix:check", engine: "chromium" },
      { check: "bottom-app-bar-toolbar:check", command: "bun run bottom-app-bar-toolbar:check", engine: "chromium" },
      { check: "core:check", command: "bun run core:check", engine: "chromium" },
      { check: "text-field-preupgrade:check", command: "bun run text-field-preupgrade:check", engine: "chromium" },
    ];
    const records = SAMPLE_RECORDS.filter((record) => !record.declaredEngines);
    const fullCiCheck = fullCiVerifier(FULL_CI_RUN, FULL_CI_JOBS);
    const log = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs,
      records,
      fullCi: FULL_CI_RUN,
      fullCiCheck,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    for (const command of [
      "bun run elements:check:a",
      matrixCmd,
      "bun run matrix:check",
      toolbarCmd,
      "bun run bottom-app-bar-toolbar:check",
      "bun run core:check",
      "bun run text-field-preupgrade:check",
    ]) {
      expect(log).toContain(`| browser | \`${command}\` | n/a: covered by Full CI ${FULL_CI_RUN} | 0 |`);
    }
    const parsed = parseGateLog(log, RULES);
    expect(parsed.gaps).toEqual([]);
    const covered = verifyGateLogCoverage(log, jobs, RULES, {
      comparison: { base: BASE, branch: "next", head: HEAD },
      fullCiCheck,
    });
    expect(covered.ok, covered.gaps.join("\n")).toBe(true);
  });

  test("real push-to-next run 52332584396 proves host shards and names missing shards", () => {
    const matrixCmd = `MATRIX_BASE_SHA=${BASE} bun run matrix:check`;
    const toolbarCmd = `PROTOTYPE_BASE_SHA=${BASE} bun run bottom-app-bar-toolbar:check`;
    const hostJobs: GuardJob[] = [
      ...SAMPLE_JOBS,
      { check: "md2:check", command: "bun run md2:check", engine: "chromium" },
      { check: "segmented-button:check", command: "bun run segmented-button:check", engine: "chromium" },
    ];
    const allJobs: GuardJob[] = [
      ...hostJobs,
      { check: "matrix:check", command: "bun run matrix:check", engine: "chromium" },
      { check: "bottom-app-bar-toolbar:check", command: "bun run bottom-app-bar-toolbar:check", engine: "chromium" },
      { check: "core:check", command: "bun run core:check", engine: "chromium" },
      { check: "text-field-preupgrade:check", command: "bun run text-field-preupgrade:check", engine: "chromium" },
    ];
    const records = SAMPLE_RECORDS.filter((record) => !record.declaredEngines);
    const comparison = { base: BASE, branch: "next", head: HEAD };
    const smallCheck = fullCiVerifier(SMALL_CI_RUN, SMALL_CI_JOBS);
    const hostLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: hostJobs,
      records,
      fullCi: SMALL_CI_RUN,
      fullCiCheck: smallCheck,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    for (const command of ["bun run elements:check:a", "bun run md2:check", "bun run segmented-button:check"]) {
      expect(hostLog).toContain(`| browser | \`${command}\` | n/a: covered by Full CI ${SMALL_CI_RUN} | 0 |`);
    }
    expect(parseGateLog(hostLog, RULES).gaps).toEqual([]);
    expect(verifyGateLogCoverage(hostLog, hostJobs, RULES, { comparison, fullCiCheck: smallCheck }).ok).toBe(true);

    const fullCheck = fullCiVerifier(FULL_CI_RUN, FULL_CI_JOBS);
    const fullLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: allJobs,
      records,
      fullCi: FULL_CI_RUN,
      fullCiCheck: fullCheck,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    let failure = "";
    try {
      renderGateLog({
        base: BASE,
        head: HEAD,
        lane: "core",
        jobs: allJobs,
        records,
        fullCi: SMALL_CI_RUN,
        fullCiCheck: smallCheck,
        size: "own 0 B",
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      });
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
    const missingCommands = [
      matrixCmd,
      "bun run matrix:check",
      toolbarCmd,
      "bun run bottom-app-bar-toolbar:check",
      "bun run core:check",
      "bun run text-field-preupgrade:check",
    ];
    for (const command of missingCommands) expect(failure).toContain(command);

    const smallLog = fullLog.replaceAll(FULL_CI_RUN, SMALL_CI_RUN);
    const verify = verifyGateLogCoverage(smallLog, allJobs, RULES, { comparison, fullCiCheck: smallCheck });
    expect(verify.ok).toBe(false);
    for (const command of missingCommands) expect(verify.missing).toContain(command);
    expect(verify.missing).not.toContain("bun run elements:check:a");
    expect(verify.missing).not.toContain("bun run md2:check");
  });

  test("Full CI proof parses the head ci-checks.ts and manifests as data for shard mapping", () => {
    const repoRoot = resolve(import.meta.dir, "../..");
    const baseSource = readFileSync(join(repoRoot, "scripts/ci-checks.ts"), "utf8");
    const manifestsDir = join(repoRoot, "scripts/ci-checks");
    const manifests: Record<string, string> = Object.fromEntries(
      readdirSync(manifestsDir)
        .filter((name) => name.endsWith(".json"))
        .map((name) => [name, readFileSync(join(manifestsDir, name), "utf8")]),
    );
    const movedSource = baseSource
      .replace(/^  \{ group: "elements-a", browsers: "chromium", checks: \["elements:check:a"\] \},\n/m, "")
      .replace(
        '{ group: "components-a", browsers: "chromium firefox webkit", checks: ["core:check",',
        '{ group: "components-a", browsers: "chromium firefox webkit", checks: ["elements:check:a", "core:check",',
      )
      .replace(
        '"upgrade-control-focus:check"]',
        '"upgrade-control-focus:check", "head-new:check"]',
      );
    expect(movedSource).not.toBe(baseSource);
    expect(movedSource).toContain('checks: ["elements:check:a", "core:check",');
    expect(movedSource).toContain('"head-new:check"]');
    const buttonManifest = JSON.parse(manifests["button.json"]!) as { checks: string[] };
    const headFiles = {
      ciChecksSource: movedSource,
      manifests: {
        ...manifests,
        "button.json": JSON.stringify({ ...buttonManifest, checks: [...buttonManifest.checks, "head-new:check"].sort() }),
      },
    };
    const jobs: GuardJob[] = [
      ...SAMPLE_JOBS,
      { check: "elements:check:a", command: "bun run elements:check:a", engine: "chromium" },
      { check: "head-new:check", command: "bun run head-new:check", engine: "chromium" },
    ];
    const records = SAMPLE_RECORDS.filter((record) => !record.declaredEngines);
    const comparison = { base: BASE, branch: "next", head: HEAD };
    const headRunJobs = FULL_CI_JOBS.filter((job) => job.name !== "browser (host-01)");
    const headCheck = fullCiVerifier(FULL_CI_RUN, headRunJobs);
    const headLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs,
      records,
      fullCi: FULL_CI_RUN,
      fullCiCheck: headCheck,
      headCiFiles: headFiles,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(headLog).toContain(`| browser | \`bun run elements:check:a\` | n/a: covered by Full CI ${FULL_CI_RUN} | 0 |`);
    expect(headLog).toContain(`| browser | \`bun run head-new:check\` | n/a: covered by Full CI ${FULL_CI_RUN} | 0 |`);
    expect(verifyGateLogCoverage(headLog, jobs, RULES, {
      comparison,
      fullCiCheck: headCheck,
      headCiFiles: headFiles,
    }).ok).toBe(true);

    const oldShardOnly = FULL_CI_JOBS.filter((job) =>
      job.name !== "browser (components-a)" && job.name !== "browser (container-06)");
    const missingShardCheck = fullCiVerifier(FULL_CI_RUN, oldShardOnly);
    let missingShardFailure = "";
    try {
      renderGateLog({
        base: BASE,
        head: HEAD,
        lane: "core",
        jobs,
        records,
        fullCi: FULL_CI_RUN,
        fullCiCheck: missingShardCheck,
        headCiFiles: headFiles,
        size: "own 0 B",
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      });
    } catch (error) {
      missingShardFailure = error instanceof Error ? error.message : String(error);
    }
    expect(missingShardFailure).toContain("bun run elements:check:a");
    expect(missingShardFailure).toContain("bun run head-new:check");
    const missingShardVerify = verifyGateLogCoverage(headLog, jobs, RULES, {
      comparison,
      fullCiCheck: missingShardCheck,
      headCiFiles: headFiles,
    });
    expect(missingShardVerify.ok).toBe(false);
    expect(missingShardVerify.missing).toContain("bun run elements:check:a");
    expect(missingShardVerify.missing).toContain("bun run head-new:check");

    const unreadableCases: Array<{ label: string; files: { ciChecksSource: string; manifests: Record<string, string> } | null }> = [
      { label: "missing", files: null },
      { label: "malformed source", files: { ciChecksSource: "export const GROUPS = [", manifests } },
      { label: "malformed manifest", files: { ciChecksSource: baseSource, manifests: { ...manifests, "button.json": "{" } } },
      { label: "no manifests", files: { ciChecksSource: baseSource, manifests: {} } },
    ];
    for (const { label, files } of unreadableCases) {
      let failure = "";
      try {
        renderGateLog({
          base: BASE,
          head: HEAD,
          lane: "core",
          jobs,
          records,
          fullCi: FULL_CI_RUN,
          fullCiCheck: headCheck,
          headCiFiles: files,
          size: "own 0 B",
          signature: "**Agent:** Gemini Neon 4 · reviewer",
        });
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
      }
      expect(failure, label).toContain("bun run elements:check:a");
      const verify = verifyGateLogCoverage(headLog, jobs, RULES, {
        comparison,
        fullCiCheck: headCheck,
        headCiFiles: files,
      });
      expect(verify.ok, label).toBe(false);
      expect(verify.missing, label).toContain("bun run elements:check:a");
    }
  });

  test("Full CI job proof fails closed for skipped, failed, incomplete, unknown, or unreadable jobs", () => {
    const matrixCmd = `MATRIX_BASE_SHA=${BASE} bun run matrix:check`;
    const toolbarCmd = `PROTOTYPE_BASE_SHA=${BASE} bun run bottom-app-bar-toolbar:check`;
    const jobs: GuardJob[] = [
      ...SAMPLE_JOBS,
      { check: "matrix:check", command: matrixCmd, engine: "chromium" },
      { check: "bottom-app-bar-toolbar:check", command: toolbarCmd, engine: "chromium" },
    ];
    const records = SAMPLE_RECORDS.filter((record) => !record.declaredEngines);
    const fullLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs,
      records,
      fullCi: FULL_CI_RUN,
      fullCiCheck: fullCiVerifier(FULL_CI_RUN, FULL_CI_JOBS),
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    const comparison = { base: BASE, branch: "next", head: HEAD };
    const cases: Array<{ label: string; command: string; check: ReturnType<typeof fullCiVerifier> }> = [
      {
        label: "skipped job",
        command: "bun run elements:check:a",
        check: fullCiVerifier(FULL_CI_RUN, FULL_CI_JOBS.map((job) =>
          job.name === "browser (host-01)" ? { ...job, conclusion: "skipped" } : job)),
      },
      {
        label: "failed job",
        command: matrixCmd,
        check: fullCiVerifier(FULL_CI_RUN, FULL_CI_JOBS.map((job) =>
          job.name === "browser (conformance-matrix)" ? { ...job, conclusion: "failure" } : job)),
      },
      {
        label: "non-completed job",
        command: toolbarCmd,
        check: fullCiVerifier(FULL_CI_RUN, FULL_CI_JOBS.map((job) =>
          job.name === "browser (bottom-app-bar-toolbar)" ? { ...job, status: "in_progress", conclusion: "success" } : job)),
      },
      {
        label: "unreadable job list",
        command: "bun run elements:check:a",
        check: () => ({ ok: true }) as ReturnType<ReturnType<typeof fullCiVerifier>>,
      },
    ];
    for (const { label, command, check } of cases) {
      let failure = "";
      try {
        renderGateLog({
          base: BASE,
          head: HEAD,
          lane: "core",
          jobs,
          records,
          fullCi: FULL_CI_RUN,
          fullCiCheck: check,
          size: "own 0 B",
          signature: "**Agent:** Gemini Neon 4 · reviewer",
        });
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
      }
      expect(failure, label).toContain(command);
      const verify = verifyGateLogCoverage(fullLog, jobs, RULES, { comparison, fullCiCheck: check });
      expect(verify.ok, label).toBe(false);
      expect(verify.missing, label).toContain(command);
    }
    const unknownJob: GuardJob[] = [
      ...SAMPLE_JOBS,
      { check: "custom-browser:check", command: "bun run custom-browser:check", engine: "chromium" },
    ];
    let unknownFailure = "";
    try {
      renderGateLog({
        base: BASE,
        head: HEAD,
        lane: "core",
        jobs: unknownJob,
        records,
        fullCi: FULL_CI_RUN,
        fullCiCheck: fullCiVerifier(FULL_CI_RUN, FULL_CI_JOBS),
        size: "own 0 B",
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      });
    } catch (error) {
      unknownFailure = error instanceof Error ? error.message : String(error);
    }
    expect(unknownFailure).toContain("bun run custom-browser:check");
  });

  test("verifyFullCiRun paginates every jobs page and fails closed on a later page error", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-full-ci-run."));
    try {
      const fake = join(dir, "fake-gh.ts");
      writeFileSync(fake, `
const path = process.argv[3] ?? "";
if (path.endsWith("/actions/runs/50707464547")) {
  console.log(JSON.stringify({
    status: "completed",
    conclusion: "success",
    head_sha: ${JSON.stringify(HEAD)},
    path: ".github/workflows/ci.yml",
    run_attempt: 1,
  }));
} else if (path.includes("/actions/runs/50707464547/attempts/1/jobs")) {
  const page = Number(new URL("https://x/" + path).searchParams.get("page") ?? "1");
  if (page === 2 && process.env.MTRL_FAKE_GH_FAIL === "1") {
    console.error("page two unavailable");
    process.exit(1);
  }
  const jobs = page === 1
    ? Array.from({ length: 100 }, (_, i) => ({ name: "filler-" + i, status: "completed", conclusion: "success", run_attempt: 1 }))
    : [{ name: "browser (host-01)", status: "completed", conclusion: "success", run_attempt: 1 }];
  console.log(JSON.stringify({ total_count: 101, jobs }));
} else {
  console.error("unexpected path " + path);
  process.exit(1);
}
`);
      const gh = join(dir, "gh");
      writeFileSync(gh, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fake)} "$@"\n`, { mode: 0o755 });
      const moduleUrl = new URL("../../scripts/gate-log.ts", import.meta.url).href;
      const run = (failPage2: boolean) => {
        const env: Record<string, string> = { ...process.env, PATH: `${dir}:${process.env.PATH ?? ""}` };
        if (failPage2) env.MTRL_FAKE_GH_FAIL = "1";
        else delete env.MTRL_FAKE_GH_FAIL;
        const child = Bun.spawnSync([
          process.execPath,
          "-e",
          `import { verifyFullCiRun } from ${JSON.stringify(moduleUrl)}; console.log(JSON.stringify(verifyFullCiRun("50707464547", ${JSON.stringify(HEAD)})));`,
        ], { env, stdout: "pipe", stderr: "pipe" });
        expect(child.exitCode, child.stderr.toString()).toBe(0);
        return JSON.parse(child.stdout.toString()) as { ok: boolean; reason?: string; jobs?: JobFixture[] };
      };
      const ok = run(false);
      expect(ok.ok, ok.reason).toBe(true);
      expect(ok.jobs).toHaveLength(101);
      expect(ok.jobs?.some((job) => job.name === "browser (host-01)" && job.conclusion === "success")).toBe(true);
      const failed = run(true);
      expect(failed.ok).toBe(false);
      expect(failed.reason).toMatch(/page 2/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("verifyFullCiRun checks workflow path, run_attempt and attempt-scoped jobs", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-full-ci-attempt."));
    try {
      const fake = join(dir, "fake-gh.ts");
      writeFileSync(fake, `
import { appendFileSync } from "node:fs";
const path = process.argv[3] ?? "";
const mode = process.env.MTRL_FAKE_MODE ?? "ok";
if (process.env.MTRL_FAKE_LOG) appendFileSync(process.env.MTRL_FAKE_LOG, path + "\\n");
if (path.endsWith("/actions/runs/50707464547")) {
  const base = { status: "completed", conclusion: "success", head_sha: ${JSON.stringify(HEAD)} };
  if (mode === "wrong-path") {
    console.log(JSON.stringify({ ...base, path: ".github/workflows/publish.yml", run_attempt: 1 }));
  } else if (mode === "missing-attempt") {
    console.log(JSON.stringify({ ...base, path: ".github/workflows/ci.yml" }));
  } else {
    console.log(JSON.stringify({ ...base, path: ".github/workflows/ci.yml", run_attempt: 2 }));
  }
} else if (path.includes("/actions/runs/50707464547/attempts/2/jobs")) {
  const jobAttempt = mode === "job-mismatch" ? 1 : 2;
  console.log(JSON.stringify({
    total_count: 1,
    jobs: [{ name: "browser (host-01)", status: "completed", conclusion: "success", run_attempt: jobAttempt }],
  }));
} else {
  console.error("unexpected path " + path);
  process.exit(1);
}
`);
      const gh = join(dir, "gh");
      writeFileSync(gh, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fake)} "$@"\n`, { mode: 0o755 });
      const moduleUrl = new URL("../../scripts/gate-log.ts", import.meta.url).href;
      const run = (mode: string, logPath?: string) => {
        const env: Record<string, string> = { ...process.env, PATH: `${dir}:${process.env.PATH ?? ""}`, MTRL_FAKE_MODE: mode };
        if (logPath) env.MTRL_FAKE_LOG = logPath;
        else delete env.MTRL_FAKE_LOG;
        const child = Bun.spawnSync([
          process.execPath,
          "-e",
          `import { verifyFullCiRun } from ${JSON.stringify(moduleUrl)}; console.log(JSON.stringify(verifyFullCiRun("50707464547", ${JSON.stringify(HEAD)})));`,
        ], { env, stdout: "pipe", stderr: "pipe" });
        expect(child.exitCode, child.stderr.toString()).toBe(0);
        return JSON.parse(child.stdout.toString()) as {
          ok: boolean;
          reason?: string;
          runAttempt?: number;
          jobs?: JobFixture[];
        };
      };
      const logPath = join(dir, "paths.log");
      const ok = run("ok", logPath);
      expect(ok.ok, ok.reason).toBe(true);
      expect(ok.runAttempt).toBe(2);
      expect(ok.jobs?.[0]?.run_attempt).toBe(2);
      expect(readFileSync(logPath, "utf8")).toContain("/actions/runs/50707464547/attempts/2/jobs?per_page=100&page=1");

      const mismatch = run("job-mismatch");
      expect(mismatch.ok).toBe(false);
      expect(mismatch.reason).toMatch(/run_attempt/);

      const missingAttempt = run("missing-attempt");
      expect(missingAttempt.ok).toBe(false);
      expect(missingAttempt.reason).toMatch(/run_attempt/);

      const wrongPath = run("wrong-path");
      expect(wrongPath.ok).toBe(false);
      expect(wrongPath.reason).toMatch(/workflow|path/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("verifyFullCiRun requires a valid consistent total_count on every jobs page", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-full-ci-total."));
    try {
      const fake = join(dir, "fake-gh.ts");
      writeFileSync(fake, `
const path = process.argv[3] ?? "";
const mode = process.env.MTRL_TOTAL_MODE ?? "ok";
if (path.endsWith("/actions/runs/50707464547")) {
  console.log(JSON.stringify({
    status: "completed",
    conclusion: "success",
    head_sha: ${JSON.stringify(HEAD)},
    path: ".github/workflows/ci.yml",
    run_attempt: 1,
  }));
} else if (path.includes("/actions/runs/50707464547/attempts/1/jobs")) {
  const page = Number(new URL("https://x/" + path).searchParams.get("page") ?? "1");
  const one = { name: "browser (host-01)", status: "completed", conclusion: "success", run_attempt: 1 };
  if (mode === "ok") console.log(JSON.stringify({ total_count: 1, jobs: [one] }));
  else if (mode === "missing") console.log(JSON.stringify({ jobs: [one] }));
  else if (mode === "string") console.log(JSON.stringify({ total_count: "1", jobs: [one] }));
  else if (mode === "negative") console.log(JSON.stringify({ total_count: -1, jobs: [one] }));
  else if (mode === "fraction") console.log(JSON.stringify({ total_count: 1.5, jobs: [one] }));
  else if (mode === "mismatch") console.log(JSON.stringify({ total_count: 2, jobs: [one] }));
  else if (mode === "inconsistent") {
    const jobs = page === 1
      ? Array.from({ length: 100 }, (_, i) => ({ name: "filler-" + i, status: "completed", conclusion: "success", run_attempt: 1 }))
      : [one];
    console.log(JSON.stringify({ total_count: page === 1 ? 101 : 102, jobs }));
  } else process.exit(1);
} else {
  console.error("unexpected path " + path);
  process.exit(1);
}
`);
      const gh = join(dir, "gh");
      writeFileSync(gh, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fake)} "$@"\n`, { mode: 0o755 });
      const moduleUrl = new URL("../../scripts/gate-log.ts", import.meta.url).href;
      const run = (mode: string) => {
        const env: Record<string, string> = { ...process.env, PATH: `${dir}:${process.env.PATH ?? ""}`, MTRL_TOTAL_MODE: mode };
        const child = Bun.spawnSync([
          process.execPath,
          "-e",
          `import { verifyFullCiRun } from ${JSON.stringify(moduleUrl)}; console.log(JSON.stringify(verifyFullCiRun("50707464547", ${JSON.stringify(HEAD)})));`,
        ], { env, stdout: "pipe", stderr: "pipe" });
        expect(child.exitCode, child.stderr.toString()).toBe(0);
        return JSON.parse(child.stdout.toString()) as { ok: boolean; reason?: string };
      };
      const good = run("ok");
      expect(good.ok, good.reason).toBe(true);
      for (const mode of ["missing", "string", "negative", "fraction", "mismatch", "inconsistent"]) {
        const result = run(mode);
        expect(result.ok, mode).toBe(false);
        expect(result.reason, mode).toMatch(/total_count/);
      }

      let renderFailure = "";
      try {
        renderGateLog({
          base: BASE,
          head: HEAD,
          lane: "core",
          jobs: SAMPLE_JOBS,
          records: SAMPLE_RECORDS.filter((record) => !record.declaredEngines),
          fullCi: "50707464547",
          fullCiCheck: () => ({ ok: false, reason: "Full CI 50707464547 jobs total_count is missing" }),
          size: "own 0 B",
          signature: "**Agent:** Gemini Neon 4 · reviewer",
        });
      } catch (error) {
        renderFailure = error instanceof Error ? error.message : String(error);
      }
      expect(renderFailure).toContain("bun run elements:check:a");
      expect(renderFailure).toContain("total_count");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("verifyGateLogCoverage rejects 'n/a: not selected' on any required pick (browser or non-browser)", () => {
    const baseLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: SAMPLE_JOBS,
      records: SAMPLE_RECORDS,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    const browserNa = baseLog.replace(
      "| browser | `bun run elements:check:a` | pass | 200 |",
      "| browser | `bun run elements:check:a` | n/a: not selected | 0 |",
    );
    const browserRes = verifyGateLogCoverage(browserNa, SAMPLE_JOBS, RULES);
    expect(browserRes.ok).toBe(false);
    expect(browserRes.invalidNa.some((s) => s.includes("elements:check:a"))).toBe(true);

    const staticNa = baseLog.replace(
      "| static | `bun run lint` | pass | 15 |",
      "| static | `bun run lint` | n/a: not selected | 0 |",
    );
    const staticRes = verifyGateLogCoverage(staticNa, SAMPLE_JOBS, RULES);
    expect(staticRes.ok).toBe(false);
    expect(staticRes.invalidNa.some((s) => s.includes("bun run lint"))).toBe(true);
  });

  test("verifyGateLogCoverage accepts passing full bun test for unit subsets and rejects when bun test is missing or failed", () => {
    const withFullBunTest = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: SAMPLE_JOBS,
      records: SAMPLE_RECORDS.filter((r) => r.command !== "bun test --isolate test/build"),
      extraRecords: [{ command: "bun test --isolate", exitCode: 0, seconds: 325, gate: "tests" }],
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(withFullBunTest).not.toContain("`bun test --isolate test/build`");
    expect(withFullBunTest).toContain("| tests | `bun test --isolate` | pass | 325 |");
    expect(verifyGateLogCoverage(withFullBunTest, SAMPLE_JOBS, RULES).ok).toBe(true);

    // Without passing full `bun test --isolate`, omitting `bun test --isolate test/build` still fails.
    const withoutBunTest = withFullBunTest.replace("| tests | `bun test --isolate` | pass | 325 |\n", "");
    const missingResult = verifyGateLogCoverage(withoutBunTest, SAMPLE_JOBS, RULES);
    expect(missingResult.ok).toBe(false);
    expect(missingResult.missing).toEqual(["bun test --isolate test/build"]);
  });

  test("matrix:check and bottom-app-bar-toolbar:check keep both plain and comparison-bound rows", () => {
    const matrixCmd = `MATRIX_BASE_SHA=${BASE} bun run matrix:check`;
    const toolbarCmd = `PROTOTYPE_BASE_SHA=${BASE} bun run bottom-app-bar-toolbar:check`;
    const plainMatrixCmd = "bun run matrix:check";
    const plainToolbarCmd = "bun run bottom-app-bar-toolbar:check";
    const jobs: GuardJob[] = [
      ...SAMPLE_JOBS,
      { check: "matrix:check", command: "bun run matrix:check", engine: "chromium" },
      { check: "bottom-app-bar-toolbar:check", command: "bun run bottom-app-bar-toolbar:check", engine: "chromium" },
    ];
    const records: RunRecord[] = [
      ...SAMPLE_RECORDS,
      { command: matrixCmd, exitCode: 0, seconds: 290, declaredEngines: ["chromium", "firefox", "webkit"] },
      { command: toolbarCmd, exitCode: 0, seconds: 48, declaredEngines: ["chromium", "webkit"] },
    ];
    // A complete run records the plain forms alongside the comparison-bound forms.
    const log = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs,
      records,
      extraRecords: [
        { command: plainMatrixCmd, exitCode: 0, seconds: 290, gate: "browser" },
        { command: plainToolbarCmd, exitCode: 0, seconds: 48, gate: "browser" },
      ],
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(log).toContain(`| browser | \`${matrixCmd}\` | pass | 290 |`);
    expect(log).toContain(`| browser | \`${toolbarCmd}\` | pass | 48 |`);
    expect(log).toContain(`| browser | \`${plainMatrixCmd}\` | pass | 290 |`);
    expect(log).toContain(`| browser | \`${plainToolbarCmd}\` | pass | 48 |`);
    expect(log).toContain(`Note: Comparison-bound form ran: \`${matrixCmd}\`, \`${toolbarCmd}\`.`);

    const parsed = parseGateLog(log, RULES);
    expect(parsed.gaps).toEqual([]);
    const parsedCommands = parsed.rows.map((row) => row.command);
    expect(parsedCommands).toEqual(expect.arrayContaining([matrixCmd, toolbarCmd, plainMatrixCmd, plainToolbarCmd]));
    const comparison = { base: BASE, branch: "next", head: HEAD };
    const covered = verifyGateLogCoverage(log, jobs, RULES, { comparison });
    expect(covered.ok, covered.gaps.join("\n")).toBe(true);

    // Plain rows are additive; the bound row is still required.
    const withoutBoundMatrix = log.replace(`| browser | \`${matrixCmd}\` | pass | 290 |\n`, "");
    const boundMatrixRes = verifyGateLogCoverage(withoutBoundMatrix, jobs, RULES, { comparison });
    expect(boundMatrixRes.ok).toBe(false);
    expect(boundMatrixRes.missing).toContain(matrixCmd);

    const withoutBoundToolbar = log.replace(`| browser | \`${toolbarCmd}\` | pass | 48 |\n`, "");
    const boundToolbarRes = verifyGateLogCoverage(withoutBoundToolbar, jobs, RULES, { comparison });
    expect(boundToolbarRes.ok).toBe(false);
    expect(boundToolbarRes.missing).toContain(toolbarCmd);
  });

  test("Full CI covers both plain and comparison-bound base check rows on a release log", () => {
    const fullCi = "50707464547";
    const matrixCmd = `MATRIX_BASE_SHA=${BASE} bun run matrix:check`;
    const toolbarCmd = `PROTOTYPE_BASE_SHA=${BASE} bun run bottom-app-bar-toolbar:check`;
    const plainMatrixCmd = "bun run matrix:check";
    const plainToolbarCmd = "bun run bottom-app-bar-toolbar:check";
    const jobs: GuardJob[] = [
      ...SAMPLE_JOBS,
      { check: "matrix:check", command: plainMatrixCmd, engine: "chromium" },
      { check: "bottom-app-bar-toolbar:check", command: plainToolbarCmd, engine: "chromium" },
    ];
    const fullCiCheck = fullCiVerifier(fullCi, FULL_CI_JOBS);
    const log = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs,
      records: SAMPLE_RECORDS,
      fullCi,
      fullCiCheck,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    for (const command of [matrixCmd, toolbarCmd, plainMatrixCmd, plainToolbarCmd]) {
      expect(log).toContain(`| browser | \`${command}\` | n/a: covered by Full CI ${fullCi} | 0 |`);
    }
    const parsed = parseGateLog(log, RULES);
    expect(parsed.gaps).toEqual([]);
    expect(parsed.fullCi).toContain(fullCi);
    const parsedCommands = parsed.rows.map((row) => row.command);
    expect(parsedCommands).toEqual(expect.arrayContaining([matrixCmd, toolbarCmd, plainMatrixCmd, plainToolbarCmd]));
    const covered = verifyGateLogCoverage(log, jobs, RULES, {
      comparison: { base: BASE, branch: "next", head: HEAD },
      fullCiCheck,
    });
    expect(covered.ok, covered.gaps.join("\n")).toBe(true);
  });

  test("renderGateLog names the missing plain form when the comparison-bound row is present", () => {
    const matrixCmd = `MATRIX_BASE_SHA=${BASE} bun run matrix:check`;
    const toolbarCmd = `PROTOTYPE_BASE_SHA=${BASE} bun run bottom-app-bar-toolbar:check`;
    const jobs: GuardJob[] = [
      ...SAMPLE_JOBS,
      { check: "matrix:check", command: matrixCmd, engine: "chromium" },
      { check: "bottom-app-bar-toolbar:check", command: toolbarCmd, engine: "chromium" },
    ];
    const records: RunRecord[] = [
      ...SAMPLE_RECORDS,
      { command: matrixCmd, exitCode: 0, seconds: 290, declaredEngines: ["chromium", "firefox", "webkit"] },
      { command: toolbarCmd, exitCode: 0, seconds: 48, declaredEngines: ["chromium", "webkit"] },
    ];
    let failure = "";
    try {
      renderGateLog({
        base: BASE,
        head: HEAD,
        lane: "core",
        jobs,
        records,
        size: "own 0 B",
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      });
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
    expect(failure).toContain("bun run matrix:check");
    expect(failure).toContain("bun run bottom-app-bar-toolbar:check");
    expect(failure).toMatch(/plain/i);
  });

  test("CLI render names the missing plain form and exits non-zero", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-plain-missing."));
    try {
      const gitEnv = {
        ...process.env,
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.com",
      };
      const git = (...args: string[]) => {
        const res = Bun.spawnSync(["git", ...args], { cwd: dir, env: gitEnv, stdout: "pipe", stderr: "pipe" });
        if (res.exitCode !== 0) throw new Error(res.stderr.toString());
        return res.stdout.toString().trim();
      };
      git("init", "-q", "-b", "next");
      mkdirSync(join(dir, "scripts"), { recursive: true });
      writeFileSync(join(dir, "scripts/generate-themes.ts"), "export {};\n");
      writeFileSync(join(dir, "package.json"), JSON.stringify({
        name: "gate-log-plain-missing",
        version: "0.0.1",
        scripts: { "matrix:check": "true" },
      }) + "\n");
      writeFileSync(join(dir, "README.md"), "base\n");
      git("add", "scripts/generate-themes.ts", "package.json", "README.md");
      git("commit", "-q", "-m", "base");
      const baseSha = git("rev-parse", "HEAD");
      writeFileSync(join(dir, "README.md"), "changed\n");
      git("add", "README.md");
      git("commit", "-q", "-m", "fast change");
      const headSha = git("rev-parse", "HEAD");
      const matrixCmd = `MATRIX_BASE_SHA=${baseSha} bun run matrix:check`;
      const plan: GuardPlan = {
        base: baseSha,
        head: headSha,
        jobs: [{ check: "matrix:check", command: matrixCmd, engine: "chromium" }],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      const logPath = join(dir, "log.md");
      writeFileSync(planPath, JSON.stringify(plan));
      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode, `${runRes.stdout.toString()}\n${runRes.stderr.toString()}`).toBe(0);
      const renderRes = Bun.spawnSync(
        ["bun", "run", script, "render", "--plan", planPath, "--runs", runsPath, "--lane", "fast", "--size", "own 0 B", "--agent", "Gemini Neon 4 · reviewer", "--out", logPath],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(renderRes.exitCode).not.toBe(0);
      expect(renderRes.stderr.toString()).toContain("bun run matrix:check");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("verifyGateLogCoverage fails when changelog:check omits CHANGELOG_BASE_REF or CHANGELOG_HEAD", () => {
    const markdown = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: SAMPLE_JOBS,
      records: SAMPLE_RECORDS,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    }).replace(CHANGELOG_CMD, `CHANGELOG_BASE=${BASE} bun run changelog:check`);

    const result = verifyGateLogCoverage(markdown, SAMPLE_JOBS, RULES);
    expect(result.ok).toBe(false);
    expect(result.missing).toEqual([CHANGELOG_CMD]);
  });

  test("verifyGateLogCoverage normalizes historical empty CHANGELOG_BASE_REF against Next:", () => {
    const markdown = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: SAMPLE_JOBS,
      records: SAMPLE_RECORDS,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    const historicalJobs = SAMPLE_JOBS.map((job) =>
      job.check === "changelog:check"
        ? { ...job, command: `CHANGELOG_BASE=${BASE} CHANGELOG_BASE_REF= CHANGELOG_HEAD=${HEAD} bun run changelog:check` }
        : job,
    );
    const result = verifyGateLogCoverage(markdown, historicalJobs, RULES);
    expect(result.ok).toBe(true);
  });

  test("minor release mode uses guard-checks command form (MATRIX_BASE_SHA), requires all three engines, and passes signed release log 7899660925", () => {
    const releaseBase = "7490ec6b620848cf7fae42b8121e40ca05116997";
    const releaseHead = "99253b716b516cc9f3eddfb013f73c475ebf29c8";
    const comparison: GuardComparisonRef = { base: releaseBase, branch: "main", head: releaseHead };

    const groupJobs = fullGroupsJobs(comparison);
    const uniqueChecks = new Set(groupJobs.map((j) => j.check));
    expect(uniqueChecks.size).toBe(GROUPS.flatMap((g) => g.checks).length);
    expect(groupJobs.some((j) => j.command === `MATRIX_BASE_SHA=${releaseBase} bun run matrix:check`)).toBe(true);
    expect(new Set(groupJobs.map((j) => j.engine))).toEqual(new Set(["chromium", "firefox", "webkit"]));

    // Real signed release log 7899660925 passes minor full-GROUPS verification.
    const passed = verifyGateLogCoverage(RELEASE_LOG_7899660925, [], RULES, {
      requireFullGroups: true,
      comparison,
      fullCiCheck: (id, head) => ({
        ok: id === "50707464547" && head === releaseHead,
        ...(id === "50707464547" && head === releaseHead ? { jobs: COMPLETE_CI_JOBS } : {}),
      }),
    });
    // The log is from 3.21.0: checks added to GROUPS since have no row in it,
    // and historical Full CI rows for checks that no longer map to a shard
    // fail closed by name.
    const newer = [...new Set(groupJobs.map((j) => j.command))]
      .filter((command) => !RELEASE_LOG_7899660925.includes(`\`${command}\``));
    const unmappedFullCiRows = [...new Set(passed.parsed.rows
      .filter((row) => /^n\/a:\s*covered by Full CI /.test(row.result) && fullCiJobForGateCommand(row.command) === null)
      .map((row) => row.command))];
    expect(unmappedFullCiRows.length).toBeGreaterThan(0);
    expect(passed.gaps).toEqual([
      ...newer.map((command) => `missing guard-checks pick: ${command}`),
      ...unmappedFullCiRows.map((command) => `missing guard-checks pick: ${command}`),
      ...unmappedFullCiRows.map((command) => `${command}: no CI browser shard maps ${command}`),
    ]);
    expect(passed.missingEngines).toEqual([]);

    // Losing a row the release did record MUST fail.
    const lost = RELEASE_LOG_7899660925.split("\n").filter((line) => !line.includes("`bun run select:check`")).join("\n");
    expect(lost).not.toBe(RELEASE_LOG_7899660925);
    expect(verifyGateLogCoverage(lost, [], RULES, { requireFullGroups: true, comparison }).missing)
      .toContain("bun run select:check");

    // Downgrading Engines to chromium alone on a minor release log MUST fail.
    const chromiumOnly = RELEASE_LOG_7899660925.replace("Engines: chromium firefox webkit", "Engines: chromium");
    const failedEngines = verifyGateLogCoverage(chromiumOnly, [], RULES, {
      requireFullGroups: true,
      comparison,
    });
    expect(failedEngines.ok).toBe(false);
    expect(failedEngines.missingEngines).toEqual(expect.arrayContaining(["firefox", "webkit"]));

    // Rendering with withFullGroups + Full CI covers every GROUPS check and passes verify.
    const fullCiCheck = fullCiVerifier("50649580466", COMPLETE_CI_JOBS);
    const fullLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: withFullGroups(SAMPLE_JOBS, { base: BASE, branch: "next", head: HEAD }),
      records: SAMPLE_RECORDS.filter((r) => !r.declaredEngines),
      fullCi: "50649580466",
      fullCiCheck,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(fullLog).toContain(`MATRIX_BASE_SHA=${BASE} bun run matrix:check`);
    const verifiedRendered = verifyGateLogCoverage(fullLog, SAMPLE_JOBS, RULES, {
      requireFullGroups: true,
      comparison: { base: BASE, branch: "next", head: HEAD },
      fullCiCheck,
    });
    expect(verifiedRendered.ok).toBe(true);
  });

  test("CLI run -> render -> verify round-trip executes real commands without inventing plan engines", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-test."));
    try {
      const gitEnv = {
        ...process.env,
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.com",
      };
      const git = (...args: string[]) => {
        const res = Bun.spawnSync(["git", ...args], { cwd: dir, env: gitEnv, stdout: "pipe", stderr: "pipe" });
        if (res.exitCode !== 0) throw new Error(res.stderr.toString());
        return res.stdout.toString().trim();
      };
      git("init", "-q", "-b", "next");
      mkdirSync(join(dir, "src/components/button"), { recursive: true });
      mkdirSync(join(dir, "scripts"), { recursive: true });
      writeFileSync(join(dir, "scripts/generate-themes.ts"), "export {};\n");
      writeFileSync(join(dir, "src/components/button/button.ts"), "export const value = 1;\n");
      git("add", "scripts/generate-themes.ts", "src/components/button/button.ts");
      git("commit", "-q", "-m", "base");
      const baseSha = git("rev-parse", "HEAD");
      writeFileSync(join(dir, "src/components/button/button.ts"), "export const value = 2;\n");
      git("add", "src/components/button/button.ts");
      git("commit", "-q", "-m", "component change");
      const headSha = git("rev-parse", "HEAD");
      const plan: GuardPlan = {
        base: baseSha,
        head: headSha,
        jobs: [
          { check: "lint", command: "printf ok", engine: null },
          { check: "bun test test/build", command: "true", engine: null },
        ],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      const logPath = join(dir, "log.md");
      writeFileSync(planPath, JSON.stringify(plan));

      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode).toBe(0);
      const recorded = parseRunRecords(readFileSync(runsPath, "utf8").trimEnd().split("\n").slice(1, -1).join("\n"));
      expect(recorded.map((r) => ({ command: r.command, exitCode: r.exitCode, declaredEngines: r.declaredEngines }))).toEqual([
        { command: "printf ok", exitCode: 0, declaredEngines: undefined },
        { command: "true", exitCode: 0, declaredEngines: undefined },
      ]);

      const renderRes = Bun.spawnSync(
        [
          "bun", "run", script, "render",
          "--plan", planPath,
          "--runs", runsPath,
          "--lane", "fast",
          "--size", "own 0 B",
          "--agent", "Gemini Neon 4 · reviewer",
          "--out", logPath,
        ],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(renderRes.exitCode, renderRes.stderr.toString()).toBe(0);

      const verifyRes = Bun.spawnSync(
        ["bun", "run", script, "verify", logPath, "--plan", planPath],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(verifyRes.exitCode, verifyRes.stderr.toString()).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const refusal = "Gate refused: pass --browser";
  const secrets = [
    `ghp_${"a".repeat(36)}`,
    `gho_${"b".repeat(36)}`,
    `github_pat_${"c".repeat(36)}`,
    `npm_${"d".repeat(36)}`,
    `${"xyz-abc_123.".repeat(4)}tail`,
    "0123456789abcdef".repeat(3),
    `${"Ab9+/zQk".repeat(4)}==`,
    "URL_safe-0123".repeat(3),
  ];
  test.each([
    { name: "preserve a refusal", input: refusal, expected: refusal, hidden: [] },
    {
      name: "cap a long refusal",
      input: `${refusal} ${"x".repeat(300)}`,
      expected: `${refusal} ${"x".repeat(238 - refusal.length)}…`,
      hidden: [],
    },
    {
      name: "redact credentials before capping",
      input: `${refusal} ${secrets.slice(0, 4).join(" ")} \x1b[32mBearer ${secrets[4]}\x1b[0m key=${secrets[5]} token="${secrets[6]}" secret='${secrets[7]}'`,
      expected: `${refusal} ${"[REDACTED] ".repeat(4)}Bearer [REDACTED] key=[REDACTED] token="[REDACTED]" secret='[REDACTED]'`,
      hidden: secrets,
    },
  ])("CLI run and render $name", ({ input, expected, hidden }) => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-refused."));
    try {
      const details = Array.from({ length: 34 }, (_, index) => `'detail ${index + 1}'`).join(" ");
      const lastDetail = hidden.length ? `detail 35 ${hidden[0]}` : "detail 35";
      const refusedScript = join(dir, "refused.sh");
      writeFileSync(refusedScript, `printf '%s\\n' "$MTRL_TEST_REFUSAL" ${details} "$MTRL_TEST_REFUSAL_TAIL" >&2\nexit 2\n`);
      const gitEnv = {
        ...process.env,
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.com",
      };
      const git = (...args: string[]) => {
        const res = Bun.spawnSync(["git", ...args], { cwd: dir, env: gitEnv, stdout: "pipe", stderr: "pipe" });
        if (res.exitCode !== 0) throw new Error(res.stderr.toString());
        return res.stdout.toString().trim();
      };
      git("init", "-q", "-b", "next");
      mkdirSync(join(dir, "scripts"), { recursive: true });
      writeFileSync(join(dir, "scripts/generate-themes.ts"), "export {};\n");
      writeFileSync(join(dir, "README.md"), "base\n");
      git("add", "scripts/generate-themes.ts", "README.md");
      git("commit", "-q", "-m", "base");
      const baseSha = git("rev-parse", "HEAD");
      writeFileSync(join(dir, "README.md"), "changed\n");
      git("add", "README.md");
      git("commit", "-q", "-m", "fast change");
      const headSha = git("rev-parse", "HEAD");
      const plan: GuardPlan = {
        base: baseSha,
        head: headSha,
        jobs: [{ check: "lint", command: 'sh "$MTRL_TEST_REFUSED_SCRIPT"', engine: null }],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      writeFileSync(planPath, JSON.stringify(plan));

      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
        cwd: dir,
        env: {
          ...process.env,
          MTRL_TEST_REFUSED_SCRIPT: refusedScript,
          MTRL_TEST_REFUSAL: input,
          MTRL_TEST_REFUSAL_TAIL: lastDetail,
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode).toBe(2);
      const stderr = runRes.stderr.toString().trimEnd().split("\n");
      expect(stderr[0]).toBe(expected);
      expect(stderr.at(-1)).toBe(hidden.length ? "detail 35 [REDACTED]" : "detail 35");
      expect(stderr).toHaveLength(30);
      const evidence = readFileSync(runsPath, "utf8");
      expect(parseRunRecords(evidence.trimEnd().split("\n").slice(1, -1).join("\n"))[0]?.firstStderrLine).toBe(expected);

      const renderRes = Bun.spawnSync([
        "bun", "run", script, "render", "--plan", planPath, "--runs", runsPath,
        "--lane", "fast", "--size", "own 0 B", "--agent", "Gemini Neon 4 · reviewer",
      ], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      expect(renderRes.exitCode, renderRes.stderr.toString()).toBe(0);
      const markdown = renderRes.stdout.toString();
      expect(markdown).toContain(expected);
      for (const secret of hidden) {
        expect(runRes.stderr.toString()).not.toContain(secret);
        expect(evidence).not.toContain(secret);
        expect(markdown).not.toContain(secret);
      }
      expect(parseGateLog(markdown, RULES).result).toBe("fail");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("CLI run sets MTRL_CATALOGUE_COMMIT from the plan head for tokens:catalogue:check", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-catalogue-env."));
    try {
      const plan: GuardPlan = {
        base: BASE,
        head: checkoutHead(),
        jobs: [
          {
            check: "tokens:catalogue:check",
            command: `test "$MTRL_CATALOGUE_COMMIT" = "${checkoutHead()}"`,
            engine: null,
          },
        ],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      writeFileSync(planPath, JSON.stringify(plan));

      const env = { ...process.env };
      delete env.MTRL_CATALOGUE_COMMIT;
      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
        env,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode, runRes.stderr.toString()).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("CLI run strips git identity and sets user.useConfigOnly=true so tests without local identity fail", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-no-git-id."));
    try {
      const repoDir = join(dir, "repo");
      const init = Bun.spawnSync(["git", "init", "-q", "-b", "main", repoDir], { stdout: "pipe", stderr: "pipe" });
      expect(init.exitCode).toBe(0);

      const plan: GuardPlan = {
        base: BASE,
        head: checkoutHead(),
        jobs: [
          {
            check: "identity-isolation",
            command: [
              'test -z "${GIT_AUTHOR_NAME:-}${GIT_AUTHOR_EMAIL:-}${GIT_COMMITTER_NAME:-}${GIT_COMMITTER_EMAIL:-}${EMAIL:-}"',
              'test "$(git -C "' + repoDir + '" config --get user.useConfigOnly)" = "true"',
              '! git -C "' + repoDir + '" commit -q --allow-empty -m "should fail without identity" 2>/dev/null',
            ].join(" && "),
            engine: null,
          },
        ],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      writeFileSync(planPath, JSON.stringify(plan));

      const env = {
        ...process.env,
        GIT_AUTHOR_NAME: "Leaked Author",
        GIT_AUTHOR_EMAIL: "leaked@example.invalid",
        GIT_COMMITTER_NAME: "Leaked Committer",
        GIT_COMMITTER_EMAIL: "leaked@example.invalid",
        EMAIL: "leaked@example.invalid",
      };
      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
        env,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode, runRes.stderr.toString()).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("CLI run prepares .prototype-baseline at plan.base when bottom-app-bar-toolbar:check is picked and cleans up", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-proto-base."));
    try {
      const repoDir = join(dir, "repo");
      const gitEnv = {
        ...process.env,
        GIT_AUTHOR_NAME: "Test",
        GIT_AUTHOR_EMAIL: "test@example.invalid",
        GIT_COMMITTER_NAME: "Test",
        GIT_COMMITTER_EMAIL: "test@example.invalid",
      };
      const runGit = (...args: string[]) => {
        const res = Bun.spawnSync(["git", ...args], { cwd: repoDir, env: gitEnv, stdout: "pipe", stderr: "pipe" });
        expect(res.exitCode, `git ${args.join(" ")}: ${res.stderr.toString()}`).toBe(0);
        return res.stdout.toString().trim();
      };
      Bun.spawnSync(["mkdir", "-p", join(repoDir, "scripts")]);
      runGit("init", "-q", "-b", "main");
      writeFileSync(join(repoDir, "package.json"), JSON.stringify({ name: "proto-fixture", version: "0.0.1" }) + "\n");
      writeFileSync(
        join(repoDir, "scripts/build.ts"),
        'import { mkdirSync, writeFileSync } from "node:fs"; mkdirSync("dist", { recursive: true }); writeFileSync("dist/built.txt", "ok\\n");\n',
      );
      // Generate a valid bun.lock for --frozen-lockfile.
      const lockRes = Bun.spawnSync(["bun", "install"], { cwd: repoDir, stdout: "pipe", stderr: "pipe" });
      expect(lockRes.exitCode, lockRes.stderr.toString()).toBe(0);
      runGit("add", ".");
      runGit("commit", "-q", "-m", "base");
      const baseSha = runGit("rev-parse", "HEAD");

      writeFileSync(join(repoDir, "candidate.txt"), "candidate\n");
      runGit("add", "candidate.txt");
      runGit("commit", "-q", "-m", "head");
      const headSha = runGit("rev-parse", "HEAD");

      const plan: GuardPlan = {
        base: baseSha,
        head: headSha,
        jobs: [
          {
            check: "lint",
            command: "test ! -e .prototype-baseline",
            engine: null,
          },
          {
            check: "bottom-app-bar-toolbar:check",
            command: [
              `test "$(git -C .prototype-baseline rev-parse HEAD)" = "${baseSha}"`,
              'test -f .prototype-baseline/dist/built.txt',
              'test ! -f .prototype-baseline/candidate.txt',
            ].join(" && "),
            engine: "chromium",
          },
          {
            check: "ts:check",
            command: "test ! -e .prototype-baseline",
            engine: null,
          },
        ],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      writeFileSync(planPath, JSON.stringify(plan));

      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
        cwd: repoDir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode, `${runRes.stdout.toString()}\n${runRes.stderr.toString()}`).toBe(0);
      // Baseline worktree is removed after the run finishes.
      expect(Bun.spawnSync(["test", "-e", join(repoDir, ".prototype-baseline")]).exitCode).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("CLI run fails loudly when .prototype-baseline cannot be prepared for bottom-app-bar-toolbar:check", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-proto-fail."));
    try {
      const repoDir = join(dir, "repo");
      const gitEnv = {
        ...process.env,
        GIT_AUTHOR_NAME: "Test",
        GIT_AUTHOR_EMAIL: "test@example.invalid",
        GIT_COMMITTER_NAME: "Test",
        GIT_COMMITTER_EMAIL: "test@example.invalid",
      };
      Bun.spawnSync(["mkdir", "-p", repoDir]);
      expect(Bun.spawnSync(["git", "init", "-q", "-b", "main"], { cwd: repoDir, env: gitEnv }).exitCode).toBe(0);
      expect(Bun.spawnSync(["git", "commit", "-q", "--allow-empty", "-m", "base"], { cwd: repoDir, env: gitEnv }).exitCode).toBe(0);

      const markerPath = join(dir, "should-not-run");
      const plan: GuardPlan = {
        base: "0".repeat(40),
        head: checkoutHead(repoDir),
        jobs: [
          {
            check: "bottom-app-bar-toolbar:check",
            command: `touch "${markerPath}"`,
            engine: "chromium",
          },
        ],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      writeFileSync(planPath, JSON.stringify(plan));

      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
        cwd: repoDir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode).not.toBe(0);
      expect(runRes.stderr.toString()).toContain(".prototype-baseline");
      expect(Bun.spawnSync(["test", "-e", markerPath]).exitCode).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("CLI run refuses to overwrite or delete a pre-existing .prototype-baseline", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-proto-preexisting."));
    try {
      const repoDir = join(dir, "repo");
      const gitEnv = {
        ...process.env,
        GIT_AUTHOR_NAME: "Test",
        GIT_AUTHOR_EMAIL: "test@example.invalid",
        GIT_COMMITTER_NAME: "Test",
        GIT_COMMITTER_EMAIL: "test@example.invalid",
      };
      Bun.spawnSync(["mkdir", "-p", join(repoDir, ".prototype-baseline")]);
      expect(Bun.spawnSync(["git", "init", "-q", "-b", "main"], { cwd: repoDir, env: gitEnv }).exitCode).toBe(0);
      expect(Bun.spawnSync(["git", "commit", "-q", "--allow-empty", "-m", "base"], { cwd: repoDir, env: gitEnv }).exitCode).toBe(0);
      const baseSha = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: repoDir, env: gitEnv, stdout: "pipe" }).stdout.toString().trim();
      const sentinelPath = join(repoDir, ".prototype-baseline", "keep.txt");
      writeFileSync(sentinelPath, "user-owned\n");

      const plan: GuardPlan = {
        base: baseSha,
        head: baseSha,
        jobs: [
          {
            check: "bottom-app-bar-toolbar:check",
            command: "true",
            engine: "chromium",
          },
        ],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      writeFileSync(planPath, JSON.stringify(plan));

      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
        cwd: repoDir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode).not.toBe(0);
      expect(runRes.stderr.toString()).toContain(".prototype-baseline");
      expect(readFileSync(sentinelPath, "utf8")).toBe("user-owned\n");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("renderGateLog derives the lane from changed files with laneOfChangedFiles and refuses a mismatch", () => {
    const fastFiles = ["README.extra.md"];
    const coreFiles = ["scripts/merge-evidence.ts"];
    const render = (lane: "fast" | "core", changedFiles: string[]) => renderGateLog({
      base: BASE,
      head: HEAD,
      lane,
      changedFiles,
      rules: RULES,
      jobs: SAMPLE_JOBS,
      records: SAMPLE_RECORDS,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(() => render("core", fastFiles)).toThrow(/Lane|fast/);
    expect(() => render("fast", coreFiles)).toThrow(/Lane|core/);
    expect(render("fast", fastFiles)).toContain("Lane: fast");
    expect(render("core", coreFiles)).toContain("Lane: core");
  });

  test("renderGateLog and verify require core lane for package.json and scripts changes", () => {
    const todayFiles = ["package.json", "scripts/check-today.ts"];
    let renderFailure = "";
    try {
      rawRenderGateLog({
        base: BASE,
        head: HEAD,
        lane: "fast",
        changedFiles: todayFiles,
        rules: RULES,
        jobs: SAMPLE_JOBS,
        records: SAMPLE_RECORDS,
        size: "own 0 B",
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      });
    } catch (error) {
      renderFailure = error instanceof Error ? error.message : String(error);
    }
    expect(renderFailure).toContain("fast");
    expect(renderFailure).toContain("core");

    const fastLog = rawRenderGateLog({
      base: BASE,
      head: HEAD,
      lane: "fast",
      changedFiles: ["README.extra.md"],
      rules: RULES,
      jobs: SAMPLE_JOBS,
      records: SAMPLE_RECORDS,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    const verify = verifyGateLogCoverage(fastLog, SAMPLE_JOBS, RULES, { changedFiles: todayFiles });
    expect(verify.ok).toBe(false);
    expect(verify.gaps.join("\n")).toMatch(/Lane/);
    expect(verify.gaps.join("\n")).toContain("fast");
    expect(verify.gaps.join("\n")).toContain("core");
  });

  test("renderGateLog and verify require core lane on a release base", () => {
    const fastFiles = ["README.extra.md"];
    for (const branch of ["main", "release/3.22.1"]) {
      let renderFailure = "";
      try {
        rawRenderGateLog({
          base: BASE,
          head: HEAD,
          lane: "fast",
          branch,
          changedFiles: fastFiles,
          rules: RULES,
          jobs: SAMPLE_JOBS,
          records: SAMPLE_RECORDS,
          size: "own 0 B",
          signature: "**Agent:** Gemini Neon 4 · reviewer",
        });
      } catch (error) {
        renderFailure = error instanceof Error ? error.message : String(error);
      }
      expect(renderFailure, branch).toContain("fast");
      expect(renderFailure, branch).toContain("core");

      const fastLog = rawRenderGateLog({
        base: BASE,
        head: HEAD,
        lane: "fast",
        changedFiles: fastFiles,
        rules: RULES,
        jobs: SAMPLE_JOBS,
        records: SAMPLE_RECORDS,
        size: "own 0 B",
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      });
      const verify = verifyGateLogCoverage(fastLog, SAMPLE_JOBS, RULES, {
        changedFiles: fastFiles,
        comparison: { base: BASE, branch, head: HEAD },
      });
      expect(verify.ok, branch).toBe(false);
      expect(verify.gaps.join("\n"), branch).toMatch(/Lane/);
      expect(verify.gaps.join("\n"), branch).toContain("fast");
      expect(verify.gaps.join("\n"), branch).toContain("core");
    }
  });

  test("renderGateLog and verify fail closed on empty files or missing corePaths and require core for 100+ or truncated lists", () => {
    const baseOptions = {
      base: BASE,
      head: HEAD,
      lane: "fast" as const,
      rules: RULES,
      jobs: SAMPLE_JOBS,
      records: SAMPLE_RECORDS,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    };
    expect(() => rawRenderGateLog({ ...baseOptions, changedFiles: [] })).toThrow(/changed-file|empty/i);
    expect(() => rawRenderGateLog({
      ...baseOptions,
      changedFiles: ["README.md"],
      rules: { ...RULES, corePaths: [] },
    })).toThrow(/corePaths/i);
    const { corePaths: _corePaths, ...rulesWithoutCorePaths } = RULES;
    expect(() => rawRenderGateLog({
      ...baseOptions,
      changedFiles: ["README.md"],
      rules: rulesWithoutCorePaths as MergeEvidenceRules,
    })).toThrow(/corePaths/i);

    const hundredFiles = Array.from({ length: 100 }, (_, index) => `docs/file-${index}.md`);
    let hundredFailure = "";
    try {
      rawRenderGateLog({ ...baseOptions, changedFiles: hundredFiles });
    } catch (error) {
      hundredFailure = error instanceof Error ? error.message : String(error);
    }
    expect(hundredFailure).toContain("fast");
    expect(hundredFailure).toContain("core");

    const fastLog = rawRenderGateLog({ ...baseOptions, changedFiles: ["README.extra.md"] });
    const coreLog = rawRenderGateLog({ ...baseOptions, lane: "core", changedFiles: ["src/core/theme/index.ts"] });
    for (const countOptions of [{ changedFilesCount: 150 }, { fileCount: 150 }]) {
      expect(
        () => rawRenderGateLog({ ...baseOptions, lane: "core", changedFiles: ["README.extra.md"], ...countOptions }),
        JSON.stringify(countOptions),
      ).toThrow(/truncated|changed-file/i);
      expect(
        () => verifyGateLogCoverage(coreLog, SAMPLE_JOBS, RULES, {
          changedFiles: ["README.extra.md"],
          ...countOptions,
        }),
        JSON.stringify(countOptions),
      ).toThrow(/truncated|changed-file/i);
    }

    const hundredVerify = verifyGateLogCoverage(fastLog, SAMPLE_JOBS, RULES, { changedFiles: hundredFiles });
    expect(hundredVerify.ok).toBe(false);
    expect(hundredVerify.gaps.join("\n")).toMatch(/Lane/);
    expect(hundredVerify.gaps.join("\n")).toContain("fast");
    expect(hundredVerify.gaps.join("\n")).toContain("core");
  });

  test("CLI render detects a release base without an explicit --branch", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-render-release."));
    try {
      const gitEnv = {
        ...process.env,
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.com",
      };
      const git = (...args: string[]) => {
        const res = Bun.spawnSync(["git", ...args], { cwd: dir, env: gitEnv, stdout: "pipe", stderr: "pipe" });
        if (res.exitCode !== 0) throw new Error(res.stderr.toString());
        return res.stdout.toString().trim();
      };
      git("init", "-q", "-b", "main");
      mkdirSync(join(dir, "scripts"), { recursive: true });
      writeFileSync(join(dir, "scripts/generate-themes.ts"), "export {};\n");
      writeFileSync(join(dir, "README.md"), "base\n");
      git("add", "scripts/generate-themes.ts", "README.md");
      git("commit", "-q", "-m", "base");
      const baseSha = git("rev-parse", "HEAD");
      writeFileSync(join(dir, "README.extra.md"), "changed\n");
      git("add", "README.extra.md");
      git("commit", "-q", "-m", "release change");
      const headSha = git("rev-parse", "HEAD");

      const plan: GuardPlan = {
        base: baseSha,
        head: headSha,
        jobs: [{ check: "bun test test/build", command: "true", engine: null }],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      const logPath = join(dir, "log.md");
      writeFileSync(planPath, JSON.stringify(plan));
      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode, `${runRes.stdout.toString()}\n${runRes.stderr.toString()}`).toBe(0);

      const res = Bun.spawnSync(
        ["bun", "run", script, "render", "--plan", planPath, "--runs", runsPath, "--lane", "fast", "--size", "own 0 B", "--agent", "Gemini Neon 4 · reviewer", "--out", logPath],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(res.exitCode).not.toBe(0);
      expect(res.stderr.toString()).toMatch(/release gate log without --full-groups/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("renderGateLog fails closed when the changed-file list cannot be read", () => {
    for (const missing of [
      { label: "missing list", changedFiles: undefined, rules: RULES },
      { label: "null list", changedFiles: null as unknown as readonly string[], rules: RULES },
      { label: "missing rules", changedFiles: ["README.extra.md"], rules: undefined },
    ]) {
      expect(() => rawRenderGateLog({
        base: BASE,
        head: HEAD,
        lane: "fast",
        changedFiles: missing.changedFiles,
        rules: missing.rules,
        jobs: SAMPLE_JOBS,
        records: SAMPLE_RECORDS,
        size: "own 0 B",
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      }), missing.label).toThrow(/changed-file list.*could not be read|Lane/i);
    }
  });

  test("verifyGateLogCoverage refuses a log whose Lane differs from the lane derived from changed files", () => {
    const fastFiles = ["README.extra.md"];
    const coreLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: SAMPLE_JOBS,
      records: SAMPLE_RECORDS,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    const mismatch = verifyGateLogCoverage(coreLog, SAMPLE_JOBS, RULES, { changedFiles: fastFiles });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.gaps.join("\n")).toMatch(/Lane/);
    const fastLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "fast",
      jobs: SAMPLE_JOBS,
      records: SAMPLE_RECORDS,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(verifyGateLogCoverage(fastLog, SAMPLE_JOBS, RULES, { changedFiles: fastFiles }).ok).toBe(true);
  });

  test("CLI render and verify refuse a lane mismatch against the git diff", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-lane."));
    try {
      const gitEnv = {
        ...process.env,
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.com",
      };
      const git = (...args: string[]) => {
        const res = Bun.spawnSync(["git", ...args], { cwd: dir, env: gitEnv, stdout: "pipe", stderr: "pipe" });
        if (res.exitCode !== 0) throw new Error(res.stderr.toString());
        return res.stdout.toString().trim();
      };
      git("init", "-q", "-b", "next");
      mkdirSync(join(dir, "scripts"), { recursive: true });
      writeFileSync(join(dir, "scripts/generate-themes.ts"), "export {};\n");
      writeFileSync(join(dir, "README.md"), "base\n");
      git("add", "scripts/generate-themes.ts", "README.md");
      git("commit", "-q", "-m", "base");
      const baseSha = git("rev-parse", "HEAD");
      writeFileSync(join(dir, "README.extra.md"), "changed\n");
      git("add", "README.extra.md");
      git("commit", "-q", "-m", "fast change");
      const headSha = git("rev-parse", "HEAD");

      const plan: GuardPlan = {
        base: baseSha,
        head: headSha,
        jobs: [{ check: "bun test test/build", command: "true", engine: null }],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      const logPath = join(dir, "log.md");
      writeFileSync(planPath, JSON.stringify(plan));
      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode, `${runRes.stdout.toString()}\n${runRes.stderr.toString()}`).toBe(0);

      const wrongLane = Bun.spawnSync(
        ["bun", "run", script, "render", "--plan", planPath, "--runs", runsPath, "--lane", "core", "--size", "own 0 B", "--agent", "Gemini Neon 4 · reviewer", "--out", logPath],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(wrongLane.exitCode).not.toBe(0);
      expect(wrongLane.stderr.toString()).toMatch(/Lane|fast/);

      const renderRes = Bun.spawnSync(
        ["bun", "run", script, "render", "--plan", planPath, "--runs", runsPath, "--lane", "fast", "--size", "own 0 B", "--agent", "Gemini Neon 4 · reviewer", "--out", logPath],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(renderRes.exitCode, `${renderRes.stdout.toString()}\n${renderRes.stderr.toString()}`).toBe(0);
      const goodVerify = Bun.spawnSync(["bun", "run", script, "verify", logPath, "--plan", planPath], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(goodVerify.exitCode, `${goodVerify.stdout.toString()}\n${goodVerify.stderr.toString()}`).toBe(0);

      writeFileSync(logPath, readFileSync(logPath, "utf8").replace("Lane: fast", "Lane: core"));
      const badVerify = Bun.spawnSync(["bun", "run", script, "verify", logPath, "--plan", planPath], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(badVerify.exitCode).not.toBe(0);
      expect(badVerify.stderr.toString()).toMatch(/Lane/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("CLI render and verify derive core lane from base theme imports of generate-themes.ts", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-theme-lane."));
    try {
      const gitEnv = {
        ...process.env,
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.com",
      };
      const git = (...args: string[]) => {
        const res = Bun.spawnSync(["git", ...args], { cwd: dir, env: gitEnv, stdout: "pipe", stderr: "pipe" });
        if (res.exitCode !== 0) throw new Error(res.stderr.toString());
        return res.stdout.toString().trim();
      };
      git("init", "-q", "-b", "next");
      mkdirSync(join(dir, "scripts"), { recursive: true });
      mkdirSync(join(dir, "src/theme"), { recursive: true });
      writeFileSync(join(dir, "scripts/generate-themes.ts"), 'import { value } from "../src/theme/base-only";\nexport { value };\n');
      writeFileSync(join(dir, "src/theme/base-only.ts"), "export const value = 1;\n");
      git("add", "scripts/generate-themes.ts", "src/theme/base-only.ts");
      git("commit", "-q", "-m", "base");
      const baseSha = git("rev-parse", "HEAD");
      writeFileSync(join(dir, "src/theme/base-only.ts"), "export const value = 2;\n");
      git("add", "src/theme/base-only.ts");
      git("commit", "-q", "-m", "theme-only change");
      const headSha = git("rev-parse", "HEAD");

      const plan: GuardPlan = {
        base: baseSha,
        head: headSha,
        jobs: [{ check: "bun test test/build", command: "true", engine: null }],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      const logPath = join(dir, "log.md");
      writeFileSync(planPath, JSON.stringify(plan));
      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode, `${runRes.stdout.toString()}\n${runRes.stderr.toString()}`).toBe(0);

      const wrongLane = Bun.spawnSync(
        ["bun", "run", script, "render", "--plan", planPath, "--runs", runsPath, "--lane", "fast", "--size", "own 0 B", "--agent", "Gemini Neon 4 · reviewer", "--out", logPath],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(wrongLane.exitCode).not.toBe(0);
      expect(wrongLane.stderr.toString()).toMatch(/Lane|core/);

      const renderRes = Bun.spawnSync(
        ["bun", "run", script, "render", "--plan", planPath, "--runs", runsPath, "--lane", "core", "--size", "own 0 B", "--agent", "Gemini Neon 4 · reviewer", "--out", logPath],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(renderRes.exitCode, `${renderRes.stdout.toString()}\n${renderRes.stderr.toString()}`).toBe(0);
      expect(readFileSync(logPath, "utf8")).toContain("Lane: core");
      const comparison: GuardComparisonRef = { base: baseSha, branch: "next", head: headSha };
      const fullJobs = withFullGroups(plan.jobs, comparison);
      const plainBaseCommands = fullJobs
        .filter(job => job.check === "matrix:check" || job.check === "bottom-app-bar-toolbar:check")
        .map(job => `bun run ${job.check}`);
      const fullRecords: RunRecord[] = [...new Set([...fullJobs.map(job => job.command), ...plainBaseCommands])]
        .map(command => ({ command, exitCode: 0, seconds: 0 }));
      writeFileSync(logPath, renderGateLog({
        base: baseSha,
        head: headSha,
        lane: "core",
        jobs: fullJobs,
        records: fullRecords,
        size: "own 0 B",
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      }));
      const goodVerify = Bun.spawnSync(["bun", "run", script, "verify", logPath, "--plan", planPath], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(goodVerify.exitCode, `${goodVerify.stdout.toString()}\n${goodVerify.stderr.toString()}`).toBe(0);

      writeFileSync(logPath, readFileSync(logPath, "utf8").replace("Lane: core", "Lane: fast"));
      const badVerify = Bun.spawnSync(["bun", "run", script, "verify", logPath, "--plan", planPath], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(badVerify.exitCode).not.toBe(0);
      expect(badVerify.stderr.toString()).toMatch(/Lane/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("isReleaseGateLog detects release PRs without explicit flags and exempts docs releases", () => {
    expect(isReleaseGateLog({ branch: "main" })).toBe(true);
    expect(isReleaseGateLog({ fullCi: "50649580466" })).toBe(true);
    expect(isReleaseGateLog({ fullCi: ["50649580466"] })).toBe(true);
    expect(isReleaseGateLog({ body: "CHANGELOG_BASE=abc CHANGELOG_BASE_REF=main bun run changelog:check" })).toBe(true);
    expect(isReleaseGateLog({ body: "Head: abc\nFull CI: 50649580466\n" })).toBe(true);
    expect(isReleaseGateLog({ changedFiles: ["CHANGELOG.md", "package.json"] })).toBe(true);
    expect(isReleaseGateLog({ releaseFlag: "patch" })).toBe(true);
    expect(isReleaseGateLog({ releaseFlag: "minor" })).toBe(true);
    expect(isReleaseGateLog({ branch: "next", changedFiles: ["src/index.ts"] })).toBe(false);
    expect(isReleaseGateLog({ branch: "main", changedFiles: ["CHANGELOG.md"], releaseFlag: "docs" })).toBe(false);
  });

  test("release log coverage: real 3.23.6 log 8074796122 fails (missing full GROUPS) and real 3.23.5 log 8072682274 passes", () => {
    // 8074796122: 3.23.6 release PR log missing ~150 GROUPS browser rows.
    const parsed3236 = parseGateLog(RELEASE_LOG_8074796122, RULES);
    expect(isReleaseGateLog({ fullCi: parsed3236.fullCi, body: RELEASE_LOG_8074796122 })).toBe(true);
    const comp3236: GuardComparisonRef = {
      base: parsed3236.next!,
      branch: "main",
      head: parsed3236.head!,
    };
    const res3236 = verifyGateLogCoverage(RELEASE_LOG_8074796122, [], RULES, {
      requireFullGroups: true,
      comparison: comp3236,
      fullCiCheck: (id, head) => ({
        ok: id === "51835743800" && head === parsed3236.head,
        ...(id === "51835743800" && head === parsed3236.head ? { jobs: COMPLETE_CI_JOBS } : {}),
      }),
    });
    expect(res3236.ok).toBe(false);
    expect(res3236.missing.length).toBeGreaterThanOrEqual(150);

    // 8072682274: 3.23.5 release PR log with full GROUPS coverage.
    const parsed3235 = parseGateLog(RELEASE_LOG_8072682274, RULES);
    expect(isReleaseGateLog({ fullCi: parsed3235.fullCi, body: RELEASE_LOG_8072682274 })).toBe(true);
    const comp3235: GuardComparisonRef = {
      base: parsed3235.next!,
      branch: "main",
      head: parsed3235.head!,
    };
    const pkgAt3235 = Bun.spawnSync(["git", "show", `${parsed3235.head}:package.json`], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const ciAt3235 = Bun.spawnSync(["git", "show", `${parsed3235.head}:scripts/ci-checks.ts`], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const headScripts3235 = pkgAt3235.exitCode === 0
      ? Object.fromEntries(
        Object.entries((JSON.parse(pkgAt3235.stdout.toString()) as { scripts: Record<string, string> }).scripts)
          .filter(([name]) => ciAt3235.exitCode !== 0 || ciAt3235.stdout.toString().includes(`"${name}"`)),
      )
      : Object.fromEntries(
        parsed3235.rows
          .map((row) => /^.*bun run ([a-z0-9:_-]+)$/.exec(row.command)?.[1])
          .filter((name): name is string => Boolean(name))
          .map((name) => [name, "1"]),
      );
    const res3235 = verifyGateLogCoverage(RELEASE_LOG_8072682274, [], RULES, {
      requireFullGroups: true,
      comparison: comp3235,
      headScripts: headScripts3235,
      fullCiCheck: (id, head) => ({
        ok: id === "51822430942" && head === parsed3235.head,
        ...(id === "51822430942" && head === parsed3235.head ? { jobs: COMPLETE_CI_JOBS } : {}),
      }),
    });
    expect(res3235.gaps).toEqual([]);
    expect(res3235.missing).toEqual([]);
    expect(res3235.ok).toBe(true);
  });

  test("fullGroupsJobs keeps every real GROUPS check present in headScripts, even when a sibling chains the same step", () => {
    const comp: GuardComparisonRef = { base: BASE, branch: "next", head: HEAD };
    const liveScripts = (JSON.parse(readFileSync(resolve(import.meta.dir, "../../package.json"), "utf8")) as {
      scripts: Record<string, string>;
    }).scripts;
    const checks = new Set(withFullGroups([], comp, liveScripts).map((job) => job.check));
    expect(checks.has("drawer-pressed-layer:check")).toBe(true);
    expect(checks.has("scaffold-package:check")).toBe(true);
    expect(checks.has("scaffold-server-package:check")).toBe(true);
    expect(checks.has("keyboard-focus:check")).toBe(true);
  });

  test("CLI render and verify refuse a release log without full GROUPS even when no flag is passed", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-release-refuse."));
    try {
      const gitEnv = {
        ...process.env,
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.com",
      };
      const git = (...args: string[]) => {
        const res = Bun.spawnSync(["git", ...args], { cwd: dir, env: gitEnv, stdout: "pipe", stderr: "pipe" });
        if (res.exitCode !== 0) throw new Error(res.stderr.toString());
        return res.stdout.toString().trim();
      };
      git("init", "-q", "-b", "main");
      mkdirSync(join(dir, "scripts"), { recursive: true });
      writeFileSync(join(dir, "scripts/generate-themes.ts"), "export {};\n");
      writeFileSync(join(dir, "CHANGELOG.md"), "# Changelog\n");
      git("add", "scripts/generate-themes.ts", "CHANGELOG.md");
      git("commit", "-q", "-m", "base");
      const baseSha = git("rev-parse", "HEAD");
      writeFileSync(join(dir, "CHANGELOG.md"), "# Changelog\n\n## 3.23.6\n");
      git("add", "CHANGELOG.md");
      git("commit", "-q", "-m", "release 3.23.6");
      const headSha = git("rev-parse", "HEAD");

      const plan: GuardPlan = {
        base: baseSha,
        head: headSha,
        jobs: [{ check: "bun test test/build", command: "true", engine: null }],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      const logPath = join(dir, "log.md");
      writeFileSync(planPath, JSON.stringify(plan));
      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode, runRes.stderr.toString()).toBe(0);

      // render without --full-groups must refuse on a release diff (CHANGELOG.md touched).
      const renderRefused = Bun.spawnSync(
        ["bun", "run", script, "render", "--plan", planPath, "--runs", runsPath, "--lane", "core", "--size", "own 0 B", "--agent", "Gemini Neon 4 · reviewer", "--out", logPath],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(renderRefused.exitCode).not.toBe(0);
      expect(renderRefused.stderr.toString()).toContain("--full-groups");

      // Write an incomplete release gate log (missing GROUPS rows) and verify WITHOUT any flag.
      const incompleteLog = renderGateLog({
        base: baseSha,
        head: headSha,
        lane: "core",
        jobs: plan.jobs,
        records: [{ command: "true", exitCode: 0, seconds: 0 }],
        size: "own 0 B",
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      });
      writeFileSync(logPath, incompleteLog);
      const verifyRefused = Bun.spawnSync(["bun", "run", script, "verify", logPath, "--plan", planPath], {
        cwd: dir,
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(verifyRefused.exitCode).not.toBe(0);
      expect(verifyRefused.stderr.toString()).toContain("missing pick(s)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("#2225 train into next: shared files select whole, so the 119-row log fails and the full GROUPS set passes", () => {
    const files = readFileSync(resolve(import.meta.dir, "fixtures/merge-evidence/pr-2225-files.txt"), "utf8").trim().split("\n");
    const log119 = readFileSync(resolve(import.meta.dir, "fixtures/merge-evidence/pr-2225-gate-log.md"), "utf8");
    const head = "f4a7e3c5ca05cd4fbcdba291c8c4278b87180eda";
    const next = "931e694cba154f664fd74bf9a585e43d4c010449";
    const comparison: GuardComparisonRef = { base: next, branch: "next", head };
    const headScripts = (JSON.parse(readFileSync(resolve(import.meta.dir, "../../package.json"), "utf8")) as {
      scripts: Record<string, string>;
    }).scripts;

    const short = verifyGateLogCoverage(log119, [], RULES, { changedFiles: files, headScripts, comparison });
    expect(short.ok).toBe(false);
    expect(short.gaps.join("\n")).toMatch(/missing guard-checks pick/i);
    expect(short.gaps.join("\n")).toMatch(/timepicker-dial-targets:check/);

    const jobs = withFullGroups([], comparison, headScripts);
    const plainBaseCommands = jobs
      .filter(job => job.check === "matrix:check" || job.check === "bottom-app-bar-toolbar:check")
      .map(job => `bun run ${job.check}`);
    const records: RunRecord[] = [...new Set([...jobs.map(job => job.command), ...plainBaseCommands])]
      .map(command => ({ command, exitCode: 0, seconds: 0 }));
    const fullLog = renderGateLog({
      base: next,
      head,
      lane: "core",
      jobs,
      records,
      size: "+1 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    const passed = verifyGateLogCoverage(fullLog, [], RULES, { changedFiles: files, headScripts, comparison });
    expect(passed.ok, passed.gaps.join("\n")).toBe(true);
  });
});
