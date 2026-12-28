import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pack } from "../../browser-checks/timings";
import { planBrowserChecks, withBrowserSpecs } from "../../scripts/gate-browser-plan";
import { parseRunRecords, renderGateLog, scheduleLane, verifyGateLogCoverage, type GuardJob, type RunRecord } from "../../scripts/gate-log";
import type { MergeEvidenceRules } from "../../scripts/merge-evidence";

const rules = await Bun.file(".github/merge-evidence-rules.json").json() as MergeEvidenceRules;
const base = "a".repeat(40);
const head = "b".repeat(40);
const browser = "bunx --bun playwright test";
const scripts = {
  alpha: `${browser} browser-checks/shared.pw.ts && ${browser} browser-checks/tagged.pw.ts -g '@case$' --project=webkit`,
  beta: `${browser} browser-checks/shared.pw.ts`,
  gamma: `${browser} browser-checks/tagged.pw.ts`,
  delta: `${browser} browser-checks/shared.pw.ts && bun run scripts/check-package.ts`,
};
const jobs: GuardJob[] = [
  { check: "alpha", command: "bun run alpha", engine: "chromium" },
  { check: "alpha", command: "bun run alpha", engine: "webkit" },
  { check: "beta", command: "bun run beta", engine: "chromium" },
  { check: "gamma", command: "bun run gamma", engine: "firefox" },
  { check: "delta", command: "bun run delta", engine: "chromium" },
];
const readSpec = (file: string): string => file.endsWith("shared.pw.ts") ? 'engines("chromium");' : 'engines("webkit");';
const browserPlan = planBrowserChecks(withBrowserSpecs(jobs, scripts), readSpec, {
  shared: { chromium: 20 },
  tagged: { webkit: 10 },
});

test("the planner keeps projects, cases and mixed commands, sharing identical units across checks", () => {
  const lanes = pack(browserPlan.units, 4);
  expect(lanes).toHaveLength(4);
  expect(lanes.flat().map(({ file, engine, grep, commands }) => [file, engine, grep, commands])).toEqual([
    ["browser-checks/shared.pw.ts", "chromium", undefined, ["bun run alpha", "bun run beta"]],
    ["browser-checks/tagged.pw.ts", "webkit", "@case$", ["bun run alpha"]],
  ]);
  expect(browserPlan.checks.get("bun run gamma")?.units.size).toBe(0);
  expect(browserPlan.checks.get("bun run alpha")?.omitted).toEqual([
    { file: "browser-checks/shared.pw.ts", engine: "webkit", reason: "does not name webkit" },
  ]);
  expect(browserPlan.checks.has("bun run delta")).toBe(false);
  const oldPlan = planBrowserChecks(withBrowserSpecs([jobs[0]!], scripts), readSpec);
  expect(oldPlan.checks.has("bun run alpha")).toBe(false);
  const singleRowJobs: GuardJob[] = [
    { check: "alpha", command: "bun run alpha", engine: "chromium", engines: ["chromium", "webkit"] },
    ...jobs.slice(2),
  ];
  const singleRowPlan = planBrowserChecks(withBrowserSpecs(singleRowJobs, scripts), readSpec, {
    shared: { chromium: 20 },
    tagged: { webkit: 10 },
  });
  expect(singleRowPlan.units).toEqual(browserPlan.units);
  expect(singleRowPlan.checks.get("bun run alpha")).toEqual(browserPlan.checks.get("bun run alpha"));
});

test("recorded Playwright units and fallback commands share one lane budget", () => {
  const [shared, tagged] = browserPlan.units;
  const timings = {
    commands: new Map([["delta", 27]]),
    units: new Map([[shared!.spec, 34], [tagged!.spec, 12]]),
  };
  const first = scheduleLane(jobs, "browser", 1, 2, browserPlan, timings);
  const second = scheduleLane(jobs, "browser", 2, 2, browserPlan, timings);
  expect(first.commands).toEqual([]);
  expect(first.units.map(({ spec, seconds }) => [spec, seconds])).toEqual([[shared!.spec, 34]]);
  expect(first.items).toEqual([
    ["bun run gamma", null],
    ["bun run alpha", shared!.spec],
    ["bun run beta", shared!.spec],
  ]);
  expect(second.units.map(({ spec, seconds }) => [spec, seconds])).toEqual([[tagged!.spec, 12]]);
  expect(second.items).toEqual([["bun run delta"], ["bun run alpha", tagged!.spec]]);
});

