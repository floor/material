import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { classifyReleasePr, isHotPath, isPackageJsonVersionOnly, parseSemver } from "../../scripts/release-scope";
import { collectHotPathImporters, componentFolders, componentImports, elementIndex, GROUPS, NO_CHECK_OF_ITS_OWN, select } from "../../scripts/ci-checks";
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
    expect(selection.checks.length).toBeLessThan(30);
  });

  test("patch release on a hot path runs changed closure plus speed readings", () => {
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

  test("patch release on a hot path narrows to dependent components' closure instead of full 256", async () => {
    const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const imports = await componentImports(components);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    // Narrow src/core/ file (used by a subset of components with browser checks).
    const selection = select({
      files: ["package.json", "CHANGELOG.md", "src/core/shapes/material.ts"],
      event: "pull_request",
      base: "main",
      fastTier: false,
      releaseType: "patch",
      packageJsonVersionOnly: true,
      hotPathImporters,
      components,
      scripts,
      imports,
      elements,
    });
    expect(selection.full).toBe(false);
    expect(selection.checks.length).toBeGreaterThan(0);
    expect(selection.checks.length).toBeLessThan(30);

    // Universal src/core/ file (imported by components without their own browser check) fails closed to full.
    const universal = select({
      files: ["package.json", "CHANGELOG.md", "src/core/dom/create.ts"],
      event: "pull_request",
      base: "main",
      fastTier: false,
      releaseType: "patch",
      packageJsonVersionOnly: true,
      hotPathImporters,
      components,
      scripts,
      imports,
      elements,
    });
    expect(universal.full).toBe(true);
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

  test("patch release on a style partial picks dependent components in three engines", async () => {
    const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const imports = await componentImports(components);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    const selection = select({
      files: ["package.json", "CHANGELOG.md", "src/styles/abstract/chips/_assist.scss"],
      event: "pull_request",
      base: "main",
      fastTier: false,
      releaseType: "patch",
      packageJsonVersionOnly: true,
      hotPathImporters,
      components,
      scripts,
      imports,
      elements,
    });
    expect(selection.full).toBe(false);
    expect(selection.checks.length).toBeGreaterThan(0);
    expect(selection.checks.length).toBeLessThan(40);
    expect(selection.matrix.some((g) => g.browsers.includes("firefox") && g.browsers.includes("webkit"))).toBe(true);
  });

  test("patch release on an element partial maps to its component and runs in three engines", async () => {
    const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const imports = await componentImports(components);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    for (const [file, component, expectedCheck] of [
      ["src/styles/elements/_button.scss", "button", "button-part-position:check"],
      ["src/styles/elements/_snackbar.scss", "snackbar", "snackbar-conformance:check"],
    ] as const) {
      expect([...(hotPathImporters.get(file) ?? [])]).toContain(component);
      const selection = select({
        files: ["package.json", "CHANGELOG.md", file],
        event: "pull_request",
        base: "main",
        fastTier: false,
        releaseType: "patch",
        packageJsonVersionOnly: true,
        hotPathImporters,
        components,
        scripts,
        imports,
        elements,
      });
      expect(selection.full, file).toBe(false);
      expect(selection.checks, file).toContain(expectedCheck);
      expect(
        selection.matrix.some((group) => ["chromium", "firefox", "webkit"].every((browser) => group.browsers.split(" ").includes(browser))),
        `${file} runs in three engines`,
      ).toBe(true);
    }
  });

  test("element stylesheets whose names differ from component folders map through real references", async () => {
    const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const imports = await componentImports(components);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    for (const [file, component, expectedCheck] of [
      ["src/styles/elements/_navigation-drawer.scss", "drawer", "drawer:check"],
      ["src/styles/elements/_app-bar.scss", "top-app-bar", "top-app-bar:check"],
      ["src/styles/elements/_app-bars.scss", "top-app-bar", "top-app-bar:check"],
      ["src/styles/elements/_select.scss", "select", "select:check"],
      ["src/styles/elements/_shared-drawer.scss", "drawer", "drawer:check"],
      ["src/styles/elements/_shared-app-bar.scss", "top-app-bar", "top-app-bar:check"],
    ] as const) {
      expect([...(hotPathImporters.get(file) ?? [])].sort(), file).toContain(component);
      const selection = select({
        files: ["package.json", "CHANGELOG.md", file],
        event: "pull_request",
        base: "main",
        fastTier: false,
        releaseType: "patch",
        packageJsonVersionOnly: true,
        hotPathImporters,
        components,
        scripts,
        imports,
        elements,
      });
      expect(selection.full, file).toBe(false);
      expect(selection.checks, file).toContain(expectedCheck);
      expect(
        selection.matrix.some((group) => ["chromium", "firefox", "webkit"].every((browser) => group.browsers.split(" ").includes(browser))),
        `${file} runs in three engines`,
      ).toBe(true);
    }
  });

  test("every element stylesheet maps to a component check or the wide styles set in three engines", async () => {
    const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const imports = await componentImports(components);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    const styles = GROUPS.find((group) => group.group === "styles")!;
    const styleChecks = new Set(styles.checks);
    const files = readdirSync("src/styles/elements").filter((entry) => entry.endsWith(".scss"));
    expect(files.length).toBeGreaterThan(0);
    for (const name of files) {
      const file = `src/styles/elements/${name}`;
      const selection = select({
        files: ["package.json", "CHANGELOG.md", file],
        event: "pull_request",
        base: "main",
        fastTier: false,
        releaseType: "patch",
        packageJsonVersionOnly: true,
        hotPathImporters,
        components,
        scripts,
        imports,
        elements,
      });
      const closure = hotPathImporters.get(file);
      const mapped = closure !== undefined && closure.size > 0 && closure.size < components.size;
      if (mapped) {
        // A closure that reaches a component with no check of its own runs
        // the full matrix (badge, and _config which every element imports).
        if (selection.full) {
          expect(
            [...closure].some((component) => NO_CHECK_OF_ITS_OWN.includes(component)),
            `${file} runs the full matrix only through a component with no check of its own`,
          ).toBe(true);
          continue;
        }
        expect(
          selection.checks.some((check) => !styleChecks.has(check)),
          `${file} maps to ${[...closure].sort().join(", ")} and picks at least one component check`,
        ).toBe(true);
        expect(
          selection.matrix.some((group) => ["chromium", "firefox", "webkit"].every((browser) => group.browsers.split(" ").includes(browser))),
          `${file} runs in three engines`,
        ).toBe(true);
      } else {
        expect(selection.full, `${file} is unmapped and stays out of the full matrix`).toBe(false);
        expect(selection.checks.slice().sort(), `${file} is unmapped and picks the wide styles set`).toEqual([...styles.checks].sort());
        const stylesGroup = selection.matrix.find((group) => group.group === "styles");
        expect(stylesGroup?.browsers, `${file} wide styles run in three engines`).toBe("chromium firefox webkit");
      }
    }
  });

  test("meta.load-css with a literal argument is a Sass import edge in the hot-path graph", async () => {
    const components = await componentFolders();
    const elements = await elementIndex(components);
    const hotPathImporters = collectHotPathImporters(process.cwd(), components, elements);
    const importers = hotPathImporters.get("src/styles/components/_scroll-field.scss");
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
