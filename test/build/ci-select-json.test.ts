// test/build/ci-select-json.test.ts
//
// The selector's machine mode (`select --json`) for TeamCLI: exactly one line,
// {"picks":[...]}, carrying the same package scripts the human output names,
// sorted and unique. A diff that picks no browser check prints the static
// baseline, because TeamCLI refuses an empty list. The human output is the
// default and stays as it is, byte for byte.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GROUPS, NO_BROWSER_BASELINE, checkExercises, componentFolders, componentImports, elementIndex, select, selectionPicks,
} from "../../scripts/ci-checks";

const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
const components = await componentFolders();
const imports = await componentImports(components);
const elements = await elementIndex(components);
const exercises = await checkExercises(scripts, components, elements);
const pick = (files: string[]) =>
  select({ files, components, scripts, imports, elements, exercises, fastTier: true, base: "main" });

/** The CLI's stdout for a one-file diff, in the mode the arguments choose. */
const cli = (files: string, args: readonly string[] = []): string => {
  const dir = mkdtempSync(join(tmpdir(), "ci-select-"));
  const changed = join(dir, "changed");
  writeFileSync(changed, files);
  try {
    const run = Bun.spawnSync([process.execPath, "scripts/ci-checks.ts", "select", ...args], {
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...process.env,
        GITHUB_OUTPUT: "",
        CI_CHANGED_FILES: changed,
        CI_EVENT_NAME: "pull_request",
        CI_FAST_TIER: "1",
        CI_BASE_REF: "main",
      },
    });
    expect(run.exitCode).toBe(0);
    return run.stdout.toString();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const sorted = (values: readonly string[]): string[] => [...new Set(values)].sort();

describe("select --json", () => {
  test("a fast pick prints the human picks once each, sorted", () => {
    const result = pick(["src/components/carousel/engine/scroll.ts"]);
    expect(result.full).toBe(false);
    const picks = selectionPicks(result);
    expect(picks.length).toBeGreaterThan(0);
    expect(picks).toEqual([...picks].sort());
    expect(new Set(picks).size).toBe(picks.length);
    expect(picks).toEqual(sorted(result.matrix.flatMap((group) => [...group.checks])));
    expect(cli("src/components/carousel/engine/scroll.ts\n", ["--json"]))
      .toBe(`${JSON.stringify({ picks })}\n`);
  });

  test("a shared-file PR in fast tier shares guard-checks' narrower browser set, while forced full-ci lists every pick", () => {
    const result = pick(["src/core/compose/component.ts"]);
    expect(result.full).toBe(true);
    const every = sorted(GROUPS.flatMap((group) => [...group.checks]));
    expect(selectionPicks(result)).toEqual(every);

    // Ordinary fast-tier PR narrows to guard-checks' host + smoke browser set (#2171).
    const line = cli("src/core/compose/component.ts\n", ["--json"]);
    expect(line.split("\n").filter(Boolean)).toHaveLength(1);
    const { picks } = JSON.parse(line) as { picks: string[] };
    expect(picks.length).toBeGreaterThan(0);
    expect(picks.length).toBeLessThan(every.length);
    for (const name of picks) expect(scripts[name]).toBeDefined();
  });

  test("no browser check prints the static baseline, never an empty list", () => {
    const result = pick([".changes/example.md"]);
    expect(result.checks).toEqual([]);
    expect(selectionPicks(result)).toEqual([]);
    expect(NO_BROWSER_BASELINE.length).toBeGreaterThan(0);
    expect(cli(".changes/example.md\n", ["--json"]))
      .toBe(`${JSON.stringify({ picks: [...NO_BROWSER_BASELINE] })}\n`);
  });

  test("every pick is an existing package script in TeamCLI's token alphabet", () => {
    const token = /^[A-Za-z0-9._:@/-]+$/;
    const picks = [
      ...selectionPicks(pick(["src/components/carousel/engine/scroll.ts"])),
      ...selectionPicks(pick(["src/core/compose/component.ts"])),
      ...NO_BROWSER_BASELINE,
    ];
    for (const name of picks) {
      expect(token.test(name)).toBe(true);
      expect(scripts[name]).toBeDefined();
    }
  });

  test("the default output is the human rendering, unchanged", async () => {
    const rows = await Bun.file("test/fixtures/ci-select/carousel.txt").text();
    const selected = rows.trimEnd().split("\n").flatMap(row => row.split("]: ")[1]!.split(" "));
    const total = GROUPS.flatMap(group => group.checks).length;
    const expected = `the fast tier for carousel: ${selected.length} of ${total} checks\n${rows}`;
    expect(cli("src/components/carousel/engine/scroll.ts\n")).toBe(expected);
    expect(cli("src/components/carousel/engine/scroll.ts\n", ["--json"]).startsWith('{"picks":')).toBe(true);
  });
});
