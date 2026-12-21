import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  fullGroupsJobs,
  gateOfJob,
  parseRunRecords,
  renderGateLog,
  verifyGateLogCoverage,
  withFullGroups,
  type GuardJob,
  type GuardPlan,
  type RunRecord,
} from "../../scripts/gate-log";
import { GROUPS } from "../../scripts/ci-checks";
import { parseGateLog, type MergeEvidenceRules } from "../../scripts/merge-evidence";

const RULES = JSON.parse(
  readFileSync(resolve(import.meta.dir, "../../.github/merge-evidence-rules.json"), "utf8"),
) as MergeEvidenceRules;

const BASE = "393aaf84e0ed5358f4f2b5039437176b56566611";
const HEAD = "305f4d2042eabf27b380ec4775adbab92aacff98";
const CHANGELOG_CMD = `CHANGELOG_BASE=${BASE} CHANGELOG_BASE_REF=next CHANGELOG_HEAD=${HEAD} bun run changelog:check`;

const SAMPLE_JOBS: GuardJob[] = [
  { check: "build", command: "bun run build", engine: null },
  { check: "lint", command: "bun run lint", engine: null },
  { check: "ts:check", command: "bun run ts:check", engine: null },
  { check: "size:check", command: "bun run size:check", engine: null },
  { check: "changelog:check", command: CHANGELOG_CMD, engine: null },
  { check: "bun test test/build", command: "bun test test/build", engine: null },
  { check: "elements:check:a", command: "bun run elements:check:a", engine: "chromium" },
];

const SAMPLE_RECORDS: RunRecord[] = [
  { command: "bun run build", exitCode: 0, seconds: 42 },
  { command: "bun run lint", exitCode: 0, seconds: 15 },
  { command: "bun run ts:check", exitCode: 0, seconds: 25 },
  { command: "bun run size:check", exitCode: 0, seconds: 6 },
  { command: CHANGELOG_CMD, exitCode: 0, seconds: 0 },
  { command: "bun test test/build", exitCode: 0, seconds: 70 },
  { command: "bun run elements:check:a", exitCode: 0, seconds: 200, engine: "chromium" },
];

describe("scripts/gate-log.ts", () => {
  test("maps guard-checks jobs to gate-log categories", () => {
    expect(gateOfJob({ check: "build", engine: null })).toBe("build");
    expect(gateOfJob({ check: "bun test test/build", engine: null })).toBe("tests");
    expect(gateOfJob({ check: "size:check", engine: null })).toBe("package");
    expect(gateOfJob({ check: "lint", engine: null })).toBe("static");
    expect(gateOfJob({ check: "elements:check:a", engine: "chromium" })).toBe("browser");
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
    expect(parsed.engines).toBe("chromium");
    expect(parsed.result).toBe("pass");
    expect(parsed.total).toBe(358);

    const coverage = verifyGateLogCoverage(markdown, SAMPLE_JOBS, RULES);
    expect(coverage.ok).toBe(true);
    expect(coverage.missing).toEqual([]);
    expect(coverage.gaps).toEqual([]);
  });

  test("renderGateLog refuses to emit a log when any guard-checks pick lacks a recorded run", () => {
    const withoutBuildTests = SAMPLE_RECORDS.filter((r) => r.command !== "bun test test/build");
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
    ).toThrow(/bun test test\/build/);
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

  test("renderGateLog covers browser rows via Full CI while still requiring non-browser runs", () => {
    const nonBrowserOnly = SAMPLE_RECORDS.filter((r) => r.engine !== "chromium");
    const markdown = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: SAMPLE_JOBS,
      records: nonBrowserOnly,
      fullCi: "50649580466",
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(markdown).toContain("Full CI: 50649580466");
    expect(markdown).toContain("| browser | `bun run elements:check:a` | n/a: covered by Full CI 50649580466 | 0 |");
    expect(markdown).toContain("Engines: chromium firefox webkit");
    expect(verifyGateLogCoverage(markdown, SAMPLE_JOBS, RULES).ok).toBe(true);
  });

  test("renderGateLog combines multi-engine browser runs and lists all engines", () => {
    const jobs: GuardJob[] = [
      ...SAMPLE_JOBS,
      { check: "elements:check:a", command: "bun run elements:check:a", engine: "webkit" },
    ];
    const records: RunRecord[] = [
      ...SAMPLE_RECORDS,
      { command: "bun run elements:check:a", exitCode: 0, seconds: 150, engine: "webkit" },
    ];
    const markdown = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs,
      records,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(markdown).toContain("| browser | `bun run elements:check:a` | pass | 350 |");
    expect(markdown).toContain("Engines: chromium webkit");
    expect(verifyGateLogCoverage(markdown, jobs, RULES).ok).toBe(true);
  });

  test("verifyGateLogCoverage fails when bun test test/build is dropped even if bun test is present", () => {
    const markdown = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: SAMPLE_JOBS,
      records: SAMPLE_RECORDS,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    }).replace("| tests | `bun test test/build` | pass | 70 |", "| tests | `bun test` | pass | 325 |");

    const result = verifyGateLogCoverage(markdown, SAMPLE_JOBS, RULES);
    expect(result.ok).toBe(false);
    expect(result.missing).toEqual(["bun test test/build"]);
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

  test("minor release mode requires the full GROUPS browser set in both render and verify", () => {
    const totalGroupChecks = GROUPS.flatMap((group) => group.checks).length;
    expect(fullGroupsJobs().length).toBe(totalGroupChecks);

    // A log with only guard-checks picks fails requireFullGroups (missing the rest of GROUPS).
    const partialLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: SAMPLE_JOBS,
      records: SAMPLE_RECORDS,
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    const failed = verifyGateLogCoverage(partialLog, SAMPLE_JOBS, RULES, { requireFullGroups: true });
    expect(failed.ok).toBe(false);
    expect(failed.missing.length).toBeGreaterThan(200);

    // Rendering with withFullGroups + Full CI covers every GROUPS check and passes verify.
    const fullLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: withFullGroups(SAMPLE_JOBS),
      records: SAMPLE_RECORDS.filter((r) => r.engine !== "chromium"),
      fullCi: "50649580466",
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    const passed = verifyGateLogCoverage(fullLog, SAMPLE_JOBS, RULES, { requireFullGroups: true });
    expect(passed.ok).toBe(true);
    expect(passed.missing).toEqual([]);
  });

  test("CLI run -> render -> verify round-trip executes real commands and verifies the output", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-test."));
    try {
      const plan: GuardPlan = {
        base: BASE,
        head: HEAD,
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
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(runRes.exitCode).toBe(0);
      const recorded = parseRunRecords(readFileSync(runsPath, "utf8"));
      expect(recorded.map((r) => ({ command: r.command, exitCode: r.exitCode }))).toEqual([
        { command: "printf ok", exitCode: 0 },
        { command: "true", exitCode: 0 },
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
        { stdout: "pipe", stderr: "pipe" },
      );
      expect(renderRes.exitCode).toBe(0);

      const verifyRes = Bun.spawnSync(
        ["bun", "run", script, "verify", logPath, "--plan", planPath],
        { stdout: "pipe", stderr: "pipe" },
      );
      expect(verifyRes.exitCode).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
