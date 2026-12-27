// test/build/split-long-rows.test.ts
//
// Permanent equivalence guard for splitting the longest browser gate rows
// (forced-colors-edges per engine, ssr-upgrade per engine, elements:check:b,
// core:check, timepicker-scroll:check) into standalone rows:
// - Every (spec, filter, engine) tuple that ran before the split still runs
//   in the exact same engine(s) after the split, with zero drops and zero
//   duplicates (no alias running anything twice).
// - Each split script runs a single Playwright spec invocation (no `&&` chain).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { namedEngines, type Engine } from "../../browser-checks/named-engines";
import { browserSpecs } from "../../scripts/browser-check-command";
import { COVERS, GROUPS, SMOKE } from "../../scripts/ci-checks";
import { COVERED_ALIASES } from "./ci-workload";

const ROOT = resolve(import.meta.dir, "../..");
const { scripts } = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as {
  scripts: Record<string, string>;
};

type SpecRun = readonly [spec: string, filter: string | null, engine: string];

/** Expand literal Playwright scripts + group browsers into (spec, filter, engine) tuples. */
function expandRuns(entries: readonly { check: string; command: string; browsers: string }[]): SpecRun[] {
  const runs: SpecRun[] = [];
  for (const { check, command, browsers } of entries) {
    const groupEngines = browsers.split(/\s+/).filter(Boolean) as Engine[];
    const specs = browserSpecs(check, `bun run ${check}`, command);
    expect(specs, `${check} must be literal Playwright spec step(s)`).toBeDefined();
    for (const { file, grep, project } of specs!) {
      const named = namedEngines(readFileSync(resolve(ROOT, file), "utf8"));
      const engines = project ? [project] : groupEngines.filter((engine) => named.includes(engine));
      for (const engine of engines) {
        expect(groupEngines, `${check}: ${engine} must be installed by its group`).toContain(engine);
        expect(named, `${check}: ${engine} must be named by ${file}`).toContain(engine);
        runs.push([file, grep ?? null, engine]);
      }
    }
  }
  return runs;
}

const sortRuns = (runs: readonly SpecRun[]): SpecRun[] =>
  [...runs].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

// Exact pre-split definitions at f6badfa6a (before ci/split-long-rows-20261227).
const BEFORE_SPLIT = [
  {
    check: "forced-colors-edges:check",
    browsers: "chromium firefox webkit",
    command: "bunx --bun playwright test browser-checks/forced-colors-edges.pw.ts",
  },
  {
    check: "ssr-upgrade:check",
    browsers: "chromium webkit",
    command: "bunx --bun playwright test browser-checks/ssr-upgrade.pw.ts --project=chromium && bunx --bun playwright test browser-checks/ssr-upgrade.pw.ts --project=webkit",
  },
  {
    check: "elements:check:b",
    browsers: "chromium",
    command: "bunx --bun playwright test browser-checks/elements.pw.ts -g '@b$' && bunx --bun playwright test browser-checks/a11y-name-role-a.pw.ts && bunx --bun playwright test browser-checks/a11y-wrapper-opt-in.pw.ts && bunx --bun playwright test browser-checks/a11y-name-role-e.pw.ts && bunx --bun playwright test browser-checks/a18-card-actions.pw.ts",
  },
  {
    check: "core:check",
    browsers: "chromium firefox webkit",
    command: "bunx --bun playwright test browser-checks/core.pw.ts && bunx --bun playwright test browser-checks/direction-late-mount.pw.ts && bunx --bun playwright test browser-checks/keyboard-focus.pw.ts && bunx --bun playwright test browser-checks/timepicker-transitions.pw.ts && bunx --bun playwright test browser-checks/timepicker-seconds-width.pw.ts && bunx --bun playwright test browser-checks/icon-button-shape-default.pw.ts",
  },
  {
    check: "timepicker-scroll:check",
    browsers: "chromium firefox webkit",
    command: "bunx --bun playwright test browser-checks/timepicker-scroll.pw.ts && bunx --bun playwright test browser-checks/timepicker-throw.pw.ts && bunx --bun playwright test browser-checks/timepicker-capture-loss.pw.ts && bunx --bun playwright test browser-checks/timepicker-scroll-bounds.pw.ts && bunx --bun playwright test browser-checks/drift-822.pw.ts",
  },
] as const;

