import { describe, expect, test } from "bun:test";
import { classifyReleasePr, isHotPath, isPackageJsonVersionOnly, parseSemver } from "../../scripts/release-scope";
import { collectHotPathImporters, componentFolders, componentImports, elementIndex, select } from "../../scripts/ci-checks";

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
    // Pick a real src/core/ file imported by a proper subset of components.
    const narrowedEntry = [...hotPathImporters.entries()].find(
      ([file, comps]) => file.startsWith("src/core/") && comps.size > 0 && comps.size < components.size,
    );
    expect(narrowedEntry).toBeDefined();
    const [hotFile] = narrowedEntry!;
    const selection = select({
      files: ["package.json", "CHANGELOG.md", hotFile],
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
    expect(selection.checks.length).toBeLessThan(200);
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
