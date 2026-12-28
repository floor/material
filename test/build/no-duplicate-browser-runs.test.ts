// test/build/no-duplicate-browser-runs.test.ts
//
// A browser check row must not execute the same (spec, engine, grep) twice,
// and two rows in GROUPS must not execute the same (spec, engine, grep) or
// identical non-Playwright script step twice.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { namedEngines, type Engine } from "../../browser-checks/named-engines";
import { GROUPS } from "../../scripts/ci-checks";

const ROOT = resolve(import.meta.dir, "../..");
const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
  scripts: Record<string, string>;
};

interface PwStep {
  spec: string;
  engines: Engine[];
  grep: string | null;
  raw: string;
}

const stripQuotes = (value: string): string => value.replace(/^['"]|['"]$/g, "");

/** Parse one `&&`-separated step if it invokes `playwright test`. */
function parsePlaywrightStep(step: string): PwStep | null {
  if (!/\bplaywright\s+test\b/.test(step)) return null;
  const specMatch = /\b(browser-checks\/[^\s'"]+\.pw\.ts)\b/.exec(step);
  if (!specMatch) return null;
  const spec = specMatch[1]!;
  const projectMatches = [...step.matchAll(/--project=(chromium|firefox|webkit)\b/g)].map(
    (match) => match[1] as Engine,
  );
  const specPath = join(ROOT, spec);
  const engines = projectMatches.length > 0
    ? [...new Set(projectMatches)]
    : existsSync(specPath)
      ? namedEngines(readFileSync(specPath, "utf8"))
      : (["chromium", "firefox", "webkit"] as Engine[]);
  const grepMatch = /(?:-g|--grep)(?:=|\s+)('[^']*'|"[^"]*"|\S+)/.exec(step);
  const grep = grepMatch ? stripQuotes(grepMatch[1]!) : null;
  return { spec, engines, grep, raw: step };
}

/** Whether two `-g` filters on the same spec can run overlapping tests. */
function grepsOverlap(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return true;
  return a === b;
}

/** Find duplicate `(spec, engine, grep)` executions within a single command string. */
export function findIntraRowDuplicates(command: string): string[] {
  const seen = new Map<string, Array<string | null>>();
  const duplicates: string[] = [];
  for (const part of command.split(" && ").map((segment) => segment.trim())) {
    const parsed = parsePlaywrightStep(part);
    if (!parsed) continue;
    for (const engine of parsed.engines) {
      const key = `${parsed.spec}::${engine}`;
      const previous = seen.get(key) ?? [];
      const clash = previous.find((prior) => grepsOverlap(prior, parsed.grep));
      if (clash !== undefined) {
        duplicates.push(
          `${parsed.spec} [${engine}] grep=${parsed.grep ?? "*"} overlaps prior grep=${clash ?? "*"}`,
        );
      }
      previous.push(parsed.grep);
      seen.set(key, previous);
    }
  }
  return duplicates;
}

/** Find duplicate `(spec, engine, grep)` executions across distinct GROUPS checks. */
function findCrossRowPlaywrightDuplicates(
  checks: readonly string[],
  scripts: Record<string, string>,
): string[] {
  const seen = new Map<string, Array<{ check: string; grep: string | null }>>();
  const duplicates: string[] = [];
  for (const check of checks) {
    const command = scripts[check];
    if (!command) continue;
    for (const part of command.split(" && ").map((segment) => segment.trim())) {
      const parsed = parsePlaywrightStep(part);
      if (!parsed) continue;
      for (const engine of parsed.engines) {
        const key = `${parsed.spec}::${engine}`;
        const previous = seen.get(key) ?? [];
        const clash = previous.find((entry) => entry.check !== check && grepsOverlap(entry.grep, parsed.grep));
        if (clash) {
          duplicates.push(
            `${check} duplicates ${clash.check} on ${parsed.spec} [${engine}] (${parsed.grep ?? "*"} vs ${clash.grep ?? "*"})`,
          );
        }
        previous.push({ check, grep: parsed.grep });
        seen.set(key, previous);
      }
    }
  }
  return duplicates;
}

/** Find identical non-Playwright steps repeated across distinct GROUPS checks. */
function findCrossRowScriptDuplicates(
  checks: readonly string[],
  scripts: Record<string, string>,
): string[] {
  const seen = new Map<string, string>();
  const duplicates: string[] = [];
  for (const check of checks) {
    const command = scripts[check];
    if (!command) continue;
    for (const part of command.split(" && ").map((segment) => segment.trim())) {
      if (/\bplaywright\s+test\b/.test(part)) continue;
      const prior = seen.get(part);
      if (prior && prior !== check) {
        duplicates.push(`${check} repeats non-Playwright step "${part}" already run by ${prior}`);
      } else {
        seen.set(part, check);
      }
    }
  }
  return duplicates;
}

describe("no duplicate browser runs in package.json and GROUPS", () => {
  const groupChecks = GROUPS.flatMap((group) => [...group.checks]);

  test("detector catches a row that runs the same engine twice", () => {
    const doubled =
      "bunx --bun playwright test browser-checks/select-pressed-state.pw.ts && " +
      "bunx --bun playwright test browser-checks/select-pressed-state.pw.ts --project=webkit";
    expect(findIntraRowDuplicates(doubled)).toEqual([
      "browser-checks/select-pressed-state.pw.ts [webkit] grep=* overlaps prior grep=*",
    ]);
    const clean = "bunx --bun playwright test browser-checks/select-pressed-state.pw.ts";
    expect(findIntraRowDuplicates(clean)).toEqual([]);
  });

  test("no package.json script runs the same (spec, engine, grep) twice", () => {
    const violations: string[] = [];
    for (const [name, command] of Object.entries(manifest.scripts)) {
      for (const dup of findIntraRowDuplicates(command)) {
        violations.push(`${name}: ${dup}`);
      }
    }
    expect(violations).toEqual([]);
  });

  test("no two GROUPS browser rows run the same (spec, engine, grep)", () => {
    expect(findCrossRowPlaywrightDuplicates(groupChecks, manifest.scripts)).toEqual([]);
  });

  test("no two GROUPS browser rows repeat the same non-Playwright command step", () => {
    expect(findCrossRowScriptDuplicates(groupChecks, manifest.scripts)).toEqual([]);
  });

  test("heap-budgets-retention skips Parts 1 and 2 already run by heap-budgets:check", () => {
    const source = readFileSync(join(ROOT, "scripts/check-heap-budgets.ts"), "utf8");
    expect(source).toMatch(/if\s*\(\s*!batchRetention\s*\)\s*\{/);
  });
});
