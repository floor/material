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
    const result = pick(["src/components/carousel/engine/core.ts"]);
    expect(result.full).toBe(false);
    const picks = selectionPicks(result);
    expect(picks.length).toBeGreaterThan(0);
    expect(picks).toEqual([...picks].sort());
    expect(new Set(picks).size).toBe(picks.length);
    expect(picks).toEqual(sorted(result.matrix.flatMap((group) => [...group.checks])));
    expect(cli("src/components/carousel/engine/core.ts\n", ["--json"]))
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
      ...selectionPicks(pick(["src/components/carousel/engine/core.ts"])),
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
      "the fast tier for carousel: 99 of 208 checks",
      "  elements-a [chromium]: elements:check:a",
      "  elements-b [chromium]: elements:check:b",
      "  shadow-styles [chromium]: shadow-styles:check",
      "  heap-budgets [chromium]: heap-budgets:check",
      "  adapters [chromium]: react:check react-ssr:check vue:check svelte-ssr:check vue-ssr:check solid-ssr:check solid:check",
      "  components-a [chromium firefox webkit]: core:check carousel:check dialog-small-viewport:check split-button:check",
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
      "  carousel-fluid [chromium]: carousel-fluid-sweep:check",
      "  carousel-fluid-firefox [firefox]: carousel-fluid-sweep-firefox:check",
      "  carousel-fluid-webkit [webkit]: carousel-fluid-sweep-webkit:check",
      "  progress-updates [chromium firefox webkit]: ssr-progress-first-frame:check",
      "  timepicker-scroll [chromium firefox webkit]: timepicker-scroll:check",
      "  components-b [chromium webkit]: consumer:check tabs:check drawer:check drawer-focus:check select:check rtl:check progress:check dialog-afteropen:check switch-transition:check bottom-sheet-focus:check snackbar-conformance:check",
      "  navigation-rail [chromium webkit]: navigation-rail-pressed-state:check",
      "  select-opening-keys [chromium firefox webkit]: select-pressed-state:check select-check-dense:check",
      "  tooltip-hide-delay [chromium webkit]: tooltip-zoom:check tooltip:check",
      "  slider [chromium webkit]: slider:check",
      "  menu-deferred [chromium webkit]: menu-deferred:check menu-container-space:check",
      "  menu-item-checked [chromium]: menu-item-checked:check",
      "  menu-focus-ring [chromium webkit]: menu-focus-ring:check",
      "  menu-drifts [chromium webkit]: menu-drifts:check menu-role-name:check menu-opening-focus:check menu-dense-padding:check",
      "  fab-menu-ripple [chromium]: fab-menu-ripple:check",
      "  fab-menu-position [chromium]: fab-menu-position:check",
      "  fab-menu-items [chromium webkit]: fab-menu-items:check",
      "  app-bar-conformance [chromium firefox webkit]: app-bar-conformance:check app-bar-actions:check top-app-bar:check app-bar-flexible:check",
      "  material-compat [chromium webkit]: material-compat:check",
      "  closed-surfaces [chromium firefox webkit]: closed-surfaces:check",
      "  divider-sheet-conformance [chromium]: divider-sheet-conformance:check",
      "  search-input-focus [chromium firefox webkit]: search-pressed-state:check",
      "  search-zoom [chromium firefox webkit]: search-zoom:check",
      "  zoom-shadow [chromium firefox webkit]: zoom-shadow:check",
      "  ripple-zoom [chromium firefox webkit]: ripple-zoom:check",
      "  datepicker-menu-buttons [chromium firefox webkit]: datepicker-menu-buttons:check",
      "  conformance-matrix [chromium firefox webkit]: matrix:check matrix:variants:check",
      "  toolbar-collapse-label [chromium firefox webkit]: toolbar-vibrant-selected-button:check",
      "  button-profile [chromium]: button-profile:check",
      "  forced-colors-buttons [chromium firefox webkit]: forced-colors-buttons:check",
      "  forced-colors-edges [chromium firefox webkit]: forced-colors-edges:check checkbox-selected-outline:check",
      "  listbox [chromium firefox webkit]: listbox:check",
      "  scaffold-a [chromium firefox webkit]: scaffold:check",
      "  scaffold-b [chromium firefox webkit]: scaffold-adapters:check",
      "  segmented-button [chromium webkit]: segmented-button:check",
      "  timepicker-element-motion [chromium firefox webkit]: timepicker-input-focus-border:check",
      "  upgrade-focus [chromium firefox webkit]: upgrade-focus:check upgrade-checked-state:check upgrade-text-state:check",
      "  card-state-layers [chromium webkit]: card-state-layers:check card-actions-gap:check",
      "  styles [chromium]: preupgrade:check tokens:check tokens:catalogue-browser:check theme-roles:check spring-tokens:check base-elements:check typescale-consumers:check",
      "  ssr-a [chromium]: ssr:check:a",
      "  ssr-b [firefox webkit]: ssr:check:b",
      "  ssr-upgrade [chromium webkit]: ssr-upgrade:check",
      "  layout-count [chromium]: layout-count:check",
      "",
    ].join("\n");
    expect(cli("src/components/carousel/engine/core.ts\n")).toBe(expected);
    expect(cli("src/components/carousel/engine/core.ts\n", ["--json"]).startsWith('{"picks":')).toBe(true);
  });
});
