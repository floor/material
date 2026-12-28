import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import rules from "../../.github/merge-evidence-rules.json";
import { verifyGateLogCoverage } from "../../scripts/gate-log";
import {
  createCiReceipt,
  digestCiPlan,
  renderCiReceiptV1,
  type CiCheck,
  type CiExecution,
  type CiPlan,
  type CiResult,
} from "../../scripts/ci-receipts";
import history from "../fixtures/ci-receipts-replay.json";
import plans from "../fixtures/ci-receipts-plans.json";

const digest = "d".repeat(64);
const display = { lane: "core" as const, size: "1 B packed", signature: "**Agent:** GPT Sol 6.2 · builder" };

// These plans are pinned from each historic head's GROUPS and browserShards.
// They are independent of the job IDs and status data recorded by Actions.
function historicalBrowserRows(entry: (typeof history)[number]) {
  const snapshot = plans.find(plan => plan.pr === entry.pr && plan.head === entry.head);
  if (!snapshot) throw new Error(`No historical plan for #${entry.pr}`);
  return Object.entries(snapshot.jobs).flatMap(([job, groups]) =>
    (groups as { engines: string; commands: string[] }[]).flatMap(({ engines, commands }) =>
      commands.flatMap(command => engines.split(" ").map(engine => ({ job, command, engine }))),
    ),
  );
}

function replay(entry: (typeof history)[number], observedJobs = Object.entries(entry.jobs)) {
  const execution: CiExecution = {
    runId: entry.run,
    attempt: entry.attempt,
    head: entry.head,
    checkout: entry.checkout,
    tree: entry.tree,
  };
  const plan: CiPlan = {
    repositoryId: entry.repositoryId,
    pullRequest: entry.pr,
    targetRef: "refs/heads/main",
    base: entry.base,
    head: entry.head,
    checkout: entry.checkout,
    tree: entry.tree,
    workflowRevision: entry.checkout,
    policyRevision: "shadow-replay-v1",
    checks: [
      ...historicalBrowserRows(entry).map(({ job, command, engine }, index) => ({
        id: `browser:${index + 1}`,
        command,
        gate: "browser" as const,
        engine: engine as NonNullable<CiCheck["engine"]>,
        fullCiJob: job,
      })),
      { id: "unit", command: "bun test", gate: "tests", engine: null, fullCiJob: "tests" },
      { id: "naming", command: "bun run test:naming", gate: "static", engine: null, fullCiJob: "static" },
      { id: "test-types", command: "bun run test:types", gate: "static", engine: null, fullCiJob: "static" },
    ],
  };
  const results: CiResult[] = observedJobs.map(([name, job]) => ({
    ...execution,
    id: job.id,
    source: "full-ci",
    target: name,
    outcome: "success",
    exitCode: 0,
    durationMs: Date.parse(job.completedAt) - Date.parse(job.startedAt),
    runner: "historical-actions",
    // The historical snapshot has job metadata. Its digest is for this local
    // replay and does not stand in for the producer's artifact integrity check.
    artifactDigest: createHash("sha256").update(JSON.stringify([name, execution, job])).digest("hex"),
  }));
  const byJob = new Map(results.map(result => [result.target, result.id]));
  const coverage = plan.checks.flatMap(check => {
    const resultId = check.fullCiJob && byJob.get(check.fullCiJob);
    return resultId ? [{ checkId: check.id, resultId }] : [];
  });
  const evidence = { planDigest: digestCiPlan(plan), execution, results, coverage };
  return { plan, evidence };
}

