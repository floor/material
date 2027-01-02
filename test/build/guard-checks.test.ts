// test/build/guard-checks.test.ts
//
// Verifies scripts/guard-checks.ts: always-on checks (with build first),
// ci-checks fast-tier and components-built-on selection, shared pre-upgrade
// inputs -> every *-server:check and *-adapters:check, matrix-inputs ->
// matrix:provenance and matrix:check, stylesheet checks, standalone check
// scripts (package.json commands and workflow entries), and both real
// regression diffs (#949 app-bar pre-upgrade and the menu SSR RTL fix).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { checkExercises, checksOfScript, componentFolders, componentImports, elementIndex, hostGroups, SMOKE } from "../../scripts/ci-checks";
import { collectMatrixInputPaths, collectMatrixReadingTests, collectStyleImporters, coreSetChecks, diffCiChecks, diffPackageJson, formatGuardChecks, guardJobs, guardKind, guardPicks, matchingUnitTestTargets, matrixComponentsChanged, matrixReadingTestsAtGitRef, selectGuardChecks, STANDALONE_CHECK_SCRIPTS } from "../../scripts/guard-checks";

const root = process.cwd();
const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
const components = await componentFolders();
const elements = await elementIndex(components);
const imports = await componentImports(components);
const exercises = await checkExercises(scripts, components, elements);
const matrixInputs = await collectMatrixInputPaths(root);
const styleImporters = collectStyleImporters(root, components);
const testFiles = Bun.spawnSync(["git", "ls-files", "--", "test"], { stdout: "pipe", stderr: "pipe" })
  .stdout.toString().split("\n").filter((file) => /\.test\.tsx?$/.test(file));

const allManifests = (): Record<string, string> => Object.fromEntries(
  readdirSync("scripts/ci-checks").filter((name) => name.endsWith(".json")).sort()
    .map((name) => [name.slice(0, -".json".length), readFileSync(join("scripts/ci-checks", name), "utf8")]),
);

const pick = (files: readonly string[]) =>
  selectGuardChecks({
    files,
    components,
    scripts,
    imports,
    matrixInputs,
    styleImporters,
    testFiles,
  });

const expectCoreSet = (names: readonly string[]) => {
  for (const check of coreSetChecks()) expect(names).toContain(check);
  expect(names).not.toContain("carousel:check");
  expect(names).not.toContain("matrix:variants:check");
};

const namesOf = (files: readonly string[]) => pick(files).map((entry) => entry.check);

const byName = (files: readonly string[]) => new Map(pick(files).map((entry) => [entry.check, entry.reasons]));

const guardChecksCleanups = new Set<() => void>();
const cleanupGuardChecksCheckouts = (): void => {
  for (const cleanup of [...guardChecksCleanups]) cleanup();
};
const guardChecksSignalHandlers = new Map<string, () => void>();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  const handler = (): void => {
    cleanupGuardChecksCheckouts();
    for (const [name, registered] of guardChecksSignalHandlers) process.off(name, registered);
    process.kill(process.pid, signal);
  };
  guardChecksSignalHandlers.set(signal, handler);
  process.on(signal, handler);
}
process.once("exit", cleanupGuardChecksCheckouts);

/**
 * Owns one checkout for the CLI tests and their generated worktrees.
 * Keep setup and teardown outside the individual test time limits.
 */
const createGuardChecksCheckout = () => {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), "guard-checks-cli-")));
  const checkout = join(parent, basename(parent));
  const childTemp = join(parent, "child-temp");
  const git = (args: readonly string[]) =>
    Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe" });
  const ownWorktrees = (): string[] => {
    const listed = git(["worktree", "list", "--porcelain"]).stdout.toString();
    return listed.split("\n")
      .filter(line => line.startsWith("worktree "))
      .map(line => line.slice("worktree ".length))
      .filter(path => path === checkout || path.startsWith(`${checkout}/`))
      .sort((a, b) => b.length - a.length);
  };
  let cleaned = false;
  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    guardChecksCleanups.delete(cleanup);
    try {
      for (const path of ownWorktrees()) git(["worktree", "remove", "--force", path]);
    } finally {
      rmSync(parent, { recursive: true, force: true });
      for (const path of ownWorktrees()) git(["worktree", "remove", "--force", path]);
    }
  };
  guardChecksCleanups.add(cleanup);
  try {
    const added = git(["worktree", "add", "--detach", "--quiet", checkout, "HEAD"]);
    expect(added.exitCode, added.stderr.toString()).toBe(0);
    symlinkSync(join(root, "node_modules"), join(checkout, "node_modules"), "dir");
  } catch (error) {
    cleanup();
    throw error;
  }

  const prepare = (): void => {
    // Reusing the checkout must not reuse a child process's files, including
    // worktrees left behind when a child is killed.
    for (const path of ownWorktrees()) {
      if (path === checkout) continue;
      const removed = git(["worktree", "remove", "--force", path]);
      expect(removed.exitCode, removed.stderr.toString()).toBe(0);
    }
    const status = git(["-C", checkout, "status", "--porcelain", "--untracked-files=no"]);
    expect(status.exitCode, status.stderr.toString()).toBe(0);
    expect(status.stdout.toString()).toBe("");
    const cleanedFiles = git(["-C", checkout, "clean", "-fdx", "-e", "node_modules"]);
    expect(cleanedFiles.exitCode, cleanedFiles.stderr.toString()).toBe(0);
    rmSync(childTemp, { recursive: true, force: true });
    mkdirSync(childTemp);
  };

  return { cwd: checkout, env: { ...process.env, TMPDIR: childTemp, TEMP: childTemp, TMP: childTemp }, prepare, cleanup };
};

