// test/build/guard-checks.test.ts
//
// Verifies scripts/guard-checks.ts: always-on checks (with build first),
// ci-checks fast-tier and components-built-on selection, shared pre-upgrade
// inputs -> every *-server:check and *-adapters:check, matrix-inputs ->
// matrix:provenance and matrix:check, stylesheet checks, and both real
// regression diffs (#949 app-bar pre-upgrade and the menu SSR RTL fix).
import { describe, expect, test } from "bun:test";
import { componentFolders, componentImports } from "../../scripts/ci-checks";
import { collectMatrixInputPaths, formatGuardChecks, selectGuardChecks } from "../../scripts/guard-checks";

const root = process.cwd();
const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
const components = await componentFolders();
const imports = await componentImports(components);
const matrixInputs = await collectMatrixInputPaths(root);

const pick = (files: readonly string[]) =>
  selectGuardChecks({ files, components, scripts, imports, matrixInputs });

const namesOf = (files: readonly string[]) => pick(files).map((entry) => entry.check);

const byName = (files: readonly string[]) => new Map(pick(files).map((entry) => [entry.check, entry.reasons]));

describe("scripts/guard-checks.ts", () => {
  test("always puts build first and includes the core gates on a docs-only diff", () => {
    const selected = pick(["AGENTS.md"]);
    const names = selected.map((e) => e.check);
    expect(names).toEqual([
      "build",
      "lint",
      "ts:check",
      "tooling:check",
      "ids:check",
      "public-names:check",
      "bun test test/build",
    ]);
    expect(selected[0]!.reasons[0]).toContain("first");
  });

  test("#949 pre-upgrade stylesheet diff selects every *-server:check, *-adapters:check, and stylesheet checks", () => {
    const files = [
      "scripts/build-styles.ts",
      "src/styles/elements/_app-bar.scss",
      "src/styles/elements/_bottom-app-bar.scss",
      "src/styles/elements/_index.scss",
      "src/styles/elements/_shared-app-bar.scss",
      "src/styles/elements/_top-app-bar.scss",
    ];
    const selected = byName(files);
    const expectedServerAndAdapters = Object.keys(scripts)
      .filter((k) => k.endsWith("-server:check") || k.endsWith("-adapters:check"))
      .sort();
    expect(expectedServerAndAdapters).toContain("scaffold-server:check");
    expect(expectedServerAndAdapters).toContain("scaffold-adapters:check");
    for (const check of expectedServerAndAdapters) {
      expect(selected.has(check), `missing ${check}`).toBe(true);
      expect(selected.get(check)!.some((r) => r.startsWith("shared pre-upgrade input"))).toBe(true);
    }
    for (const check of ["bun test test/styles", "styles-package:check", "combined-stylesheet-pins:check"]) {
      expect(selected.has(check), `missing ${check}`).toBe(true);
      expect(selected.get(check)!.some((r) => r.startsWith("stylesheet change"))).toBe(true);
    }
    expect(selected.has("matrix:provenance")).toBe(true);
    expect(selected.has("matrix:check")).toBe(true);
  });

  test("combined pre-upgrade sheet src/styles/_preupgrade.scss selects every *-server:check and *-adapters:check", () => {
    const selected = byName(["src/styles/_preupgrade.scss"]);
    expect(selected.get("scaffold-server:check")?.some((r) => r.includes("_preupgrade.scss"))).toBe(true);
    expect(selected.get("scaffold-adapters:check")?.some((r) => r.includes("_preupgrade.scss"))).toBe(true);
    expect(selected.get("segmented-button-server:check")?.some((r) => r.includes("_preupgrade.scss"))).toBe(true);
    expect(selected.get("segmented-button-adapters:check")?.some((r) => r.includes("_preupgrade.scss"))).toBe(true);
  });

  test("menu SSR diff (src/ssr/menu.ts) selects matrix:provenance and matrix:check", () => {
    const files = [
      ".changes/menu-rtl-ssr-flip.md",
      "scripts/check-menu-visible-startup.ts",
      "scripts/fixtures/sass-config-baseline.json",
      "src/ssr/menu.ts",
    ];
    const selected = byName(files);
    expect(selected.has("matrix:provenance")).toBe(true);
    expect(selected.get("matrix:provenance")!.some((r) => r.includes("src/ssr/menu.ts"))).toBe(true);
    expect(selected.has("matrix:check")).toBe(true);
    expect(selected.get("matrix:check")!.some((r) => r.includes("src/ssr/menu.ts"))).toBe(true);
    expect(selected.has("bun test test/styles")).toBe(false);
    expect(selected.has("styles-package:check")).toBe(false);
    expect(selected.has("combined-stylesheet-pins:check")).toBe(false);
  });

  test("a component-only diff uses the fast tier and components-built-on rule without unrelated checks", () => {
    const names = namesOf(["src/components/slider/features/dom.ts"]);
    expect(names[0]).toBe("build");
    expect(names).toContain("slider:check");
    expect(names).toContain("core:check");
    expect(names).toContain("consumer:check");
    expect(names).toContain("matrix:provenance");
    expect(names).toContain("matrix:check");
    expect(names).not.toContain("carousel:check");
    expect(names).not.toContain("bun test test/styles");
  });

  test("a component stylesheet diff selects stylesheet checks without shared pre-upgrade fan-out", () => {
    const selected = byName(["src/styles/components/_slider.scss"]);
    expect(selected.has("slider:check")).toBe(true);
    expect(selected.has("bun test test/styles")).toBe(true);
    expect(selected.has("styles-package:check")).toBe(true);
    expect(selected.has("combined-stylesheet-pins:check")).toBe(true);
    expect(selected.has("matrix:provenance")).toBe(true);
    expect(selected.has("scaffold-server:check")).toBe(false);
  });

  test("CLI formats one deduplicated check per line with its reason on real commit ranges", () => {
    const hasCommit = (rev: string) =>
      Bun.spawnSync(["git", "cat-file", "-e", `${rev}^{commit}`], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;
    const ranges: Array<readonly [readonly string[], readonly string[]]> = [];
    if (hasCommit("5ab1e7739") && hasCommit("4db5bbe54")) {
      ranges.push([["5ab1e7739", "4db5bbe54"], ["build", "scaffold-server:check", "scaffold-adapters:check", "styles-package:check", "combined-stylesheet-pins:check"]]);
    }
    if (hasCommit("94bf48a44^") && hasCommit("94bf48a44")) {
      ranges.push([["94bf48a44^..94bf48a44"], ["build", "matrix:provenance", "matrix:check"]]);
    }
    if (ranges.length === 0) {
      ranges.push([["HEAD", "HEAD"], ["build", "lint", "ts:check", "tooling:check", "ids:check", "public-names:check", "bun test test/build"]]);
    }
    for (const [args, required] of ranges) {
      const child = Bun.spawnSync(["bun", "scripts/guard-checks.ts", ...args], { stdout: "pipe", stderr: "pipe" });
      expect(child.exitCode, child.stderr.toString()).toBe(0);
      const lines = child.stdout.toString().trim().split("\n");
      const checks = lines.map((line) => line.split("  # ")[0]!);
      expect(checks[0]).toBe("build");
      expect(new Set(checks).size).toBe(checks.length);
      for (const line of lines) expect(line).toContain("  # ");
      for (const req of required) expect(checks).toContain(req);
    }
    const formatted = formatGuardChecks(pick(["AGENTS.md"]));
    expect(formatted.split("\n")[0]).toBe("build  # always (first)");
  });
});