describe("historical CI receipt replays", () => {
  for (const [index, entry] of history.entries()) {
    test(`#${entry.pr} renders every independently pinned browser command and engine`, () => {
      const expected = historicalBrowserRows(entry);
      expect(new Set(expected.map(row => row.command)).size).toBe([266, 287, 287][index]!);
      expect(new Set(expected.map(({ command, engine }) => JSON.stringify([command, engine]))).size)
        .toBe([587, 645, 645][index]!);
      const { plan, evidence } = replay(entry);
      const verified = createCiReceipt(plan, evidence);
      if (verified.ok === false) throw new Error(verified.gaps.join("\n"));
      const markdown = renderCiReceiptV1(verified.receipt, display);
      const coverage = verifyGateLogCoverage(markdown, expected.map(({ command, engine }) => ({
        check: command, command, engine,
      })), rules);
      expect(coverage.missing.length).toBe(0);
      expect(coverage.missingEngines).toEqual([]);
      expect(coverage.ok).toBe(true);
    });
  }

  for (const entry of history.filter(({ pr }) => pr !== 2208)) {
    test(`#${entry.pr} refuses an omitted browser group even when the run was green`, () => {
      const observed = Object.entries(entry.jobs);
      const replayed = replay(entry, observed.filter(([job]) => job !== "browser (scaffold-a)"));
      const missing = replayed.plan.checks.filter(check => check.fullCiJob === "browser (scaffold-a)");
      expect(missing.length).toBeGreaterThan(0);
      expect(createCiReceipt(replayed.plan, replayed.evidence)).toEqual({
        ok: false,
        gaps: missing.map(check => `missing coverage for ${check.id}`),
      });
    });

    test(`#${entry.pr} refuses a result from another head or checkout`, () => {
      const { plan, evidence } = replay(entry);
      for (const key of ["head", "checkout"] as const) {
        const results = [{ ...evidence.results[0]!, [key]: "f".repeat(40) }, ...evidence.results.slice(1)];
        expect(createCiReceipt(plan, { ...evidence, results })).toMatchObject({ ok: false });
      }
    });

    test(`#${entry.pr} refuses to fill a gap with an earlier attempt`, () => {
      const { plan, evidence } = replay(entry);
      const results = [{ ...evidence.results[0]!, attempt: evidence.execution.attempt === 1 ? 2 : 1 }, ...evidence.results.slice(1)];
      expect(createCiReceipt(plan, { ...evidence, results })).toMatchObject({ ok: false });
    });
  }

  test("#2208 covers browser, unit and naming rows by explicit full CI result IDs", () => {
    const { plan, evidence } = replay(history.find(({ pr }) => pr === 2208)!);
    const verified = createCiReceipt(plan, evidence);
    if (verified.ok === false) throw new Error(verified.gaps.join("\n"));
    expect(verified.receipt.coverage).toEqual(evidence.coverage);
    const log = renderCiReceiptV1(verified.receipt, { lane: "core", size: "1 B packed", signature: "**Agent:** Model · builder" });
    expect(log).toContain("<!-- material-gate-log v1 -->");
    expect(log).toContain("Full CI: 51498261215");
    expect(log).toContain("| tests | `bun test` | pass | 0 |");
    expect(log).toContain("| static | `bun run test:naming` | pass | 0 |");

    const coverage = evidence.coverage.map((item) => item.checkId === "unit"
      ? { ...item, resultId: evidence.results.find((result) => result.target === "static")!.id }
      : item);
    expect(createCiReceipt(plan, { ...evidence, coverage }).ok).toBe(false);
  });
});

test("non-success and ambiguous records block shadow evidence", () => {
  const { plan, evidence } = replay(history[0]!);
  for (const outcome of ["failure", "cancelled", "skipped"] as const) {
    const results = [{ ...evidence.results[0]!, outcome }, ...evidence.results.slice(1)];
    expect(createCiReceipt(plan, { ...evidence, results }).ok).toBe(false);
  }
  expect(createCiReceipt(plan, {
    ...evidence,
    results: [...evidence.results, { ...evidence.results[0]!, id: "duplicate-target", outcome: "failure" }],
  }).ok).toBe(false);
  expect(createCiReceipt(plan, { ...evidence, planDigest: "0".repeat(64) }).ok).toBe(false);
  expect(createCiReceipt({ ...plan, checks: [] }, evidence).ok).toBe(false);
});

test("a core receipt into next derives its lane from the real changed files", () => {
  const { plan, evidence } = replay(history[2]!);
  const nextPlan: CiPlan = { ...plan, targetRef: "refs/heads/next" };
  const verified = createCiReceipt(nextPlan, { ...evidence, planDigest: digestCiPlan(nextPlan) });
  if (verified.ok === false) throw new Error(verified.gaps.join("\n"));
  const log = renderCiReceiptV1(verified.receipt, display);
  expect(log).toContain("Lane: core");
});

