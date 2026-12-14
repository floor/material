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

  test("the full-matrix fallback lists every pick", () => {
    const result = pick(["src/core/compose/component.ts"]);
    expect(result.full).toBe(true);
    const every = sorted(GROUPS.flatMap((group) => [...group.checks]));
    expect(selectionPicks(result)).toEqual(every);
    const line = cli("src/core/compose/component.ts\n", ["--json"]);
    expect(line.split("\n").filter(Boolean)).toHaveLength(1);
    expect(line).toBe(`${JSON.stringify({ picks: every })}\n`);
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

  test("the default output is the human rendering, unchanged", () => {
    const expected = [
      // +1 check: button-disabled-container:check added to button-group-coupled;
      // +1 check: carousel-fullscreen-focus-ring:check; +1 check: select-popup:check.
      "the fast tier for carousel: 38 of 220 checks",
      "  elements-a [chromium]: elements:check:a",
      "  elements-b [chromium]: elements:check:b",
      "  shadow-styles [chromium]: shadow-styles:check",
      "  heap-budgets [chromium]: heap-budgets:check",
      "  adapters [chromium]: svelte-ssr:check vue-ssr:check solid-ssr:check",
      "  components-a [chromium firefox webkit]: core:check carousel:check",
      "  carousel-behaviour-a [chromium]: carousel-behaviour-a:check",
      "  carousel-behaviour-b [chromium]: carousel-behaviour-b:check",
      "  carousel-behaviour-keys [firefox webkit]: carousel-behaviour-keys:check",
      "  carousel-engine [chromium firefox webkit]: carousel-engine:check carousel-iframe-drag:check",
      "  carousel-compare [chromium firefox webkit]: carousel-compare:check",
      "  carousel-reference [chromium webkit]: carousel-reference:check",
      "  carousel-layout-padding-chromium [chromium]: carousel-layout-padding-chromium:check",
      "  carousel-layout-padding-webkit [webkit]: carousel-layout-padding-webkit:check",
      "  carousel-uncontained-widths [chromium firefox webkit]: carousel-uncontained-widths:check",
      "  carousel-loop-inset [chromium firefox webkit]: carousel-loop-inset:check",
      "  carousel-size-stability [chromium webkit]: carousel-size-stability:check carousel-ssr-preview:check carousel-wheel-snap:check carousel-click-retarget:check",
      "  carousel-ax-tree [chromium webkit]: carousel-ax-tree:check carousel-offscreen-sliver:check carousel-clipped-corners:check carousel-fullscreen-focus-ring:check",
      "  carousel-fluid [chromium]: carousel-fluid-sweep:check",
      "  carousel-fluid-firefox [firefox]: carousel-fluid-sweep-firefox:check",
      "  carousel-fluid-webkit [webkit]: carousel-fluid-sweep-webkit:check",
      "  components-b [chromium webkit]: consumer:check",
      "  zoom-shadow [chromium firefox webkit]: zoom-shadow:check",
      "  styles [chromium]: preupgrade:check",
      "  ssr-a [chromium]: ssr:check:a",
      "  ssr-b [firefox webkit]: ssr:check:b",
      "  ssr-upgrade [chromium webkit]: ssr-upgrade:check",
      "  layout-count [chromium]: layout-count:check",
      "",
    ].join("\n");
    expect(cli("src/components/carousel/engine/scroll.ts\n")).toBe(expected);
    expect(cli("src/components/carousel/engine/scroll.ts\n", ["--json"]).startsWith('{"picks":')).toBe(true);
  });
});
