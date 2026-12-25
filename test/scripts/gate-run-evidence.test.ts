import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { planBrowserChecks, withBrowserSpecs } from "../../scripts/gate-browser-plan";
import { parseRunRecords, renderGateLog, verifyGateLogCoverage, type GuardPlan, type RunRecord } from "../../scripts/gate-log";
import { planDigest, readRunEvidence, runItem, type RunItem, type RunStart } from "../../scripts/gate-run-evidence";
import type { MergeEvidenceRules } from "../../scripts/merge-evidence";

const head = "b".repeat(40);
const base = "a".repeat(40);
const plan: GuardPlan = { base, head, jobs: [{ check: "fixture", command: "true", engine: null }] };
const command: RunRecord = { command: "true", exitCode: 0, seconds: 1 };
const rules = await Bun.file(".github/merge-evidence-rules.json").json() as MergeEvidenceRules;

function inScratch<T>(testIn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "gate-evidence-"));
  try {
    return testIn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function fixture(path: string, records: RunRecord[], options: Partial<RunStart> = {}, complete = true): string {
  const start: RunStart = {
    type: "start", head, base, digest: planDigest(plan), mode: "commands", scope: "all",
    part: 1, parts: 1, items: records.map(runItem), ...options,
  };
  const lines = [start, ...records, ...(complete ? [{ type: "end", count: records.length }] : [])];
  writeFileSync(path, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  return path;
}

function read(paths: string[], expected = plan): RunRecord[] {
  return readRunEvidence(paths, expected, ({ part }) => part === 1 ? [["true"]] : [], parseRunRecords);
}

test("1. a missing lane is rejected even when it has no scheduled work", () => inScratch((dir) => {
  const file = fixture(join(dir, "part-1.jsonl"), [command], { parts: 2 });
  expect(() => read([file])).toThrow("part-1.jsonl: missing run part 2/2");
}));

test("2. a lane needs its end after recording its results", () => inScratch((dir) => {
  const file = fixture(join(dir, "unfinished.jsonl"), [command], {}, false);
  expect(() => read([file])).toThrow("unfinished.jsonl: missing run end");
}));

test("3. duplicate lane evidence cannot stand in for a different lane", () => inScratch((dir) => {
  const file = fixture(join(dir, "repeated.jsonl"), [command], { parts: 2 });
  expect(() => read([file, file])).toThrow("repeated.jsonl: duplicate run part 1/2");
}));

test("4a. planner unit records must agree with their run head", () => inScratch((dir) => {
  const unit = "fixture unit";
  const result = { ...command, planner: { head: base, unit } };
  const file = fixture(join(dir, "planner.jsonl"), [result], { mode: "planner" });
  const expectedItems = (): RunItem[] => [["true", unit]];
  expect(() => readRunEvidence([file], plan, expectedItems, parseRunRecords)).toThrow("planner.jsonl: unit head does not match");
}));

test("4b. commands evidence must agree with the requested head", () => inScratch((dir) => {
  const file = fixture(join(dir, "commands.jsonl"), [command]);
  expect(() => read([file], { ...plan, head: base })).toThrow("commands.jsonl: run head does not match");
  expect(() => read([file], { ...plan, base: head })).toThrow("commands.jsonl: run base does not match");
}));

test("4c. evidence belongs to the whole plan and only to items assigned to its lane", () => inScratch((dir) => {
  const differentPlan = { ...plan, jobs: [] };
  const file = fixture(join(dir, "full-plan.jsonl"), [command]);
  expect(() => read([file], differentPlan)).toThrow("full-plan.jsonl: run plan digest does not match");
  const wrongItem = fixture(join(dir, "unexpected-item.jsonl"), [{ ...command, command: "printf fixture" }], { items: [["true"]] });
  expect(() => read([wrongItem])).toThrow("unexpected-item.jsonl: unexpected run record");
}));

test("7b. an applicable browser unit cannot be reported as not applicable", () => {
  const jobs = [{ check: "sample:check", command: "bun run sample:check", engine: "chromium" }];
  const withSpecs = withBrowserSpecs(jobs, { "sample:check": "bunx --bun playwright test browser-checks/sample.pw.ts" });
  const browserPlan = planBrowserChecks(withSpecs, () => 'engines("chromium");');
  const log = renderGateLog({
    base, head, lane: "core", size: "1 B", signature: "**Agent:** GPT · builder", jobs,
    records: [{ command: "bun run sample:check", exitCode: 0, seconds: 1, declaredEngines: ["chromium"] }],
  });
  const unavailable = log.replace("| pass | 1 |", '| n/a: no Playwright units for chromium (browser-checks/sample.pw.ts does not name chromium) | 0 |');
  expect(verifyGateLogCoverage(unavailable, jobs, rules, { browserPlan }).invalidNa).toHaveLength(1);
});

test("8. an empty CLI lane records its completion and covers its part", () => inScratch((dir) => {
  const actual = Bun.spawnSync(["git", "rev-parse", "HEAD"]).stdout.toString().trim();
  const localPlan = { ...plan, base: actual, head: actual };
  const planPath = join(dir, "plan.json");
  const script = resolve("scripts/gate-log.ts");
  const paths = [1, 2, 3, 4].map((part) => join(dir, `part-${part}.jsonl`));
  writeFileSync(planPath, JSON.stringify(localPlan));
  for (const [index, path] of paths.entries()) {
    const run = Bun.spawnSync([process.execPath, script, "run", "--plan", planPath, "--out", path, "--chunk", `${index + 1}/4`], {
      stdout: "pipe", stderr: "pipe",
    });
    expect(run.exitCode, run.stderr.toString()).toBe(0);
  }
  const lines = readFileSync(paths[3]!, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatchObject({ type: "start", part: 4, parts: 4, packing: "seconds", items: [] });
  expect(lines[1]).toEqual({ type: "end", count: 0 });
  const render = Bun.spawnSync([
    process.execPath, script, "render", "--plan", planPath,
    ...paths.flatMap((path) => ["--runs", path]),
    "--lane", "fast", "--size", "1 B", "--agent", "GPT · builder",
  ], { stdout: "pipe", stderr: "pipe" });
  expect(render.exitCode, render.stderr.toString()).toBe(0);
  expect(render.stdout.toString()).toContain("| static | `true` | pass |");
}));

test("render tells the caller how to split unbound or differently bound files", () => inScratch((dir) => {
  const planPath = join(dir, "plan.json");
  writeFileSync(planPath, JSON.stringify(plan));
  const unbound = join(dir, "unbound.jsonl");
  writeFileSync(unbound, JSON.stringify(command) + "\n");
  const plainText = join(dir, "plain-text.log");
  writeFileSync(plainText, "check passed\n");
  const wrongDigest = fixture(join(dir, "wrong-digest.jsonl"), [command], { digest: planDigest({ ...plan, jobs: [] }) });
  for (const [path, reason] of [
    [unbound, "missing run start"],
    [plainText, "invalid run start"],
    [wrongDigest, "run plan digest does not match"],
  ]) {
    const run = Bun.spawnSync([
      process.execPath, resolve("scripts/gate-log.ts"), "render", "--plan", planPath, "--runs", path,
      "--lane", "fast", "--size", "1 B", "--agent", "GPT · builder",
    ], { stdout: "pipe", stderr: "pipe" });
    expect(run.exitCode).not.toBe(0);
    expect(run.stderr.toString()).toContain(reason);
    expect(run.stderr.toString()).toContain("split with --chunk i/n from the same plan; a hand split cannot be rendered");
    expect(run.stdout.toString()).toBe("");
  }
}));

test("run and render agree on chunks weighted by the recorded timings at the head", () => inScratch((dir) => {
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(["git", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    return result.stdout.toString().trim();
  };
  git("init", "-q");
  mkdirSync(join(dir, "browser-checks"));
  mkdirSync(join(dir, "scripts"));
  writeFileSync(join(dir, "scripts", "generate-themes.ts"), "export {};\n");
  const timingsPath = join(dir, "browser-checks", "gate-timings.json");
  writeFileSync(timingsPath, JSON.stringify({ commands: { medium: 6, short: 2, long: 9, extra: 4 }, units: [] }));
  git("add", "browser-checks/gate-timings.json", "scripts/generate-themes.ts");
  git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--no-gpg-sign", "-qm", "record timings");
  writeFileSync(timingsPath, JSON.stringify({ commands: {}, units: [] }));
  const jobs = ["medium", "short", "long", "extra"].map(check => ({ check, command: `printf ${check}`, engine: null }));
  const commit = git("rev-parse", "HEAD");
  const localPlan = { base: commit, head: commit, jobs };
  const planPath = join(dir, "plan.json");
  writeFileSync(planPath, JSON.stringify(localPlan));
  const script = resolve("scripts/gate-log.ts");
  const paths = [1, 2].map(part => join(dir, `weighted-${part}.jsonl`));
  for (const [index, path] of paths.entries()) {
    const run = Bun.spawnSync([
      process.execPath, script, "run", "--plan", planPath, "--out", path, "--chunk", `${index + 1}/2`,
    ], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    expect(run.exitCode, run.stderr.toString()).toBe(0);
  }
  const headers = paths.map(path => JSON.parse(readFileSync(path, "utf8").split("\n")[0]!));
  expect(headers.map(({ items }) => items)).toEqual([
    [["printf short"], ["printf long"]],
    [["printf medium"], ["printf extra"]],
  ]);
  const render = Bun.spawnSync([
    process.execPath, script, "render", "--plan", planPath, ...paths.flatMap(path => ["--runs", path]),
    "--lane", "fast", "--size", "1 B", "--agent", "GPT · builder",
  ], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  expect(render.exitCode, render.stderr.toString()).toBe(0);
  for (const job of jobs) expect(render.stdout.toString()).toContain(`| static | \`${job.command}\` | pass |`);
}));