test("a core receipt into next resolves base theme imports through extraCorePaths", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ci-receipt-theme-lane."));
  const cwd = process.cwd();
  const git = (...args: string[]) => {
    const res = Bun.spawnSync(["git", ...args], {
      cwd: dir,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.com",
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    if (res.exitCode !== 0) throw new Error(res.stderr.toString());
    return res.stdout.toString().trim();
  };
  try {
    git("init", "-q", "-b", "next");
    await Bun.write(join(dir, "scripts/generate-themes.ts"), 'import { value } from "../src/theme/base-only";\nexport { value };\n');
    await Bun.write(join(dir, "src/theme/base-only.ts"), "export const value = 1;\n");
    git("add", "scripts/generate-themes.ts", "src/theme/base-only.ts");
    git("commit", "-q", "-m", "base");
    const base = git("rev-parse", "HEAD");
    await Bun.write(join(dir, "src/theme/base-only.ts"), "export const value = 2;\n");
    git("add", "src/theme/base-only.ts");
    git("commit", "-q", "-m", "theme-only change");
    const head = git("rev-parse", "HEAD");

    const plan: CiPlan = {
      repositoryId: 1,
      pullRequest: 1,
      targetRef: "refs/heads/next",
      base,
      head,
      checkout: head,
      tree: head,
      workflowRevision: head,
      policyRevision: "test",
      checks: [{ id: "naming", command: "bun run test:naming", gate: "static", engine: null }],
    };
    const execution: CiExecution = { runId: "1", attempt: 1, head, checkout: head, tree: head };
    const result: CiResult = {
      ...execution,
      id: "r1",
      source: "command",
      target: "naming",
      outcome: "success",
      durationMs: 1000,
      artifactDigest: digest,
      exitCode: 0,
      runner: "isolated",
    };
    const evidence = {
      planDigest: digestCiPlan(plan),
      execution,
      results: [result],
      coverage: [{ checkId: "naming", resultId: "r1" }],
    };
    const verified = createCiReceipt(plan, evidence);
    if (verified.ok === false) throw new Error(verified.gaps.join("\n"));
    process.chdir(dir);
    const log = renderCiReceiptV1(verified.receipt, display);
    expect(log).toContain("Lane: core");
  } finally {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  }
});

test("command evidence records timings and cannot be changed through input aliases", () => {
  const { plan, evidence } = replay(history[2]!);
  const local: CiPlan = {
    ...plan,
    targetRef: "refs/heads/next",
    checks: [{ id: "naming", command: "bun run test:naming", gate: "static", engine: null }],
  };
  const results: CiResult[] = [{
    ...evidence.execution,
    id: "local-naming",
    source: "command",
    target: "naming",
    outcome: "success",
    durationMs: 1600,
    artifactDigest: digest,
    exitCode: 0,
    runner: "isolated",
  }];
  const verification = createCiReceipt(local, {
    ...evidence,
    planDigest: digestCiPlan(local),
    results,
    coverage: [{ checkId: "naming", resultId: "local-naming" }],
  });
  if (verification.ok === false) throw new Error(verification.gaps.join("\n"));
  results[0]!.exitCode = 1;
  expect(verification.receipt.results[0]!.exitCode).toBe(0);
  expect(renderCiReceiptV1(verification.receipt, {
    lane: "core", size: "1 B packed", signature: "**Agent:** Model · builder",
  })).toContain("| static | `bun run test:naming` | pass | 2 |");
});

const sizeJob = { check: "size:check", command: "bun run size:check", engine: null };

test.each([
  ["additional records", { ...display, extraRecords: [{ command: sizeJob.command, exitCode: 0, seconds: 4, gate: "package" }] }],
  ["a multiline size", { ...display, size: `${display.size}\n| package | \`${sizeJob.command}\` | pass | 4 |` }],
  ["a multiline signature", { ...display, signature: `${display.signature}\nExtra display text` }],
  ["an unsupported lane", { ...display, lane: "release" }],
])("the CLI refuses %s in display metadata without creating coverage", async (_case, input) => {
  const { plan, evidence } = replay(history[2]!);
  const dir = await mkdtemp(join(tmpdir(), "ci-receipt-display."));
  const files = [join(dir, "plan.json"), join(dir, "results.json"), join(dir, "display.json")] as const;
  const render = async (value: unknown) => {
    await Bun.write(files[2], JSON.stringify(value));
    return Bun.spawnSync([process.execPath, "scripts/ci-receipts.ts", ...files], { stdout: "pipe", stderr: "pipe" });
  };
  try {
    await Promise.all([Bun.write(files[0], JSON.stringify(plan)), Bun.write(files[1], JSON.stringify(evidence))]);
    const clean = await render(display);
    expect(clean.exitCode).toBe(0);
    expect(verifyGateLogCoverage(clean.stdout.toString(), [sizeJob], rules).missing).toEqual([sizeJob.command]);
    const malformed = await render(input);
    expect(verifyGateLogCoverage(malformed.stdout.toString(), [sizeJob], rules).ok).toBe(false);
    expect(malformed.exitCode).toBe(1);
    expect(malformed.stdout.toString()).toBe("");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