/** `scripts/check-*.ts` files a workflow runs. Comments and hashFiles mentions are not runs. */
const workflowInvokedCheckScripts = (repo: string): string[] => {
  const dir = join(repo, ".github", "workflows");
  const found = new Set<string>();
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".yml") && !name.endsWith(".yaml")) continue;
    for (const line of readFileSync(join(dir, name), "utf8").split("\n")) {
      if (/^\s*#/.test(line)) continue;
      for (const match of line.matchAll(/bun(?:\s+run)?\s+(?:"\$GITHUB_WORKSPACE\/)?(scripts\/check-[\w.-]+\.ts)/g)) {
        found.add(match[1]!);
      }
    }
  }
  return [...found].sort();
};

describe("scripts/guard-checks.ts", () => {
  test("always puts build first and includes the core gates on a docs-only diff", () => {
    const selected = pick(["AGENTS.md"]);
    const names = selected.map((e) => e.check);
    expect(names).toEqual([
      "build",
      "lint",
      "ts:check",
      "test:naming",
      "test:types",
      "tooling:check",
      "size:check",
      "ids:check",
      "public-names:check",
      "prefix:check",
      "commit-messages:check",
      "changelog:check",
      "bun test --isolate test/build",
      "bun run scripts/generate-adapters.ts --check",
    ]);
    expect(selected[0]!.reasons[0]).toContain("first");
  });

  test("a docs-only diff lists test:types and test:naming as always-on checks", () => {
    const selected = byName(["AGENTS.md"]);
    expect(selected.get("test:types") ?? [], "test:types always").toContain("always");
    expect(selected.get("test:naming") ?? [], "test:naming always").toContain("always");
    expect(selected.get("commit-messages:check") ?? [], "commit-messages:check always").toContain("always");
    expect(guardKind("bun run test:types")).toBe("static");
    expect(guardKind("bun run test:naming")).toBe("static");
    const base = "a".repeat(40);
    const head = "b".repeat(40);
    const [pickRow] = guardPicks([{ check: "commit-messages:check", reasons: ["always"] }], { base, branch: "next", head });
    expect(pickRow).toEqual({
      command: `bun run commit-messages:check ${base}`,
      kind: "static",
      reason: "always",
    });
    expect(guardKind(pickRow!.command)).toBe("static");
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
    for (const check of ["bun test --isolate test/styles", "styles-package:check", "combined-stylesheet-pins:check"]) {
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
    expect(selected.has("bun test --isolate test/styles")).toBe(false);
    expect(selected.has("styles-package:check")).toBe(true);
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
    expect(names).not.toContain("bun test --isolate test/styles");
  });

  test("a component stylesheet diff selects stylesheet checks without shared pre-upgrade fan-out", () => {
    const selected = byName(["src/styles/components/_slider.scss"]);
    expect(selected.has("slider:check")).toBe(true);
    expect(selected.has("bun test --isolate test/styles")).toBe(true);
    expect(selected.has("styles-package:check")).toBe(true);
    expect(selected.has("combined-stylesheet-pins:check")).toBe(true);
    expect(selected.has("matrix:provenance")).toBe(true);
    expect(selected.has("scaffold-server:check")).toBe(false);
  });

  test("a diff touching only scripts/browser-settle.ts selects matrix:check when the selector runs from a base checkout", async () => {
    const repo = process.cwd();
    const parent = mkdtempSync(join(tmpdir(), "guard-browser-settle-"));
    const baseCheckout = join(parent, "base");
    const plant = join(parent, "plant");
    const run = (cwd: string, args: readonly string[]) =>
      Bun.spawnSync(["git", "-C", cwd, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.com", "-c", "commit.gpgsign=false", ...args], {
        stdout: "pipe", stderr: "pipe",
      });
    try {
      for (const work of [baseCheckout, plant]) {
        const added = run(repo, ["worktree", "add", "--detach", "--quiet", work, "HEAD"]);
        expect(added.exitCode, added.stderr.toString()).toBe(0);
      }
      symlinkSync(join(repo, "node_modules"), join(baseCheckout, "node_modules"), "dir");
      const base = run(baseCheckout, ["rev-parse", "HEAD"]).stdout.toString().trim();
      const path = join(plant, "scripts/browser-settle.ts");
      writeFileSync(path, `${readFileSync(path, "utf8")}\n// browser-settle selector plant\n`);
      expect(run(plant, ["add", "scripts/browser-settle.ts"]).exitCode).toBe(0);
      expect(run(plant, ["commit", "-q", "-m", "plant browser-settle"]).exitCode).toBe(0);
      const head = run(plant, ["rev-parse", "HEAD"]).stdout.toString().trim();
      const child = Bun.spawnSync(["bun", join(repo, "scripts/guard-checks.ts"), base, head], { cwd: baseCheckout, stdout: "pipe", stderr: "pipe" });
      expect(child.exitCode, child.stderr.toString()).toBe(0);
      const lines = child.stdout.toString().trim().split("\n");
      const checks = lines.map(line => line.split("  # ")[0]!);
      expect(checks).toContain(`MATRIX_BASE_SHA=${base} bun run matrix:check`);
      const reason = lines.find(line => line.startsWith(`MATRIX_BASE_SHA=${base} bun run matrix:check  # `)) ?? "";
      expect(reason).toContain("matrix comparison names components (");
    } finally {
      for (const work of [baseCheckout, plant]) run(repo, ["worktree", "remove", "--force", work]);
      rmSync(parent, { recursive: true, force: true });
    }
  }, 60000);

  test("matrixComponentsChanged refuses a missing or non-commit head", async () => {
    const base = "0fbebe63f77f3768f2ed44388c10503373da9340";
    for (const head of [undefined, "", "abc123", "g".repeat(40)]) {
      await expect(matrixComponentsChanged(process.cwd(), base, head)).rejects.toThrow("full 40-character head commit SHA");
    }
  });

  test("CLI pins changelog and matrix checks to the resolved comparison commits", async () => {
    const repo = mkdtempSync(join(tmpdir(), "guard-changelog-"));
    const git = (...args: string[]): string => {
      const result = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "pipe" });
      expect(result.exitCode, result.stderr.toString()).toBe(0);
      return result.stdout.toString().trim();
    };
    try {
      git("init", "--quiet", "--initial-branch=fixture");
      git("config", "user.name", "Fixture");
      git("config", "user.email", "fixture@example.com");
      git("commit", "--quiet", "--allow-empty", "--no-gpg-sign", "-m", "Base");
      const base = git("rev-parse", "HEAD");
      git("update-ref", "refs/remotes/origin/next", base);
      writeFileSync(join(repo, "README.md"), "# Fixture\n");
      git("add", "README.md");
      git("commit", "--quiet", "--no-gpg-sign", "-m", "Docs");
      const docs = git("rev-parse", "HEAD");
      git("update-ref", "refs/remotes/origin/main", docs);
      mkdirSync(join(repo, "src"));
      writeFileSync(join(repo, "src", "source.ts"), "export const fixture = true;\n");
      git("add", "src/source.ts");
      git("commit", "--quiet", "--no-gpg-sign", "-m", "Source");
      const source = git("rev-parse", "HEAD");
      await Promise.all(([
        [["origin/next", docs], base, "next", docs],
        [[`${base}..${docs}`], base, "next", docs],
        [["origin/main", source], docs, "main", source],
        [[docs, source], docs, "main", source],
        [[`origin/main...${base}`], base, "main", base],
        [[source, source], source, "", source],
      ] as const).map(async ([args, pinnedBase, branch, pinnedHead]) => {
        const child = Bun.spawn(["bun", "scripts/guard-checks.ts", ...args], {
          env: { ...process.env, GIT_DIR: join(repo, ".git"), GIT_WORK_TREE: repo },
          stdout: "pipe",
          stderr: "pipe",
        });
        const [stdout, stderr, exitCode] = await Promise.all([
          new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
        ]);
        expect(exitCode, stderr).toBe(0);
        const commands = stdout.split("\n").map(line => line.split("  # ")[0]);
        expect(commands.filter(line => line?.includes("changelog:check"))).toEqual([
          `CHANGELOG_BASE=${pinnedBase} CHANGELOG_BASE_REF=${branch} CHANGELOG_HEAD=${pinnedHead} bun run changelog:check`,
        ]);
        if (pinnedHead === source && pinnedBase === docs) {
          expect(commands.filter(line => line?.includes("matrix:check"))).toEqual([
            `MATRIX_BASE_SHA=${pinnedBase} bun run matrix:check`,
          ]);
        }
      }));
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 30000);

  describe("CLI in a temporary checkout", () => {
    let fixture: ReturnType<typeof createGuardChecksCheckout>;
    beforeAll(() => { fixture = createGuardChecksCheckout(); });
    beforeEach(() => fixture.prepare());
    afterAll(() => fixture?.cleanup());

    const hasGuardCommit = (rev: string) =>
      Bun.spawnSync(["git", "cat-file", "-e", `${rev}^{commit}`], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;
    const guardRanges: Array<readonly [readonly string[], readonly string[]]> = [];
    if (hasGuardCommit("5ab1e7739") && hasGuardCommit("4db5bbe54")) {
      guardRanges.push([["5ab1e7739", "4db5bbe54"], ["build", "scaffold-server:check", "scaffold-adapters:check", "styles-package:check", "combined-stylesheet-pins:check"]]);
    }
    if (hasGuardCommit("94bf48a44^") && hasGuardCommit("94bf48a44")) {
      guardRanges.push([["94bf48a44^..94bf48a44"], ["build", "matrix:provenance", "matrix:check"]]);
    }
    if (guardRanges.length === 0) {
      guardRanges.push([["HEAD", "HEAD"], ["build", "lint", "ts:check", "tooling:check", "ids:check", "public-names:check", "bun test --isolate test/build"]]);
    }
    const checkGuardRange = (args: readonly string[], required: readonly string[]) => {
      const child = Bun.spawnSync(["bun", "scripts/guard-checks.ts", ...args], { cwd: fixture.cwd, env: fixture.env, stdout: "pipe", stderr: "pipe" });
      expect(child.exitCode, child.stderr.toString()).toBe(0);
      const lines = child.stdout.toString().trim().split("\n");
      const checks = lines.map((line) => line.split("  # ")[0]!);
      expect(checks[0]).toBe("build");
      expect(new Set(checks).size).toBe(checks.length);
      for (const line of lines) expect(line).toContain("  # ");
      for (const req of required) {
        if (req === "matrix:check") {
          expect(checks.find(check => check.endsWith(" bun run matrix:check"))).toMatch(/^MATRIX_BASE_SHA=[0-9a-f]{40} bun run matrix:check$/);
        } else {
          expect(checks).toContain(req);
        }
      }
    };
    guardRanges.forEach(([args, required], index) => {
      test(index === 0
        ? "CLI formats one deduplicated check per line with its reason on real commit ranges"
        : "CLI formats one deduplicated check per line with its reason on a single-commit real range", () => {
        checkGuardRange(args, required);
      });
    });
    test("formatGuardChecks puts the always build check and its reason first", () => {
      const formatted = formatGuardChecks(pick(["AGENTS.md"]));
      expect(formatted.split("\n")[0]).toBe("build  # always (first)");
    });

    test("GUARD_CHECKS_SKIP_BASE_UNION from outside fails loudly instead of silently skipping the base union", () => {
      const head = Bun.spawnSync(["git", "-C", root, "rev-parse", "HEAD"], { stdout: "pipe" }).stdout.toString().trim();
      const child = Bun.spawnSync(
        ["bun", "run", join(fixture.cwd, "scripts/guard-checks.ts"), head, head, "--json"],
        {
          cwd: fixture.cwd,
          env: { ...fixture.env, GUARD_CHECKS_SKIP_BASE_UNION: "1" },
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      expect(child.exitCode).not.toBe(0);
      expect(child.stderr.toString()).toContain("GUARD_CHECKS_SKIP_BASE_UNION");
    });
  });

  const replaceExact = (source: string, search: string, replacement: string): string => {
    const next = source.replace(search, replacement);
    expect(next, `fixture replace was a no-op for ${JSON.stringify(search)}`).not.toBe(source);
    return next;
  };

  test("a changed browser-checks file added by the PR is picked via the head package.json scripts, outside base GROUPS", () => {
    // A check name the base GROUPS does not list (unlike boolean-value-default).
    const synthetic = "zz-pr-added-browser:check";
    const pwFile = "browser-checks/zz-pr-added-browser.pw.ts";
    expect(synthetic in scripts).toBe(false);
    const headScripts = { ...scripts, [synthetic]: `bunx --bun playwright test ${pwFile}` };
    // Gate verify runs the base selector with the head's scripts: the pick
    // must come from the head scripts, not from base GROUPS.
    const selected = selectGuardChecks({
      files: ["package.json", pwFile],
      components,
      scripts: headScripts,
      imports,
      matrixInputs,
      packageJsonDiff: {
        scriptsOnly: true,
        added: [synthetic],
        changed: [],
        removed: [],
      },
    });
    const map = new Map(selected.map((e) => [e.check, e.reasons]));
    expect(map.get(synthetic)).toContain(`browser check file ${pwFile} in the head's package.json scripts`);

    // Without the head scripts (base package.json only) the same file picks nothing new.
    const baseSelected = selectGuardChecks({
      files: [pwFile],
      components,
      scripts,
      imports,
      matrixInputs,
    });
    expect(baseSelected.map((e) => e.check)).not.toContain(synthetic);
  });

  test("package.json scripts-only addition selects the added script instead of the whole matrix", () => {
    const synthetic = "zz-fixture-only:check";
    expect(synthetic in scripts).toBe(false);
    const basePkg = { name: "material", version: "3.17.1", exports: { ".": "./dist/index.js" }, scripts: { ...scripts } };
    const headScripts = { ...scripts, [synthetic]: "bun run scripts/check-zz-fixture-only.ts" };
    const headPkg = { ...basePkg, scripts: headScripts };
    const pkgDiff = diffPackageJson(basePkg, headPkg);
    expect(pkgDiff).toEqual({
      scriptsOnly: true,
      added: [synthetic],
      changed: [],
      removed: [],
    });
    const selected = selectGuardChecks({
      files: ["package.json", "scripts/check-zz-fixture-only.ts", "src/components/scaffold/element.ts"],
      components,
      scripts: headScripts,
      imports,
      matrixInputs,
      packageJsonDiff: pkgDiff,
    });
    const map = new Map(selected.map((e) => [e.check, e.reasons]));
    expect(map.get(synthetic)).toContain(`package.json script ${synthetic} added`);
    expect(map.has("scaffold:check")).toBe(true);
    expect(map.has("carousel:check")).toBe(false);
    const scaffoldChecks = namesOf(["src/components/scaffold/element.ts"]).filter(check => guardKind(check) === "browser");
    expect(scaffoldChecks).toContain("scaffold-back-motion:check");
    const browserChecks = selected.filter(entry => guardKind(entry.check) === "browser").map(entry => entry.check);
    expect(browserChecks.sort()).toEqual([...scaffoldChecks, synthetic].sort());
  });

  test("package.json non-check script addition does not become a pick while :check and known checks do", () => {
    const basePkg = { name: "material", version: "3.22.0", scripts: { ...scripts } };
    const headScripts = {
      ...scripts,
      "release:fixture-only": "bun run scripts/release/backport.ts",
      "foo:check": "bun run scripts/check-foo.ts",
      "check:foo": "bun run scripts/check-foo.ts",
      "elements:check:a": `${scripts["elements:check:a"]} --strict`,
      "check:dist-tags": `${scripts["check:dist-tags"]} --strict`,
      "matrix:determinism": `${scripts["matrix:determinism"]} --strict`,
    };
    const headPkg = { ...basePkg, scripts: headScripts };
    const pkgDiff = diffPackageJson(basePkg, headPkg);
    expect(pkgDiff).toEqual({
      scriptsOnly: true,
      added: ["check:foo", "foo:check", "release:fixture-only"],
      changed: ["check:dist-tags", "elements:check:a", "matrix:determinism"],
      removed: [],
    });
    const selected = selectGuardChecks({
      files: ["package.json", "test/build/release-automation.test.ts"],
      components,
      scripts: headScripts,
      imports,
      matrixInputs,
      testFiles: [...testFiles, "test/build/release-automation.test.ts"],
      packageJsonDiff: pkgDiff,
    });
    const map = new Map(selected.map((e) => [e.check, e.reasons]));
    expect(map.has("release:fixture-only")).toBe(false);
    expect(map.get("foo:check")).toContain("package.json script foo:check added");
    expect(map.get("check:foo")).toContain("package.json script check:foo added");
    expect(map.get("elements:check:a")).toContain("package.json script elements:check:a changed");
    expect(map.get("check:dist-tags")).toContain("package.json script check:dist-tags changed");
    expect(map.get("matrix:determinism")).toContain("package.json script matrix:determinism changed");
    expect(map.has("bun test --isolate test/build/release-automation.test.ts")).toBe(true);
  });

  test("package.json scripts-only change selects the changed script instead of the whole matrix", () => {
    const basePkg = { name: "material", version: "3.17.1", scripts: { ...scripts } };
    const headScripts = { ...scripts, "slider:check": `${scripts["slider:check"]} --strict` };
    const headPkg = { ...basePkg, scripts: headScripts };
    const pkgDiff = diffPackageJson(basePkg, headPkg);
    expect(pkgDiff).toEqual({
      scriptsOnly: true,
      added: [],
      changed: ["slider:check"],
      removed: [],
    });
    const selected = selectGuardChecks({
      files: ["package.json"],
      components,
      scripts: headScripts,
      imports,
      matrixInputs,
      packageJsonDiff: pkgDiff,
    });
    const map = new Map(selected.map((e) => [e.check, e.reasons]));
    expect(map.get("slider:check")).toContain("package.json script slider:check changed");
    expect(map.has("carousel:check")).toBe(false);
    expect(map.has("matrix:provenance")).toBe(false);
    expect(selected.length).toBe(15);
  });

  test("package.json dependency change still selects the whole matrix", () => {
    const basePkg = { name: "material", devDependencies: { sass: "^1.85.1" }, scripts: { ...scripts } };
    const headPkg = { name: "material", devDependencies: { sass: "^1.86.0" }, scripts: { ...scripts } };
    const pkgDiff = diffPackageJson(basePkg, headPkg);
    expect(pkgDiff.scriptsOnly).toBe(false);
    const selected = selectGuardChecks({
      files: ["package.json"],
      components,
      scripts,
      imports,
      matrixInputs,
      packageJsonDiff: pkgDiff,
    });
    const names = selected.map((e) => e.check);
    expectCoreSet(names);
    expect(names).toContain("matrix:provenance");
  });

  test("package.json exports change selects the core set", () => {
    const basePkg = { name: "material", exports: { ".": "./dist/index.js" }, scripts: { ...scripts } };
    const headPkg = { name: "material", exports: { ".": "./dist/index.js", "./new": "./dist/new.js" }, scripts: { ...scripts } };
    const pkgDiff = diffPackageJson(basePkg, headPkg);
    expect(pkgDiff.scriptsOnly).toBe(false);
    const selected = selectGuardChecks({
      files: ["package.json"],
      components,
      scripts,
      imports,
      matrixInputs,
      packageJsonDiff: pkgDiff,
    });
    const names = selected.map((e) => e.check);
    expectCoreSet(names);
    expect(names).toContain("matrix:provenance");
  });

  test("scripts/ci-checks.ts GROUPS and manifest diff + test/build/ci-commands.test.ts selects only those checks", async () => {
    const synthetic = "zz-fixture-only:check";
    const baseSource = await Bun.file("scripts/ci-checks.ts").text();
    expect(baseSource).not.toContain(synthetic);
    const headSource = replaceExact(
      baseSource,
      'checks: ["scaffold:check",',
      `checks: ["scaffold:check", "${synthetic}",`,
    );
    const baseManifests = allManifests();
    const headScaffold = JSON.stringify({ checks: [...(JSON.parse(baseManifests.scaffold!) as { checks: string[] }).checks, synthetic].sort() }, null, 2) + "\n";
    const ciDiff = diffCiChecks(baseSource, headSource, { base: baseManifests, head: { ...baseManifests, scaffold: headScaffold } });
    expect(ciDiff).toEqual({ entriesOnly: true, checks: [synthetic] });
    const selected = selectGuardChecks({
      files: ["scripts/ci-checks.ts", "scripts/ci-checks/scaffold.json", "test/build/ci-commands.test.ts"],
      components,
      scripts,
      imports,
      matrixInputs,
      ciChecksDiff: ciDiff,
    });
    const map = new Map(selected.map((e) => [e.check, e.reasons]));
    expect(map.get(synthetic)).toContain(`scripts/ci-checks ${synthetic} added/changed`);
    expect(map.has("bun test --isolate test/build")).toBe(true);
    expect(map.has("bun test --isolate test/scripts")).toBe(true);
    expect(map.has("carousel:check")).toBe(false);
    expect(selected.length).toBe(16);
  });

  test("removing one component from a check in its manifest selects that check", async () => {
    const baseSource = await Bun.file("scripts/ci-checks.ts").text();
    const baseManifests = allManifests();
    const baseCard = JSON.parse(baseManifests.card!) as { checks: string[] };
    const headCard = JSON.stringify({ ...baseCard, checks: baseCard.checks.filter((check) => check !== "md2:check") }, null, 2) + "\n";
    const ciDiff = diffCiChecks(baseSource, baseSource, { base: baseManifests, head: { ...baseManifests, card: headCard } });
    expect(ciDiff).toEqual({ entriesOnly: true, checks: ["md2:check"] });
  });

  test("a noCheckOfItsOwn change in a manifest stays shared and selects everything", async () => {
    const source = await Bun.file("scripts/ci-checks.ts").text();
    const baseManifests = allManifests();
    const headBadge = JSON.stringify({ checks: ["divider:check"] }, null, 2) + "\n";
    const badgeDiff = diffCiChecks(source, source, { base: baseManifests, head: { ...baseManifests, badge: headBadge } });
    expect(badgeDiff.entriesOnly).toBe(false);
    const selected = selectGuardChecks({
      files: ["scripts/ci-checks/badge.json"],
      components,
      scripts,
      imports,
      matrixInputs,
      ciChecksDiff: badgeDiff,
    });
    expectCoreSet(selected.map((e) => e.check));

    const headDivider = JSON.stringify({ checks: [], noCheckOfItsOwn: true }, null, 2) + "\n";
    const dividerDiff = diffCiChecks(source, source, { base: baseManifests, head: { ...baseManifests, divider: headDivider } });
    expect(dividerDiff.entriesOnly).toBe(false);
  });

  test("an edit to the COVERS initializer stays shared and selects the core set", async () => {
    const baseSource = await Bun.file("scripts/ci-checks.ts").text();
    const headSource = replaceExact(baseSource, "= mergedManifests.covers;", "= {};");
    const ciDiff = diffCiChecks(baseSource, headSource);
    expect(ciDiff.entriesOnly).toBe(false);
    const selected = selectGuardChecks({
      files: ["scripts/ci-checks.ts"],
      components,
      scripts,
      imports,
      matrixInputs,
      ciChecksDiff: ciDiff,
    });
    expectCoreSet(selected.map((e) => e.check));
  });

  test("an edit to the manifest loader call stays shared and selects the core set", async () => {
    const baseSource = await Bun.file("scripts/ci-checks.ts").text();
    const headSource = replaceExact(baseSource, 'readCheckManifests(resolve(import.meta.dir, ".."))', 'readCheckManifests("/")');
    const ciDiff = diffCiChecks(baseSource, headSource);
    expect(ciDiff.entriesOnly).toBe(false);
  });

  test("scripts/ci-checks.ts selection logic change stays shared and selects the core set", async () => {
    const baseSource = await Bun.file("scripts/ci-checks.ts").text();
    const headSource = replaceExact(baseSource, 'if (!files.length)', 'if (files.length === 0)');
    const ciDiff = diffCiChecks(baseSource, headSource);
    expect(ciDiff.entriesOnly).toBe(false);
    const selected = selectGuardChecks({
      files: ["scripts/ci-checks.ts"],
      components,
      scripts,
      imports,
      matrixInputs,
      ciChecksDiff: ciDiff,
    });
    expectCoreSet(selected.map((e) => e.check));
  });

  test("package.json script removal fails wide and selects the core set", () => {
    const basePkg = { name: "material", version: "3.17.1", scripts: { ...scripts } };
    const headScripts = { ...scripts };
    expect("slider:check" in headScripts).toBe(true);
    delete headScripts["slider:check"];
    const headPkg = { ...basePkg, scripts: headScripts };
    const pkgDiff = diffPackageJson(basePkg, headPkg);
    expect(pkgDiff).toEqual({
      scriptsOnly: true,
      added: [],
      changed: [],
      removed: ["slider:check"],
    });
    const selected = selectGuardChecks({
      files: ["package.json"],
      components,
      scripts: headScripts,
      imports,
      matrixInputs,
      packageJsonDiff: pkgDiff,
    });
    expectCoreSet(selected.map((e) => e.check));
  });

  test("scripts/ci-checks.ts GROUPS check removal fails wide and selects the core set", async () => {
    const baseSource = await Bun.file("scripts/ci-checks.ts").text();
    const headSource = replaceExact(
      baseSource,
      'checks: ["scaffold:check", ',
      'checks: [',
    );
    const ciDiff = diffCiChecks(baseSource, headSource);
    expect(ciDiff.entriesOnly).toBe(false);
    const selected = selectGuardChecks({
      files: ["scripts/ci-checks.ts"],
      components,
      scripts,
      imports,
      matrixInputs,
      ciChecksDiff: ciDiff,
    });
    expectCoreSet(selected.map((e) => e.check));
  });

  test("removing a check from the manifests fails wide and selects the core set", async () => {
    const source = await Bun.file("scripts/ci-checks.ts").text();
    const baseManifests = allManifests();
    const baseManifest = JSON.parse(baseManifests.scaffold!) as { checks: string[] };
    const headScaffold = JSON.stringify({ ...baseManifest, checks: baseManifest.checks.filter((check) => check !== "scaffold:check") }, null, 2) + "\n";
    const ciDiff = diffCiChecks(source, source, { base: baseManifests, head: { ...baseManifests, scaffold: headScaffold } });
    expect(ciDiff.entriesOnly).toBe(false);
    const selected = selectGuardChecks({
      files: ["scripts/ci-checks/scaffold.json"],
      components,
      scripts,
      imports,
      matrixInputs,
      ciChecksDiff: ciDiff,
    });
    expectCoreSet(selected.map((e) => e.check));
  });

  test("scripts/check-heap-budgets.ts selects heap-budgets:check and stays off the full matrix", () => {
    const names = namesOf(["scripts/check-heap-budgets.ts"]);
    expect(names).toEqual([
      "build",
      "lint",
      "ts:check",
      "test:naming",
      "test:types",
      "tooling:check",
      "size:check",
      "ids:check",
      "public-names:check",
      "prefix:check",
      "commit-messages:check",
      "changelog:check",
      "bun test --isolate test/build",
      "bun run scripts/generate-adapters.ts --check",
      "heap-budgets:check",
    ]);
    expect(byName(["scripts/check-heap-budgets.ts"]).get("heap-budgets:check")).toEqual([
      "direct check file scripts/check-heap-budgets.ts in the head's package.json scripts",
      expect.stringMatching(/^ci-checks \(the fast tier: 1 of \d+ checks\)$/),
    ]);
  });

  test("scripts/check-review-current.ts uses the always-run reporter fixtures", () => {
    const names = namesOf(["scripts/check-review-current.ts"]);
    expect(names).toEqual([
      "build",
      "lint",
      "ts:check",
      "test:naming",
      "test:types",
      "tooling:check",
      "size:check",
      "ids:check",
      "public-names:check",
      "prefix:check",
      "commit-messages:check",
      "changelog:check",
      "bun test --isolate test/build",
      "bun run scripts/generate-adapters.ts --check",
    ]);
    expect(byName(["scripts/check-review-current.ts"]).get("bun test --isolate test/build")).toEqual(["always", "scripts/check-review-current.ts"]);
  });

  test("the review-current helper stays on the core-set path", () => {
    const names = namesOf(["scripts/review-current.ts"]);
    expectCoreSet(names);
  });

  test("core set is hostGroups plus SMOKE (43 checks; +9 from split elements-b and core:check rows)", () => {
    const splitAdditions = [
      // Split out of elements:check:b (elements-b host group)
      "a11y-name-role-a:check",
      "a11y-wrapper-opt-in:check",
      "a11y-name-role-e:check",
      "a18-card-actions:check",
      // Split out of core:check (SMOKE)
      "direction-late-mount:check",
      "keyboard-focus:check",
      "timepicker-transitions:check",
      "timepicker-seconds-width:check",
      "icon-button-shape-default:check",
    ];
    const expected = new Set([...hostGroups().flatMap((g) => g.checks), ...SMOKE]);
    const core = coreSetChecks();
    expect(core.length).toBe(43);
    expect(new Set(core)).toEqual(expected);
    for (const check of splitAdditions) {
      expect(core).toContain(check);
    }
  });

  test("shared style partial selects core set, stylesheet checks, and checks of importing components only", () => {
    const selected = byName(["src/styles/abstract/_text-field-baseline.scss"]);
    const names = [...selected.keys()];
    expectCoreSet(names);
    expect(names).toContain("bun test --isolate test/styles");
    expect(names).toContain("styles-package:check");
    expect(names).toContain("combined-stylesheet-pins:check");
    expect(names).toContain("text-field-expressive:check");
    expect(selected.get("text-field-expressive:check")?.some((r) => r.startsWith("shared style importer"))).toBe(true);
    expect(names).not.toContain("carousel:check");
  });

  test("a component loading another sheet through its manifest is selected for that sheet's shared partials", () => {
    // select loads menu's stylesheet through style-manifest; menu imports
    // abstract/_direction.scss. Without following manifest style dependencies,
    // changing that shared partial misses select:check.
    const selected = byName(["src/styles/abstract/_direction.scss"]);
    expect([...selected.keys()]).toContain("select:check");
  });

  test("changed components and areas pick their matching test/ directories", () => {
    const files = [
      "src/components/text-field/group.ts",
      "src/elements/text-field-group.ts",
      "src/ssr/render-element.ts",
      "src/styles/components/_text-field.scss",
    ];
    const names = namesOf(files);
    expect(names).toContain("bun test --isolate test/components/text-field");
    expect(names).toContain("bun test --isolate test/elements");
    expect(names).toContain("bun test --isolate test/ssr");
    expect(names).toContain("bun test --isolate test/styles");
    const reasons = byName(files);
    expect(reasons.get("bun test --isolate test/components/text-field")).toContain("matching unit tests (test/components/text-field)");
    expect(reasons.get("bun test --isolate test/ssr")).toContain("matching unit tests (test/ssr)");
    // A changed test file alone selects itself when no source directory covers it.
    expect(namesOf(["test/components/button/button.test.ts"])).toContain("bun test --isolate test/components/button/button.test.ts");
    expect(namesOf(["test/root-exports.test.ts"])).toContain("bun test --isolate test/root-exports.test.ts");
    expect(namesOf(["test/components/drawer.test.ts"])).toContain("bun test --isolate test/components/drawer.test.ts");
    // Components whose tests live in test/components/app-bars pick that directory.
    for (const file of [
      "src/components/top-app-bar/top-app-bar.ts",
      "src/components/bottom-app-bar/bottom-app-bar.ts",
      "src/components/bottom-app-bar-toolbar/bottom-app-bar-toolbar.ts",
    ]) {
      expect(namesOf([file])).toContain("bun test --isolate test/components/app-bars");
    }
    // Sibling component tests directly under test/components/ are picked with the component.
    const drawer = namesOf(["src/components/drawer/drawer.ts"]);
    expect(drawer).toContain("bun test --isolate test/components/drawer");
    expect(drawer).toContain("bun test --isolate test/components/drawer.test.ts");
    const tabs = namesOf(["src/components/tabs/tabs.ts"]);
    expect(tabs).toContain("bun test --isolate test/components/tabs");
    expect(tabs).toContain("bun test --isolate test/components/tabs-tokens.test.ts");
    expect(tabs).toContain("bun test --isolate test/components/tabs-chaining.test.ts");
    expect(namesOf(["test/components/drawer.test.ts"])).toContain("bun test --isolate test/components/drawer.test.ts");
    // Targets come from the head tree only: deleted directories and helper-only directories are not picked.
    expect(matchingUnitTestTargets(["src/components/text-field/group.ts", "src/ssr/render-element.ts"], ["test/ssr/render-element.test.ts"])).toEqual(["test/ssr"]);
    expect(matchingUnitTestTargets(["src/components/text-field/group.ts"], [])).toEqual([]);
    expect(matchingUnitTestTargets(["src/components/text-field/group.ts"], ["test/components/text-field/helper.ts"])).toEqual([]);
    expect(matchingUnitTestTargets(["src/components/top-app-bar/x.ts"], ["test/components/app-bars/top-app-bar.test.ts"])).toEqual(["test/components/app-bars"]);
    expect(matchingUnitTestTargets(["test/components/drawer.test.ts"], ["test/components/drawer.test.ts"])).toEqual(["test/components/drawer.test.ts"]);
    // A changed test file is listed even when its directory is already a target:
    // merge-evidence's expectedCoverageJobs requires every changed test/*.test.ts as its own row (#2054).
    expect(matchingUnitTestTargets(["src/core/compose/features/ripple.ts", "test/core/ripple-mount.test.ts"], ["test/core/ripple-mount.test.ts", "test/core/other.test.ts"])).toEqual(["test/core", "test/core/ripple-mount.test.ts"]);
    expect(guardKind("bun run size:check")).toBe("package");
  });

  test("slow-check rule: matrix:variants:check moves to nightly/RC; forced-colors-edges:check runs on any stylesheet diff only", () => {
    // TS-only diff on a component whose manifest lists forced-colors-edges:check still drops it.
    const tsOnly = namesOf(["src/components/card/card.ts"]);
    expect(tsOnly).toContain("matrix:check");
    expect(tsOnly).toContain("core:check");
    expect(tsOnly).not.toContain("matrix:variants:check");
    expect(tsOnly).not.toContain("forced-colors-edges:check");

    // Any stylesheet diff adds forced-colors-edges:check directly, even when no manifest lists it.
    for (const sheet of [
      "src/styles/themes/baseline.scss",
      "src/styles/base/_tokens.scss",
      "src/styles/utilities/_colors.scss",
      "src/styles/abstract/_text-field-baseline.scss",
      "src/styles/components/_button.scss",
    ]) {
      const styleDiff = namesOf([sheet]);
      expect(styleDiff).toContain("matrix:check");
      expect(styleDiff).toContain("core:check");
      expect(styleDiff).not.toContain("matrix:variants:check");
      expect(styleDiff).toContain("forced-colors-edges:check");
    }

    // Explicit edit to the slow check's own spec still runs it.
    expect(namesOf(["browser-checks/forced-colors-edges.pw.ts"])).toContain("forced-colors-edges:check");
  });

  test("select and text-field changes pick the select drift check", () => {
    for (const files of [
      ["src/components/select/select.ts"],
      ["src/components/select/features.ts"],
      ["src/components/text-field/text-field.ts"],
      ["src/styles/components/_select.scss"],
      ["src/styles/components/_text-field.scss"],
      ["src/styles/abstract/_text-field-baseline.scss"],
    ]) {
      expect(namesOf(files), files.join(", ")).toContain("scripts/check-drift-1040.ts");
    }
    expect(namesOf(["scripts/check-drift-1040.ts"])).toContain("scripts/check-drift-1040.ts");
    expect(namesOf(["src/components/button/button.ts"])).not.toContain("scripts/check-drift-1040.ts");
    expect(guardKind("bun run scripts/check-drift-1040.ts")).toBe("browser");
  });

  test("scripts/changelog-fragments.ts maps to its unit test without browser checks (#1945)", () => {
    const names = namesOf(["scripts/changelog-fragments.ts"]);
    expect(names).toEqual([
      "build",
      "lint",
      "ts:check",
      "test:naming",
      "test:types",
      "tooling:check",
      "size:check",
      "ids:check",
      "public-names:check",
      "prefix:check",
      "commit-messages:check",
      "changelog:check",
      "bun test --isolate test/build",
      "bun run scripts/generate-adapters.ts --check",
      "bun test --isolate test/scripts/changelog-fragments.test.ts",
    ]);
  });

  test("a check file outside the browser matrix is mapped or named, so a new one cannot widen in silence", () => {
    const checkFile = /^(?:scripts\/check-[\w.-]+\.ts|browser-checks\/[\w./-]+\.pw\.ts)$/;
    const outside = new Set<string>();
    for (const command of Object.values(scripts)) {
      for (const token of command.split(/\s+/)) {
        if (!checkFile.test(token)) continue;
        if (checksOfScript(token, scripts).length > 0) continue;
        outside.add(token);
      }
    }
    const mapped = Object.keys(STANDALONE_CHECK_SCRIPTS).sort();
    expect(mapped).toEqual([
      "scripts/changelog-fragments.ts",
      "scripts/check-drift-1040.ts",
      "scripts/check-menu-dense-padding.ts",
      "scripts/check-prefix.ts",
      "scripts/check-release-sync.ts",
      "scripts/check-review-current.ts",
      "scripts/guard-checks.ts",
    ]);
    expect(outside.has("scripts/check-heap-budgets.ts")).toBe(false);
    expect(outside.has("scripts/check-select-check-dense.ts")).toBe(false);
    expect(outside.has("scripts/check-review-current.ts")).toBe(false);
    for (const file of mapped) expect(namesOf([file])).not.toContain("elements:check:a");
    const stillWide = [...outside].filter((file) => !(file in STANDALONE_CHECK_SCRIPTS)).sort();
    expect(stillWide).toEqual([
      "browser-checks/ssr-parity.pw.ts",
      "browser-checks/ssr-security.pw.ts",
      "scripts/check-adapter-size.ts",
      "scripts/check-catalogue-identity.ts",
      "scripts/check-class-names.ts",
      "scripts/check-combined-stylesheet-pins.ts",
      "scripts/check-commit-messages.ts",
      "scripts/check-comparators.ts",
      "scripts/check-declaration-docs.ts",
      "scripts/check-declaration-exports.ts",
      "scripts/check-dist-modules.ts",
      "scripts/check-dist-tags.ts",
      "scripts/check-docs-imports.ts",
      "scripts/check-elements-css.ts",
      "scripts/check-internal-ids.ts",
      "scripts/check-matrix-provenance.ts",
      "scripts/check-matrix-references.ts",
      "scripts/check-package-size.ts",
      "scripts/check-public-names.ts",
      "scripts/check-readme.ts",
      "scripts/check-ssr-comments.ts",
      "scripts/check-ssr-consumer.ts",
      "scripts/check-ssr-worker.ts",
      "scripts/check-styles-package.ts",
      "scripts/check-syntax-floor.ts",
      "scripts/check-test-naming.ts",
      "scripts/check-test-types.ts",
      "scripts/check-third-party-notice.ts",
      "scripts/check-token-catalogue.ts",
      "scripts/check-typescale-defaults.ts",
    ]);
    // A workflow entry uses the always-run reporter fixtures or falls back to
    // the core set and must already be named in the package.json list.
    const workflowHandling: Record<string, "reporter-fixtures" | "widen"> = {
      "scripts/check-combined-stylesheet-pins.ts": "widen",
      "scripts/check-package-size.ts": "widen",
      "scripts/check-review-current.ts": "reporter-fixtures",
    };
    expect(Object.keys(workflowHandling).sort()).toEqual(workflowInvokedCheckScripts(root));
    for (const [file, handling] of Object.entries(workflowHandling)) {
      if (handling === "reporter-fixtures") {
        expect(STANDALONE_CHECK_SCRIPTS[file], file).toEqual(["bun test --isolate test/build"]);
        expect(namesOf([file]), file).not.toContain("elements:check:a");
        continue;
      }
      expect(file in STANDALONE_CHECK_SCRIPTS, file).toBe(false);
      expect(stillWide, file).toContain(file);
      expectCoreSet(namesOf([file]));
    }
  });

  test("the credit change selects the direct stylesheet check on both targets", () => {
    const checks = pick(["scripts/check-combined-stylesheet-pins.ts", "scripts/outside-credit.ts",
      "test/build/combined-stylesheet-pins.test.ts", "test/build/outside-credit.test.ts"]);
    for (const branch of ["next", "main"]) {
      const comparison = { base: "a".repeat(40), branch, head: "b".repeat(40) };
      const command = "bun run combined-stylesheet-pins:check" + (branch === "next" ? " --notice" : "");
      expect(guardJobs(checks, [], comparison).map(job => job.command)).toContain(command);
    }
  });

  test("a renamed direct check is selected from both package manifests", () => {
    const file = "scripts/check-example.ts";
    const checks = selectGuardChecks({
      files: [file], components, imports, matrixInputs,
      baseScripts: { "old:check": `bun run ${file}` },
      scripts: { "new:check": `bun run ./${file}` },
    });
    expect(checks.map(entry => entry.check)).toContain("old:check");
    expect(checks.map(entry => entry.check)).toContain("new:check");
  });

  test("combined stylesheet pins use notice mode only for a known next target", () => {
    const check = "combined-stylesheet-pins:check";
    const selected = [{ check, reasons: ["stylesheet change"] }];
    for (const branch of ["next", "main", ""]) {
      const comparison = { base: "a".repeat(40), branch, head: "b".repeat(40) };
      const command = `bun run ${check}${branch === "next" ? " --notice" : ""}`;
      expect(guardPicks(selected, comparison)[0]).toMatchObject({ command, kind: "package" });
      expect(guardJobs(selected, [], comparison)[0]).toEqual({ check, command, engine: null });
      expect(formatGuardChecks(selected, comparison)).toBe(`${branch === "next" ? command : check}  # stylesheet change`);
    }
  });

  test("guardPicks maps a recorded selection to runnable commands, kinds and reasons", () => {
    const changelog = { base: "a".repeat(40), branch: "next", head: "b".repeat(40) };
    const recorded = [
      { check: "build", reasons: ["always (first)"] },
      { check: "lint", reasons: ["always"] },
      { check: "ts:check", reasons: ["always"] },
      { check: "tooling:check", reasons: ["always"] },
      { check: "ids:check", reasons: ["always"] },
      { check: "public-names:check", reasons: ["always"] },
      { check: "changelog:check", reasons: ["always"] },
      { check: "bun test --isolate test/build", reasons: ["always"] },
      { check: "bun test --isolate test/styles", reasons: ["stylesheet change (src/styles/components/_button.scss)"] },
      { check: "styles-package:check", reasons: ["stylesheet change (src/styles/components/_button.scss)"] },
      { check: "combined-stylesheet-pins:check", reasons: ["stylesheet change (src/styles/components/_button.scss)"] },
      { check: "release-sync:check", reasons: ["scripts/check-release-sync.ts"] },
      { check: "matrix:provenance", reasons: ["conformance matrix input (src/core/x.ts)"] },
      { check: "matrix:check", reasons: ["conformance matrix input (src/core/x.ts)"] },
      { check: "core:check", reasons: ["core set (shared)", "shared style importer (x)"] },
      { check: "zz-new:check", reasons: ["package.json script zz-new:check added"] },
    ];
    expect(guardPicks(recorded, changelog)).toEqual([
      { command: "bun run build", kind: "build", reason: "always (first)" },
      { command: "bun run lint", kind: "static", reason: "always" },
      { command: "bun run ts:check", kind: "static", reason: "always" },
      { command: "bun run tooling:check", kind: "package", reason: "always" },
      { command: "bun run ids:check", kind: "static", reason: "always" },
      { command: "bun run public-names:check", kind: "static", reason: "always" },
      {
        command: `CHANGELOG_BASE=${changelog.base} CHANGELOG_BASE_REF=next CHANGELOG_HEAD=${changelog.head} bun run changelog:check`,
        kind: "static",
        reason: "always",
      },
      { command: "bun test --isolate test/build", kind: "tests", reason: "always" },
      { command: "bun test --isolate test/styles", kind: "tests", reason: "stylesheet change (src/styles/components/_button.scss)" },
      { command: "bun run styles-package:check", kind: "package", reason: "stylesheet change (src/styles/components/_button.scss)" },
      { command: "bun run combined-stylesheet-pins:check --notice", kind: "package", reason: "stylesheet change (src/styles/components/_button.scss)" },
      { command: "bun run release-sync:check", kind: "package", reason: "scripts/check-release-sync.ts" },
      { command: "bun run matrix:provenance", kind: "static", reason: "conformance matrix input (src/core/x.ts)" },
      { command: `MATRIX_BASE_SHA=${changelog.base} bun run matrix:check`, kind: "browser", reason: "conformance matrix input (src/core/x.ts)" },
      { command: "bun run core:check", kind: "browser", reason: "core set (shared); shared style importer (x)" },
      { command: "bun run zz-new:check", kind: "browser", reason: "package.json script zz-new:check added" },
    ]);
    expect(guardKind("bun run tooling:check")).toBe("package");
    expect(guardKind("bun test --isolate test/build")).toBe("tests");
    expect(guardKind("bun run zz-new:check")).toBe("browser");
  });

  test("formatGuardChecks keeps its text form: bare names, env-prefixed changelog, reasons joined with '; '", () => {
    const changelog = { base: "a".repeat(40), branch: "next", head: "b".repeat(40) };
    expect(formatGuardChecks([
      { check: "build", reasons: ["always (first)"] },
      { check: "changelog:check", reasons: ["always"] },
      { check: "bun test --isolate test/build", reasons: ["always"] },
      { check: "core:check", reasons: ["core set (shared)", "shared style importer (x)"] },
    ], changelog)).toBe([
      "build  # always (first)",
      `CHANGELOG_BASE=${changelog.base} CHANGELOG_BASE_REF=next CHANGELOG_HEAD=${changelog.head} bun run changelog:check  # always`,
      "bun test --isolate test/build  # always",
      "core:check  # core set (shared); shared style importer (x)",
    ].join("\n"));
  });

  for (const file of ["conformance/overrides/candidate-only.json", "scripts/conformance/candidate-only.ts"]) {
    test(`candidate-only conformance path selects both matrix checks: ${file}`, () => {
      expect(matrixInputs.has(file)).toBe(false);
      const picks = byName([file]);
      expect(picks.get("matrix:provenance") ?? []).toContain(`conformance matrix input (${file})`);
      expect(picks.get("matrix:check") ?? []).toContain(`conformance matrix input (${file})`);
    });
  }

  test("fixed-engine checks run only in their declared engine when selected", () => {
    const fixed = [
      { check: "carousel-layout-padding-chromium:check", engine: "chromium" },
      { check: "carousel-layout-padding-webkit-ltr:check", engine: "webkit" },
      { check: "carousel-layout-padding-webkit-rtl:check", engine: "webkit" },
      { check: "carousel-behaviour-keys-firefox:check", engine: "firefox" },
      { check: "carousel-behaviour-keys-webkit:check", engine: "webkit" },
      { check: "carousel-fluid-sweep-firefox:check", engine: "firefox" },
      { check: "carousel-fluid-sweep-webkit:check", engine: "webkit" },
      { check: "scaffold-webkit-zoom:check", engine: "webkit" },
    ] as const;
    const fixedNames = new Set<string>(fixed.map(({ check }) => check));
    for (const labels of [[], ["browser:firefox"], ["browser:webkit"], ["browser:firefox", "browser:webkit"]]) {
      const expected = fixed.filter(({ engine }) => engine === "chromium" || labels.includes(`browser:${engine}`));
      const checks = selectGuardChecks({
        files: ["src/components/carousel/carousel.ts", "src/components/scaffold/scaffold.ts"],
        labels,
        components,
        scripts,
        imports,
        matrixInputs,
      });
      expect(new Set(checks.filter(({ check }) => fixedNames.has(check)).map(({ check }) => check)))
        .toEqual(new Set(expected.map(({ check }) => check)));
      expect(new Set(guardJobs(checks, labels).filter(({ check }) => fixedNames.has(check))))
        .toEqual(new Set(expected.map(job => ({ ...job, command: `bun run ${job.check}` }))));
    }
  });

  const explicitBrowserChecks = [
    {
      name: "shared check spec",
      files: ["browser-checks/carousel-fluid-sweep.pw.ts"],
      expected: [
        { check: "carousel-fluid-sweep-firefox:check", engine: "firefox" },
        { check: "carousel-fluid-sweep-webkit:check", engine: "webkit" },
      ],
    },
    {
      name: "standalone conformance script",
      files: ["scripts/conformance/firefox.ts"],
      expected: [{ check: "conformance-firefox:check", engine: "firefox" }],
    },
    {
      name: "package script registration",
      files: ["package.json"],
      packageJsonDiff: { scriptsOnly: true, added: [], changed: ["scaffold-webkit-zoom:check"], removed: [] },
      expected: [{ check: "scaffold-webkit-zoom:check", engine: "webkit" }],
    },
    {
      name: "check manifest registration",
      files: ["scripts/ci-checks/carousel.json"],
      ciChecksDiff: { entriesOnly: true, checks: ["carousel-layout-padding-webkit:check"] },
      expected: [{ check: "carousel-layout-padding-webkit:check", engine: "webkit" }],
    },
  ];
  for (const { name, files, packageJsonDiff, ciChecksDiff, expected } of explicitBrowserChecks) {
    test(`an edited fixed-engine ${name} runs in its own engine without a label`, () => {
      const checks = selectGuardChecks({ files, components, scripts, imports, matrixInputs, packageJsonDiff, ciChecksDiff });
      const names = new Set(expected.map(({ check }) => check));
      const jobs = guardJobs(checks, []).filter(({ check }) => names.has(check));
      expect(jobs.map(({ check, engine }) => [check, engine]))
        .toEqual(expected.map(({ check, engine }) => [check, engine]));
    });
  }

  test("every engine-named package check is registered for exactly that engine", () => {
    const labels = ["browser:firefox", "browser:webkit"];
    const unmatched = (names: readonly string[]) => names.filter(check => {
      if (!check.endsWith(":check")) return false;
      const engine = /(?:^|[^a-z0-9])(chromium|firefox|webkit)(?:[^a-z0-9]|$)/.exec(check)?.[1];
      if (!engine) return false;
      const jobs = guardJobs([{ check, reasons: [] }], labels);
      return jobs.length !== 1 || jobs[0]?.engine !== engine || (jobs[0]?.engines?.length ?? 1) !== 1;
    });
    const dummy = "fixture-firefox:check";
    expect(unmatched(Object.keys(scripts))).toEqual([]);
    expect(unmatched([...Object.keys(scripts), dummy])).toEqual([dummy]);
  });

  test("merge picks omit speed measurements even when their tests or scripts change", () => {
    const benchmark = "test/benchmarks/core/dom/classes.test.ts";
    const speedScript = "fixture-speed";
    const checks = selectGuardChecks({
      files: ["src/core/dom/classes.ts", benchmark, "package.json"],
      components,
      scripts: { ...scripts, [speedScript]: "MTRL_BENCH=1 bun test test/benchmarks/" },
      imports,
      matrixInputs,
      testFiles,
      packageJsonDiff: { scriptsOnly: true, added: [speedScript], changed: ["bench"], removed: [] },
    }).map(({ check }) => check);
    expect(checks).toContain("bun test --isolate test/core");
    expect(checks).not.toContain(`bun test --isolate ${benchmark}`);
    expect(checks).not.toContain(speedScript);
    expect(checks).not.toContain("bench");
  });

  test("CLI regression: candidate-only scripts and tests are picked from the base checkout", () => {
    const repo = mkdtempSync(join(tmpdir(), "guard-json-"));
    const git = (...args: string[]): string => {
      const result = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "pipe" });
      expect(result.exitCode, result.stderr.toString()).toBe(0);
      return result.stdout.toString().trim();
    };
    try {
      git("init", "--quiet", "--initial-branch=next");
      git("config", "user.name", "Fixture");
      git("config", "user.email", "fixture@example.com");
      writeFileSync(join(repo, "package.json"), readFileSync("package.json", "utf8"));
      mkdirSync(join(repo, "src/components"), { recursive: true });
      mkdirSync(join(repo, "src/styles/components"), { recursive: true });
      mkdirSync(join(repo, "scripts/conformance"), { recursive: true });
      writeFileSync(join(repo, "src/components/.gitkeep"), "");
      writeFileSync(join(repo, "src/styles/components/.gitkeep"), "");
      writeFileSync(join(repo, "scripts/conformance/matrix-bindings.ts"), "export const bindings = [];\n");
      git("add", "package.json", "src", "scripts");
      git("commit", "--quiet", "--no-gpg-sign", "-m", "Base");
      const base = git("rev-parse", "HEAD");
      git("update-ref", "refs/remotes/origin/next", base);
      git("switch", "--quiet", "-c", "candidate");
      const pkg = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { scripts: Record<string, string> };
      pkg.scripts["zz-fixture-only:check"] = "bun run scripts/check-zz-fixture-only.ts";
      writeFileSync(join(repo, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
      mkdirSync(join(repo, "test"));
      const headOnlyTest = "test/head-only.test.ts";
      writeFileSync(join(repo, headOnlyTest), "// Present only in the candidate.\n");
      writeFileSync(join(repo, "scripts/check-zz-fixture-only.ts"), "// Present only in the candidate.\n");
      git("add", "package.json", "scripts", "test");
      git("commit", "--quiet", "--no-gpg-sign", "-m", "Add check and unit test");
      const head = git("rev-parse", "HEAD");
      git("switch", "--quiet", "next");
      expect(git("rev-parse", "HEAD")).toBe(base);
      expect(readFileSync(join(repo, "package.json"), "utf8")).not.toContain("zz-fixture-only");
      expect(existsSync(join(repo, headOnlyTest))).toBe(false);
      const plan = (labels: string) => {
        const child = Bun.spawnSync([process.execPath, join(root, "scripts/guard-checks.ts"), "origin/next", head, "--json"], {
          cwd: repo,
          env: { ...process.env, CI_LABELS: labels },
          stdout: "pipe",
          stderr: "pipe",
        });
        expect(child.exitCode, child.stderr.toString()).toBe(0);
        const lines = child.stdout.toString().trim().split("\n");
        expect(lines).toHaveLength(1);
        return JSON.parse(lines[0]!) as {
          base: string;
          head: string;
          jobs: { check: string; command: string; engine: string | null; engines?: string[] }[];
          picks: { command: string; kind: string; reason: string }[];
        };
      };
      const parsed = plan("");
      expect(Object.keys(parsed).sort()).toEqual(["base", "head", "jobs", "picks"]);
      expect(parsed.jobs.map(({ command }) => command)).toEqual(parsed.picks.map(({ command }) => command));
      expect(new Set(parsed.jobs.filter(({ check }) => check !== "zz-fixture-only:check").map(({ engine }) => engine)))
        .toEqual(new Set([null]));
      const browserJobs = (labels: string) => {
        const { jobs } = plan(labels);
        expect(jobs.filter(({ check }) => check !== "zz-fixture-only:check"))
          .toEqual(parsed.jobs.filter(({ check }) => check !== "zz-fixture-only:check"));
        return jobs.filter(({ check }) => check === "zz-fixture-only:check");
      };
      for (const [labels, engines] of [
        ["", ["chromium"]],
        ["browser:firefox", ["chromium", "firefox"]],
        ["full-ci browser:webkit unrelated", ["chromium", "webkit"]],
        ["browser:webkit browser:firefox browser:webkit", ["chromium", "firefox", "webkit"]],
      ] as const) {
        expect(browserJobs(labels)).toEqual([{
          check: "zz-fixture-only:check",
          command: "bun run zz-fixture-only:check",
          engine: engines[0]!,
          ...(engines.length > 1 ? { engines: [...engines] } : {}),
        }]);
      }
      expect(parsed.base).toBe(base);
      expect(parsed.head).toBe(head);
      expect(parsed.picks[0]).toEqual({ command: "bun run build", kind: "build", reason: "always (first)" });
      for (const pick of parsed.picks) {
        expect(Object.keys(pick).sort()).toEqual(["command", "kind", "reason"]);
        expect(pick.reason.length).toBeGreaterThan(0);
      }
      const added = parsed.picks.find((pick) => pick.command === "bun run zz-fixture-only:check");
      expect(added).toEqual({
        command: "bun run zz-fixture-only:check",
        kind: "browser",
        reason: "package.json script zz-fixture-only:check added; direct check file scripts/check-zz-fixture-only.ts in the head's package.json scripts",
      });
      expect(parsed.picks.find((pick) => pick.command.includes("changelog:check"))).toEqual({
        command: `CHANGELOG_BASE=${base} CHANGELOG_BASE_REF=next CHANGELOG_HEAD=${head} bun run changelog:check`,
        kind: "static",
        reason: "always",
      });
      expect(parsed.picks.find((pick) => pick.command === `bun test --isolate ${headOnlyTest}`)).toEqual({
        command: `bun test --isolate ${headOnlyTest}`,
        kind: "tests",
        reason: `matching unit tests (${headOnlyTest})`,
      });
      const commands = parsed.picks.map((pick) => pick.command);
      expect(new Set(commands).size).toBe(commands.length);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 30000);

  test("CLI path: a head that adds a browser-checks file and its package.json script is picked from the head tree", () => {
    // The case #2099 will hit: the diff has package.json (new script) and
    // browser-checks/<new>.pw.ts; the base GROUPS cannot name the new check.
    const repo = mkdtempSync(join(tmpdir(), "guard-head-browser-"));
    const git = (...args: string[]): string => {
      const result = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "pipe" });
      expect(result.exitCode, result.stderr.toString()).toBe(0);
      return result.stdout.toString().trim();
    };
    try {
      git("init", "--quiet", "--initial-branch=next");
      git("config", "user.name", "Fixture");
      git("config", "user.email", "fixture@example.com");
      writeFileSync(join(repo, "package.json"), readFileSync("package.json", "utf8"));
      mkdirSync(join(repo, "src/components"), { recursive: true });
      mkdirSync(join(repo, "src/styles/components"), { recursive: true });
      mkdirSync(join(repo, "scripts/conformance"), { recursive: true });
      writeFileSync(join(repo, "src/components/.gitkeep"), "");
      writeFileSync(join(repo, "src/styles/components/.gitkeep"), "");
      writeFileSync(join(repo, "scripts/conformance/matrix-bindings.ts"), "export const bindings = [];\n");
      git("add", "package.json", "src", "scripts");
      git("commit", "--quiet", "--no-gpg-sign", "-m", "Base");
      const base = git("rev-parse", "HEAD");
      git("update-ref", "refs/remotes/origin/next", base);
      git("switch", "--quiet", "-c", "candidate");
      const pwFile = "browser-checks/zz-head-browser.pw.ts";
      const checkName = "zz-head-browser:check";
      const pkg = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as {
        scripts: Record<string, string>;
        exports?: Record<string, unknown>;
      };
      expect(checkName in pkg.scripts).toBe(false);
      pkg.scripts[checkName] = `bunx --bun playwright test ${pwFile}`;
      // #2099's real case: package.json changes beyond scripts (an exports
      // entry) AND adds the script, so the narrow scripts-only path cannot
      // pick it — only the head-tree browser-check loop can.
      pkg.exports = { ...(pkg.exports ?? {}), "./core/zz-head": "./dist/core/zz-head/index.js" };
      writeFileSync(join(repo, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
      mkdirSync(join(repo, "browser-checks"), { recursive: true });
      writeFileSync(join(repo, pwFile), "// Present only in the candidate.\n");
      git("add", "package.json", "browser-checks");
      git("commit", "--quiet", "--no-gpg-sign", "-m", "Add browser check and its script");
      const head = git("rev-parse", "HEAD");
      git("switch", "--quiet", "next");
      expect(readFileSync(join(repo, "package.json"), "utf8")).not.toContain(checkName);
      expect(existsSync(join(repo, pwFile))).toBe(false);
      const child = Bun.spawnSync([process.execPath, join(root, "scripts/guard-checks.ts"), "origin/next", head, "--json"], {
        cwd: repo,
        env: { ...process.env, CI_LABELS: "" },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(child.exitCode, child.stderr.toString()).toBe(0);
      const parsed = JSON.parse(child.stdout.toString().trim().split("\n")[0]!) as {
        picks: { command: string; kind: string; reason: string }[];
      };
      const added = parsed.picks.find((pick) => pick.command === `bun run ${checkName}`);
      expect(added?.kind).toBe("browser");
      expect(added?.reason).toContain(`browser check file ${pwFile} in the head's package.json scripts`);
      // The scripts-only package.json path must NOT have picked it.
      expect(added?.reason ?? "").not.toContain(`package.json script ${checkName}`);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 30000);

  test("CLI path: only a browser-checks file changes and package.json is unchanged, still picked via the head's scripts", () => {
    // The case the scripts-only path cannot see: the head tree adds
    // browser-checks/x.pw.ts while package.json is identical at base and head,
    // so the pick can only come from loading the head package.json scripts.
    const repo = mkdtempSync(join(tmpdir(), "guard-head-browser-only-"));
    const git = (...args: string[]): string => {
      const result = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "pipe" });
      expect(result.exitCode, result.stderr.toString()).toBe(0);
      return result.stdout.toString().trim();
    };
    try {
      git("init", "--quiet", "--initial-branch=next");
      git("config", "user.name", "Fixture");
      git("config", "user.email", "fixture@example.com");
      const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
        scripts: Record<string, string>;
        exports?: Record<string, unknown>;
      };
      const pwFile = "browser-checks/zz-unchanged-pkg.pw.ts";
      const checkName = "zz-unchanged-pkg:check";
      expect(checkName in pkg.scripts).toBe(false);
      pkg.scripts[checkName] = `bunx --bun playwright test ${pwFile}`;
      writeFileSync(join(repo, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
      mkdirSync(join(repo, "src/components"), { recursive: true });
      mkdirSync(join(repo, "src/styles/components"), { recursive: true });
      mkdirSync(join(repo, "scripts/conformance"), { recursive: true });
      writeFileSync(join(repo, "src/components/.gitkeep"), "");
      writeFileSync(join(repo, "src/styles/components/.gitkeep"), "");
      writeFileSync(join(repo, "scripts/conformance/matrix-bindings.ts"), "export const bindings = [];\n");
      git("add", "package.json", "src", "scripts");
      git("commit", "--quiet", "--no-gpg-sign", "-m", "Base");
      const base = git("rev-parse", "HEAD");
      git("update-ref", "refs/remotes/origin/next", base);
      git("switch", "--quiet", "-c", "candidate");
      // Only the browser-checks file changes; package.json is untouched.
      mkdirSync(join(repo, "browser-checks"), { recursive: true });
      writeFileSync(join(repo, pwFile), "// Present only in the candidate.\n");
      git("add", "browser-checks");
      git("commit", "--quiet", "--no-gpg-sign", "-m", "Add browser check file only");
      const head = git("rev-parse", "HEAD");
      git("switch", "--quiet", "next");
      expect(existsSync(join(repo, pwFile))).toBe(false);
      const child = Bun.spawnSync([process.execPath, join(root, "scripts/guard-checks.ts"), "origin/next", head, "--json"], {
        cwd: repo,
        env: { ...process.env, CI_LABELS: "" },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(child.exitCode, child.stderr.toString()).toBe(0);
      const parsed = JSON.parse(child.stdout.toString().trim().split("\n")[0]!) as {
        picks: { command: string; kind: string; reason: string }[];
      };
      const added = parsed.picks.find((pick) => pick.command === `bun run ${checkName}`);
      expect(added?.kind).toBe("browser");
      expect(added?.reason).toContain(`browser check file ${pwFile} in the head's package.json scripts`);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 30000);

  test("picks every release-independent step of ci.yml's package job for #1949, src/, scripts/build*, and styles", () => {
    // Parse ci.yml's package job directly so new package-job steps cannot silently drift.
    const ciYml = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
    const packageBlock = ciYml.split(/^  package:\n/m)[1]?.split(/^  [a-z0-9_-]+:\n/m)[0] ?? "";
    expect(packageBlock.length).toBeGreaterThan(0);
    const excluded = new Set(["size:report", "combined-stylesheet-pins:check", "matrix:provenance"]);
    const ciPackageChecks = [...packageBlock.matchAll(/^\s+run:\s+bun run ([a-z0-9:_-]+)\s*$/gm)]
      .map((m) => m[1]!)
      .filter((name) => !excluded.has(name));
    expect(ciPackageChecks).toContain("classes:check");
    expect(ciPackageChecks).toContain("dist-modules:check");
    expect(ciPackageChecks).toContain("ssr-comments:check");
    expect(ciPackageChecks).toContain("ssr-consumer:check");
    expect(ciPackageChecks).toContain("notice:check");
    expect(ciPackageChecks).toContain("docs-imports:check");
    expect(ciPackageChecks).toContain("declaration-docs:check");
    expect(ciPackageChecks).toContain("declaration-exports:check");
    expect(ciPackageChecks).toContain("adapters:size");

    // Red first with #1949's own diff (9fe6802d7^1..9fe6802d7 when in history).
    const pr1949Diff = Bun.spawnSync(
      ["git", "-C", root, "diff", "--name-only", "9fe6802d7^1", "9fe6802d7"],
      { stdout: "pipe", stderr: "pipe" },
    );
    const pr1949Files = pr1949Diff.exitCode === 0
      ? pr1949Diff.stdout.toString().split("\n").map((s) => s.trim()).filter(Boolean)
      : ["src/components/text-field/group.ts", "src/elements/text-field-group.ts", "src/styles/components/_text-field.scss"];
    expect(pr1949Files.length).toBeGreaterThan(0);

    for (const [label, changedFiles] of [
      ["#1949 diff", pr1949Files],
      ["src/ change", ["src/components/button/button.ts"]],
      ["scripts/build* change", ["scripts/build-styles.ts"]],
      ["stylesheet change", ["src/styles/components/_button.scss"]],
      ["README.md change", ["README.md"]],
      ["docs/ change", ["docs/guide.md"]],
      ["NOTICE change", ["NOTICE"]],
      ["package.json change", ["package.json"]],
      ["bun.lock change", ["bun.lock"]],
      ["package check script change", ["scripts/check-class-names.ts"]],
    ] as const) {
      const selected = selectGuardChecks({ files: changedFiles, components, scripts, imports, matrixInputs, styleImporters });
      const names = new Set(selected.map((c) => c.check));
      for (const check of ciPackageChecks) {
        expect(names.has(check), `${label} missing package job step: ${check}`).toBe(true);
        expect(guardKind(check), `${check} must be classified as package`).toBe("package");
      }
    }

    // An unrelated repo doc (AGENTS.md) does not pull the package job steps.
    const unrelatedDoc = new Set(namesOf(["AGENTS.md"]));
    expect(unrelatedDoc.has("classes:check")).toBe(false);
    expect(unrelatedDoc.has("adapters:size")).toBe(false);
  });

  test("when a shared file widens selection to full, changed component files still add their own checks", () => {
    const selectManifest = JSON.parse(
      readFileSync(join(root, "scripts/ci-checks/select.json"), "utf8"),
    ) as { checks: string[] };
    expect(selectManifest.checks.length).toBeGreaterThan(0);

    const sharedOnly = selectGuardChecks({
      files: ["package.json"],
      components,
      scripts,
      imports,
      matrixInputs,
      styleImporters,
    });
    const componentOnly = selectGuardChecks({
      files: ["src/components/select/features.ts"],
      components,
      scripts,
      imports,
      matrixInputs,
      styleImporters,
    });
    const combined = selectGuardChecks({
      files: ["src/components/select/features.ts", "package.json"],
      components,
      scripts,
      imports,
      matrixInputs,
      styleImporters,
    });

    const combinedByCheck = new Map(combined.map((entry) => [entry.check, entry]));
    for (const check of selectManifest.checks) {
      expect(combinedByCheck.has(check), `select + package.json missing ${check}`).toBe(true);
    }
    // Select's own checks not in the core set carry the expected reason.
    const sharedNames = new Set(sharedOnly.map((entry) => entry.check));
    for (const check of ["select:check", "select-popup:check", "select-pressed-state:check"]) {
      expect(sharedNames.has(check)).toBe(false);
      expect(combinedByCheck.get(check)?.reasons).toContain("changed component beside a shared file");
    }

    // Shared file alone stays unchanged (no select-only checks pulled in).
    expect(sharedNames.has("select:check")).toBe(false);
    expect(sharedNames.has("select-popup:check")).toBe(false);
    expect(sharedOnly.every((entry) => !entry.reasons.includes("changed component beside a shared file"))).toBe(true);

    // Component alone stays unchanged (no core-set widening, no beside-shared reason).
    const compNames = new Set(componentOnly.map((entry) => entry.check));
    for (const check of selectManifest.checks) expect(compNames.has(check)).toBe(true);
    expect(componentOnly.every((entry) => !entry.reasons.includes("changed component beside a shared file"))).toBe(true);

    // Component stylesheet beside a shared file also pulls that component's checks.
    const styleBesideShared = selectGuardChecks({
      files: ["src/styles/components/_tooltip.scss", "package.json"],
      components,
      scripts,
      imports,
      matrixInputs,
      styleImporters,
    });
    const styleByCheck = new Map(styleBesideShared.map((entry) => [entry.check, entry]));
    expect(styleByCheck.has("tooltip:check")).toBe(true);
    expect(styleByCheck.get("tooltip:check")?.reasons).toContain("changed component beside a shared file");
  });

  test("bottom-app-bar-toolbar:check gets PROTOTYPE_BASE_SHA from the comparison base", () => {
    const comparison = { base: "a".repeat(40), branch: "next", head: "b".repeat(40) };
    const checks = [{ check: "bottom-app-bar-toolbar:check", reasons: ["changed component (bottom-app-bar)"] }];
    expect(guardPicks(checks, comparison)).toEqual([
      {
        command: `PROTOTYPE_BASE_SHA=${comparison.base} bun run bottom-app-bar-toolbar:check`,
        kind: "browser",
        reason: "changed component (bottom-app-bar)",
      },
    ]);
    expect(formatGuardChecks(checks, comparison)).toBe(
      `PROTOTYPE_BASE_SHA=${comparison.base} bun run bottom-app-bar-toolbar:check  # changed component (bottom-app-bar)`,
    );
  });

  test("a diff adding a script to STANDALONE_CHECK_SCRIPTS still gets the core set from the base selector", () => {
    const repo = mkdtempSync(join(tmpdir(), "guard-checks-base-union."));
    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    };
    const runGit = (cwd: string, ...args: string[]) => {
      const res = Bun.spawnSync(["git", ...args], { cwd, env: gitEnv, stdout: "pipe", stderr: "pipe" });
      expect(res.exitCode, `git ${args.join(" ")}: ${res.stderr.toString()}`).toBe(0);
      return res.stdout.toString().trim();
    };
    try {
      rmSync(repo, { recursive: true, force: true });
      runGit(root, "clone", "--shared", "--quiet", root, repo);
      const repoNodeModules = join(root, "node_modules");
      const wtNodeModules = join(repo, "node_modules");
      if (existsSync(repoNodeModules) && !existsSync(wtNodeModules)) {
        symlinkSync(repoNodeModules, wtNodeModules, "dir");
      }
      const liveGuardChecks = readFileSync(join(root, "scripts/guard-checks.ts"), "utf8");
      const gcPath = join(repo, "scripts/guard-checks.ts");
      writeFileSync(gcPath, liveGuardChecks);
      writeFileSync(join(repo, "scripts/ci-check-plan.ts"), readFileSync(join(root, "scripts/ci-check-plan.ts"), "utf8"));
      writeFileSync(join(repo, "scripts/ci-checks.ts"), readFileSync(join(root, "scripts/ci-checks.ts"), "utf8"));
      runGit(repo, "add", "scripts/guard-checks.ts", "scripts/ci-check-plan.ts", "scripts/ci-checks.ts");
      const diffCheck = Bun.spawnSync(["git", "-C", repo, "diff", "--cached", "--quiet"]);
      if (diffCheck.exitCode !== 0) runGit(repo, "commit", "-q", "-m", "test: sync live guard-checks");
      const baseSha = runGit(repo, "rev-parse", "HEAD");

      // Candidate adds a brand-new script and registers it in STANDALONE_CHECK_SCRIPTS
      // so the candidate's own selector would skip the core set.
      const marker = '  "scripts/check-prefix.ts": ["prefix:check"],\n';
      expect(liveGuardChecks).toContain(marker);
      writeFileSync(join(repo, "scripts/check-zz-standalone-demo.ts"), "export const ok = true;\n");
      writeFileSync(
        gcPath,
        liveGuardChecks.replace(marker, `${marker}  "scripts/check-zz-standalone-demo.ts": ["lint"],\n`),
      );
      runGit(repo, "add", "scripts/check-zz-standalone-demo.ts", "scripts/guard-checks.ts");
      runGit(repo, "commit", "-q", "-m", "test: register standalone demo script");
      const headSha = runGit(repo, "rev-parse", "HEAD");

      const child = Bun.spawnSync(
        ["bun", "run", join(repo, "scripts/guard-checks.ts"), baseSha, headSha, "--json"],
        { cwd: repo, stdout: "pipe", stderr: "pipe" },
      );
      expect(child.exitCode, child.stderr.toString()).toBe(0);
      const parsed = JSON.parse(child.stdout.toString().trim()) as {
        picks: { command: string; kind: string; reason: string }[];
        jobs: { check: string; command: string; engine: string | null }[];
      };
      const corePick = parsed.picks.find((p) => p.command === "bun run core:check");
      expect(corePick).toBeDefined();
      expect(corePick?.reason).toContain("picked by the base selector");
      // No duplicate commands after union.
      const cmds = parsed.picks.map((p) => p.command);
      expect(new Set(cmds).size).toBe(cmds.length);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 30000);

  test("when the base selector cannot run on a selector-touching diff, guard-checks fails loudly", () => {
    const repo = mkdtempSync(join(tmpdir(), "guard-checks-base-fail."));
    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    };
    const runGit = (cwd: string, ...args: string[]) => {
      const res = Bun.spawnSync(["git", ...args], { cwd, env: gitEnv, stdout: "pipe", stderr: "pipe" });
      expect(res.exitCode, `git ${args.join(" ")}: ${res.stderr.toString()}`).toBe(0);
      return res.stdout.toString().trim();
    };
    try {
      rmSync(repo, { recursive: true, force: true });
      runGit(root, "clone", "--shared", "--quiet", root, repo);
      const repoNodeModules = join(root, "node_modules");
      const wtNodeModules = join(repo, "node_modules");
      if (existsSync(repoNodeModules) && !existsSync(wtNodeModules)) {
        symlinkSync(repoNodeModules, wtNodeModules, "dir");
      }
      const gcPath = join(repo, "scripts/guard-checks.ts");
      const realSrc = readFileSync(join(root, "scripts/guard-checks.ts"), "utf8");
      // Base commit has a broken guard-checks.ts.
      writeFileSync(gcPath, 'console.error("broken base selector"); process.exit(1);\n');
      runGit(repo, "add", "scripts/guard-checks.ts");
      runGit(repo, "commit", "-q", "-m", "test: broken base selector");
      const brokenBaseSha = runGit(repo, "rev-parse", "HEAD");

      // Head commit restores the real guard-checks.ts.
      writeFileSync(gcPath, realSrc);
      writeFileSync(join(repo, "scripts/ci-check-plan.ts"), readFileSync(join(root, "scripts/ci-check-plan.ts"), "utf8"));
      writeFileSync(join(repo, "scripts/ci-checks.ts"), readFileSync(join(root, "scripts/ci-checks.ts"), "utf8"));
      runGit(repo, "add", "scripts/guard-checks.ts", "scripts/ci-check-plan.ts", "scripts/ci-checks.ts");
      runGit(repo, "commit", "-q", "-m", "test: restore selector");
      const fixedHeadSha = runGit(repo, "rev-parse", "HEAD");

      const child = Bun.spawnSync(
        ["bun", "run", join(repo, "scripts/guard-checks.ts"), brokenBaseSha, fixedHeadSha, "--json"],
        { cwd: repo, stdout: "pipe", stderr: "pipe" },
      );
      expect(child.exitCode).not.toBe(0);
      expect(child.stderr.toString()).toContain("base selector");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 30000);

  test("src/elements/select.ts alone and beside package.json both pick select:check", () => {
    const alone = selectGuardChecks({
      files: ["src/elements/select.ts"],
      components,
      scripts,
      imports,
      elements,
      matrixInputs,
      styleImporters,
    });
    const aloneNames = new Set(alone.map((entry) => entry.check));
    expect(aloneNames.has("select:check")).toBe(true);

    const besideShared = selectGuardChecks({
      files: ["src/elements/select.ts", "package.json"],
      components,
      scripts,
      imports,
      elements,
      matrixInputs,
      styleImporters,
    });
    const besideByCheck = new Map(besideShared.map((entry) => [entry.check, entry]));
    expect(besideByCheck.has("select:check")).toBe(true);
    expect(besideByCheck.get("select:check")?.reasons).toContain("changed component beside a shared file");
  });

  test("when the base selector returns empty jobs or no readable check names, guard-checks fails loudly", () => {
    const repo = mkdtempSync(join(tmpdir(), "guard-checks-base-empty."));
    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    };
    const runGit = (cwd: string, ...args: string[]) => {
      const res = Bun.spawnSync(["git", ...args], { cwd, env: gitEnv, stdout: "pipe", stderr: "pipe" });
      expect(res.exitCode, `git ${args.join(" ")}: ${res.stderr.toString()}`).toBe(0);
      return res.stdout.toString().trim();
    };
    try {
      rmSync(repo, { recursive: true, force: true });
      runGit(root, "clone", "--shared", "--quiet", root, repo);
      const repoNodeModules = join(root, "node_modules");
      const wtNodeModules = join(repo, "node_modules");
      if (existsSync(repoNodeModules) && !existsSync(wtNodeModules)) {
        symlinkSync(repoNodeModules, wtNodeModules, "dir");
      }
      const gcPath = join(repo, "scripts/guard-checks.ts");
      const realSrc = readFileSync(join(root, "scripts/guard-checks.ts"), "utf8");
      // Base commit returns valid JSON with empty jobs and picks (exit 0).
      writeFileSync(gcPath, 'console.log(JSON.stringify({ base: "a", head: "b", picks: [], jobs: [] }));\n');
      runGit(repo, "add", "scripts/guard-checks.ts");
      runGit(repo, "commit", "-q", "-m", "test: empty base selector");
      const emptyBaseSha = runGit(repo, "rev-parse", "HEAD");

      writeFileSync(gcPath, realSrc);
      writeFileSync(join(repo, "scripts/ci-check-plan.ts"), readFileSync(join(root, "scripts/ci-check-plan.ts"), "utf8"));
      writeFileSync(join(repo, "scripts/ci-checks.ts"), readFileSync(join(root, "scripts/ci-checks.ts"), "utf8"));
      runGit(repo, "add", "scripts/guard-checks.ts", "scripts/ci-check-plan.ts", "scripts/ci-checks.ts");
      runGit(repo, "commit", "-q", "-m", "test: restore selector");
      const fixedHeadSha = runGit(repo, "rev-parse", "HEAD");

      const child = Bun.spawnSync(
        ["bun", "run", join(repo, "scripts/guard-checks.ts"), emptyBaseSha, fixedHeadSha, "--json"],
        { cwd: repo, stdout: "pipe", stderr: "pipe" },
      );
      expect(child.exitCode).not.toBe(0);
      expect(child.stderr.toString()).toContain("no check names");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  }, 30000);

  test("a diff of src/elements/tooltip.ts alone picks bun run scripts/generate-adapters.ts --check as static", () => {
    const selected = selectGuardChecks({
      files: ["src/elements/tooltip.ts"],
      components,
      scripts,
      imports,
      elements,
      matrixInputs,
      styleImporters,
    });
    const cmd = "bun run scripts/generate-adapters.ts --check";
    const entry = selected.find((item) => item.check === cmd);
    expect(entry).toBeDefined();
    expect(entry?.reasons).toContain("always");
    expect(guardKind(cmd)).toBe("static");
    const job = guardJobs(selected, []).find((j) => j.check === cmd);
    expect(job).toEqual({ check: cmd, command: cmd, engine: null });
  });

  test("#2021 diff picks touch-selection:check and adapter checks, and #2028 diff picks text-field checks via checkExercises + built paths", () => {
    const diffOrFallback = (base: string, head: string, fallback: readonly string[]): string[] => {
      const res = Bun.spawnSync(["git", "-C", root, "diff", "--name-only", `${base}..${head}`], {
        stdout: "pipe",
        stderr: "pipe",
      });
      if (res.exitCode !== 0) return [...fallback];
      const files = res.stdout.toString().split("\n").map((s) => s.trim()).filter(Boolean);
      return files.length > 0 ? files : [...fallback];
    };

    const pr2021Files = diffOrFallback(
      "8216e916133b5223f668575e12ab687b61860576",
      "c86951e9e3fbc719840847fd2d13a4f2a009fcbe",
      ["src/components/dialog/features.ts", "src/elements/dialog.ts", "src/elements/tooltip.ts", "package.json"],
    );
    const pr2021Names = new Set(
      selectGuardChecks({
        files: pr2021Files,
        components,
        scripts,
        imports,
        elements,
        exercises,
        matrixInputs,
        styleImporters,
      }).map((c) => c.check),
    );
    for (const expected of [
      "touch-selection:check",
      "react:check",
      "vue:check",
      "solid:check",
      "svelte:check",
      "vue-ssr:check",
      "solid-ssr:check",
      "svelte-ssr:check",
    ]) {
      expect(pr2021Names.has(expected), `#2021 diff missing ${expected}`).toBe(true);
    }

    const pr2028Files = diffOrFallback(
      "c86951e9e3fbc719840847fd2d13a4f2a009fcbe",
      "ec3e7c73a321547989bc80993cb75ba49d2bbce0",
      ["src/components/select/features.ts", "src/styles/components/_select.scss", "package.json"],
    );
    const pr2028Names = new Set(
      selectGuardChecks({
        files: pr2028Files,
        components,
        scripts,
        imports,
        elements,
        exercises,
        matrixInputs,
        styleImporters,
      }).map((c) => c.check),
    );
    for (const expected of ["text-field-pressed-state:check", "text-field-group:check"]) {
      expect(pr2028Names.has(expected), `#2028 diff missing ${expected}`).toBe(true);
    }
  });

  test("any change under src/components, src/elements or src/styles picks touch-selection:check; docs-only does not", () => {
    for (const files of [
      ["src/components/snackbar/snackbar.ts"],
      ["src/styles/components/_snackbar.scss"],
      ["src/components/side-sheet/features/structure.ts"],
      ["src/elements/select.ts"],
      ["src/styles/abstract/_mixins.scss"],
    ]) {
      const names = new Set(
        selectGuardChecks({
          files,
          components,
          scripts,
          imports,
          elements,
          exercises,
          matrixInputs,
          styleImporters,
        }).map((c) => c.check),
      );
      expect(names.has("touch-selection:check"), `${files.join(", ")} missing touch-selection:check`).toBe(true);
    }

    const docsOnly = new Set(
      selectGuardChecks({
        files: ["AGENTS.md"],
        components,
        scripts,
        imports,
        elements,
        exercises,
        matrixInputs,
        styleImporters,
      }).map((c) => c.check),
    );
    expect(docsOnly.has("touch-selection:check")).toBe(false);
  });

  test("a change under conformance/matrix/ picks tests that read conformance/matrix records (#2071)", () => {
    const repoTests = Bun.spawnSync(["git", "-C", root, "ls-files", "test/"], { stdout: "pipe", stderr: "pipe" })
      .stdout.toString().split("\n").map((s) => s.trim()).filter((f) => /\.test\.tsx?$/.test(f));
    const matrixReaders = collectMatrixReadingTests(repoTests, (path) => {
      try {
        return readFileSync(join(root, path), "utf8");
      } catch {
        return null;
      }
    });
    const gitReaders = matrixReadingTestsAtGitRef("HEAD");
    expect(gitReaders).toEqual(matrixReaders);
    for (const required of [
      "test/scripts/md3io-export-totals.test.ts",
      "test/scripts/coverage-totals.test.ts",
      "test/scripts/matrix-appearance-coverage.test.ts",
      "test/scripts/token-generator.test.ts",
    ]) {
      expect(matrixReaders, `missing live matrix reader ${required}`).toContain(required);
    }
    for (const excluded of [
      "test/scripts/gradient-state-layer-probe.test.ts",
      "test/scripts/matrix-comparable.test.ts",
      "test/scripts/matrix-inputs.test.ts",
      "test/scripts/matrix-limit-citation.test.ts",
      "test/scripts/check-matrix-provenance.test.ts",
    ]) {
      expect(matrixReaders, `unexpected non-reader ${excluded}`).not.toContain(excluded);
    }
    expect(matrixReaders.some((f) => f.startsWith("test/build/"))).toBe(false);

    const matrixDiff = selectGuardChecks({
      files: ["conformance/matrix/navigation-bar.json"],
      components,
      scripts,
      imports,
      elements,
      exercises,
      matrixInputs,
      styleImporters,
      testFiles: repoTests,
      matrixReadingTests: matrixReaders,
    });
    const matrixChecks = new Set(matrixDiff.map((c) => c.check));
    expect(matrixChecks.has("bun test --isolate test/scripts/md3io-export-totals.test.ts")).toBe(true);
    for (const reader of matrixReaders) {
      expect(matrixChecks.has(`bun test --isolate ${reader}`), `missing matrix reader ${reader}`).toBe(true);
    }

    const docsOnly = new Set(
      selectGuardChecks({
        files: ["AGENTS.md"],
        components,
        scripts,
        imports,
        elements,
        exercises,
        matrixInputs,
        styleImporters,
        testFiles: repoTests,
        matrixReadingTests: matrixReaders,
      }).map((c) => c.check),
    );
    expect(docsOnly.has("bun test --isolate test/scripts/md3io-export-totals.test.ts")).toBe(false);
  });
});
