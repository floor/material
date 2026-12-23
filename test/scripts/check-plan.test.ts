// test/scripts/check-plan.test.ts
//
// Red-first contract for #2171 (one check selection for guard-checks,
// ci-checks select --json, gate-log, and merge-evidence).
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { GROUPS } from "../../scripts/ci-checks";
import {
  fullGroupsJobs,
  renderGateLog,
  verifyGateLogCoverage,
  type GuardJob,
  type RunRecord,
} from "../../scripts/gate-log";
import type { MergeEvidenceRules } from "../../scripts/merge-evidence";

const RULES = JSON.parse(
  readFileSync(resolve(import.meta.dir, "../../.github/merge-evidence-rules.json"), "utf8"),
) as MergeEvidenceRules;

const BASE = "9d243478f88f397d50d476103ec39270537512f0";
const HEAD = "54a83ebc76f9c7d9faf42bc6718d4f43498a57fa";
const OTHER_SHA = "1111111111111111111111111111111111111111";

const runCiSelectJson = (
  files: readonly string[],
  extraEnv: Record<string, string> = {},
): string[] => {
  const dir = mkdtempSync(join(tmpdir(), "check-plan-select-"));
  const changed = join(dir, "changed");
  writeFileSync(changed, `${files.join("\n")}\n`);
  try {
    const run = Bun.spawnSync([process.execPath, "scripts/ci-checks.ts", "select", "--json"], {
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...process.env,
        GITHUB_OUTPUT: "",
        CI_CHANGED_FILES: changed,
        CI_EVENT_NAME: "pull_request",
        CI_FAST_TIER: "1",
        CI_BASE_REF: "next",
        ...extraEnv,
      },
    });
    expect(run.exitCode).toBe(0);
    const parsed = JSON.parse(run.stdout.toString().trim()) as { picks: string[] };
    return parsed.picks;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe("#2171 unified check selection and command formatting", () => {
  test("#2163 replay: ci-checks select --json matches guard-checks' 34 browser checks (not 268)", () => {
    const guardRun = Bun.spawnSync(
      [process.execPath, "scripts/guard-checks.ts", BASE, HEAD, "--json"],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(guardRun.exitCode).toBe(0);
    const guard = JSON.parse(guardRun.stdout.toString()) as {
      jobs: GuardJob[];
    };
    const guardBrowser = [...new Set(guard.jobs.filter((j) => j.engine !== null).map((j) => j.check))].sort();
    const guardNonBrowser = [...new Set(guard.jobs.filter((j) => j.engine === null).map((j) => j.check))].sort();

    expect(guardBrowser).toHaveLength(34);
    expect(guardNonBrowser).toHaveLength(15);

    const cliPicks = runCiSelectJson([
      "scripts/check-catalogue-identity.ts",
      "test/token-catalogue/identity.test.ts",
    ]);
    expect(cliPicks).toEqual(guardBrowser);
  });

  test("#2178 refusal: MATRIX_BASE_SHA=<base> bun run matrix:check satisfies bare matrix:check with matching base, and wrong SHA is refused", () => {
    const changelogCmd = `CHANGELOG_BASE=${BASE} CHANGELOG_BASE_REF=next CHANGELOG_HEAD=${HEAD} bun run changelog:check`;
    const matrixCmd = `MATRIX_BASE_SHA=${BASE} bun run matrix:check`;
    const renderJobs: GuardJob[] = [
      { check: "build", command: "bun run build", engine: null },
      { check: "changelog:check", command: changelogCmd, engine: null },
      { check: "matrix:check", command: matrixCmd, engine: "chromium" },
    ];
    const records: RunRecord[] = [
      { command: "bun run build", exitCode: 0, seconds: 10 },
      { command: changelogCmd, exitCode: 0, seconds: 1 },
      { command: matrixCmd, exitCode: 0, seconds: 120, declaredEngines: ["chromium", "firefox", "webkit"] },
    ];
    const log = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: renderJobs,
      records,
      size: "0 B delta",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });

    // Caller expecting bare `bun run matrix:check` with comparison.base = BASE must accept the formatted row.
    const bareExpected: GuardJob[] = [
      { check: "build", command: "bun run build", engine: null },
      { check: "changelog:check", command: changelogCmd, engine: null },
      { check: "matrix:check", command: "bun run matrix:check", engine: "chromium" },
    ];
    const ok = verifyGateLogCoverage(log, bareExpected, RULES, {
      comparison: { base: BASE, branch: "next", head: HEAD },
    });
    expect(ok.ok).toBe(true);
    expect(ok.missing).toEqual([]);

    // Wrong MATRIX_BASE_SHA in the log must still be refused.
    const wrongLog = log.replace(matrixCmd, `MATRIX_BASE_SHA=${OTHER_SHA} bun run matrix:check`);
    const bad = verifyGateLogCoverage(wrongLog, bareExpected, RULES, {
      comparison: { base: BASE, branch: "next", head: HEAD },
    });
    expect(bad.ok).toBe(false);
    expect(bad.missing).toContain(matrixCmd);
  });

  test("fullGroupsJobs formats bottom-app-bar-toolbar:check with PROTOTYPE_BASE_SHA=<base>", () => {
    const jobs = fullGroupsJobs({ base: BASE, branch: "next", head: HEAD });
    const toolbar = jobs.filter((j) => j.check === "bottom-app-bar-toolbar:check");
    expect(toolbar.length).toBeGreaterThan(0);
    for (const job of toolbar) {
      expect(job.command).toBe(`PROTOTYPE_BASE_SHA=${BASE} bun run bottom-app-bar-toolbar:check`);
    }
    const matrix = jobs.filter((j) => j.check === "matrix:check");
    expect(matrix.length).toBeGreaterThan(0);
    for (const job of matrix) {
      expect(job.command).toBe(`MATRIX_BASE_SHA=${BASE} bun run matrix:check`);
    }
  });

  test("negative controls: full-ci label and CI_RUN_ALL=true still return every GROUPS check", () => {
    const every = [...new Set(GROUPS.flatMap((g) => [...g.checks]))].sort();
    expect(
      runCiSelectJson(["scripts/check-catalogue-identity.ts"], { CI_LABELS: "full-ci" }),
    ).toEqual(every);
    expect(
      runCiSelectJson(["scripts/check-catalogue-identity.ts"], { CI_RUN_ALL: "true" }),
    ).toEqual(every);
  });

  test("negative controls: wrong PROTOTYPE_BASE_SHA, missing engine, or dropped job still fail verifyGateLogCoverage", () => {
    const changelogCmd = `CHANGELOG_BASE=${BASE} CHANGELOG_BASE_REF=next CHANGELOG_HEAD=${HEAD} bun run changelog:check`;
    const toolbarCmd = `PROTOTYPE_BASE_SHA=${BASE} bun run bottom-app-bar-toolbar:check`;
    const jobs: GuardJob[] = [
      { check: "build", command: "bun run build", engine: null },
      { check: "changelog:check", command: changelogCmd, engine: null },
      { check: "bottom-app-bar-toolbar:check", command: toolbarCmd, engine: "chromium" },
      { check: "bottom-app-bar-toolbar:check", command: toolbarCmd, engine: "webkit" },
    ];
    const records: RunRecord[] = [
      { command: "bun run build", exitCode: 0, seconds: 10 },
      { command: changelogCmd, exitCode: 0, seconds: 1 },
      { command: toolbarCmd, exitCode: 0, seconds: 25, declaredEngines: ["chromium", "webkit"] },
    ];
    const log = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs,
      records,
      size: "0 B delta",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });

    // Valid log passes even when expected job names bare bottom-app-bar-toolbar:check.
    const bareJobs = jobs.map((j) =>
      j.check === "bottom-app-bar-toolbar:check" ? { ...j, command: "bun run bottom-app-bar-toolbar:check" } : j,
    );
    expect(
      verifyGateLogCoverage(log, bareJobs, RULES, { comparison: { base: BASE, branch: "next", head: HEAD } }).ok,
    ).toBe(true);

    // Wrong PROTOTYPE_BASE_SHA is refused.
    const wrongToolbarLog = log.replace(toolbarCmd, `PROTOTYPE_BASE_SHA=${OTHER_SHA} bun run bottom-app-bar-toolbar:check`);
    expect(
      verifyGateLogCoverage(wrongToolbarLog, bareJobs, RULES, { comparison: { base: BASE, branch: "next", head: HEAD } }).ok,
    ).toBe(false);

    // Missing required engine (webkit dropped from Engines line) is refused.
    const missingEngineLog = log.replace("Engines: chromium webkit", "Engines: chromium");
    const engineCheck = verifyGateLogCoverage(missingEngineLog, jobs, RULES, {
      comparison: { base: BASE, branch: "next", head: HEAD },
    });
    expect(engineCheck.ok).toBe(false);
    expect(engineCheck.missingEngines).toContain("webkit");
  });

  test("merge-evidence workflow downloads trusted scripts/ci-check-plan.ts", () => {
    const workflow = readFileSync(
      resolve(import.meta.dir, "../../.github/workflows/merge-evidence.yml"),
      "utf8",
    );
    expect(workflow).toContain("/scripts/ci-check-plan.ts");
  });
});