test("gate logs cover each check once and verify a no-unit row from the plan", () => {
  const records: RunRecord[] = browserPlan.units.flatMap((unit) => unit.commands.map((command) => ({
    command, exitCode: 0, seconds: unit.seconds, planner: { head, unit: unit.spec },
  })));
  records.push(
    { command: "bun run gamma", exitCode: 0, seconds: 0, planner: { head, unit: null } },
    { command: "bun run delta", exitCode: 0, seconds: 2, declaredEngines: ["chromium"] },
  );
  const options = {
    base, head, lane: "core" as const, rules, changedFiles: ["src/core/theme/index.ts"],
    size: "1 B packed", signature: "**Agent:** GPT · builder", jobs, browserPlan,
  };
  const log = renderGateLog({ ...options, records });
  expect(log).toContain("| browser | `bun run alpha` | pass | 30 |");
  expect(log).toContain("| browser | `bun run beta` | pass | 20 |");
  expect(log).toContain("| browser | `bun run gamma` | n/a: no Playwright units for firefox (browser-checks/tagged.pw.ts does not name firefox) | 0 |");
  expect(log.match(/\| `bun run alpha` \|/g)).toHaveLength(1);
  expect(verifyGateLogCoverage(log, jobs, rules, { browserPlan }).ok).toBe(true);
  expect(verifyGateLogCoverage(log, jobs, rules).ok).toBe(false);
  expect(verifyGateLogCoverage(log.replace("units for firefox", "units for webkit"), jobs, rules, { browserPlan }).ok).toBe(false);
  expect(verifyGateLogCoverage(log.replace("does not name firefox) | 0", "does not name firefox) | 2"), jobs, rules, { browserPlan }).ok).toBe(false);
  expect(() => renderGateLog({ ...options, records: records.slice(1) })).toThrow("Incomplete or unexpected");
  expect(() => renderGateLog({ ...options, records: [...records, records[0]!] })).toThrow("Incomplete or unexpected");
  const failed = renderGateLog({ ...options, records: records.map((record) =>
    record.planner?.unit === browserPlan.units[0]?.spec ? { ...record, exitCode: 1 } : record) });
  expect(verifyGateLogCoverage(failed, jobs, rules, { browserPlan }).failed).toEqual(["bun run alpha", "bun run beta"]);
});

test("the configured planner falls back on an older checkout and commands mode can override it", () => {
  const cwd = mkdtempSync(join(tmpdir(), "gate-browser-fallback-"));
  try {
    expect(Bun.spawnSync(["git", "init", "-q"], { cwd }).exitCode).toBe(0);
    expect(Bun.spawnSync(["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-q", "--allow-empty", "-m", "fixture"], { cwd }).exitCode).toBe(0);
    const checkoutHead = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd }).stdout.toString().trim();
    const config = join(cwd, "merge-gate.json");
    const plan = join(cwd, "plan.json");
    const command = "bun -e 'console.log(123)'";
    writeFileSync(config, JSON.stringify({ browserRunner: "planner", lanes: 4 }));
    writeFileSync(plan, JSON.stringify({ base, head: checkoutHead, jobs: [{ check: "fixture:check", command, engine: "chromium" }] }));
    const oldOut = join(cwd, "old.jsonl");
    const overrideOut = join(cwd, "override.jsonl");
    const run = (out: string, flags: string[]) => Bun.spawnSync([
      process.execPath, resolve("scripts/gate-log.ts"), "run", "--plan", plan, "--out", out,
      "--config", config, "--only", "browser", ...flags,
    ], { cwd, stdout: "pipe", stderr: "pipe" });
    const old = run(oldOut, []);
    expect(old.exitCode, old.stderr.toString()).toBe(0);
    mkdirSync(join(cwd, "browser-checks"));
    writeFileSync(join(cwd, "browser-checks", "timings.ts"), "");
    const override = run(overrideOut, ["--browser-runner", "commands"]);
    expect(override.exitCode, override.stderr.toString()).toBe(0);
    expect([oldOut, overrideOut].flatMap((out) => parseRunRecords(readFileSync(out, "utf8").trimEnd().split("\n").slice(1, -1).join("\n")))
      .map(({ command, exitCode, planner }) => [command, exitCode, planner]))
      .toEqual([[command, 0, undefined], [command, 0, undefined]]);
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});
