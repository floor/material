import { describe, expect, test } from "bun:test";
import { renderGateLog, verifyGateLogCoverage, type GuardJob, type RunRecord } from "../../scripts/gate-log";
import type { CheckScriptCoverage } from "../../scripts/ci-command-coverage";
import type { MergeEvidenceRules } from "../../scripts/merge-evidence";
import fixture from "../../.github/merge-evidence-rules.json";

const rules = fixture as MergeEvidenceRules;
const comparison = { base: "1".repeat(40), head: "2".repeat(40), branch: "next" };
const engines = ["chromium", "firefox", "webkit"];
const pw = (file: string) => `bunx --bun playwright test browser-checks/${file}.pw.ts`;

function coverage(
  baseScripts: Record<string, string>,
  headScripts: Record<string, string>,
  planned = Object.keys(headScripts),
  specCoverage: Partial<CheckScriptCoverage> = {},
) {
  const jobs: GuardJob[] = planned.map(check => ({ check, command: `bun run ${check}`, engine: "chromium" }));
  const records: RunRecord[] = jobs.map(job => ({ command: job.command, exitCode: 0, seconds: 1, declaredEngines: engines }));
  const options = { comparison, scriptCoverage: { baseScripts, headScripts, ...specCoverage } };
  const log = renderGateLog({
    base: comparison.base, head: comparison.head, lane: "fast", jobs, records,
    size: "own 0 B", signature: "**Agent:** Gemini Neon 4 · reviewer",
  });
  return verifyGateLogCoverage(log, jobs, rules, options);
}

describe("changed check command coverage", () => {
  for (const [label, command] of [
    ["empty", ""],
    ["a no-op", "true"],
    ["allowed to ignore failures", `${pw("slider")} || true`],
    ["an invalid browser selector", `BROWSERS=chromium,firefox,webkit ${pw("slider")} && ${pw("slider-ticks")}`],
    ["unparseable", `${pw("slider")}; ${pw("slider-ticks")}`],
    ["missing a file", `${pw("slider")}`],
    ["missing engines", `${pw("slider")} --project=chromium && ${pw("slider-ticks")}`],
    ["narrowed by a filter", `${pw("slider")} -g '@only$' && ${pw("slider-ticks")}`],
  ] as const) {
    test(`refuses a passing row when the changed check is ${label}`, () => {
      const old = `${pw("slider")} && ${pw("slider-ticks")}`;
      const result = coverage({ "slider:check": old }, { "slider:check": command });
      expect(result.ok).toBe(false);
      const gap = result.gaps.find(line => line.includes("slider:check"));
      expect(gap).toContain(`Old command ${JSON.stringify(old)}`);
      expect(gap).toContain(`new command ${JSON.stringify(command)}`);
    });
  }

  test("preserves the base filter when moving a test to a sibling", () => {
    const base = { "elements:check:a": `${pw("elements")} -g '@a$' && ${pw("a11y-name-role-a")}` };
    const head = {
      "elements:check:a": pw("a11y-name-role-a"),
      "elements-sibling:check": `${pw("elements")} --grep '@a$'`,
    };
    expect(coverage(base, head).ok).toBe(true);
    expect(coverage(base, { ...head, "elements-sibling:check": `${pw("elements")} --grep '@b$'` }).ok).toBe(false);
    expect(coverage(base, { ...head, "elements-sibling:check": pw("elements") }).ok).toBe(true);
  });

  test("accepts the real core:check split at 26377cfa0 only when its new checks are planned", () => {
    const files = [
      "core", "direction-late-mount", "keyboard-focus", "timepicker-transitions",
      "timepicker-seconds-width", "icon-button-shape-default",
    ];
    const base = { "core:check": files.map(pw).join(" && ") };
    const head = Object.fromEntries(files.map(file => [`${file}:check`, pw(file)]));
    expect(coverage(base, head).ok).toBe(true);
    const omitted = "direction-late-mount:check";
    const short = coverage(base, head, Object.keys(head).filter(check => check !== omitted));
    expect(short.ok).toBe(false);
    expect(short.gaps.join("\n")).toContain("direction-late-mount.pw.ts");
  });
});

test("accepts the forced-colors split using the spec's declared engines", () => {
  const name = "forced-colors-edges:check";
  const sibling = "forced-colors-edges-firefox:check";
  const command = pw("forced-colors-edges");
  const base = { [name]: command };
  const head = { [name]: `${command} --project=chromium`, [sibling]: `${command} --project=firefox` };
  const declaration = 'engines("chromium", "firefox");';
  const reader = { baseEngines: { [name]: engines }, readBaseSpec: () => declaration, readHeadSpec: () => declaration };
  expect(coverage(base, head, [name, sibling], reader).ok).toBe(true);
  expect(coverage(base, head, [name], reader).gaps.join("\n")).toContain("forced-colors-edges.pw.ts firefox");
  const narrower = { ...reader, readHeadSpec: () => 'engines("chromium");' };
  expect(coverage(base, head, [name, sibling], narrower).gaps.join("\n")).toContain("forced-colors-edges.pw.ts firefox");
});

test("accepts isolation for the existing Bun test commands", () => {
  const base = { test: "bun test", "test:watch": "bun test --watch", "test:coverage": "bun test --coverage" };
  const head = Object.fromEntries(Object.entries(base).map(([name, command]) => [name, command.replace("bun test", "bun test --isolate")]));
  expect(coverage(base, head).ok).toBe(true);
});