const AFTER_GROUPS = {
  forcedColors: ["forced-colors-edges:check", "forced-colors-edges-firefox:check"],
  ssrUpgrade: ["ssr-upgrade:check", "ssr-upgrade-webkit:check"],
  elementsB: [
    "elements:check:b",
    "a11y-name-role-a:check",
    "a11y-wrapper-opt-in:check",
    "a11y-name-role-e:check",
    "a18-card-actions:check",
  ],
  core: [
    "core:check",
    "direction-late-mount:check",
    "keyboard-focus:check",
    "timepicker-transitions:check",
    "timepicker-seconds-width:check",
    "icon-button-shape-default:check",
  ],
  timepickerScroll: [
    "timepicker-scroll:check",
    "timepicker-throw:check",
    "timepicker-capture-loss:check",
    "timepicker-scroll-bounds:check",
    "drift-822:check",
  ],
} as const;

const ALL_SPLIT_CHECKS = [
  ...AFTER_GROUPS.forcedColors,
  ...AFTER_GROUPS.ssrUpgrade,
  ...AFTER_GROUPS.elementsB,
  ...AFTER_GROUPS.core,
  ...AFTER_GROUPS.timepickerScroll,
];

const groupOf = (check: string) => GROUPS.find((group) => group.checks.includes(check));

describe("split long browser rows preserve exact (spec, filter, engine) coverage", () => {
  test("before and after (spec, filter, engine) lists are identical with no duplicates", () => {
    const before = sortRuns(expandRuns(BEFORE_SPLIT));
    const afterEntries = ALL_SPLIT_CHECKS.map((check) => {
      const group = groupOf(check);
      expect(group, `${check} must be registered in GROUPS`).toBeDefined();
      const command = scripts[check];
      expect(command, `${check} must be defined in package.json`).toBeDefined();
      return { check, command: command!, browsers: group!.browsers };
    });
    const after = sortRuns(expandRuns(afterEntries));

    expect(after).toEqual(before);
    // Multiset check: no duplicate (spec, filter, engine) runs across the split rows.
    const uniqueAfter = new Set(after.map((row) => JSON.stringify(row)));
    expect(uniqueAfter.size).toBe(after.length);
    expect(after).toHaveLength(34);
  });

  test("each split row is a single spec invocation with no && chaining or duplicate alias", () => {
    for (const check of ALL_SPLIT_CHECKS) {
      const command = scripts[check] ?? "";
      expect(command, check).not.toContain("&&");
      expect(browserSpecs(check, `bun run ${check}`, command)).toHaveLength(1);
      expect(check in COVERED_ALIASES, `${check} must not be a COVERED_ALIASES duplicate`).toBe(false);
    }
  });

  test("per-engine splits pin their exact project and single-engine group", () => {
    const perEngine = [
      ["forced-colors-edges:check", "chromium"],
      ["forced-colors-edges-firefox:check", "firefox"],
      ["ssr-upgrade:check", "chromium"],
      ["ssr-upgrade-webkit:check", "webkit"],
    ] as const;
    for (const [check, engine] of perEngine) {
      const group = groupOf(check);
      expect(group?.browsers).toBe(engine);
      const specs = browserSpecs(check, `bun run ${check}`, scripts[check]);
      expect(specs).toHaveLength(1);
      expect(specs![0]?.project).toBe(engine);
    }
  });

  test("manifest coverage and SMOKE preserve every split row", () => {
    expect(COVERS["forced-colors-edges-firefox:check"]).toEqual(COVERS["forced-colors-edges:check"]);
    expect(COVERS["ssr-upgrade-webkit:check"]).toEqual(COVERS["ssr-upgrade:check"]);
    for (const check of AFTER_GROUPS.timepickerScroll) {
      expect(COVERS[check]).toEqual(COVERS["timepicker-scroll:check"]);
    }
    for (const check of AFTER_GROUPS.core) {
      expect(SMOKE).toContain(check);
    }
  });
});
