import { describe, expect, test } from "bun:test";
import { namedEngines } from "../../browser-checks/named-engines";
import { renderGateLog, verifyGateLogCoverage, type GuardJob, type RunRecord } from "../../scripts/gate-log";
import { coverageReviewFiles, type CheckScriptCoverage } from "../../scripts/ci-command-coverage";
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
  changedFiles: string[] = [],
  basePicks: string[] = [],
) {
  const jobs: GuardJob[] = planned.map(check => ({ check, command: `bun run ${check}`, engine: "chromium" }));
  const records: RunRecord[] = jobs.map(job => ({ command: job.command, exitCode: 0, seconds: 1, declaredEngines: engines }));
  const options = { comparison, changedFiles: changedFiles.length ? changedFiles : undefined, requireFullGroups: false,
    selectorCommands: basePicks.map(check => `bun run ${check}`), scriptCoverage: { baseScripts, headScripts, ...specCoverage } };
  const log = renderGateLog({
    base: comparison.base, head: comparison.head, lane: "fast", jobs, records,
    size: "own 0 B", signature: "**Agent:** Gemini Neon 4 · reviewer",
  });
  const expected = [...jobs, ...basePicks.map(check => ({ check, command: `bun run ${check}`, engine: "chromium" }))];
  return verifyGateLogCoverage(log, expected, rules, options);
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

test("checks changed spec engines even when its script and one-engine group stay fixed", () => {
  const name = "slider:check";
  const scripts = { [name]: pw("slider") };
  const path = "browser-checks/slider.pw.ts";
  const result = coverage(scripts, scripts, [name], {
    baseEngines: { [name]: ["chromium"] },
    readBaseSpec: () => 'engines("chromium", "firefox", "webkit");',
    readHeadSpec: () => 'engines("chromium");',
  }, [path]);
  expect(result.ok).toBe(false);
  expect(result.gaps.join("\n")).toContain(`${path} firefox`);
  expect(result.gaps.join("\n")).toContain(`${path} webkit`);
});

test("parses indented or aliased declarations and ignores comments and strings", () => {
  const name = "slider:check";
  const command = pw("slider");
  const source = [
    'import { engines as ranIn } from "./fixtures";',
    '// ranIn("chromium");',
    'const note = \`',
    'ranIn("chromium");',
    '\`;',
    '  ranIn("chromium", "firefox");',
  ].join("\n");
  const reader = { readBaseSpec: () => source, readHeadSpec: () => source };
  expect(coverage({ [name]: command }, { [name]: `${command} --project=chromium --project=firefox` }, [name], reader).ok).toBe(true);
  expect(coverage({ [name]: command }, { [name]: `${command} --project=chromium` }, [name], reader).ok).toBe(false);
});

test("refuses a declaration whose engine arguments are dynamic", () => {
  const name = "slider:check";
  const command = pw("slider");
  const result = coverage({ [name]: command }, { [name]: `${command} --project=chromium --project=firefox --project=webkit` }, [name], {
    readBaseSpec: () => 'engines(...runtimeEngines);',
    readHeadSpec: () => "",
  });
  expect(result.ok).toBe(false);
  expect(result.gaps.join("\n")).toContain("engine declaration");
});

test("a removed check can be renamed only when its files still run", () => {
  const old = { "original:check": pw("slider") };
  const planned = ["replacement:check"];
  const basePicks = ["original:check"];
  expect(coverage(old, { "replacement:check": pw("slider") }, planned, {}, [], basePicks).ok).toBe(true);
  const lost = coverage(old, { "replacement:check": pw("slider-ticks") }, planned, {}, [], basePicks);
  expect(lost.ok).toBe(false);
  expect(lost.gaps.join("\n")).toContain("original:check");
});

test("accepts a complete split of simple grep alternatives", () => {
  const command = pw("slider");
  const base = { "slider:check": `${command} -g '@a|@b'` };
  const head = { "slider:check": `${command} -g '@a'`, "slider-other:check": `${command} -g '@b'` };
  expect(coverage(base, head).ok).toBe(true);
  expect(coverage(base, head, ["slider:check"]).ok).toBe(false);
});

test("accepts the engine-parity scripts when a split retains the same ENGINES", () => {
  const file = (name: string) => `ENGINES=chromium,firefox,webkit bun run test/pages/components/carousel/engine-option/${name}.ts`;
  const base = { "carousel-engine:check": `${file("focus")} && ${file("element")}` };
  const head = { "carousel-engine:check": file("focus"), "carousel-element:check": file("element") };
  expect(coverage(base, head).ok).toBe(true);
  expect(coverage(base, { ...head, "carousel-element:check": file("element").replace(",firefox", "") }).ok).toBe(false);
});

test("names review-only changes in the gate log without refusing them", () => {
  const focus = "browser-checks/focus.pw.ts";
  const config = "playwright.config.ts";
  const check = "scripts/check-special.ts";
  const retained = "browser-checks/retained.pw.ts";
  const changed = [focus, config, check, retained];
  const base = (file: string) => file === retained ? 'test.skip("old", () => {});' : "";
  const head = (file: string) => file === focus ? 'test.only("new", () => {});' : base(file);
  const review = coverageReviewFiles(changed, base, head);
  expect(review).toEqual([focus, config, check]);
  const log = renderGateLog({
    base: comparison.base, head: comparison.head, lane: "fast", jobs: [], records: [],
    size: "own 0 B", signature: "**Agent:** Gemini Neon 4 · reviewer", coverageReview: review,
  });
  expect(log).toContain(`Coverage review — look here: \`${focus}\`, \`${config}\`, \`${check}\``);
});

test("a one-engine group cannot hide lost engines in a changed command", () => {
  const name = "slider:check";
  const command = pw("slider");
  const result = coverage({ [name]: command }, { [name]: `${command} --project=chromium` }, [name], {
    baseEngines: { [name]: ["chromium"] },
    readBaseSpec: () => 'engines("chromium", "firefox", "webkit");',
    readHeadSpec: () => 'engines("chromium");',
  });
  expect(result.ok).toBe(false);
  expect(result.gaps.join("\n")).toContain("browser-checks/slider.pw.ts firefox");
});

test("treats unchanged multi-engines() specs as unchanged when editing a check, but still refuses a changed multi-call list", () => {
  const multi = [
    'engines("chromium", "webkit");',
    'test.describe("nested", () => {',
    '  engines("chromium");',
    '});',
  ].join("\n");
  const base = { "elements:check:a": `${pw("elements")} && ${pw("a11y-name-role-a")}` };
  const head = {
    "elements:check:a": pw("elements"),
    "a11y-name-role-a:check": pw("a11y-name-role-a"),
  };
  const unchanged = {
    readBaseSpec: (file: string) => file === "browser-checks/elements.pw.ts" ? multi : "",
    readHeadSpec: (file: string) => file === "browser-checks/elements.pw.ts" ? `${multi}\n// comment` : "",
  };
  expect(coverage(base, head, Object.keys(head), unchanged).ok).toBe(true);
  expect(coverage(base, { ...head, "elements:check:a": `${pw("elements")} --project=chromium` }, Object.keys(head), unchanged).ok).toBe(false);

  const altered = {
    readBaseSpec: (file: string) => file === "browser-checks/elements.pw.ts" ? multi : "",
    readHeadSpec: (file: string) => file === "browser-checks/elements.pw.ts"
      ? multi.replace('engines("chromium", "webkit")', 'engines("chromium")')
      : "",
  };
  const failed = coverage(base, head, Object.keys(head), altered, ["browser-checks/elements.pw.ts"]);
  expect(failed.ok).toBe(false);
  expect(failed.gaps.join("\n")).toContain("engine declaration");
});

test("preserves fixed env prefixes like SHARD and ROWS while allowing ENGINES to split", () => {
  const behaviour = "test/pages/components/carousel/engine-option/behaviour.ts";
  const baseShard = { "carousel-behaviour-a:check": `SHARD=1/2 bun run ${behaviour}` };
  expect(coverage(baseShard, { "carousel-behaviour-a:check": `SHARD=1/2 bun run ${behaviour}` }, ["carousel-behaviour-a:check"]).ok).toBe(true);
  expect(coverage(baseShard, { "carousel-behaviour-a-copy:check": `SHARD=1/2 bun run ${behaviour}` }, ["carousel-behaviour-a-copy:check"], {}, [], ["carousel-behaviour-a:check"]).ok).toBe(true);
  expect(coverage(baseShard, { "carousel-behaviour-a:check": `SHARD=2/2 bun run ${behaviour}` }).ok).toBe(false);
  expect(coverage(baseShard, { "carousel-behaviour-a:check": `bun run ${behaviour}` }).ok).toBe(false);

  const baseKeys = { "carousel-behaviour-keys:check": `ENGINES=firefox,webkit ROWS=keys bun run ${behaviour}` };
  const splitKeys = {
    "carousel-behaviour-keys-firefox:check": `ENGINES=firefox ROWS=keys bun run ${behaviour}`,
    "carousel-behaviour-keys-webkit:check": `ENGINES=webkit ROWS=keys bun run ${behaviour}`,
  };
  expect(coverage(baseKeys, splitKeys, Object.keys(splitKeys), {}, [], ["carousel-behaviour-keys:check"]).ok).toBe(true);
  expect(coverage(baseKeys, {
    ...splitKeys,
    "carousel-behaviour-keys-webkit:check": `ENGINES=webkit bun run ${behaviour}`,
  }, Object.keys(splitKeys), {}, [], ["carousel-behaviour-keys:check"]).ok).toBe(false);
  expect(coverage(baseKeys, {
    ...splitKeys,
    "carousel-behaviour-keys-webkit:check": `ENGINES=webkit ROWS=other bun run ${behaviour}`,
  }, Object.keys(splitKeys), {}, [], ["carousel-behaviour-keys:check"]).ok).toBe(false);
});

test("namedEngines uses the AST reader and ignores comments and template literals", () => {
  const source = [
    'import { engines as ranIn } from "./fixtures";',
    '// ranIn("chromium");',
    '/* ranIn("chromium"); */',
    'const doc = `',
    'ranIn("chromium");',
    '`;',
    'ranIn("chromium", "firefox");',
  ].join("\n");
  expect(namedEngines(source)).toEqual(["chromium", "firefox"]);
  const multi = [
    'engines("chromium", "webkit");',
    'test.describe("nested", () => {',
    '  engines("chromium");',
    '});',
  ].join("\n");
  expect(namedEngines(multi)).toEqual(["chromium", "webkit"]);
});

test("coverageReviewFiles catches describe.only, fixme, renamed imports, element access, duplicate skip lines, and test/pages scripts", () => {
  const cases: Array<[string, string, string]> = [
    ["describe.only", "", 'describe.only("a", () => {});'],
    ["test.describe.only", "", 'test.describe.only("a", () => {});'],
    ["test.fixme", "", 'test.fixme("a", () => {});'],
    ["test.describe.fixme", "", 'test.describe.fixme("a", () => {});'],
    ["renamed test import", 'import { test as t } from "./fixtures";', 'import { test as t } from "./fixtures";\nt.only("a", () => {});'],
    ["renamed describe import", 'import { describe as d } from "./fixtures";', 'import { describe as d } from "./fixtures";\nd.skip("a", () => {});'],
    ["element access", "", 'test["only"]("a", () => {});'],
    ["nested element access", "", 'test["describe"]["fixme"]("a", () => {});'],
    ["second identical skip", 'test.skip("same", () => {});', 'test.skip("same", () => {});\ntest.skip("same", () => {});'],
  ];
  for (const [label, before, after] of cases) {
    const file = "browser-checks/sample.pw.ts";
    expect(coverageReviewFiles([file], () => before, () => after), label).toEqual([file]);
  }
  const pageScript = "test/pages/components/carousel/engine-option/behaviour.ts";
  expect(coverageReviewFiles([pageScript], () => "", () => "")).toEqual([pageScript]);
});

test("verifyGateLogCoverage refuses a gate log missing the Coverage review line for flagged files", () => {
  const pageScript = "test/pages/components/carousel/engine-option/behaviour.ts";
  const scripts = { "slider:check": pw("slider") };
  const missing = coverage(scripts, scripts, ["slider:check"], {}, [pageScript]);
  expect(missing.ok).toBe(false);
  expect(missing.gaps.join("\n")).toContain(pageScript);

  const jobs: GuardJob[] = [{ check: "slider:check", command: "bun run slider:check", engine: "chromium" }];
  const records: RunRecord[] = [{ command: "bun run slider:check", exitCode: 0, seconds: 1, declaredEngines: engines }];
  const log = renderGateLog({
    base: comparison.base, head: comparison.head, lane: "fast", jobs, records,
    size: "own 0 B", signature: "**Agent:** Gemini Neon 4 · reviewer", coverageReview: [pageScript],
  });
  const ok = verifyGateLogCoverage(log, jobs, rules, {
    comparison, changedFiles: [pageScript], requireFullGroups: false,
    scriptCoverage: { baseScripts: scripts, headScripts: scripts },
  });
  expect(ok.ok).toBe(true);
});

test("uses topLevelEngines for unchanged multi-engines() specs (tooltip-menu vs menu-context)", () => {
  const tooltipSpec = [
    'engines("chromium", "webkit");',
    'test.describe("desktop", () => {',
    '  engines("chromium");',
    '});',
  ].join("\n");
  const tooltipBase = { "tooltip-menu:check": pw("tooltip-menu") };
  const tooltipHead = { "tooltip-menu:check": `${pw("tooltip-menu")} --project=chromium --project=webkit` };
  const tooltipReader = { readBaseSpec: () => tooltipSpec, readHeadSpec: () => tooltipSpec };
  expect(coverage(tooltipBase, tooltipHead, ["tooltip-menu:check"], tooltipReader).ok).toBe(true);
  expect(coverage(tooltipBase, { "tooltip-menu:check": `${pw("tooltip-menu")} --project=chromium` }, ["tooltip-menu:check"], tooltipReader).ok).toBe(false);

  const menuSpec = [
    'engines("chromium", "firefox", "webkit");',
    'test.describe("desktop", () => {',
    '  engines("chromium");',
    '});',
  ].join("\n");
  const menuBase = { "menu-context:check": pw("menu-context") };
  const menuHead = { "menu-context:check": `${pw("menu-context")} --project=chromium --project=firefox --project=webkit` };
  const menuReader = { readBaseSpec: () => menuSpec, readHeadSpec: () => menuSpec };
  expect(coverage(menuBase, menuHead, ["menu-context:check"], menuReader).ok).toBe(true);
  expect(coverage(menuBase, { "menu-context:check": `${pw("menu-context")} --project=chromium --project=webkit` }, ["menu-context:check"], menuReader).ok).toBe(false);
});
