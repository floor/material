import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  declaredEnginesOfCheck,
  fullGroupsJobs,
  gateOfJob,
  parseRunRecords,
  renderGateLog,
  verifyGateLogCoverage,
  withFullGroups,
  type GuardComparisonRef,
  type GuardJob,
  type GuardPlan,
  type RunRecord,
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

const BASE = "393aaf84e0ed5358f4f2b5039437176b56566611";
const HEAD = "305f4d2042eabf27b380ec4775adbab92aacff98";
const checkoutHead = (cwd = process.cwd()): string =>
  Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd, stdout: "pipe" }).stdout.toString().trim();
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
  { command: "bun run elements:check:a", exitCode: 0, seconds: 200, declaredEngines: ["chromium", "webkit"] },
];

describe("scripts/gate-log.ts", () => {
  test("maps guard-checks jobs to gate-log categories and reads declared engines from GROUPS", () => {
    expect(gateOfJob({ check: "build", engine: null })).toBe("build");
    expect(gateOfJob({ check: "bun test test/build", engine: null })).toBe("tests");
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
      fullCiCheck: () => ({ ok: true }),
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(markdown).toContain("Full CI: 50649580466");
    expect(markdown).toContain("| browser | `bun run elements:check:a` | n/a: covered by Full CI 50649580466 | 0 |");
    expect(markdown).toContain("Engines: chromium firefox webkit");

    const ok = verifyGateLogCoverage(markdown, SAMPLE_JOBS, RULES, {
      fullCiCheck: (id, head) => ({ ok: id === "50649580466" && head === HEAD }),
    });
    expect(ok.ok).toBe(true);

    const badCi = verifyGateLogCoverage(markdown, SAMPLE_JOBS, RULES, {
      fullCiCheck: () => ({ ok: false, reason: "Full CI 50649580466 conclusion is failure (expected success)" }),
    });
    expect(badCi.ok).toBe(false);
    expect(badCi.gaps.some((g) => g.includes("conclusion is failure"))).toBe(true);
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
      records: SAMPLE_RECORDS.filter((r) => r.command !== "bun test test/build"),
      extraRecords: [{ command: "bun test", exitCode: 0, seconds: 325, gate: "tests" }],
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(withFullBunTest).not.toContain("`bun test test/build`");
    expect(withFullBunTest).toContain("| tests | `bun test` | pass | 325 |");
    expect(verifyGateLogCoverage(withFullBunTest, SAMPLE_JOBS, RULES).ok).toBe(true);

    // Without passing full `bun test`, omitting `bun test test/build` still fails.
    const withoutBunTest = withFullBunTest.replace("| tests | `bun test` | pass | 325 |\n", "");
    const missingResult = verifyGateLogCoverage(withoutBunTest, SAMPLE_JOBS, RULES);
    expect(missingResult.ok).toBe(false);
    expect(missingResult.missing).toEqual(["bun test test/build"]);
  });

  test("matrix:check and bottom-app-bar-toolbar:check accept only the base-bound form and record which form ran", () => {
    const matrixCmd = `MATRIX_BASE_SHA=${BASE} bun run matrix:check`;
    const toolbarCmd = `PROTOTYPE_BASE_SHA=${BASE} bun run bottom-app-bar-toolbar:check`;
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
    // Passing plain duplicates in extraRecords does not duplicate them in the log.
    const log = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs,
      records,
      extraRecords: [
        { command: "bun run matrix:check", exitCode: 0, seconds: 290, gate: "browser" },
        { command: "bun run bottom-app-bar-toolbar:check", exitCode: 0, seconds: 48, gate: "browser" },
      ],
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(log).toContain(`| browser | \`${matrixCmd}\` | pass | 290 |`);
    expect(log).toContain(`| browser | \`${toolbarCmd}\` | pass | 48 |`);
    expect(log).not.toContain("| browser | `bun run matrix:check` |");
    expect(log).not.toContain("| browser | `bun run bottom-app-bar-toolbar:check` |");
    expect(log).toContain(`Note: Comparison-bound form ran: \`${matrixCmd}\`, \`${toolbarCmd}\`.`);
    expect(verifyGateLogCoverage(log, jobs, RULES, { comparison: { base: BASE, branch: "next", head: HEAD } }).ok).toBe(true);

    // Plain form NEVER counts for base-bound checks.
    const plainMatrixLog = log.replace(matrixCmd, "bun run matrix:check");
    const plainRes = verifyGateLogCoverage(plainMatrixLog, jobs, RULES, { comparison: { base: BASE, branch: "next", head: HEAD } });
    expect(plainRes.ok).toBe(false);
    expect(plainRes.missing).toContain(matrixCmd);

    const plainToolbarLog = log.replace(toolbarCmd, "bun run bottom-app-bar-toolbar:check");
    const plainToolbarRes = verifyGateLogCoverage(plainToolbarLog, jobs, RULES, { comparison: { base: BASE, branch: "next", head: HEAD } });
    expect(plainToolbarRes.ok).toBe(false);
    expect(plainToolbarRes.missing).toContain(toolbarCmd);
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
      fullCiCheck: (id, head) => ({ ok: id === "50707464547" && head === releaseHead }),
    });
    // The log is from 3.21.0: a check added to GROUPS since has no row in it,
    // and those are the only gaps allowed.
    const newer = [...new Set(groupJobs.map((j) => j.command))]
      .filter((command) => !RELEASE_LOG_7899660925.includes(`\`${command}\``));
    expect(passed.gaps).toEqual(newer.map((command) => `missing guard-checks pick: ${command}`));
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
    const fullLog = renderGateLog({
      base: BASE,
      head: HEAD,
      lane: "core",
      jobs: withFullGroups(SAMPLE_JOBS, { base: BASE, branch: "next", head: HEAD }),
      records: SAMPLE_RECORDS.filter((r) => !r.declaredEngines),
      fullCi: "50649580466",
      size: "own 0 B",
      signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    expect(fullLog).toContain(`MATRIX_BASE_SHA=${BASE} bun run matrix:check`);
    const verifiedRendered = verifyGateLogCoverage(fullLog, SAMPLE_JOBS, RULES, {
      requireFullGroups: true,
      comparison: { base: BASE, branch: "next", head: HEAD },
    });
    expect(verifiedRendered.ok).toBe(true);
  });

  test("CLI run -> render -> verify round-trip executes real commands without inventing plan engines", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-test."));
    try {
      const plan: GuardPlan = {
        base: BASE,
        head: checkoutHead(),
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
});
