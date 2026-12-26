import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  declaredEnginesOfCheck,
  fullGroupsJobs,
  gateOfJob,
  isReleaseGateLog,
  parseRunRecords,
  preflightPullBodyError,
  preflightReleaseHeadError,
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
const RELEASE_LOG_8074796122 = readFileSync(
  resolve(import.meta.dir, "fixtures/release-gate-log-8074796122.md"),
  "utf8",
);
const RELEASE_LOG_8072682274 = readFileSync(
  resolve(import.meta.dir, "fixtures/release-gate-log-8072682274.md"),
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
      writeFileSync(logPath, readFileSync(logPath, "utf8").replace(
        "\n\nEngines:",
        "\n| static | `bun run name:check` | pass | 1 |\n| tests | `bun test` | pass | 2 |\n\nEngines:",
      ));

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
      const plan: GuardPlan = {
        base: checkoutHead(),
        head: checkoutHead(),
        jobs: [{ check: "lint", command: 'sh "$MTRL_TEST_REFUSED_SCRIPT"', engine: null }],
      };
      const planPath = join(dir, "plan.json");
      const runsPath = join(dir, "runs.jsonl");
      writeFileSync(planPath, JSON.stringify(plan));

      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const runRes = Bun.spawnSync(["bun", "run", script, "run", "--plan", planPath, "--out", runsPath], {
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
      ], { stdout: "pipe", stderr: "pipe" });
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

  test.each([
    ["matrix:check", "MATRIX_BASE_SHA"],
    ["bottom-app-bar-toolbar:check", "PROTOTYPE_BASE_SHA"],
  ] as const)("lane verification requires both command forms for %s", (check, variable) => {
    const plain = "bun run " + check;
    const bound = variable + "=" + BASE + " " + plain;
    const jobs: GuardJob[] = [
      { check: "name:check", command: "bun run name:check", engine: null },
      { check: "bun test", command: "bun test", engine: null },
      { check, command: bound, engine: "chromium" },
    ];
    const options = { comparison: { base: BASE, head: HEAD, branch: "next" }, requireLaneCommandForms: true };
    const log = renderGateLog({
      base: BASE, head: HEAD, lane: "core", jobs,
      records: jobs.map(({ command }) => ({ command, exitCode: 0, seconds: 1 })),
      size: "own 0 B", signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    const withPlain = log.replace("\n\nEngines:", "\n| browser | " + plain + " | pass | 1 |\n\nEngines:");
    expect(verifyGateLogCoverage(withPlain, jobs, RULES, options).ok).toBe(true);
    const boundOnly = verifyGateLogCoverage(log, jobs, RULES, options);
    expect(boundOnly.gaps).toContain("missing plain CI lane command: " + plain);
    const plainOnly = verifyGateLogCoverage(log.replace(bound, plain), jobs, RULES, options);
    expect(plainOnly.gaps).toContain("missing comparison-bound command: " + bound);
  });

  test("lane verification fails when whole-suite bun test or name:check is missing", () => {
    const jobs: GuardJob[] = [
      { check: "lint", command: "bun run lint", engine: null },
      { check: "bun test test/build", command: "bun test test/build", engine: null },
    ];
    const options = { comparison: { base: BASE, head: HEAD, branch: "next" }, requireLaneCommandForms: true };
    const focusedOnly = renderGateLog({
      base: BASE, head: HEAD, lane: "fast", jobs,
      records: jobs.map(({ command }) => ({ command, exitCode: 0, seconds: 1 })),
      size: "own 0 B", signature: "**Agent:** Gemini Neon 4 · reviewer",
    });
    const missingBoth = verifyGateLogCoverage(focusedOnly, jobs, RULES, options);
    expect(missingBoth.ok).toBe(false);
    expect(missingBoth.gaps).toContain("missing whole-suite unit test command: bun test");
    expect(missingBoth.gaps).toContain("missing CI lane command: bun run name:check");

    const withBunTest = focusedOnly.replace("\n\nEngines:", "\n| tests | `bun test` | pass | 5 |\n\nEngines:");
    const missingName = verifyGateLogCoverage(withBunTest, jobs, RULES, options);
    expect(missingName.ok).toBe(false);
    expect(missingName.gaps).not.toContain("missing whole-suite unit test command: bun test");
    expect(missingName.gaps).toContain("missing CI lane command: bun run name:check");

    const withBoth = withBunTest.replace("\n\nEngines:", "\n| static | `bun run name:check` | pass | 1 |\n\nEngines:");
    expect(verifyGateLogCoverage(withBoth, jobs, RULES, options).ok).toBe(true);
  });

  test("CLI verify requires the base and head selector union and refuses a SHA prefix on a plain row", () => {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-union."));
    try {
      const git = (...args: string[]) => {
        const res = Bun.spawnSync(["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.com",
          "-c", "commit.gpgsign=false", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
        expect(res.exitCode, res.stderr.toString()).toBe(0);
        return res.stdout.toString().trim();
      };
      git("init", "-q", "-b", "main");
      mkdirSync(join(dir, "scripts"));
      const baseJob = { check: "lint", command: "bun run lint", engine: null };
      const headJob = { check: "ts:check", command: "bun run ts:check", engine: null };
      const selector = `console.log(JSON.stringify({ base: process.argv[2], head: process.argv[3],
        jobs: [JSON.parse(await Bun.file("README.md").text())] }));\n`;
      writeFileSync(join(dir, "scripts/guard-checks.ts"), selector);
      writeFileSync(join(dir, "scripts/generate-themes.ts"), "export {};\n");
      writeFileSync(join(dir, "README.md"), JSON.stringify(baseJob));
      git("add", ".");
      git("commit", "-qm", "base");
      const base = git("rev-parse", "HEAD");
      writeFileSync(join(dir, "README.md"), JSON.stringify(headJob));
      git("add", "README.md");
      git("commit", "-qm", "head");
      const head = git("rev-parse", "HEAD");
      const planPath = join(dir, "plan.json");
      const logPath = join(dir, "log.md");
      const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");
      const laneJobs: GuardJob[] = [
        { check: "name:check", command: "bun run name:check", engine: null },
        { check: "bun test", command: "bun test", engine: null },
      ];
      const verify = (jobs: GuardJob[], change: (body: string) => string = body => body, includeLane = true) => {
        const allJobs = includeLane ? [...jobs, ...laneJobs] : jobs;
        writeFileSync(planPath, JSON.stringify({ base, head, jobs }));
        writeFileSync(logPath, change(renderGateLog({
          base, head, lane: "fast", jobs: allJobs,
          records: allJobs.map(({ command }) => ({ command, exitCode: 0, seconds: 1 })),
          size: "own 0 B", signature: "**Agent:** Gemini Neon 4 · reviewer",
        })));
        return Bun.spawnSync(["bun", "run", script, "verify", logPath, "--plan", planPath],
          { cwd: dir, stdout: "pipe", stderr: "pipe" });
      };

      for (const [present, absent] of [[baseJob, headJob], [headJob, baseJob]] as const) {
        const miss = verify([present]);
        expect(miss.stderr.toString()).toContain(`missing guard-checks pick: ${absent.command}`);
        expect(miss.exitCode).toBe(1);
      }
      const noLane = verify([baseJob, headJob], body => body, false);
      expect(noLane.stderr.toString()).toContain("missing whole-suite unit test command: bun test");
      expect(noLane.stderr.toString()).toContain("missing CI lane command: bun run name:check");
      expect(noLane.exitCode).toBe(1);
      const green = verify([baseJob, headJob]);
      expect(green.exitCode, green.stderr.toString()).toBe(0);
      const prefixed = verify([baseJob, headJob], body => body.replace("Engines: none",
        `| static | BASE_SHA=${base} bun run lint | pass | 1 |\n\nEngines: none`));
      expect(prefixed.stderr.toString()).toMatch(/unrecognized SHA-bound gate row/);
      expect(prefixed.exitCode).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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
      git("init", "-q", "-b", "main");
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
      writeFileSync(logPath, readFileSync(logPath, "utf8").replace(
        "\n\nEngines:",
        "\n| static | `bun run name:check` | pass | 1 |\n| tests | `bun test` | pass | 2 |\n\nEngines:",
      ));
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
      git("init", "-q", "-b", "main");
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
      fullJobs.push(
        { check: "name:check", command: "bun run name:check", engine: null },
        { check: "bun test", command: "bun test", engine: null },
      );
      for (const job of [...fullJobs]) {
        if (job.check === "matrix:check" || job.check === "bottom-app-bar-toolbar:check") {
          fullJobs.push({ ...job, command: "bun run " + job.check });
        }
      }
      const fullRecords: RunRecord[] = [...new Set(fullJobs.map(job => job.command))]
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
      fullCiCheck: (id, head) => ({ ok: id === "51835743800" && head === parsed3236.head }),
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
    const headScripts3235 = pkgAt3235.exitCode === 0
      ? (JSON.parse(pkgAt3235.stdout.toString()) as { scripts: Record<string, string> }).scripts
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
      fullCiCheck: (id, head) => ({ ok: id === "51822430942" && head === parsed3235.head }),
    });
    expect(res3235.gaps).toEqual([]);
    expect(res3235.missing).toEqual([]);
    expect(res3235.ok).toBe(true);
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
    const records: RunRecord[] = [...new Set(jobs.map(job => job.command))]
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

describe("gate-log preflight", () => {
  const agent = "Agent: GPT Sol 6.2 · medium · builder";
  const script = resolve(import.meta.dir, "../../scripts/gate-log.ts");

  function withCheckout(run: (fixture: {
    dir: string;
    base: string;
    git: (...args: string[]) => string;
    preflight: (...args: string[]) => { exitCode: number; stderr: string };
  }) => void) {
    const dir = mkdtempSync(join(tmpdir(), "gate-log-preflight."));
    try {
      const git = (...args: string[]) => {
        const result = Bun.spawnSync([
          "git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.com",
          "-c", "commit.gpgsign=false", ...args,
        ], { cwd: dir, stdout: "pipe", stderr: "pipe" });
        expect(result.exitCode, result.stderr.toString()).toBe(0);
        return result.stdout.toString().trim();
      };
      git("init", "-q", "-b", "next");
      git("remote", "add", "origin", ".");
      mkdirSync(join(dir, "src"));
      mkdirSync(join(dir, ".changes"));
      mkdirSync(join(dir, ".github"));
      writeFileSync(join(dir, ".github/merge-evidence-rules.json"), JSON.stringify(RULES));
      writeFileSync(join(dir, "src/example.ts"), "export const example = 1;\n");
      writeFileSync(join(dir, ".changes/earlier.md"), "Section: Fixed\n\n**Example**: Earlier fix. (#1)\n");
      git("add", ".");
      git("commit", "-qm", "base");
      const base = git("rev-parse", "HEAD");
      git("update-ref", "refs/remotes/origin/next", base);
      git("switch", "-qc", "fix/example");
      const preflight = (...args: string[]) => {
        const result = Bun.spawnSync(["bun", "run", script, "preflight", ...args],
          { cwd: dir, stdout: "pipe", stderr: "pipe" });
        return { exitCode: result.exitCode, stderr: result.stderr.toString() };
      };
      run({ dir, base, git, preflight });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test("accepts a known author and a new fragment, using origin/next by default", () => {
    withCheckout(({ dir, git, preflight }) => {
      writeFileSync(join(dir, "src/example.ts"), "export const example = 2;\n");
      writeFileSync(join(dir, ".changes/example.md"), "Section: Fixed\n\n**Example**: Updated example. (#2)\n");
      git("add", ".");
      git("commit", "-qm", "fix(example): update source", "-m", agent);
      const result = preflight();
      expect(result.exitCode, result.stderr).toBe(0);
    });
  });

  test("names GitHub Actions merges and commits without a terminal Agent trailer", () => {
    withCheckout(({ git, preflight }) => {
      git("commit", "--allow-empty", "-qm", "ordinary commit without a trailer");
      const missingTrailer = git("rev-parse", "HEAD");
      git("switch", "-qc", "fix/side");
      git("commit", "--allow-empty", "-qm", "fix: prepare a merge", "-m", agent);
      git("switch", "-q", "fix/example");
      git("-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
        "merge", "--no-ff", "-m", "chore(release): forward-merge into next",
        "-m", "Agent: GitHub Actions · release-forward-merge", "fix/side");
      const automationMerge = git("rev-parse", "HEAD");
      git("switch", "-qc", "fix/plain-merge");
      git("commit", "--allow-empty", "-qm", "fix: prepare a plain merge", "-m", agent);
      git("switch", "-q", "fix/example");
      git("merge", "--no-ff", "-m", "Merge a side branch", "fix/plain-merge");
      const plainMerge = git("rev-parse", "HEAD");
      const result = preflight();
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain(missingTrailer.slice(0, 12));
      expect(result.stderr).toContain("no terminal Agent trailer");
      expect(result.stderr).toContain(automationMerge.slice(0, 12));
      expect(result.stderr).toContain("GitHub Actions");
      expect(result.stderr).toContain(plainMerge.slice(0, 12));
      expect(result.stderr).toContain("A plain merge needs a commit message ending in a known Agent line.");
    });
  });

  test("rejects one commit behind and does not count an inherited fragment", () => {
    withCheckout(({ dir, git, preflight }) => {
      writeFileSync(join(dir, "src/example.ts"), "export const example = 2;\n");
      git("add", "src/example.ts");
      git("commit", "-qm", "fix(example): update source without a fragment", "-m", agent);
      const head = git("rev-parse", "HEAD");
      git("switch", "-q", "next");
      git("commit", "--allow-empty", "-qm", "chore: advance next", "-m", agent);
      git("update-ref", "refs/remotes/origin/next", "HEAD");
      const result = preflight("--head", head);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("1 commit(s) behind");
      expect(result.stderr).toContain("needs one .changes/<slug>.md fragment");
    });
  });

  test("accepts 99 commits and rejects 100", () => {
    withCheckout(({ base, git, preflight }) => {
      const tree = git("rev-parse", "HEAD^{tree}");
      let parent = base;
      for (let index = 0; index < 99; index++) {
        parent = git("commit-tree", tree, "-p", parent, "-m", "chore: fixture commit", "-m", agent);
      }
      const accepted = preflight("--head", parent);
      expect(accepted.exitCode, accepted.stderr).toBe(0);
      parent = git("commit-tree", tree, "-p", parent, "-m", "chore: commit 100", "-m", agent);
      const refused = preflight("--head", parent);
      expect(refused.exitCode).toBe(1);
      expect(refused.stderr).toContain("100 commits");
    });
  });

  test("refuses a stale origin/next unless offline mode is explicit", () => {
    withCheckout(({ git, preflight }) => {
      git("commit", "--allow-empty", "-qm", "fix: topic", "-m", agent);
      git("switch", "-q", "next");
      git("commit", "--allow-empty", "-qm", "chore: update remote next", "-m", agent);
      const liveNext = git("rev-parse", "HEAD");
      git("switch", "-q", "fix/example");
      const stale = preflight();
      expect(stale.exitCode).toBe(1);
      expect(stale.stderr).toContain("origin/next is stale");
      expect(stale.stderr).toContain(liveNext.slice(0, 12));
      const offline = preflight("--offline");
      expect(offline.exitCode, offline.stderr).toBe(0);
    });
  });

  test("recognizes labs from the base rules instead of the tool checkout", () => {
    withCheckout(({ dir, git, preflight }) => {
      git("switch", "-q", "next");
      writeFileSync(join(dir, ".github/merge-evidence-rules.json"), JSON.stringify({
        ...RULES, labs: { fixture: { models: ["Fixture Lab"] } },
      }));
      git("add", ".github/merge-evidence-rules.json");
      git("commit", "-qm", "chore: update the base rules");
      git("update-ref", "refs/remotes/origin/next", "HEAD");
      git("switch", "-qc", "fix/new-rules");
      writeFileSync(join(dir, ".github/merge-evidence-rules.json"), JSON.stringify(RULES));
      git("add", ".github/merge-evidence-rules.json");
      git("commit", "-qm", "fix: update the rules in the topic", "-m", "Agent: Fixture Lab · builder");
      const result = preflight();
      expect(result.exitCode, result.stderr).toBe(0);
    });
  });

  test("requires a known Agent lab on the last line of a supplied PR body", () => {
    expect(preflightPullBodyError("Description\n\n**Agent:** GPT Sol 6.2 · medium · builder\n", RULES)).toBeUndefined();
    expect(preflightPullBodyError("Description\n\n**Agent:** GPT Sol 6.2 · medium · builder\nContinued", RULES))
      .toContain("last line");
    expect(preflightPullBodyError("Description\n\n**Agent:** GitHub Actions · release-forward-merge", RULES))
      .toContain("GitHub Actions");
  });

  test("refuses a two-parent merge head on a release/* branch before CI", () => {
    expect(preflightReleaseHeadError("release/3.23.11", ["a".repeat(40), "b".repeat(40)])).toContain("two-parent");
    expect(preflightReleaseHeadError("release/3.23.11", ["a".repeat(40)])).toBeUndefined();
    expect(preflightReleaseHeadError("fix/topic", ["a".repeat(40), "b".repeat(40)])).toBeUndefined();

    withCheckout(({ dir, git, preflight }) => {
      git("switch", "-qc", "side");
      writeFileSync(join(dir, "side.txt"), "side\n");
      git("add", "side.txt");
      git("commit", "-qm", "chore: side change", "-m", "Agent: Gemini Neon 4 · reviewer");
      git("switch", "-q", "next");
      git("switch", "-qc", "release/3.23.11");
      writeFileSync(join(dir, "rel.txt"), "rel\n");
      git("add", "rel.txt");
      git("commit", "-qm", "chore: release prep", "-m", "Agent: Gemini Neon 4 · reviewer");
      const singleParent = preflight("--offline");
      expect(singleParent.exitCode, singleParent.stderr).toBe(0);

      git("merge", "--no-ff", "side", "-m", "merge side\n\nAgent: Gemini Neon 4 · reviewer");
      const twoParent = preflight("--offline");
      expect(twoParent.exitCode).toBe(1);
      expect(twoParent.stderr).toContain("two-parent release heads");
    });
  });
});
