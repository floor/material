import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { classifyReleasePr, isHotPath, isPackageJsonVersionOnly, parseSemver } from "../../scripts/release-scope";
import { checkExercises, collectHotPathImporters, componentFolders, componentImports, elementIndex, GROUPS, NO_CHECK_OF_ITS_OWN, select } from "../../scripts/ci-checks";
import { entries as conformanceEntries } from "../../scripts/conformance/entries";
import { checkPublishJobs, verifyPrTestedTreeRun } from "../../scripts/main-ci-proof";

describe("release-scope (release PR into main)", () => {
  test("parses semver versions cleanly", () => {
    expect(parseSemver("3.20.2")).toEqual({ major: 3, minor: 20, patch: 2 });
    expect(parseSemver("3.21.0-next.4")).toEqual({ major: 3, minor: 21, patch: 0 });
    expect(parseSemver("invalid")).toBeNull();
    expect(parseSemver(null)).toBeNull();
  });

  test("detects version-only package.json changes", () => {
    expect(isPackageJsonVersionOnly({ name: "material", version: "3.20.2" }, { name: "material", version: "3.20.3" })).toBe(true);
    expect(isPackageJsonVersionOnly({ name: "material", version: "3.20.2", exports: {} }, { name: "material", version: "3.20.3", exports: { ".": "./a" } })).toBe(false);
    expect(isPackageJsonVersionOnly(null, { version: "3.20.3" })).toBe(false);
  });

  test("identifies hot paths (src/core, src/elements, src/theme, src/styles)", () => {
    expect(isHotPath("src/core/dom.ts")).toBe(true);
    expect(isHotPath("src/elements/define.ts")).toBe(true);
    expect(isHotPath("src/theme/index.ts")).toBe(true);
    expect(isHotPath("src/styles/main.scss")).toBe(true);
    expect(isHotPath("src/components/button/button.ts")).toBe(false);
  });

  test("minor release runs full set plus speed readings", () => {
    const res = classifyReleasePr({
      files: ["package.json", "CHANGELOG.md", "src/components/button/button.ts"],
      oldVersion: "3.20.2",
      newVersion: "3.21.0",
      packageJsonVersionOnly: true,
    });
    expect(res.releaseType).toBe("minor");
    expect(res.runAll).toBe(true);
    expect(res.speedReadings).toBe(true);
    expect(res.docsOnly).toBe(false);
  });

  test("patch release on a component runs changed closure without speed readings", async () => {
    const res = classifyReleasePr({
      files: ["package.json", "CHANGELOG.md", "src/components/snackbar/snackbar.ts"],
      oldVersion: "3.20.2",
      newVersion: "3.20.3",
      packageJsonVersionOnly: true,
    });
    expect(res.releaseType).toBe("patch");
    expect(res.hotPath).toBe(false);
    expect(res.speedReadings).toBe(false);
    expect(res.runAll).toBe(false);
    expect(res.docsOnly).toBe(false);

    const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const imports = await componentImports(components);
    const selection = select({
      files: ["package.json", "CHANGELOG.md", "src/components/snackbar/snackbar.ts"],
      event: "pull_request",
      base: "main",
      fastTier: false,
      releaseType: "patch",
      packageJsonVersionOnly: true,
      components,
      scripts,
      imports,
    });
    expect(selection.full).toBe(false);
    expect(selection.checks).toContain("snackbar-conformance:check");
    expect(selection.matrix.find(({ checks }) => checks.includes("snackbar-conformance:check"))?.browsers).toBe("chromium webkit");
    expect(selection.checks.length).toBeLessThan(30);
  });

  test("patch release on a hot path keeps scoped checks and runs speed readings", () => {
    for (const file of ["src/core/dom.ts", "src/elements/define.ts", "src/theme/index.ts", "src/styles/abstract/_mixins.scss"]) {
      const res = classifyReleasePr({
        files: ["package.json", "CHANGELOG.md", file],
        oldVersion: "3.20.2",
        newVersion: "3.20.3",
        packageJsonVersionOnly: true,
      });
      expect(res.releaseType).toBe("patch");
      expect(res.hotPath).toBe(true);
      expect(res.speedReadings).toBe(true);
      expect(res.runAll).toBe(false);
      expect(res.reason).toContain("dependent checks + speed readings");
    }
  });

  test("docs-only or changelog-only release takes static checks only", async () => {
    const res = classifyReleasePr({
      files: ["package.json", "CHANGELOG.md", ".changes/docs.md", "docs/guides/theme.md"],
      oldVersion: "3.20.2",
      newVersion: "3.20.3",
      packageJsonVersionOnly: true,
    });
    expect(res.releaseType).toBe("docs");
    expect(res.docsOnly).toBe(true);
    expect(res.runAll).toBe(false);
    expect(res.speedReadings).toBe(false);

    const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const imports = await componentImports(components);
    const selection = select({
      files: ["package.json", "CHANGELOG.md", "docs/guides/theme.md"],
      event: "pull_request",
      base: "main",
      fastTier: false,
      releaseType: "docs",
      packageJsonVersionOnly: true,
      components,
      scripts,
      imports,
    });
    expect(selection.full).toBe(false);
    expect(selection.checks).toEqual([]);
    expect(selection.matrix).toEqual([]);
  });

  test("README.md or non-version package.json changes are not docs-only", () => {
    expect(classifyReleasePr({
      files: ["package.json", "README.md"],
      oldVersion: "3.20.2",
      newVersion: "3.20.3",
      packageJsonVersionOnly: true,
    }).releaseType).toBe("patch");

    expect(classifyReleasePr({
      files: ["package.json", "CHANGELOG.md"],
      oldVersion: "3.20.2",
      newVersion: "3.20.3",
      packageJsonVersionOnly: false,
    }).releaseType).toBe("patch");
  });

  test("patches on shared source and Sass partials run their dependent checks", async () => {
    const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const imports = await componentImports(components);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    for (const [file, check] of [
      ["src/core/shapes/material.ts", "ssr-progress-first-frame:check"],
      ["src/core/dom/create.ts", "core:check"],
      ["src/styles/abstract/chips/_assist.scss", "chip-expressive:check"],
    ] as const) {
      const selection = select({
        files: ["package.json", "CHANGELOG.md", file],
        base: "main",
        releaseType: "patch",
        packageJsonVersionOnly: true,
        components,
        scripts,
        imports,
        elements,
        hotPathImporters,
      });
      expect(selection.full, file).toBe(false);
      expect(selection.checks, file).toContain(check);
      expect(selection.checks.length, file).toBeLessThan(GROUPS.flatMap((group) => group.checks).length);
    }
  });

  test("unmapped shared inputs and unowned components widen to the full check set by dependency", async () => {
    const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const imports = await componentImports(components);
    const exercises = await checkExercises(scripts, components, elements);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    const totalChecks = GROUPS.flatMap((group) => group.checks).length;

    for (const file of ["bun.lock", "scripts/build.ts", "tsconfig.json", "src/core/index.ts", "package.json", "src/styles/elements/_removed.scss", "unmapped.js"]) {
      const selection = select({
        files: [file],
        base: "main",
        releaseType: "patch",
        components,
        scripts,
        imports,
        elements,
        exercises,
        hotPathImporters,
      });
      expect(selection.full, file).toBe(true);
      expect(selection.checks.length, file).toBe(totalChecks);
      expect(selection.reason, file).toContain(file);
      expect(selection.reason, file).toContain(`every check depends on ${file}`);
      for (const expected of [
        "button-part-position:check",
        "chip-expressive:check",
        "theme-root-scope:check",
        "theme-roles:check",
        "theme-origins:check",
        "theme-runtime:check",
        "surface-tint-role:check",
        "contrast-emit:check",
        "matrix:check",
      ]) {
        expect(selection.checks, `${file} -> ${expected}`).toContain(expected);
      }
    }

    // Every other patch runs only its derived dependents: badge (no check of
    // its own) runs its importers' checks and the checks that load it, never
    // full; _vibrant.scss runs theme consumers plus derived theme checks, never
    // full; button stays scoped.
    const badgeSelection = select({
      files: ["src/components/badge/badge.ts"],
      base: "main",
      releaseType: "patch",
      components,
      scripts,
      imports,
      elements,
      exercises,
      hotPathImporters,
    });
    expect(badgeSelection.full).toBe(false);
    expect(badgeSelection.checks.length).toBeLessThan(totalChecks);
    for (const check of ["tabs:check", "matrix:check", "elements:check:a", "elements:check:b", "shadow-styles:check", "preupgrade:check", "core:check"]) {
      expect(badgeSelection.checks, `badge -> ${check}`).toContain(check);
    }

    // Pyramus's closure cases stay derived (full: false), never 256.
    for (const file of [
      "src/styles/themes/_vibrant.scss",
      "src/theme/index.ts",
      "src/elements/index.ts",
      "scripts/generate-themes.ts",
      "src/core/dom/create.ts",
    ]) {
      const s = select({
        files: [file],
        base: "main",
        releaseType: "patch",
        components,
        scripts,
        imports,
        elements,
        exercises,
        hotPathImporters,
      });
      expect(s.full, file).toBe(false);
      expect(s.checks.length, file).toBeLessThan(totalChecks);
    }

    const vibrantSelection = select({
      files: ["src/styles/themes/_vibrant.scss"],
      base: "main",
      releaseType: "patch",
      components,
      scripts,
      imports,
      elements,
      exercises,
      hotPathImporters,
    });
    expect(vibrantSelection.full).toBe(false);
    expect(vibrantSelection.checks.length).toBeLessThan(totalChecks);
    for (const themeCheck of ["theme-root-scope:check", "theme-roles:check", "theme-origins:check", "theme-runtime:check", "surface-tint-role:check", "contrast-emit:check", "tokens:check", "matrix:check", "matrix:variants:check"]) {
      expect(vibrantSelection.checks, `_vibrant.scss -> ${themeCheck}`).toContain(themeCheck);
    }

    const baselineSelection = select({
      files: ["src/styles/themes/_baseline.scss"],
      base: "main",
      releaseType: "patch",
      components,
      scripts,
      imports,
      elements,
      exercises,
      hotPathImporters,
    });
    expect(baselineSelection.full).toBe(false);
    expect(baselineSelection.checks.length).toBeLessThan(totalChecks);
    expect(baselineSelection.checks).toContain("base-lite:check");
    expect(baselineSelection.checks).toContain("readme-browser:check");

    // Runnable markdown fences only (not README prose): SSR and badge patches
    // must not pull in readme-browser:check through prose mentions.
    expect(badgeSelection.checks).not.toContain("readme-browser:check");

    const buttonSelection = select({
      files: ["src/components/button/button.ts"],
      base: "main",
      releaseType: "patch",
      components,
      scripts,
      imports,
      elements,
      exercises,
      hotPathImporters,
    });
    expect(buttonSelection.full).toBe(false);
    expect(buttonSelection.checks.length).toBeLessThan(totalChecks);
    expect(buttonSelection.checks).toContain("button-part-position:check");
    expect(buttonSelection.checks).toContain("matrix:check");
    expect(buttonSelection.checks).toContain("matrix:variants:check");

    // Every component with a module under scripts/conformance/ carries matrix:check
    // and matrix:variants:check when reached in a patch closure, and
    // NO_CHECK_OF_ITS_OWN is derived per entry.
    expect(NO_CHECK_OF_ITS_OWN).toEqual(["badge"]);
    let conformanceMapped = 0;
    for (const checks of hotPathImporters.componentChecks.values()) {
      if (checks.has("matrix:check") && checks.has("matrix:variants:check")) conformanceMapped++;
    }
    expect(conformanceMapped).toBe(conformanceEntries.size);

    // src/ssr changes derive every component check whose script (or transitive
    // import inside scripts/) reads src/ssr, dist/ssr, or material/ssr.
    const ssrSelection = select({
      files: ["src/ssr/render-element.ts"],
      base: "main",
      releaseType: "patch",
      components,
      scripts,
      imports,
      elements,
      exercises,
      hotPathImporters,
    });
    expect(ssrSelection.full).toBe(false);
    expect(ssrSelection.checks.length).toBeGreaterThan(54);
    expect(ssrSelection.checks).not.toContain("readme-browser:check");
    for (const check of [
      "ssr:check:a", "ssr:check:b",
      "tabs:check", "dialog-afteropen:check", "scaffold-adapters:check",
      "typescale-consumers:check", "core:check", "card-actions-gap:check",
      "menu-opening-focus:check", "menu-dense-padding:check",
      "elements:check:a", "elements:check:b",
      "fab-menu-items:check", "menu-deferred:check", "preupgrade:check",
      "tabs-scrollable:check", "progress-hebrew-rtl:check",
    ]) {
      expect(ssrSelection.checks, `src/ssr -> ${check}`).toContain(check);
    }

    // Floor tests per derivation so none can go silently empty when scripts move.
    expect(hotPathImporters.derived.theme.size).toBeGreaterThanOrEqual(115);
    expect(hotPathImporters.derived.ssr.size).toBeGreaterThanOrEqual(64);
    expect(hotPathImporters.derived.badge.size).toBeGreaterThanOrEqual(85);
    expect(hotPathImporters.derived.theme.has("theme-documents:check")).toBe(false);
  });

  test("theme generator inputs reach components that consume the theme tokens", async () => {
    const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const imports = await componentImports(components);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    for (const file of [
      "scripts/generate-themes.ts",
      "src/theme/vendor/dynamiccolor/material_dynamic_colors.js",
      "src/theme/vendor/dynamiccolor/color_spec_2021.js",
    ]) {
      const selection = select({
        files: [file],
        base: "main",
        releaseType: "patch",
        components,
        scripts,
        imports,
        elements,
        hotPathImporters,
      });
      expect([...(hotPathImporters.components.get(file) ?? [])], file).toContain("button");
      expect([...(hotPathImporters.components.get(file) ?? [])], file).toContain("chips");
      expect(selection.full, file).toBe(false);
      expect(selection.reason, file).not.toContain("unresolved");
      expect(selection.checks, file).toContain("button-part-position:check");
      expect(selection.checks, file).toContain("chip-expressive:check");
      expect(selection.checks, file).toContain("theme-runtime:check");
    }
  });

  test("shared entry points reach the components and browser checks that consume them", async () => {
    const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const imports = await componentImports(components);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    for (const [file, expectedChecks] of [
      ["src/theme/index.ts", ["theme-documents:check", "theme-runtime:check", "theme-root-scope:check", "theme-roles:check", "theme-origins:check", "surface-tint-role:check", "contrast-emit:check", "tokens:check", "matrix:check", "matrix:variants:check"]],
      ["src/elements/index.ts", ["ssr:check:a", "ssr:check:b", "react:check", "svelte:check"]],
      ["src/styles/themes/_vibrant.scss", ["theme-documents:check", "button-part-position:check", "theme-root-scope:check", "theme-roles:check", "theme-origins:check", "surface-tint-role:check", "contrast-emit:check", "tokens:check", "matrix:check", "matrix:variants:check"]],
    ] as const) {
      const selection = select({
        files: [file],
        base: "main",
        releaseType: "patch",
        components,
        scripts,
        imports,
        elements,
        hotPathImporters,
      });
      expect([...(hotPathImporters.components.get(file) ?? [])], file).toContain("progress");
      expect(selection.reason, file).not.toContain("unresolved");
      expect(selection.full, file).toBe(false);
      for (const check of expectedChecks) expect(selection.checks, file).toContain(check);
    }
    const vibrantChecks = hotPathImporters.checks.get("src/styles/themes/_vibrant.scss");
    expect(vibrantChecks?.has("theme-root-scope:check")).toBe(true);
    expect(vibrantChecks?.has("theme-roles:check")).toBe(true);
    expect(vibrantChecks?.has("theme-origins:check")).toBe(true);
    expect(vibrantChecks?.has("surface-tint-role:check")).toBe(true);
    expect(vibrantChecks?.has("contrast-emit:check")).toBe(true);
    expect(vibrantChecks?.has("theme-runtime:check")).toBe(true);
    // theme-documents:check uses synthetic tokens and never loads theme Sass/CSS.
    expect(vibrantChecks?.has("theme-documents:check")).toBe(false);
  });

  test("version decides first: minor bump with only CHANGELOG and package.json is still minor", () => {
    const res = classifyReleasePr({
      files: ["package.json", "CHANGELOG.md"],
      oldVersion: "3.20.2",
      newVersion: "3.21.0",
      packageJsonVersionOnly: true,
    });
    expect(res.releaseType).toBe("minor");
    expect(res.runAll).toBe(true);
    expect(res.speedReadings).toBe(true);
    expect(res.docsOnly).toBe(false);
  });

  for (const [file, owners, expectedChecks] of [
    ["src/styles/elements/_index.scss", ["button", "snackbar", "chips"], ["button-part-position:check", "chip-expressive:check"]],
    ["src/styles/elements/_button.scss", ["button"], ["button-part-position:check"]],
  ] as const) {
    test(`patch release on ${file} selects its closure with the checks' configured engines`, async () => {
      const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
      const components = await componentFolders();
      const elements = await elementIndex(components);
      const imports = await componentImports(components);
      const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
      const selection = select({
        files: ["package.json", "CHANGELOG.md", file],
        base: "main",
        releaseType: "patch",
        packageJsonVersionOnly: true,
        components,
        scripts,
        imports,
        elements,
        hotPathImporters,
      });
      expect(selection.full).toBe(false);
      const actualOwners = hotPathImporters.components.get(file) ?? new Set();
      for (const owner of owners) expect(actualOwners.has(owner)).toBe(true);
      for (const check of expectedChecks) expect(selection.checks).toContain(check);
      expect(selection.checks).toContain("preupgrade:check");
      expect(selection.checks).toContain("matrix:check");
      if (owners.length === 1) {
        expect([...actualOwners]).toEqual([...owners]);
        expect(selection.checks).not.toContain("chip-expressive:check");
      } else {
        expect(actualOwners.has("ripple")).toBe(false);
      }
      for (const group of selection.matrix) {
        expect(group.browsers).toBe(GROUPS.find(({ group: name }) => name === group.group)?.browsers);
      }
    });
  }

  test("element stylesheet ownership follows real component references", async () => {
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    for (const [file, component] of [
      ["src/styles/elements/_button.scss", "button"],
      ["src/styles/elements/_snackbar.scss", "snackbar"],
      ["src/styles/elements/_navigation-drawer.scss", "drawer"],
      ["src/styles/elements/_app-bar.scss", "top-app-bar"],
      ["src/styles/elements/_app-bars.scss", "top-app-bar"],
      ["src/styles/elements/_select.scss", "select"],
      ["src/styles/elements/_shared-drawer.scss", "drawer"],
      ["src/styles/elements/_shared-app-bar.scss", "top-app-bar"],
    ] as const) {
      expect([...(hotPathImporters.components.get(file) ?? [])], file).toContain(component);
    }
  });

  test("every element stylesheet patch keeps the pre-upgrade check without a full run", async () => {
    const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const imports = await componentImports(components);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    const files = readdirSync("src/styles/elements").filter((entry) => entry.endsWith(".scss"));
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const file = `src/styles/elements/${name}`;
      const selection = select({
        files: ["package.json", "CHANGELOG.md", file],
        base: "main",
        releaseType: "patch",
        packageJsonVersionOnly: true,
        components,
        scripts,
        imports,
        elements,
        hotPathImporters,
      });
      expect(selection.full, file).toBe(false);
      expect(selection.checks, file).toContain("preupgrade:check");
    }
  });

  test("meta.load-css with a literal argument is a Sass import edge in the hot-path graph", async () => {
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    const importers = hotPathImporters.components.get("src/styles/components/_scroll-field.scss");
    expect([...(importers ?? [])].sort()).toEqual(["scroll-field", "timepicker"]);
  });

  test("main-ci-proof accepts scoped patch and docs receipts for patch tags, and rejects them on minor tags", async () => {
    const baseSha = "1".repeat(40);
    const headSha = "2".repeat(40);
    const mergeSha = "3".repeat(40);
    const treeSha = "4".repeat(40);
    const pull = {
      number: 999,
      merged_at: "2026-12-20T12:00:00Z",
      base: { ref: "main", repo: { id: 1 } },
      head: { sha: headSha, ref: "release/3.20.3", repo: { id: 1 } },
    };
    const makeEvidence = (scope: "patch" | "docs", jobs: { name: string; conclusion: string | null }[]) => ({
      api: async <T>(path: string): Promise<T> => {
        if (path.includes("/runs?")) {
          return {
            workflow_runs: [{
              id: 500, event: "pull_request", path: ".github/workflows/ci.yml",
              status: "completed", conclusion: "success", head_sha: headSha, head_branch: "release/3.20.3",
              head_repository: { id: 1 }, repository: { id: 1 }, updated_at: "2026-12-20T11:55:00Z",
            }],
          } as T;
        }
        return { sha: mergeSha, tree: { sha: treeSha }, parents: [{ sha: baseSha }, { sha: headSha }] } as T;
      },
      jobs: async () => jobs,
      receipt: async () => ({
        run: 500, pull: 999, head: headSha, merge: mergeSha, body: "hash",
        sizeTag: "v3.20.2", sizeBase: baseSha, scope,
      }),
    });

    const patchJobs = [
      { name: "static", conclusion: "success" },
      { name: "build", conclusion: "success" },
      { name: "package", conclusion: "success" },
      { name: "browser (snackbar)", conclusion: "success" },
      { name: "comparators", conclusion: "skipped" },
      { name: "ci-ok", conclusion: "success" },
    ];
    expect(checkPublishJobs(patchJobs, "patch")).toEqual([]);
    expect((await verifyPrTestedTreeRun("repos/floor/material", pull, baseSha, treeSha, makeEvidence("patch", patchJobs), "v3.20.3")).ok).toBe(true);
    expect((await verifyPrTestedTreeRun("repos/floor/material", pull, baseSha, treeSha, makeEvidence("patch", patchJobs), "v3.21.0")).ok).toBe(false);

    const docsJobs = [
      { name: "static", conclusion: "success" },
      { name: "build", conclusion: "skipped" },
      { name: "package", conclusion: "skipped" },
      { name: "browser", conclusion: "skipped" },
      { name: "ci-ok", conclusion: "success" },
    ];
    expect(checkPublishJobs(docsJobs, "docs")).toEqual([]);
    expect((await verifyPrTestedTreeRun("repos/floor/material", pull, baseSha, treeSha, makeEvidence("docs", docsJobs), "v3.20.3")).ok).toBe(true);
    expect((await verifyPrTestedTreeRun("repos/floor/material", pull, baseSha, treeSha, makeEvidence("docs", docsJobs), "v3.21.0")).ok).toBe(false);
  });

  test("full-ci label overrides patch and docs scoping to full set + speed readings", () => {
    const res = classifyReleasePr({
      files: ["package.json", "CHANGELOG.md"],
      oldVersion: "3.20.2",
      newVersion: "3.20.3",
      packageJsonVersionOnly: true,
      labels: ["full-ci"],
    });
    expect(res.releaseType).toBe("minor");
    expect(res.runAll).toBe(true);
    expect(res.speedReadings).toBe(true);
  });
});
