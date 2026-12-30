import { describe, expect, setDefaultTimeout, test } from "bun:test";

setDefaultTimeout(30_000);
import { createHash } from "node:crypto";
import { copyFile, mkdtemp, mkdir, readdir, rm, symlink, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sass from "sass";
import { assemble, parseFragment } from "../../scripts/changelog-fragments";
import { evaluateBackportLabel, isFixTitle } from "../../scripts/release/backport-label";
import {
  BACKPORT_QUEUED_ISSUE_TITLE,
  evaluateLocalBackportPrecheck,
  formatBackportCheckFailureComment,
  formatBackportQueuedIssueBody,
  mergedBackportStatus,
  selectBackportQueuedIssue,
  formatConflictComment,
  formatConflictIssue,
  formatOneLineFailure,
  formatPrepareFailureIssue,
  formatReleasePrBody,
  inBackportWorktree,
  isRegenerableGeneratedFile,
  nextPatchVersion,
  parseBackportCliArgs,
  regenerateSassSourceDigests,
  regenerateStylesheetSnapshot,
  runBackportInRepo,
  verifyBackportInReleaseBranch,
  waitForBackportInReleaseBranch,
} from "../../scripts/release/backport";
import {
  checkForwardMergeVersionFloor,
  compareSemver,
  formatVersionRegressionIssue,
  nextVersionAfterForwardMerge,
  runForwardMergeInRepo,
} from "../../scripts/release/forward-merge";
import { deriveMinorVersion, formatWeeklyMinorPrBody, runWeeklyMinorInRepo } from "../../scripts/release/weekly-minor";
import { formatReleaseSizeLine } from "../../scripts/release/release-size";
import { commitPreparedRelease, releaseCommitSubject } from "../../scripts/release-prepare";
import { dispatchCiForReleaseBranch, hasWorkflowDispatchTrigger, prNumberFromUrl } from "../../scripts/release/dispatch-ci";
import { resolveReleaseFiles } from "../../scripts/release/generated-files";

const git = async (cwd: string, ...args: string[]): Promise<string> => {
  const proc = Bun.spawn(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed (${code}): ${stderr || stdout}`);
  return stdout.trim();
};

async function createFixtureRepo() {
  const root = await mkdtemp(join(tmpdir(), "mtrl-release-fixture-"));
  const remote = join(root, "remote.git");
  const work = join(root, "work");
  await git(root, "init", "--bare", remote);
  await git(root, "clone", remote, work);
  // The release workflows configure a repo-local identity before running the
  // scripts; CI runners have no global user.name/user.email to fall back on.
  await git(work, "config", "user.name", "Test");
  await git(work, "config", "user.email", "test@example.com");
  await git(work, "checkout", "-b", "main");
  await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.20.0" }, null, 2) + "\n");
  await writeFile(join(work, "CHANGELOG.md"), "# Changelog\n\n## [Unreleased]\n\n## [3.20.0] - 2026-12-18\n\n### Added\n- **Button**: initial 3.20.0 (#1)\n");
  await writeFile(join(work, "app.ts"), "export const value = 1;\n");
  await git(work, "add", ".");
  await git(work, "commit", "-m", "release: bump material to 3.20.0");
  await git(work, "tag", "v3.20.0");
  await git(work, "push", "-u", "origin", "main", "--tags");
  await git(work, "checkout", "-b", "next");
  await git(work, "push", "-u", "origin", "next");
  return { root, remote, work };
}

describe("backport-label gate", () => {
  test("requires exactly one of backport or no-backport on fix PRs into next", () => {
    expect(isFixTitle("fix: border overlap")).toBe(true);
    expect(isFixTitle("fix(scroll-field): border overlap")).toBe(true);
    expect(isFixTitle("fix(menu)!: breaking fix")).toBe(true);
    expect(isFixTitle("feat(menu): new option")).toBe(false);
    expect(isFixTitle("chore(ci): update cache")).toBe(false);

    expect(evaluateBackportLabel("fix(scroll-field): border overlap", []).ok).toBe(false);
    expect(evaluateBackportLabel("fix(scroll-field): border overlap", ["bug"]).ok).toBe(false);
    expect(evaluateBackportLabel("fix(scroll-field): border overlap", ["backport", "no-backport"]).ok).toBe(false);
    expect(evaluateBackportLabel("fix(scroll-field): border overlap", ["backport"]).ok).toBe(true);
    expect(evaluateBackportLabel("fix(scroll-field): border overlap", ["no-backport"]).ok).toBe(true);
    expect(evaluateBackportLabel("feat(menu): new option", []).ok).toBe(true);
    expect(evaluateBackportLabel("docs: update README", []).ok).toBe(true);
  });

  test("passes an outside fix PR with neither label while keeping both labels failing and team PRs pending", () => {
    expect(evaluateBackportLabel("fix(button): preserve shape", [], { outside: true })).toEqual({
      ok: true,
      state: "success",
      isFix: true,
      reason: "Maintainers choose the backport label before merging.",
    });
    expect(evaluateBackportLabel("fix(button): preserve shape", ["backport", "no-backport"], { outside: true })).toMatchObject({
      ok: false,
      state: "failure",
      isFix: true,
    });
    expect(evaluateBackportLabel("fix(button): preserve shape", [], { outside: false })).toMatchObject({
      ok: false,
      state: "pending",
      isFix: true,
    });
  });
});

describe("backport version and body helpers", () => {
  test("increments N from latest tag and reuses an open release branch", () => {
    expect(nextPatchVersion(["v3.19.0", "v3.20.0"], [])).toEqual({
      version: "3.20.1",
      branch: "release/3.20.1",
      reused: false,
    });
    expect(nextPatchVersion(["v3.20.0", "v3.20.1"], [])).toEqual({
      version: "3.20.2",
      branch: "release/3.20.2",
      reused: false,
    });
    expect(nextPatchVersion(["v3.20.0"], ["release/3.20.1"])).toEqual({
      version: "3.20.1",
      branch: "release/3.20.1",
      reused: true,
    });
  });

  test("formats release PR body idempotently and includes the measured Size line", () => {
    const first = formatReleasePrBody("3.20.1", [{ prNumber: 1908, title: "fix(scroll-field): border", sha: "abc1234" }], undefined, "Size: 1,234 B packed (+100 B since v3.20.0).");
    expect(first).toContain("#1908");
    expect(first).toContain("Size: 1,234 B packed (+100 B since v3.20.0).");
    const updatedSize = formatReleasePrBody("3.20.1", [{ prNumber: 1912, title: "fix(menu): gap", sha: "def5678" }], first, "Size: 1,300 B packed (+166 B since v3.20.0).");
    expect(updatedSize).toContain("Size: 1,300 B packed (+166 B since v3.20.0).");
    expect(updatedSize).not.toContain("1,234 B");
    const second = formatReleasePrBody(
      "3.20.1",
      [{ prNumber: 1912, title: "fix(menu): gap", sha: "def5678" }],
      first,
    );
    expect(second).toContain("#1908");
    expect(second).toContain("#1912");
    const dup = formatReleasePrBody(
      "3.20.1",
      [{ prNumber: 1908, title: "fix(scroll-field): border", sha: "abc1234" }],
      second,
    );
    expect(dup.match(/#1908/g)?.length).toBe(1);

    const comment = formatConflictComment(1908, "3.20.1", "release/3.20.1", "CONFLICT in app.ts");
    expect(comment).toContain("release/3.20.1");
    expect(comment).toContain("CONFLICT in app.ts");
    const issue = formatConflictIssue(1908, "fix(scroll-field): border", "3.20.1", "release/3.20.1", "CONFLICT in app.ts");
    expect(issue.labels).toEqual(["backport", "bug"]);
    expect(issue.title).toContain("#1908");
    expect(issue.body).toContain("CONFLICT in app.ts");
  });

  test("classifies only regenerable generated files", () => {
    expect(isRegenerableGeneratedFile("scripts/fixtures/sass-config-baseline.json")).toBe(true);
    expect(isRegenerableGeneratedFile("test/styles/full-stylesheet.snapshot.json")).toBe(true);
    expect(isRegenerableGeneratedFile("conformance/matrix/menu.json")).toBe(true);
    expect(isRegenerableGeneratedFile("conformance/matrix/fab-menu.json")).toBe(true);
    expect(isRegenerableGeneratedFile("conformance/matrix/index.json")).toBe(false);
    expect(isRegenerableGeneratedFile("src/components/menu/menu.ts")).toBe(false);
    expect(isRegenerableGeneratedFile(".changes/fix-menu.md")).toBe(false);
    expect(isRegenerableGeneratedFile("package.json")).toBe(false);

    const prepIssue = formatPrepareFailureIssue(1930, "fix(menu): gap", "3.20.1", "release/3.20.1", "pins:check failed");
    expect(prepIssue.title).toBe("Backport prepare failed: #1930 (fix(menu): gap) -> release/3.20.1");
    expect(prepIssue.body).toContain("release:prepare --version 3.20.1");
    expect(prepIssue.labels).toEqual(["backport", "bug"]);
  });

  test("real regeneration helpers rebuild full-stylesheet.snapshot.json and non-main sass-config sources.* digests", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mtrl-backport-regen-"));
    try {
      await mkdir(join(dir, "src/styles/themes"), { recursive: true });
      await mkdir(join(dir, "scripts/fixtures"), { recursive: true });
      await mkdir(join(dir, "test/styles"), { recursive: true });

      await writeFile(
        join(dir, "src/styles/main.scss"),
        "/* comment */\n.mtrl-b { --mtrl-z: 1px; }\n.mtrl-a { --mtrl-a: 2px; .nested { color: red; } }\n",
      );
      await writeFile(join(dir, "src/styles/elements.scss"), "m-button:not(:defined) { display: inline-flex; }\n");
      await writeFile(join(dir, "src/styles/themes/baseline.scss"), ":root { --mtrl-sys-color-primary: #6750a4; }\n");
      await writeFile(
        join(dir, "scripts/fixtures/sass-config-baseline.json"),
        JSON.stringify({
          sources: {
            main: "keep-main-owned-by-combined-pins",
            elements: "stale-elements-digest",
            "themes/baseline": "stale-theme-digest",
          },
          payloads: {},
        }, null, 2) + "\n",
      );

      await regenerateStylesheetSnapshot(dir);
      const snapshot = JSON.parse(await readFile(join(dir, "test/styles/full-stylesheet.snapshot.json"), "utf8")) as {
        selectors: string[];
        properties: string[];
      };
      expect(snapshot).toEqual({
        selectors: [".mtrl-a", ".mtrl-a .nested", ".mtrl-b"],
        properties: ["--mtrl-a", "--mtrl-z"],
      });

      const changedFirst = await regenerateSassSourceDigests(dir);
      expect(changedFirst).toBe(true);
      const updated = JSON.parse(await readFile(join(dir, "scripts/fixtures/sass-config-baseline.json"), "utf8")) as {
        sources: Record<string, string>;
      };
      const expectedElements = createHash("sha256")
        .update(sass.compileString('@use "elements";', { loadPaths: [join(dir, "src/styles")], style: "expanded" }).css)
        .digest("hex");
      const expectedTheme = createHash("sha256")
        .update(sass.compileString('@use "themes/baseline";', { loadPaths: [join(dir, "src/styles")], style: "expanded" }).css)
        .digest("hex");
      expect(updated.sources.main).toBe("keep-main-owned-by-combined-pins");
      expect(updated.sources.elements).toBe(expectedElements);
      expect(updated.sources["themes/baseline"]).toBe(expectedTheme);

      // Second run is a no-op once digests match.
      expect(await regenerateSassSourceDigests(dir)).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("backport and forward-merge on a fixture git repository", () => {
  test.each([
    ["adds reviewed checks and keeps the patch line's checks and runner", true],
    ["refuses a reviewed check whose runner is missing", false],
  ] as const)("backport %s", async (_label, hasRunner) => {
    const { root, work } = await createFixtureRepo();
    try {
      const pkgPath = join(work, "package.json");
      const checksPath = join(work, "scripts/ci-checks.ts");
      const manifestPath = join(work, "scripts/ci-checks/select.json");
      const writeChecks = async (existingRunner: string, extra?: string, includeRunner = true) => {
        const scripts: Record<string, string> = { "select:check": `bun run scripts/${existingRunner}.ts` };
        if (extra) scripts[`${extra}:check`] = `bun run scripts/${extra}.ts`;
        const checks = Object.keys(scripts);
        await Bun.write(pkgPath, JSON.stringify({ name: "material", version: "3.20.0", scripts }, null, 2) + "\n");
        await Bun.write(checksPath, `export const GROUPS = [\n  { group: "select", browsers: "chromium", checks: ${JSON.stringify(checks)} },\n];\n`);
        await Bun.write(manifestPath, JSON.stringify({ checks }, null, 2) + "\n");
        for (const runner of [existingRunner, includeRunner ? extra : undefined]) {
          if (runner) await Bun.write(join(work, `scripts/${runner}.ts`), "export {};\n");
        }
        await git(work, "add", ".");
        await git(work, "commit", "-m", "Register checks");
      };
      await git(work, "checkout", "main");
      await writeChecks("shared");
      const common = await git(work, "rev-parse", "HEAD");
      await git(work, "checkout", "-b", "release/3.20.1");
      await writeChecks("legacy", "patch-only");
      await git(work, "push", "-u", "origin", "release/3.20.1");
      const release = await git(work, "rev-parse", "HEAD");
      await git(work, "checkout", "-b", "fix/reviewed-check", common);
      await writeChecks("shared", "reviewed", hasRunner);
      const source = await git(work, "rev-parse", "HEAD");
      const result = await runBackportInRepo({
        cwd: work, remote: "origin", mainRef: common, commitSha: source, prNumber: 2077,
        prTitle: "fix(select): add reviewed check", openReleaseBranches: ["release/3.20.1"], push: false,
        prepare: async () => {},
      });
      if (!hasRunner) {
        expect(result.status).toBe("conflict");
        if (result.status === "ok") throw new Error("expected a missing runner to stop the backport");
        expect(result.detail).toContain("reviewed:check: missing tracked runner scripts/reviewed.ts");
        expect(await git(work, "rev-parse", "HEAD")).toBe(release);
        expect(await git(work, "status", "--porcelain")).toBe("");
        return;
      }
      expect(result.status).toBe("ok");
      expect(JSON.parse(await readFile(pkgPath, "utf8")).scripts).toEqual({
        "select:check": "bun run scripts/legacy.ts",
        "patch-only:check": "bun run scripts/patch-only.ts",
        "reviewed:check": "bun run scripts/reviewed.ts",
      });
      expect(JSON.parse(await readFile(manifestPath, "utf8")).checks).toEqual([
        "select:check", "patch-only:check", "reviewed:check",
      ]);
      expect((await import(checksPath)).GROUPS[0]).toEqual({
        group: "select", browsers: "chromium", checks: ["select:check", "patch-only:check", "reviewed:check"],
      });

      const failedGeneration = await runBackportInRepo({
        cwd: work, remote: "origin", mainRef: common, commitSha: source, prNumber: 2077,
        prTitle: "fix(select): add reviewed check", openReleaseBranches: ["release/3.20.1"], push: true,
        regenerate: async () => { throw new Error("generation interrupted"); },
        prepare: async () => { throw new Error("preparation must wait for generation"); },
      });
      expect(failedGeneration.status).toBe("prepare-failed");
      if (failedGeneration.status === "ok") throw new Error("expected generation to fail");
      expect(failedGeneration.detail).toBe("generation interrupted");
      expect(await git(work, "ls-remote", "origin", "refs/heads/release/3.20.1")).toStartWith(release);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("the release resolver can keep the next version and refresh the receiving artifacts", async () => {
    const { root, work } = await createFixtureRepo();
    try {
      const baselinePath = "scripts/fixtures/sass-config-baseline.json";
      const indexPath = "conformance/matrix/index.json";
      const writeInputs = async (version: string, pin: string, tag = "m-button") => {
        await Bun.write(join(work, "package.json"), JSON.stringify({ name: "material", version }, null, 2) + "\n");
        await Bun.write(join(work, indexPath), JSON.stringify({ schema: 1, material: version, components: ["menu"] }, null, 2) + "\n");
        await Bun.write(join(work, baselinePath), JSON.stringify({
          payloads: { "styles.css": pin }, ssr: { rows: [{ tag }], modes: { inline: pin, link: pin }, random: "fixed" },
        }, null, 2) + "\n");
        await git(work, "add", ".");
        await git(work, "commit", "-m", `inputs for ${version}`);
      };
      await writeInputs("3.20.0", "base");
      const ancestor = await git(work, "rev-parse", "HEAD");
      await git(work, "checkout", "-b", "release/3.20.1", ancestor);
      await writeInputs("3.20.1", "release", "m-menu");
      const source = await git(work, "rev-parse", "HEAD");
      await git(work, "checkout", "next");
      await writeInputs("3.21.0", "next");
      const target = await git(work, "rev-parse", "HEAD");
      await expect(git(work, "merge", "--no-ff", "--no-commit", source)).rejects.toThrow("CONFLICT");
      expect(await resolveReleaseFiles({ cwd: work, ancestor, target, source, version: "3.21.0" })).toEqual([baselinePath]);
      expect(await git(work, "diff", "--name-only", "--diff-filter=U")).toBe("");
      expect(JSON.parse(await readFile(join(work, "package.json"), "utf8")).version).toBe("3.21.0");
      expect(JSON.parse(await readFile(join(work, indexPath), "utf8")).material).toBe("3.21.0");
      const baseline = JSON.parse(await readFile(join(work, baselinePath), "utf8"));
      expect(baseline.payloads).toEqual({ "styles.css": "next" });
      expect(baseline.ssr).toEqual({ rows: [{ tag: "m-menu" }], modes: { inline: "next", link: "next" }, random: "fixed" });
      expect(Object.keys(baseline.ssr)).toEqual(["rows", "modes", "random"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("normalizes the final version even when Git merged both version files cleanly", async () => {
    const { root, work } = await createFixtureRepo();
    try {
      const manifest = join(work, "package.json");
      const index = join(work, "conformance/matrix/index.json");
      await Bun.write(index, JSON.stringify({ material: "3.20.0" }));
      await git(work, "add", ".");
      await git(work, "commit", "-m", "Record matrix index");
      const target = await git(work, "rev-parse", "HEAD");
      await git(work, "checkout", "-b", "release-fixture");
      await Bun.write(manifest, JSON.stringify({ name: "material", version: "3.20.1" }));
      await Bun.write(index, JSON.stringify({ material: "3.20.1" }));
      await git(work, "add", ".");
      await git(work, "commit", "-m", "Update the release version");
      const source = await git(work, "rev-parse", "HEAD");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "--no-commit", source);
      await resolveReleaseFiles({ cwd: work, ancestor: target, target, source, version: "3.21.0" });
      expect((await Bun.file(manifest).json()).version).toBe("3.21.0");
      expect((await Bun.file(index).json()).material).toBe("3.21.0");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test.each([
    ["undeclared alias", undefined, {}, "missing package script"],
    ["unchanged alias with absent runner", "bun run scripts/absent.ts", {}, "missing tracked runner scripts/absent.ts"],
    ["unrelated lifecycle hook", "bun run scripts/valid.ts", { scripts: { prebuild: "bun -e 'process.exit(1)'" } },
      "prebuild: non-registration script changes"],
    ["unrelated dependency", "bun run scripts/valid.ts", { dependencies: { example: "1.0.0" } },
      "dependencies: dependency changes"],
  ] as const)("rejects a registration with an %s before the build", async (_label, alias, packageChanges, diagnostic) => {
    const { root, work } = await createFixtureRepo();
    try {
      const manifest = { name: "material", version: "3.20.0", ...(alias ? { scripts: { "extra:check": alias } } : {}) };
      await Bun.write(join(work, "package.json"), JSON.stringify(manifest));
      await Bun.write(join(work, "scripts/ci-checks.ts"), "export const GROUPS = [];\n");
      await Bun.write(join(work, "scripts/valid.ts"), "export {};\n");
      await git(work, "add", ".");
      await git(work, "commit", "-m", "Record the target registry");
      const target = await git(work, "rev-parse", "HEAD");
      await git(work, "checkout", "-b", "feature-fixture");
      await Bun.write(join(work, "scripts/ci-checks.ts"),
        'export const GROUPS = [{ group: "extra", browsers: "chromium", checks: ["extra:check"] }];\n');
      if (Object.keys(packageChanges).length) {
        await Bun.write(join(work, "package.json"), JSON.stringify({
          ...manifest, ...packageChanges, scripts: {
            ...manifest.scripts, ...("scripts" in packageChanges ? packageChanges.scripts : {}),
          },
        }));
      }
      await git(work, "add", ".");
      await git(work, "commit", "-m", "Register a check");
      const source = await git(work, "rev-parse", "HEAD");
      await git(work, "checkout", "next");
      await git(work, "cherry-pick", "--no-commit", source);
      await expect(resolveReleaseFiles({ cwd: work, ancestor: target, target, source })).rejects.toThrow(diagnostic);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("runs packed SSR regeneration from the trusted driver worktree against an older receiving checkout", async () => {
    const { root, work } = await createFixtureRepo();
    try {
      const toolPath = "scripts/release/regenerate-artifacts.ts";
      const fixturePath = "scripts/fixtures/sass-config-baseline.json";
      const commands = ["build", "pins:update", "matrix:provenance", "pins:check", "combined-stylesheet-pins:check", "styles-package:check"];
      await git(work, "checkout", "main");
      await Bun.write(join(work, "package.json"), JSON.stringify({
        name: "material", version: "3.20.0", scripts: Object.fromEntries(commands.map(name => [name, 'bun -e "void 0"'])),
      }));
      await Bun.write(join(work, "scripts/ci-checks.ts"), "export const GROUPS = [];\n");
      await Bun.write(join(work, "test/styles/sass-config.test.ts"), 'import { test } from "bun:test"; test("old fixture", () => {});');
      await Bun.write(join(work, "test/styles/typography-stylesheet.test.ts"), "export {};");
      await Bun.write(join(work, fixturePath), JSON.stringify({
        ssr: { rows: [{ tag: "m-button", attributes: {}, children: "" }], modes: { inline: "old", link: "old" } },
      }, null, 2) + "\n");
      await Bun.write(join(work, "scripts/package-fixture.ts"), `
        import { mkdtemp, mkdir, rm } from "node:fs/promises";
        import { tmpdir } from "node:os";
        import { join } from "node:path";
        export async function createPackageFixture() {
          if (process.env.MTRL_PACKAGE_TARBALL) throw new Error("received an external tarball");
          const installed = await mkdtemp(join(tmpdir(), "old-packed-fixture-"));
          await mkdir(join(installed, "dist/ssr"), { recursive: true });
          await Bun.write(join(installed, "dist/ssr/index.js"),
            'export const renderElement = (_tag, _attrs, _children, options) => options.styles || "inline";');
          return { installed, cleanup: () => rm(installed, { recursive: true, force: true }) };
        }
      `);
      await git(work, "add", ".");
      await git(work, "commit", "-m", "Old receiving release tooling");
      const receivingRef = await git(work, "rev-parse", "HEAD");
      await git(work, "checkout", "next");
      await mkdir(join(work, "scripts/release"), { recursive: true });
      for (const file of [toolPath, "scripts/release/generated-files.ts", "scripts/release/release-registrations.ts",
        "scripts/browser-check-command.ts"]) {
        await copyFile(join(process.cwd(), file), join(work, file));
      }
      await git(work, "add", ".");
      await git(work, "commit", "-m", "Trusted generator driver");
      await symlink(join(process.cwd(), "node_modules"), join(work, "node_modules"), "dir");
      const trustedHead = await git(work, "rev-parse", "HEAD");
      const { regenerateReleaseArtifacts } = await import(join(work, toolPath)) as typeof import("../../scripts/release/regenerate-artifacts");
      const previousTarball = process.env.MTRL_PACKAGE_TARBALL;
      process.env.MTRL_PACKAGE_TARBALL = join(root, "unrelated.tgz");
      try {
        await inBackportWorktree(work, receivingRef, async receiving => {
          expect(await Bun.file(join(receiving, toolPath)).exists()).toBe(false);
          const result = await regenerateReleaseArtifacts(receiving, []);
          expect(result.paths).toEqual([fixturePath]);
          const baseline = await Bun.file(join(receiving, fixturePath)).json();
          const digest = (mode: string) => createHash("sha256").update("m-button\0" + mode + "\0").digest("hex");
          expect(baseline.ssr.modes).toEqual({ inline: digest("inline"), link: digest("link") });
          expect(await git(work, "rev-parse", "HEAD")).toBe(trustedHead);
          expect(await Bun.file(join(work, toolPath)).exists()).toBe(true);
        });
      } finally {
        if (previousTarball === undefined) delete process.env.MTRL_PACKAGE_TARBALL;
        else process.env.MTRL_PACKAGE_TARBALL = previousTarball;
      }
      expect((await git(work, "worktree", "list", "--porcelain")).match(/^worktree /gm)).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("cherry-picks with -x, increments N, reuses open release branch, handles conflicts without pushing, and forward-merges main into next as a true merge", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;

      // 1. Add a fix commit + real .changes/ fragment on next (as a merge commit).
      await git(work, "checkout", "-b", "fix/first", "next");
      await writeFile(join(work, "app.ts"), "export const value = 2;\n");
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(join(work, ".changes", "fix-first.md"), "Section: Fixed\n\n**Button**: fix value (#101)\n");
      await git(work, "add", ".");
      await git(work, "commit", "-m", "fix(app): bump value to 2");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "fix/first", "-m", "Merge pull request #101 from fix/first");
      const merge1 = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      // Uses real assemble() from changelog-fragments.ts (which throws if section
      // `version` already exists in CHANGELOG.md), proving batch reuse works.
      const realChangelogPrepare = async (cwd: string, version: string) => {
        const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
        pkg.version = version;
        await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
        const changeDir = join(cwd, ".changes");
        const names = (await readdir(changeDir).catch(() => [] as string[])).filter((n) => n.endsWith(".md")).sort();
        const fragments = await Promise.all(
          names.map(async (n) => parseFragment(`.changes/${n}`, await readFile(join(changeDir, n), "utf8"))),
        );
        const existing = await readFile(join(cwd, "CHANGELOG.md"), "utf8");
        const assembled = assemble(existing, fragments, version, "2026-12-18");
        await writeFile(join(cwd, "CHANGELOG.md"), assembled.changelog);
        for (const n of names) await rm(join(changeDir, n));
        await commitPreparedRelease(cwd, ["package.json", "CHANGELOG.md", ...names.map((n) => join(".changes", n))], version, "Agent: GitHub Actions · backport");
        return { sizeLine: "Size: 1,234 B packed (+100 B since v3.20.0)." };
      };

      const res1 = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: merge1,
        prNumber: 101,
        prTitle: "fix(app): bump value to 2",
        openReleaseBranches: [],
        push: true,
        prepare: realChangelogPrepare,
      });
      expect(res1.status).toBe("ok");
      if (res1.status !== "ok") throw new Error("expected ok");
      expect(res1.version).toBe("3.20.1");
      expect(res1.branch).toBe("release/3.20.1");
      expect(res1.reused).toBe(false);
      expect(res1.pushed).toBe(true);
      expect(res1.prLabels).toEqual(["release", "full-ci"]);
      expect(res1.prBody).toContain("Size: 1,234 B packed (+100 B since v3.20.0).");
      // Verify cherry-pick recorded `-x` provenance line.
      const log1 = await git(work, "log", "-n", "2", "--format=%B", "release/3.20.1");
      expect(log1).toContain(`(cherry picked from commit ${merge1})`);
      expect(await git(work, "log", "-n", "1", "--format=%s", "release/3.20.1")).toBe(releaseCommitSubject("3.20.1"));

      // 2. Second fix + fragment on next batches cleanly into the open release/3.20.1
      //    branch (stripping prior chore(release): 3.20.1 so real assemble() succeeds
      //    with both fragments in one ## [3.20.1] section).
      await git(work, "checkout", "next");
      await writeFile(join(work, "other.ts"), "export const other = true;\n");
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(join(work, ".changes", "fix-second.md"), "Section: Fixed\n\n**Menu**: add other (#102)\n");
      await git(work, "add", "other.ts", ".changes/fix-second.md");
      await git(work, "commit", "-m", "fix(other): add other");
      const fix2 = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      const res2 = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: fix2,
        prNumber: 102,
        prTitle: "fix(other): add other",
        openReleaseBranches: ["release/3.20.1"],
        push: true,
        prepare: realChangelogPrepare,
      });
      expect(res2.status).toBe("ok");
      if (res2.status !== "ok") throw new Error("expected ok");
      expect(res2.version).toBe("3.20.1");
      expect(res2.branch).toBe("release/3.20.1");
      expect(res2.reused).toBe(true);
      expect(res2.pushed).toBe(true);
      const changelogAfterBatch = await readFile(join(work, "CHANGELOG.md"), "utf8");
      expect(changelogAfterBatch.match(/## \[3\.20\.1\]/g)?.length).toBe(1);
      expect(changelogAfterBatch).toContain("fix value (#101)");
      expect(changelogAfterBatch).toContain("add other (#102)");
      expect(await git(work, "log", "-n", "1", "--format=%s", "release/3.20.1")).toBe(releaseCommitSubject("3.20.1"));

      // 3. Conflicting fix on next: no push, conflict comment + issue payload.
      await git(work, "checkout", "next");
      await writeFile(join(work, "conflict.ts"), "export const line = 'next-a';\n");
      await git(work, "add", "conflict.ts");
      await git(work, "commit", "-m", "feat(conflict): base on next only");
      await writeFile(join(work, "conflict.ts"), "export const line = 'next-b';\n");
      await git(work, "add", "conflict.ts");
      await git(work, "commit", "-m", "fix(conflict): edit file absent on release");
      const conflictSha = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");
      const beforeReleaseHead = await git(work, "rev-parse", "origin/release/3.20.1");

      const resConflict = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: conflictSha,
        prNumber: 103,
        prTitle: "fix(conflict): edit file absent on release",
        openReleaseBranches: ["release/3.20.1"],
        push: true,
        prepare: realChangelogPrepare,
      });
      expect(resConflict.status).toBe("conflict");
      if (resConflict.status === "ok") throw new Error("expected conflict");
      expect(resConflict.kind).toBe("conflict");
      expect(resConflict.pushed).toBe(false);
      expect(resConflict.issue.labels).toEqual(["backport", "bug"]);
      expect(resConflict.comment).toContain("release/3.20.1");
      // Remote release branch did not move.
      expect(await git(work, "rev-parse", "origin/release/3.20.1")).toBe(beforeReleaseHead);

      // 4. Simulate release/3.20.1 merging into main + tag v3.20.1, then forward-merge main -> next.
      await git(work, "checkout", "main");
      await git(work, "merge", "--no-ff", "release/3.20.1", "-m", "Merge pull request #200 from release/3.20.1");
      await git(work, "tag", "v3.20.1");
      await git(work, "push", "origin", "main", "--tags");

      const fm = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.20.1",
        push: true,
      });
      expect(fm.status).toBe("merged");
      if (fm.status !== "merged") throw new Error("expected forward-merge commit");
      expect(fm.branch).toBe("forward-merge/v3.20.1");
      expect(fm.prLabels).toEqual(["full-ci"]);
      // Must be a true 2-parent merge commit (never a cherry-pick copy).
      expect(fm.parents.length).toBe(2);
      const mainHead = await git(work, "rev-parse", "origin/main");
      const nextHead = await git(work, "rev-parse", "origin/next");
      expect(fm.parents).toEqual([nextHead, mainHead]);

      // 5. Rerun when forward-merge/v3.20.1 PR is already open: skips without pushing or rewriting head.
      const fmHeadBefore = await git(work, "rev-parse", "origin/forward-merge/v3.20.1");
      const fmRerun = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.20.1",
        openForwardMergeBranches: ["forward-merge/v3.20.1"],
        push: true,
      });
      expect(fmRerun.status).toBe("skipped");
      expect(await git(work, "rev-parse", "origin/forward-merge/v3.20.1")).toBe(fmHeadBefore);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("batches two fixes that conflict on generated files by regenerating them before release:prepare, with no global git identity", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      // Enforce repo-local git identity only (matching CI runners with no global config).
      await git(work, "config", "user.useConfigOnly", "true");

      // Seed source files and all three generated-file classes on main + next.
      await git(work, "checkout", "main");
      await mkdir(join(work, "src"), { recursive: true });
      await mkdir(join(work, "scripts/fixtures"), { recursive: true });
      await mkdir(join(work, "test/styles"), { recursive: true });
      await mkdir(join(work, "conformance/matrix"), { recursive: true });
      await writeFile(join(work, "src/menu.ts"), "export const menu = 'base';\n");
      await writeFile(join(work, "src/fab-menu.ts"), "export const fabMenu = 'base';\n");
      await writeFile(join(work, "scripts/fixtures/sass-config-baseline.json"), JSON.stringify({ pin: "base" }, null, 2) + "\n");
      await writeFile(join(work, "test/styles/full-stylesheet.snapshot.json"), JSON.stringify({ selectors: [".base"], properties: [] }, null, 2) + "\n");
      await writeFile(join(work, "conformance/matrix/menu.json"), JSON.stringify({ component: { id: "menu", name: "Menu", properties: [{ id: "menu/gap", material: { value: "base" } }] } }, null, 2) + "\n");
      await git(work, "add", ".");
      await git(work, "commit", "-m", "chore: seed generated fixtures");
      await git(work, "push", "origin", "main");
      await git(work, "checkout", "next");
      await git(work, "merge", "--ff-only", "main");
      await git(work, "push", "origin", "next");

      // Fix 1 on next (merge commit) touches src/menu.ts + all 3 generated files.
      await git(work, "checkout", "-b", "fix/menu-inset", "next");
      await writeFile(join(work, "src/menu.ts"), "export const menu = 'fixed-1';\n");
      await writeFile(join(work, "scripts/fixtures/sass-config-baseline.json"), JSON.stringify({ pin: "fix-1" }, null, 2) + "\n");
      await writeFile(join(work, "test/styles/full-stylesheet.snapshot.json"), JSON.stringify({ selectors: [".base", ".fix-1"], properties: [] }, null, 2) + "\n");
      await writeFile(join(work, "conformance/matrix/menu.json"), JSON.stringify({ component: { id: "menu", name: "Menu", properties: [{ id: "menu/gap", material: { value: "fix-1" } }] } }, null, 2) + "\n");
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(join(work, ".changes/fix-menu.md"), "Section: Fixed\n\n**Menu**: equal inset (#201)\n");
      await git(work, "add", ".");
      await git(work, "commit", "-m", "fix(menu): equal inset");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "fix/menu-inset", "-m", "Merge pull request #201 from fix/menu-inset");
      const merge1 = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      // Advance next with a 3.21-only commit so Fix 2's generated files diverge
      // from release/3.20.1 and produce real 3-way conflicts on cherry-pick.
      await writeFile(join(work, "scripts/fixtures/sass-config-baseline.json"), JSON.stringify({ pin: "next-321" }, null, 2) + "\n");
      await writeFile(join(work, "test/styles/full-stylesheet.snapshot.json"), JSON.stringify({ selectors: [".base", ".fix-1", ".next-321"], properties: [] }, null, 2) + "\n");
      await writeFile(join(work, "conformance/matrix/menu.json"), JSON.stringify({ component: { id: "menu", name: "Menu", properties: [{ id: "menu/gap", material: { value: "next-321" } }] } }, null, 2) + "\n");
      await git(work, "add", ".");
      await git(work, "commit", "-m", "feat(other): next-only work");

      // Fix 2 on next (merge commit) touches src/fab-menu.ts + all 3 generated files.
      await git(work, "checkout", "-b", "fix/fab-shadow", "next");
      await writeFile(join(work, "src/fab-menu.ts"), "export const fabMenu = 'fixed-2';\n");
      await writeFile(join(work, "scripts/fixtures/sass-config-baseline.json"), JSON.stringify({ pin: "fix-2" }, null, 2) + "\n");
      await writeFile(join(work, "test/styles/full-stylesheet.snapshot.json"), JSON.stringify({ selectors: [".base", ".fix-1", ".next-321", ".fix-2"], properties: [] }, null, 2) + "\n");
      await writeFile(join(work, "conformance/matrix/menu.json"), JSON.stringify({ component: { id: "menu", name: "Menu", properties: [{ id: "menu/gap", material: { value: "fix-2" } }] } }, null, 2) + "\n");
      await writeFile(join(work, ".changes/fix-fab.md"), "Section: Fixed\n\n**FAB menu**: unclipped shadows (#202)\n");
      await git(work, "add", ".");
      await git(work, "commit", "-m", "fix(fab-menu): unclipped shadows");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "fix/fab-shadow", "-m", "Merge pull request #202 from fix/fab-shadow");
      const merge2 = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      const regeneratedCalls: string[][] = [];
      const stubRegenerate = async (cwd: string, conflicted: readonly string[]) => {
        regeneratedCalls.push([...conflicted].sort());
        const menuSrc = await readFile(join(cwd, "src/menu.ts"), "utf8");
        const fabSrc = await readFile(join(cwd, "src/fab-menu.ts"), "utf8");
        const combo = `${menuSrc.includes("fixed-1") ? "m1" : "m0"}+${fabSrc.includes("fixed-2") ? "f2" : "f0"}`;
        await writeFile(join(cwd, "scripts/fixtures/sass-config-baseline.json"), JSON.stringify({ pin: combo }, null, 2) + "\n");
        await writeFile(join(cwd, "test/styles/full-stylesheet.snapshot.json"), JSON.stringify({ selectors: [combo], properties: [] }, null, 2) + "\n");
        await writeFile(join(cwd, "conformance/matrix/menu.json"), JSON.stringify({ component: { id: "menu", name: "Menu", properties: [{ id: "menu/gap", material: { value: combo } }] } }, null, 2) + "\n");
        const dirty = await git(cwd, "diff", "--name-only");
        if (dirty) {
          await git(cwd, "add", "scripts/fixtures/sass-config-baseline.json", "test/styles/full-stylesheet.snapshot.json", "conformance/matrix/menu.json");
          await git(cwd, "commit", "-m", "chore(conformance): refresh generated files after backport");
        }
      };
      const realChangelogPrepare = async (cwd: string, version: string) => {
        const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
        pkg.version = version;
        await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
        const changeDir = join(cwd, ".changes");
        const names = (await readdir(changeDir).catch(() => [] as string[])).filter((n) => n.endsWith(".md")).sort();
        const fragments = await Promise.all(
          names.map(async (n) => parseFragment(`.changes/${n}`, await readFile(join(changeDir, n), "utf8"))),
        );
        const existing = await readFile(join(cwd, "CHANGELOG.md"), "utf8");
        const assembled = assemble(existing, fragments, version, "2026-12-18");
        await writeFile(join(cwd, "CHANGELOG.md"), assembled.changelog);
        for (const n of names) await rm(join(changeDir, n));
        await commitPreparedRelease(cwd, ["package.json", "CHANGELOG.md", ...names.map((n) => join(".changes", n))], version, "Agent: GitHub Actions · backport");
        return { sizeLine: "Size: 1,234 B packed (+100 B since v3.20.0)." };
      };

      const res1 = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: merge1,
        prNumber: 201,
        prTitle: "fix(menu): equal inset",
        openReleaseBranches: [],
        push: true,
        regenerate: stubRegenerate,
        prepare: realChangelogPrepare,
      });
      expect(res1.status).toBe("ok");
      expect(regeneratedCalls[0]).toEqual([
        "conformance/matrix/menu.json",
        "scripts/fixtures/sass-config-baseline.json",
        "test/styles/full-stylesheet.snapshot.json",
      ]);

      const res2 = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: merge2,
        prNumber: 202,
        prTitle: "fix(fab-menu): unclipped shadows",
        openReleaseBranches: ["release/3.20.1"],
        push: true,
        regenerate: stubRegenerate,
        prepare: realChangelogPrepare,
      });
      expect(res2.status).toBe("ok");
      if (res2.status !== "ok") throw new Error("expected ok");
      expect(res2.reused).toBe(true);
      expect(regeneratedCalls[1]).toEqual([
        "conformance/matrix/menu.json",
        "scripts/fixtures/sass-config-baseline.json",
        "test/styles/full-stylesheet.snapshot.json",
      ]);
      expect(await readFile(join(work, "src/menu.ts"), "utf8")).toContain("fixed-1");
      expect(await readFile(join(work, "src/fab-menu.ts"), "utf8")).toContain("fixed-2");
      expect(JSON.parse(await readFile(join(work, "scripts/fixtures/sass-config-baseline.json"), "utf8"))).toEqual({ pin: "m1+f2" });
      expect(JSON.parse(await readFile(join(work, "conformance/matrix/menu.json"), "utf8"))).toEqual({ component: { id: "menu", name: "Menu", properties: [{ id: "menu/gap", material: { value: "m1+f2" } }] } });
      const changelog = await readFile(join(work, "CHANGELOG.md"), "utf8");
      expect(changelog.match(/## \[3\.20\.1\]/g)?.length).toBe(1);
      expect(changelog).toContain("equal inset (#201)");
      expect(changelog).toContain("unclipped shadows (#202)");

      // Mixed conflict (generated file + real source file) must still abort without pushing.
      await git(work, "checkout", "next");
      await writeFile(join(work, "src/menu.ts"), "export const menu = 'next-only-321';\n");
      await git(work, "add", "src/menu.ts");
      await git(work, "commit", "-m", "feat(menu): next-only change");
      await writeFile(join(work, "src/menu.ts"), "export const menu = 'fix-3-on-321';\n");
      await writeFile(join(work, "scripts/fixtures/sass-config-baseline.json"), JSON.stringify({ pin: "fix-3" }, null, 2) + "\n");
      await git(work, "add", "src/menu.ts", "scripts/fixtures/sass-config-baseline.json");
      await git(work, "commit", "-m", "fix(menu): mixed conflict");
      const mixedSha = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");
      const beforeHead = await git(work, "rev-parse", "origin/release/3.20.1");

      const resMixed = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mixedSha,
        prNumber: 203,
        prTitle: "fix(menu): mixed conflict",
        openReleaseBranches: ["release/3.20.1"],
        push: true,
        regenerate: stubRegenerate,
        prepare: realChangelogPrepare,
      });
      expect(resMixed.status).toBe("conflict");
      if (resMixed.status === "ok") throw new Error("expected conflict");
      expect(resMixed.pushed).toBe(false);
      expect(await git(work, "rev-parse", "origin/release/3.20.1")).toBe(beforeHead);

      // Post-prepare verification failure (pins/census/matrix:provenance) must return
      // prepare-failed and push nothing to the remote release branch.
      await git(work, "checkout", "next");
      await writeFile(join(work, "src/fab-menu.ts"), "export const fabMenu = 'fixed-2-extra';\n");
      await writeFile(join(work, ".changes/fix-extra.md"), "Section: Fixed\n\n**FAB menu**: extra (#204)\n");
      await git(work, "add", "src/fab-menu.ts", ".changes/fix-extra.md");
      await git(work, "commit", "-m", "fix(fab-menu): extra");
      const extraSha = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      const resVerifyFail = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: extraSha,
        prNumber: 204,
        prTitle: "fix(fab-menu): extra",
        openReleaseBranches: ["release/3.20.1"],
        push: true,
        regenerate: stubRegenerate,
        prepare: realChangelogPrepare,
        verify: async () => {
          throw new Error("pins:check failed: pin mismatch");
        },
      });
      expect(resVerifyFail.status).toBe("prepare-failed");
      if (resVerifyFail.status === "ok") throw new Error("expected prepare-failed");
      expect(resVerifyFail.kind).toBe("prepare-failed");
      expect(resVerifyFail.pushed).toBe(false);
      expect(resVerifyFail.detail).toContain("pins:check failed");
      expect(resVerifyFail.issue.title).toContain("Backport prepare failed:");
      expect(await git(work, "rev-parse", "origin/release/3.20.1")).toBe(beforeHead);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("reverts a prior release:prepare commit buried under a hand-applied merge before re-preparing (#2131)", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;

      const realChangelogPrepare = async (cwd: string, version: string) => {
        const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
        pkg.version = version;
        await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
        const changeDir = join(cwd, ".changes");
        const names = (await readdir(changeDir).catch(() => [] as string[])).filter((n) => n.endsWith(".md")).sort();
        const fragments = await Promise.all(
          names.map(async (n) => parseFragment(`.changes/${n}`, await readFile(join(changeDir, n), "utf8"))),
        );
        const existing = await readFile(join(cwd, "CHANGELOG.md"), "utf8");
        const assembled = assemble(existing, fragments, version, "2026-12-23");
        await writeFile(join(cwd, "CHANGELOG.md"), assembled.changelog);
        for (const n of names) await rm(join(changeDir, n));
        await commitPreparedRelease(
          cwd,
          ["package.json", "CHANGELOG.md", ...names.map((n) => join(".changes", n))],
          version,
          "Agent: Test · backport",
        );
      };

      // 1. Backport fix #101 onto release/3.20.1 (leaves prepare commit at HEAD).
      await git(work, "checkout", "next");
      await writeFile(join(work, "app.ts"), "export const value = 2;\n");
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(join(work, ".changes/fix-first.md"), "Section: Fixed\n\n**Button**: fix value (#101)\n");
      await git(work, "add", ".");
      await git(work, "commit", "-m", "fix(app): bump value to 2");
      const fix1 = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      const res1 = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: fix1,
        prNumber: 101,
        prTitle: "fix(app): bump value to 2",
        openReleaseBranches: [],
        push: true,
        prepare: realChangelogPrepare,
      });
      expect(res1.status).toBe("ok");

      // 2. Simulate a hand-applied PR merged onto release/3.20.1 on top of the prepare commit.
      await git(work, "checkout", "-b", "fix/manual-on-release", "release/3.20.1");
      await writeFile(join(work, "manual.ts"), "export const manual = true;\n");
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(join(work, ".changes/fix-manual.md"), "Section: Fixed\n\n**Dialog**: manual fix (#102)\n");
      await git(work, "add", ".");
      await git(work, "commit", "-m", "fix(dialog): manual release fix");
      await git(work, "checkout", "release/3.20.1");
      await git(work, "merge", "--no-ff", "fix/manual-on-release", "-m", "Merge pull request #102 from fix/manual-on-release");
      const manualMergeHead = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "release/3.20.1");

      // 3. Backport fix #103 from next: prior prepare commit is buried under manualMergeHead,
      //    so backport must revert it before re-running release:prepare.
      await git(work, "checkout", "next");
      await writeFile(join(work, "other.ts"), "export const other = true;\n");
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(join(work, ".changes/fix-second.md"), "Section: Fixed\n\n**Menu**: add other (#103)\n");
      await git(work, "add", "other.ts", ".changes/fix-second.md");
      await git(work, "commit", "-m", "fix(other): add other");
      const fix3 = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      const res2 = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: fix3,
        prNumber: 103,
        prTitle: "fix(other): add other",
        openReleaseBranches: ["release/3.20.1"],
        push: true,
        prepare: realChangelogPrepare,
      });
      expect(res2.status).toBe("ok");
      if (res2.status !== "ok") throw new Error(res2.detail);
      expect(res2.pushed).toBe(true);

      // Remote release/3.20.1 fast-forwarded on top of the hand-applied merge (no history rewrite).
      const newHead = await git(work, "rev-parse", "origin/release/3.20.1");
      await git(work, "merge-base", "--is-ancestor", manualMergeHead, newHead);
      const subjects = (await git(work, "log", "--format=%s", `${manualMergeHead}..${newHead}`)).split("\n");
      expect(subjects[0]).toBe(releaseCommitSubject("3.20.1"));
      expect(subjects.some((s) => s === `Revert "${releaseCommitSubject("3.20.1")}"`)).toBe(true);

      const changelog = await readFile(join(work, "CHANGELOG.md"), "utf8");
      expect(changelog.match(/## \[3\.20\.1\]/g)?.length).toBe(1);
      expect(changelog).toContain("fix value (#101)");
      expect(changelog).toContain("manual fix (#102)");
      expect(changelog).toContain("add other (#103)");

      // 4. A second hand-applied merge on top of the new prepare commit reverts only the
      //    latest prepare commit (not the already-reverted first one).
      await git(work, "checkout", "-b", "fix/manual-2", "release/3.20.1");
      await writeFile(join(work, "manual2.ts"), "export const manual2 = true;\n");
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(join(work, ".changes/fix-manual-2.md"), "Section: Fixed\n\n**Tabs**: second manual fix (#104)\n");
      await git(work, "add", ".");
      await git(work, "commit", "-m", "fix(tabs): second manual fix");
      await git(work, "checkout", "release/3.20.1");
      await git(work, "merge", "--no-ff", "fix/manual-2", "-m", "Merge pull request #104 from fix/manual-2");
      const manualMerge2Head = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "release/3.20.1");

      await git(work, "checkout", "next");
      await writeFile(join(work, "third.ts"), "export const third = true;\n");
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(join(work, ".changes/fix-third.md"), "Section: Fixed\n\n**Card**: third fix (#105)\n");
      await git(work, "add", "third.ts", ".changes/fix-third.md");
      await git(work, "commit", "-m", "fix(card): third fix");
      const fix5 = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      const res3 = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: fix5,
        prNumber: 105,
        prTitle: "fix(card): third fix",
        openReleaseBranches: ["release/3.20.1"],
        push: true,
        prepare: realChangelogPrepare,
      });
      expect(res3.status).toBe("ok");
      if (res3.status !== "ok") throw new Error(res3.detail);
      const changelog3 = await readFile(join(work, "CHANGELOG.md"), "utf8");
      expect(changelog3.match(/## \[3\.20\.1\]/g)?.length).toBe(1);
      expect(changelog3).toContain("fix value (#101)");
      expect(changelog3).toContain("manual fix (#102)");
      expect(changelog3).toContain("add other (#103)");
      expect(changelog3).toContain("second manual fix (#104)");
      expect(changelog3).toContain("third fix (#105)");
      const head3 = await git(work, "rev-parse", "origin/release/3.20.1");
      await git(work, "merge-base", "--is-ancestor", manualMerge2Head, head3);

      // 5. If reverting the buried prepare commit conflicts (e.g. a manual commit edited
      //    the same CHANGELOG section), backport aborts cleanly without pushing.
      await git(work, "checkout", "release/3.20.1");
      const editedChangelog = (await readFile(join(work, "CHANGELOG.md"), "utf8")).replace(
        "third fix (#105)",
        "third fix edited by hand (#105)",
      );
      await writeFile(join(work, "CHANGELOG.md"), editedChangelog);
      await git(work, "add", "CHANGELOG.md");
      await git(work, "commit", "-m", "docs: edit changelog on release branch");
      const conflictBaseHead = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "release/3.20.1");

      await git(work, "checkout", "next");
      await writeFile(join(work, "fourth.ts"), "export const fourth = true;\n");
      await git(work, "add", "fourth.ts");
      await git(work, "commit", "-m", "fix(app): fourth fix");
      const fix6 = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      const resRevertConflict = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: fix6,
        prNumber: 106,
        prTitle: "fix(app): fourth fix",
        openReleaseBranches: ["release/3.20.1"],
        push: true,
        prepare: realChangelogPrepare,
      });
      expect(resRevertConflict.status).toBe("conflict");
      if (resRevertConflict.status === "ok") throw new Error("expected revert conflict");
      expect(resRevertConflict.pushed).toBe(false);
      expect(await git(work, "rev-parse", "origin/release/3.20.1")).toBe(conflictBaseHead);
      expect(await git(work, "status", "--porcelain")).toBe("");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
});

describe("weekly minor release on a fixture git repository", () => {
  test("derives next untagged X.Y.0, skips empty and fix-only weeks, cuts release/X.Y.0 with checklist, and is idempotent on rerun", async () => {
    expect(deriveMinorVersion("3.21.0-next.4", ["v3.20.0"])).toEqual({ version: "3.21.0", branch: "release/3.21.0" });
    expect(deriveMinorVersion("3.20.0", ["v3.20.0"])).toEqual({ version: "3.21.0", branch: "release/3.21.0" });
    expect(deriveMinorVersion("3.20.0", ["v3.20.0", "v3.21.0"])).toEqual({ version: "3.22.0", branch: "release/3.22.0" });

    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      // Leave next's package.json at 3.20.0 even though v3.20.0 is already tagged:
      // weekly minor must advance to 3.21.0 instead of retargeting 3.20.0.
      const stubPrepare = async (cwd: string, version: string) => {
        const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
        pkg.version = version;
        await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
        await commitPreparedRelease(cwd, ["package.json"], version, "Agent: GitHub Actions · weekly-minor");
        return { sizeLine: "Size: 1,234 B packed (+100 B since v3.20.0)." };
      };

      // 1. Empty week (no .changes/*.md fragments): skipped, no branch pushed.
      const empty = await runWeeklyMinorInRepo({
        cwd: work,
        remote: "origin",
        nextRef: "origin/next",
        openReleaseBranches: [],
        push: true,
        prepare: stubPrepare,
      });
      expect(empty.ok).toBe(true);
      expect(empty.skipped).toBe(true);
      expect(empty.version).toBe("3.21.0");

      await git(work, "checkout", "next");
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(join(work, ".changes", "scaffold-back-motion.md"), "Section: Fixed\n\n**Scaffold**: Back restores the list motion (#2215)\n");
      await git(work, "add", ".changes/scaffold-back-motion.md");
      await git(work, "commit", "-m", "fix(scaffold): correct back motion");
      await git(work, "push", "origin", "next");

      const fixOnly = await runWeeklyMinorInRepo({
        cwd: work,
        remote: "origin",
        nextRef: "origin/next",
        openReleaseBranches: [],
        push: true,
        prepare: stubPrepare,
      });
      expect(fixOnly.status).toBe("skipped");
      expect(await git(work, "branch", "--list", "release/3.21.0")).toBe("");
      expect(await git(work, "ls-remote", "--heads", "origin", "release/3.21.0")).toBe("");

      // A feature on next makes the weekly cut eligible.
      await git(work, "checkout", "next");
      await writeFile(join(work, ".changes", "feature-a.md"), "Section: Added\n\n**App**: new feature (#301)\n");
      await git(work, "add", ".changes/feature-a.md");
      await git(work, "commit", "-m", "feat(app): add feature a");
      await git(work, "push", "origin", "next");

      const cut = await runWeeklyMinorInRepo({
        cwd: work,
        remote: "origin",
        nextRef: "origin/next",
        openReleaseBranches: [],
        push: true,
        prepare: stubPrepare,
      });
      expect(cut.status).toBe("cut");
      if (cut.status !== "cut") throw new Error("expected weekly minor cut");
      expect(cut.version).toBe("3.21.0");
      expect(cut.branch).toBe("release/3.21.0");
      expect(cut.pushed).toBe(true);
      expect(cut.prLabels).toEqual(["release", "full-ci"]);
      expect(cut.prBody).toContain("Full CI green");
      expect(cut.prBody).toContain("Two cross-lab review approvals from distinct labs");
      expect(cut.prBody).toContain(".changes/feature-a.md");
      expect(cut.prBody).toContain("Size: 1,234 B packed (+100 B since v3.20.0).");
      expect(formatWeeklyMinorPrBody("3.21.0", ["feature-a.md"], "Size: 1,234 B packed (+100 B since v3.20.0).")).toContain("Size: 1,234 B packed");

      // 3. Rerun with release/3.21.0 already open: idempotent skip.
      const rerun = await runWeeklyMinorInRepo({
        cwd: work,
        remote: "origin",
        nextRef: "origin/next",
        openReleaseBranches: ["release/3.21.0"],
        push: true,
        prepare: stubPrepare,
      });
      expect(rerun.ok).toBe(true);
      expect(rerun.skipped).toBe(true);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
});

describe("release-workflow size tables and Size line", () => {
  test("formats a measured Size line with packed, unpacked, files and over-threshold rows", () => {
    const base = {
      package: { size: 1000, unpackedSize: 2000, entryCount: 10 },
      rows: [
        { name: "Tarball compressed", gate: "packed" as const, bytes: 1000 },
        { name: "Component button gzip", gate: "component-gzip" as const, bytes: 400 },
        { name: "Component core gzip", gate: "component-gzip" as const, bytes: 300 },
      ],
    };
    const head = {
      package: { size: 4000, unpackedSize: 2200, entryCount: 11 },
      rows: [
        { name: "Tarball compressed", gate: "packed" as const, bytes: 4000 },
        { name: "Component button gzip", gate: "component-gzip" as const, bytes: 1500 },
        { name: "Component core gzip", gate: "component-gzip" as const, bytes: 350 },
      ],
    };
    const line = formatReleaseSizeLine("v3.20.0", base, head);
    expect(line.startsWith("Size: ")).toBe(true);
    expect(line).toContain("4,000 B packed (+3,000 B since v3.20.0)");
    expect(line).toContain("2,200 B unpacked (+200 B)");
    expect(line).toContain("11 files (+1)");
    expect(line).toContain("Tarball compressed 4,000 B vs 1,000 B (+3,000 B)");
    expect(line).toContain("Component button gzip 1,500 B vs 400 B (+1,100 B)");
    expect(line).not.toContain("Component core gzip");
    const quiet = formatReleaseSizeLine("v3.20.0", base, {
      package: { size: 1100, unpackedSize: 2100, entryCount: 10 },
      rows: [
        { name: "Tarball compressed", gate: "packed", bytes: 1100 },
        { name: "Component button gzip", gate: "component-gzip", bytes: 500 },
        { name: "Component core gzip", gate: "component-gzip", bytes: 300 },
      ],
    });
    expect(quiet).toContain("over-threshold rows vs v3.20.0: none");
  });

  test("forward-merge keeps main's README.md and SIZES.md and adds the Size line", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      await git(work, "checkout", "main");
      await writeFile(join(work, "README.md"), "# Material\nold readme\n");
      await writeFile(join(work, "SIZES.md"), "old sizes\n");
      await git(work, "add", "README.md", "SIZES.md");
      await git(work, "commit", "-m", "docs: add release size tables");
      await git(work, "push", "origin", "main");
      let calls = 0;
      let seen: { version: string; branch: string; baseTag: string | null } | undefined;
      const result = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.20.0",
        npmLatestVersion: "3.20.0",
        push: false,
        measureSize: async (_cwd, context) => {
          calls++;
          seen = context;
          return { sizeLine: "Size: 1,234 B packed (+100 B since v3.20.0)." };
        },
      });
      expect(result.status).toBe("merged");
      if (result.status !== "merged") throw new Error("expected merged result");
      expect(calls).toBe(1);
      expect(seen).toEqual({ version: "3.20.0", branch: "forward-merge/v3.20.0", baseTag: "v3.20.0" });
      expect(result.prBody).toContain("Size: 1,234 B packed (+100 B since v3.20.0).");
      expect(await git(work, "show", "HEAD:README.md")).toContain("old readme");
      expect(await git(work, "show", "HEAD:SIZES.md")).toContain("old sizes");
      expect(result.parents).toHaveLength(2);
      expect(await git(work, "status", "--porcelain")).toBe("");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
});

describe("release automation workflow files", () => {
  const { YAML } = Bun as unknown as { YAML: { parse(text: string): Record<string, unknown> } };
  const pinnedSha = /@[0-9a-f]{40}$/;

  test("backport-label.yml, backport.yml, weekly-minor.yml, preview-after-nightly.yml, and publish.yml enforce concurrency, timeouts, pinned SHAs, CI dispatch, and least privilege", async () => {
    for (const file of [
      ".github/workflows/backport-label.yml",
      ".github/workflows/backport.yml",
      ".github/workflows/weekly-minor.yml",
      ".github/workflows/preview-after-nightly.yml",
      ".github/workflows/publish.yml",
    ]) {
      const wf = YAML.parse(await Bun.file(file).text()) as {
        on: Record<string, unknown>;
        concurrency?: { group?: string };
        jobs: Record<string, {
          "timeout-minutes"?: number;
          permissions?: Record<string, string>;
          steps?: { uses?: string }[];
        }>;
      };
      expect(wf.concurrency?.group).toBeTruthy();
      for (const [jobName, job] of Object.entries(wf.jobs)) {
        for (const step of job.steps ?? []) {
          if (step.uses && !step.uses.startsWith("./")) expect(step.uses).toMatch(pinnedSha);
        }
        if (file !== ".github/workflows/publish.yml" || jobName === "release-forward-merge" || jobName === "preview-verify" || jobName === "preview-publish") {
          expect(typeof job["timeout-minutes"]).toBe("number");
        }
        if (jobName === "backport-label" || jobName === "backport" || jobName === "weekly-minor" || jobName === "dispatch-preview" || jobName === "release-forward-merge") {
          expect(job.permissions?.["id-token"]).toBeUndefined();
        }
      }
    }

    const labelWf = YAML.parse(await Bun.file(".github/workflows/backport-label.yml").text()) as {
      jobs: { "backport-label": { permissions: Record<string, string>; steps: { with?: { ref?: string } }[] } };
    };
    expect(labelWf.jobs["backport-label"].permissions).toEqual({ actions: "read", contents: "read", "pull-requests": "read", statuses: "write" });
    expect(labelWf.jobs["backport-label"].steps[0]?.with?.ref).toBe("${{ github.workflow_sha }}");

    const minorWf = YAML.parse(await Bun.file(".github/workflows/weekly-minor.yml").text()) as {
      on: { schedule: { cron: string }[]; workflow_dispatch: unknown };
      jobs: { "weekly-minor": { permissions: Record<string, string> } };
    };
    expect(minorWf.on.schedule).toEqual([{ cron: "23 16 * * 4" }]);
    expect(minorWf.on.workflow_dispatch).toBeTruthy();
    expect(minorWf.jobs["weekly-minor"].permissions).toEqual({ actions: "write", contents: "write", "pull-requests": "write" });

    const previewRelayWf = YAML.parse(await Bun.file(".github/workflows/preview-after-nightly.yml").text()) as {
      on: { workflow_run: { workflows: string[]; types: string[] } };
      concurrency: { group: string };
      jobs: { "dispatch-preview": { permissions: Record<string, string> } };
    };
    expect(previewRelayWf.on.workflow_run).toEqual({ workflows: ["CI"], types: ["completed"] });
    expect(previewRelayWf.concurrency.group).not.toBe("material-npm-publish");
    expect(previewRelayWf.jobs["dispatch-preview"].permissions).toEqual({ actions: "write", contents: "read" });

    const publishText = await Bun.file(".github/workflows/publish.yml").text();
    const publishWf = YAML.parse(publishText) as {
      on: { schedule: { cron: string }[]; workflow_run?: unknown };
      jobs: { "release-forward-merge": { needs: string[]; permissions: Record<string, string> } };
    };
    expect(publishWf.on.schedule).toEqual([{ cron: "17 2 * * *" }, { cron: "17 14 * * *" }]);
    expect(publishWf.on.workflow_run).toBeUndefined();
    expect(publishWf.jobs["release-forward-merge"].needs).toContain("release-github");
    expect(publishWf.jobs["release-forward-merge"].permissions).toEqual({
      actions: "write",
      contents: "write",
      "pull-requests": "write",
      issues: "write",
    });
    const publishFull = YAML.parse(publishText) as {
      jobs: {
        "release-forward-merge": {
          "timeout-minutes"?: number;
          steps: { uses?: string; run?: string }[];
        };
      };
    };
    const fmJob = publishFull.jobs["release-forward-merge"];
    expect(fmJob["timeout-minutes"]).toBeGreaterThanOrEqual(30);
    expect(fmJob.steps.some(step => String(step.uses ?? "").includes("actions/setup-node"))).toBe(true);
    expect(fmJob.steps.some(step => String(step.run ?? "").includes("bun install --frozen-lockfile"))).toBe(true);
    const minorFull = YAML.parse(await Bun.file(".github/workflows/weekly-minor.yml").text()) as {
      jobs: { "weekly-minor": { "timeout-minutes"?: number; steps: { uses?: string; run?: string }[] } };
    };
    const minorJob = minorFull.jobs["weekly-minor"];
    expect(minorJob["timeout-minutes"]).toBeGreaterThanOrEqual(30);
    expect(minorJob.steps.some(step => String(step.uses ?? "").includes("actions/setup-node"))).toBe(true);
    const weeklyMinorSrc = await Bun.file("scripts/release/weekly-minor.ts").text();
    expect(weeklyMinorSrc).not.toContain("--skip-measure");
    expect(weeklyMinorSrc).toContain('"bun", "run", "build"');
    expect(weeklyMinorSrc).toContain("release-size");
    // Preview planner runs without a once-per-day cap so the optional second daily run can publish new merges.
    expect(publishText).toContain('bun scripts/next-preview.ts plan "$SOURCE_SHA" "$RUNNER_TEMP/preview-registry.json" preview-source/package.json >> "$GITHUB_OUTPUT"');

    // Forward-merge never force-pushes and now carries the next minor itself.
    const fmSrc = await Bun.file("scripts/release/forward-merge.ts").text();
    expect(fmSrc).not.toContain("--force");
    expect(publishText).not.toContain("declare-next-minor");
    expect(await Bun.file("scripts/release/declare-next-minor.ts").exists()).toBe(false);
    // Backport workflow is check-only: no commits, no pushes, no github-actions[bot]
    // identity; it checks that the open release branch contains the merged PR and its
    // fragment, and comments on the merged PR on failure.
    const backportWfText = await Bun.file(".github/workflows/backport.yml").text();
    const backportWf = YAML.parse(backportWfText) as {
      jobs: {
        backport: {
          "timeout-minutes"?: number;
          permissions: Record<string, string>;
          steps: { with?: { ref?: string }; run?: string }[];
        };
      };
    };
    expect(backportWf.jobs.backport.permissions).toEqual({
      contents: "read",
      "pull-requests": "read",
    });
    expect(backportWf.jobs.backport.steps[0]?.with?.ref).toBe("${{ github.event.pull_request.merge_commit_sha }}");
    expect(backportWf.jobs.backport["timeout-minutes"]).toBeGreaterThanOrEqual(15);
    expect(backportWfText).not.toContain("github-actions[bot]");
    expect(backportWfText).toContain("bun scripts/release/backport.ts --check");
    // The check job loads scripts/release/backport.ts, whose import chain reaches
    // typescript (a devDependency), so the job must run bun install before any bun
    // invocation — a fresh checkout has no node_modules (#2061 review).
    const backportRuns = backportWf.jobs.backport.steps.map((step) => step.run ?? "");
    const firstBunRun = backportRuns.findIndex((run) => /\bbun\s/.test(run) && !run.includes("bun install"));
    const installRun = backportRuns.findIndex((run) => run.includes("bun install"));
    expect(firstBunRun).toBeGreaterThanOrEqual(0);
    expect(installRun).toBeGreaterThanOrEqual(0);
    expect(installRun).toBeLessThan(firstBunRun);
    expect(backportRuns[installRun]).toContain("--frozen-lockfile");
    const backportSrc = await Bun.file("scripts/release/backport.ts").text();
    expect(backportSrc).not.toContain("--skip-measure");
    expect(backportSrc).not.toContain("publishSignedBranchForWorkflow");
    expect(backportSrc).toContain('"pins:check"');
    expect(backportSrc).toContain('"combined-stylesheet-pins:check"');
    expect(backportSrc).toContain('"test/styles/sass-config.test.ts"');
    expect(backportSrc).toContain('"test/styles/typography-stylesheet.test.ts"');
    expect(backportSrc).toContain('"matrix:provenance"');
    const pkgJson = JSON.parse(await Bun.file("package.json").text()) as { scripts: Record<string, string> };
    expect(pkgJson.scripts["release:backport"]).toBe("bun run scripts/release/backport.ts");
    const regenerateSrc = await Bun.file("scripts/release/regenerate-artifacts.ts").text();
    expect(regenerateSrc).toContain("changedComponents");
    expect(backportSrc).not.toContain("measurement inputs changed for");
    const dispatchSrc = await Bun.file("scripts/release/dispatch-ci.ts").text();
    expect(dispatchSrc).toContain('"workflow", "run", "ci.yml"');
    expect(dispatchSrc).toContain("workflow_dispatch");
    for (const script of [
      "scripts/release/backport.ts",
      "scripts/release/forward-merge.ts",
      "scripts/release/weekly-minor.ts",
    ]) {
      const src = await Bun.file(script).text();
      expect(src).toContain("dispatchCiForReleaseBranch(");
    }
  });
});

describe("backport local mode CLI and workflow check-only verifier", () => {
  test("parseBackportCliArgs requires --agent in local mode, allows --check without it, and formatOneLineFailure outputs one line", () => {
    expect(() => parseBackportCliArgs(["2040"])).toThrow(/--agent/);
    expect(() => parseBackportCliArgs(["2040", "--agent", "not-a-valid-signature"])).toThrow(/--agent/);
    expect(parseBackportCliArgs(["2040", "--agent", "Gemini Neon 4 · reviewer"])).toEqual({
      mode: "local",
      prNumber: 2040,
      agentTrailer: "Agent: Gemini Neon 4 · reviewer",
    });
    expect(parseBackportCliArgs(["--pr", "2040", "--agent", "Agent: DeepSeek Flash V4.1 · operator"])).toEqual({
      mode: "local",
      prNumber: 2040,
      agentTrailer: "Agent: DeepSeek Flash V4.1 · operator",
    });
    expect(parseBackportCliArgs(["--check"])).toEqual({ mode: "check" });
    expect(() => parseBackportCliArgs([])).toThrow();
    expect(() => parseBackportCliArgs(["abc", "--agent", "Gemini Neon 4 · reviewer"])).toThrow();

    const oneLine = formatOneLineFailure(
      "CONFLICT (content): Merge conflict in src/app.ts\nAutomatic cherry-pick failed\nhint: resolve conflicts",
      "bun run release:backport 2040",
    );
    expect(oneLine).not.toContain("\n");
    expect(oneLine).toContain("CONFLICT (content): Merge conflict in src/app.ts");
    expect(oneLine).toContain("bun run release:backport 2040");
  });

  test("waitForBackportInReleaseBranch polls with backoff for both a first patch (no release branch yet) and a later patch, and fails on timeout", async () => {
    // 1. First patch: no release branch on attempt 1, appears and passes on attempt 3.
    const sleepsFirst: number[] = [];
    let clockFirst = 0;
    let callsFirst = 0;
    const firstPatch = await waitForBackportInReleaseBranch({
      maxWaitMs: 10 * 60 * 1000,
      initialDelayMs: 5_000,
      maxDelayMs: 60_000,
      now: () => clockFirst,
      sleep: async (ms) => {
        sleepsFirst.push(ms);
        clockFirst += ms;
      },
      refresh: async () => (callsFirst >= 2 ? ["release/3.20.1"] : []),
      check: async (branches) => {
        callsFirst++;
        if (branches.length === 0) {
          return {
            status: "fail",
            ok: false,
            reason: "no-release-branch",
            version: "3.20.1",
            branch: "release/3.20.1",
            detail: "no release branch yet",
            comment: "missing",
          };
        }
        return { status: "ok", ok: true, version: "3.20.1", branch: "release/3.20.1" };
      },
    });
    expect(firstPatch.result.status).toBe("ok");
    expect(firstPatch.attempts).toBe(3);
    expect(sleepsFirst).toEqual([5_000, 10_000]);

    // 2. Later patch: open release branch exists, missing commit on attempt 1, lands on attempt 2.
    const sleepsLater: number[] = [];
    let clockLater = 0;
    let callsLater = 0;
    const laterPatch = await waitForBackportInReleaseBranch({
      maxWaitMs: 10 * 60 * 1000,
      initialDelayMs: 5_000,
      maxDelayMs: 60_000,
      now: () => clockLater,
      sleep: async (ms) => {
        sleepsLater.push(ms);
        clockLater += ms;
      },
      refresh: async () => ["release/3.20.1"],
      check: async () => {
        callsLater++;
        if (callsLater === 1) {
          return {
            status: "fail",
            ok: false,
            reason: "missing-commit",
            version: "3.20.1",
            branch: "release/3.20.1",
            detail: "commit not pushed yet",
            comment: "missing",
          };
        }
        return { status: "ok", ok: true, version: "3.20.1", branch: "release/3.20.1" };
      },
    });
    expect(laterPatch.result.status).toBe("ok");
    expect(laterPatch.attempts).toBe(2);
    expect(sleepsLater).toEqual([5_000]);

    // 3. Timeout after maxWaitMs: stops polling and returns the last failure.
    const sleepsTimeout: number[] = [];
    let clockTimeout = 0;
    const timedOut = await waitForBackportInReleaseBranch({
      maxWaitMs: 10 * 60 * 1000,
      initialDelayMs: 5_000,
      maxDelayMs: 60_000,
      now: () => clockTimeout,
      sleep: async (ms) => {
        sleepsTimeout.push(ms);
        clockTimeout += ms;
      },
      refresh: async () => [],
      check: async () => ({
        status: "fail",
        ok: false,
        reason: "no-release-branch",
        version: "3.20.1",
        branch: "release/3.20.1",
        detail: "still no release branch",
        comment: "missing",
      }),
    });
    expect(timedOut.result.status).toBe("fail");
    expect(clockTimeout).toBe(10 * 60 * 1000);
    expect(sleepsTimeout.slice(0, 5)).toEqual([5_000, 10_000, 20_000, 40_000, 60_000]);
  });

  test("verifyBackportInReleaseBranch checks open release branch, merged commit, and fragment (in .changes or CHANGELOG)", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;

      // Merge a fix PR with a .changes/ fragment onto next.
      await git(work, "checkout", "-b", "fix/ripple-bug", "next");
      await writeFile(join(work, "app.ts"), "export const value = 42;\n");
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(
        join(work, ".changes", "fix-ripple-bug.md"),
        "Section: Fixed\n\n**Button**: batch position reads (#2040)\n",
      );
      await git(work, "add", ".");
      await git(work, "commit", "-m", "fix(ripple): batch position reads");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "fix/ripple-bug", "-m", "Merge pull request #2040 from fix/ripple-bug");
      const mergeSha = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      // 1. Fails when no open release branch exists.
      const noBranch = await verifyBackportInReleaseBranch({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 2040,
        prTitle: "fix(ripple): batch position reads",
        openReleaseBranches: [],
      });
      expect(noBranch.ok).toBe(false);
      if (noBranch.status !== "fail") throw new Error("expected failure");
      expect(noBranch.reason).toBe("no-release-branch");
      expect(noBranch.comment).toContain("bun run release:backport 2040");

      // 2. Fails when an open release branch exists but does not contain the merge.
      await git(work, "checkout", "-b", "release/3.20.1", "origin/main");
      await git(work, "push", "-u", "origin", "release/3.20.1");
      const missingCommit = await verifyBackportInReleaseBranch({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 2040,
        prTitle: "fix(ripple): batch position reads",
        openReleaseBranches: ["release/3.20.1"],
      });
      expect(missingCommit.ok).toBe(false);
      if (missingCommit.status !== "fail") throw new Error("expected failure");
      expect(missingCommit.reason).toBe("missing-commit");
      expect(missingCommit.comment).toContain("release/3.20.1");
      expect(missingCommit.comment).toContain(mergeSha.slice(0, 9));

      // 3. Fails when commit is cherry-picked but its .changes/ fragment was dropped without being assembled.
      await git(work, "cherry-pick", "-x", "-m", "1", mergeSha);
      await git(work, "rm", ".changes/fix-ripple-bug.md");
      await git(work, "commit", "--amend", "--no-edit");
      await git(work, "push", "--force-with-lease", "origin", "release/3.20.1");
      const missingFragment = await verifyBackportInReleaseBranch({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 2040,
        prTitle: "fix(ripple): batch position reads",
        openReleaseBranches: ["release/3.20.1"],
      });
      expect(missingFragment.ok).toBe(false);
      if (missingFragment.status !== "fail") throw new Error("expected failure");
      expect(missingFragment.reason).toBe("missing-fragment");
      expect(missingFragment.comment).toContain("fix-ripple-bug.md");

      // 4. Passes when local backport runs (cherry-pick -x + release:prepare assembling fragment into CHANGELOG.md).
      await git(work, "checkout", "origin/main");
      await git(work, "branch", "-D", "release/3.20.1");
      await git(work, "push", "origin", "--delete", "release/3.20.1");
      const localResult = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 2040,
        prTitle: "fix(ripple): batch position reads",
        openReleaseBranches: [],
        push: true,
        prepare: async (cwd, version) => {
          const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
          pkg.version = version;
          await writeFile(join(cwd, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
          const names = (await readdir(join(cwd, ".changes"))).filter((n) => n.endsWith(".md")).sort();
          const frags = await Promise.all(names.map(async (n) => parseFragment(`.changes/${n}`, await readFile(join(cwd, ".changes", n), "utf8"))));
          const existing = await readFile(join(cwd, "CHANGELOG.md"), "utf8");
          const assembled = assemble(existing, frags, version, "2026-12-22");
          await writeFile(join(cwd, "CHANGELOG.md"), assembled.changelog);
          for (const n of names) await rm(join(cwd, ".changes", n));
          await commitPreparedRelease(
            cwd,
            ["package.json", "CHANGELOG.md", ...names.map((n) => join(".changes", n))],
            version,
            "Release: local backport",
          );
          return { sizeLine: "Size: 1,000 B packed." };
        },
      });
      if (localResult.status !== "ok") throw new Error(localResult.detail);
      expect(localResult.status).toBe("ok");
      // Verify commits on origin/release/3.20.1 carry local git identity, not github-actions.
      const authors = await git(work, "log", "origin/main..origin/release/3.20.1", "--format=%an <%ae>");
      expect(authors).not.toContain("github-actions");
      expect(authors).toContain("Test <test@example.com>");

      const passed = await verifyBackportInReleaseBranch({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 2040,
        prTitle: "fix(ripple): batch position reads",
        openReleaseBranches: ["release/3.20.1"],
      });
      expect(passed.ok).toBe(true);
      if (!passed.ok) throw new Error("expected ok");
      expect(passed.branch).toBe("release/3.20.1");
      expect(passed.version).toBe("3.20.1");

      // 5. Unattended-safe precheck: no-op on missing backport label, idempotent no-op on second run for the same PR.
      const noLabel = await evaluateLocalBackportPrecheck({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 2040,
        prTitle: "fix(ripple): batch position reads",
        labels: ["no-backport"],
        openReleaseBranches: ["release/3.20.1"],
      });
      expect(noLabel).toEqual({ action: "skip", reason: "no-backport-label", message: expect.stringContaining("#2040") });

      const alreadyDone = await evaluateLocalBackportPrecheck({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 2040,
        prTitle: "fix(ripple): batch position reads",
        labels: ["backport"],
        openReleaseBranches: ["release/3.20.1"],
      });
      expect(alreadyDone).toEqual({
        action: "skip",
        reason: "already-backported",
        branch: "release/3.20.1",
        version: "3.20.1",
        message: expect.stringContaining("release/3.20.1"),
      });

      const needsRun = await evaluateLocalBackportPrecheck({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 2040,
        prTitle: "fix(ripple): batch position reads",
        labels: ["backport"],
        openReleaseBranches: [],
      });
      expect(needsRun).toEqual({ action: "run" });

      const comment = formatBackportCheckFailureComment(2040, "3.20.1", "release/3.20.1", "missing commit");
      expect(comment).toContain("bun run release:backport 2040");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
});

describe("release:prepare commit shape", () => {
  test("the commit subject release:prepare writes is what backport reuse strips", () => {
    expect(releaseCommitSubject("3.20.1")).toBe("release: bump material to 3.20.1");
    expect(releaseCommitSubject("3.21.0")).toBe("release: bump material to 3.21.0");
  });
});

describe("CI dispatch guard on release branches", () => {
  const withTrigger = "name: CI\non:\n  push:\n    branches: [main]\n  workflow_dispatch:\n\npermissions:\n  contents: read\n";
  const withoutTrigger = "name: CI\non:\n  push:\n    branches: [main]\n  schedule:\n    - cron: \"17 3 * * *\"\n\npermissions:\n  contents: read\n";

  test("reads only the on: block for workflow_dispatch", () => {
    expect(hasWorkflowDispatchTrigger(withTrigger)).toBe(true);
    expect(hasWorkflowDispatchTrigger(withoutTrigger)).toBe(false);
    expect(hasWorkflowDispatchTrigger("name: CI\non: [push, workflow_dispatch]\n")).toBe(true);
    expect(hasWorkflowDispatchTrigger("jobs:\n  workflow_dispatch:\n    runs-on: ubuntu-24.04\n")).toBe(false);
  });

  test("comments on the release PR and fails loudly when the ref's ci.yml lacks the trigger", async () => {
    const comments: Array<{ pr: number; body: string }> = [];
    const dispatches: string[] = [];
    await expect(dispatchCiForReleaseBranch("release/3.21.0", 77, {
      readWorkflow: async () => withoutTrigger,
      dispatch: async (ref) => { dispatches.push(ref); },
      comment: async (prNumber, body) => { comments.push({ pr: prNumber, body }); },
    })).rejects.toThrow(/workflow_dispatch/);
    expect(dispatches).toEqual([]);
    expect(comments).toHaveLength(1);
    expect(comments[0]!.pr).toBe(77);
    expect(comments[0]!.body).toContain("release/3.21.0");
    expect(comments[0]!.body).toContain("workflow_dispatch");
  });

  test("comments and fails when the ref's ci.yml cannot be read, and dispatches when the trigger is present", async () => {
    const comments: number[] = [];
    await expect(dispatchCiForReleaseBranch("release/3.20.1", 78, {
      readWorkflow: async () => { throw new Error("gh api failed (404)"); },
      dispatch: async () => { throw new Error("must not dispatch"); },
      comment: async (prNumber) => { comments.push(prNumber); },
    })).rejects.toThrow(/could not read/);
    expect(comments).toEqual([78]);

    const dispatches: string[] = [];
    await dispatchCiForReleaseBranch("release/3.20.1", 78, {
      readWorkflow: async () => withTrigger,
      dispatch: async (ref) => { dispatches.push(ref); },
      comment: async () => { throw new Error("must not comment"); },
    });
    expect(dispatches).toEqual(["release/3.20.1"]);
  });

  test("extracts the release PR number from gh pr create output", () => {
    expect(prNumberFromUrl("https://github.com/floor/material/pull/1234\n")).toBe(1234);
    expect(prNumberFromUrl("no url")).toBeNull();
  });
});

describe("forward-merge version-floor guard", () => {
  test("fails when merged next version drops below main, prior next, or npm latest", () => {
    expect(compareSemver("3.20.1", "3.20.0")).toBe(1);
    expect(compareSemver("3.21.0", "3.20.1")).toBe(1);
    expect(compareSemver("3.20.0", "3.20.1")).toBe(-1);

    expect(
      checkForwardMergeVersionFloor({
        mergedVersion: "3.21.0",
        mainVersion: "3.20.1",
        nextVersion: "3.21.0",
        npmLatestVersion: "3.20.1",
      }).ok,
    ).toBe(true);

    const belowMain = checkForwardMergeVersionFloor({
      mergedVersion: "3.20.0",
      mainVersion: "3.20.1",
      nextVersion: "3.20.0",
      npmLatestVersion: "3.20.1",
    });
    expect(belowMain.ok).toBe(false);
    if (!belowMain.ok) expect(belowMain.reason).toContain("below main's 3.20.1");

    const equalMain = checkForwardMergeVersionFloor({
      mergedVersion: "3.21.0",
      mainVersion: "3.21.0",
      nextVersion: "3.21.0",
      npmLatestVersion: "3.21.0",
    });
    expect(equalMain.ok).toBe(false);
    if (!equalMain.ok) expect(equalMain.reason).toContain("not above main's 3.21.0");

    const belowLatest = checkForwardMergeVersionFloor({
      mergedVersion: "3.20.1",
      mainVersion: "3.20.0",
      nextVersion: "3.20.1",
      npmLatestVersion: "3.20.2",
    });
    expect(belowLatest.ok).toBe(false);
    if (!belowLatest.ok) expect(belowLatest.reason).toContain("below npm latest 3.20.2");

    const belowNext = checkForwardMergeVersionFloor({
      mergedVersion: "3.20.2",
      mainVersion: "3.20.1",
      nextVersion: "3.21.0",
      npmLatestVersion: "3.20.1",
    });
    expect(belowNext.ok).toBe(false);
    if (!belowNext.ok) expect(belowNext.reason).toContain("lower next package.json version from 3.21.0 to 3.20.2");
  });

  test("nextVersionAfterForwardMerge bumps after a minor, keeps a higher next, and refuses next not above published", () => {
    expect(nextVersionAfterForwardMerge("3.21.0", "3.21.0")).toEqual({ ok: true, version: "3.22.0" });
    expect(nextVersionAfterForwardMerge("3.21.0", "3.22.0")).toEqual({ ok: true, version: "3.22.0" });
    expect(nextVersionAfterForwardMerge("3.21.0", "3.23.0")).toEqual({ ok: true, version: "3.23.0" });
    expect(nextVersionAfterForwardMerge("3.21.1", "3.22.0")).toEqual({ ok: true, version: "3.22.0" });
    const samePatch = nextVersionAfterForwardMerge("3.21.1", "3.21.1");
    expect(samePatch.ok).toBe(false);
    if (samePatch.ok === false) expect(samePatch.reason).toContain("not above the published main version 3.21.1");
    const stale = nextVersionAfterForwardMerge("3.21.1", "3.21.0");
    expect(stale.ok).toBe(false);
    if (stale.ok === false) expect(stale.reason).toContain("not above the published main version 3.21.1");
  });

  test("refuses to push a forward-merge whose package.json version is below npm latest", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      // Publish a minor release on main (3.21.0), so forward-merge moves next to 3.22.0,
      // while npm latest is already 3.23.0.
      await git(work, "checkout", "main");
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.21.0" }, null, 2) + "\n");
      await writeFile(join(work, "main-only.txt"), "main\n");
      await git(work, "add", "package.json", "main-only.txt");
      await git(work, "commit", "-m", "release: bump material to 3.21.0");
      await git(work, "push", "origin", "main");
      await git(work, "checkout", "next");
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.21.0" }, null, 2) + "\n");
      await writeFile(join(work, "next-only.txt"), "next\n");
      await git(work, "add", "package.json", "next-only.txt");
      await git(work, "commit", "-m", "release: declare 3.21.0 on next");
      await git(work, "push", "origin", "next");

      const blocked = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.0",
        npmLatestVersion: "3.23.0",
        push: true,
      });
      expect(blocked.status).toBe("version-regression");
      expect(blocked.ok).toBe(false);
      expect(blocked.pushed).toBe(false);
      if (blocked.status !== "version-regression") throw new Error("expected version-regression");
      expect(blocked.detail).toContain("below npm latest 3.23.0");

      // Nothing was pushed to the remote.
      const remoteHeads = await git(work, "ls-remote", "--heads", "origin", "forward-merge/v3.21.0");
      expect(remoteHeads).toBe("");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("resolves version-only conflicts to next's higher version and aborts on other conflicts", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;

      // Seed base 3.21.0 with conformance/matrix/index.json on both main and next.
      await git(work, "checkout", "main");
      await mkdir(join(work, "conformance/matrix"), { recursive: true });
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.21.0" }, null, 2) + "\n");
      await writeFile(
        join(work, "conformance/matrix/index.json"),
        JSON.stringify({ schema: 1, material: "3.21.0", commit: "abc1234" }, null, 2) + "\n",
      );
      await git(work, "add", "package.json", "conformance/matrix/index.json");
      await git(work, "commit", "-m", "release: bump material to 3.21.0");
      await git(work, "push", "origin", "main");
      await git(work, "checkout", "next");
      await git(work, "merge", "--ff-only", "main");
      await git(work, "push", "origin", "next");

      // Case 1 (next not ahead of the published patch): main publishes 3.21.1 while next is 3.21.0 -> refused.
      await git(work, "checkout", "main");
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.21.1" }, null, 2) + "\n");
      await writeFile(
        join(work, "conformance/matrix/index.json"),
        JSON.stringify({ schema: 1, material: "3.21.1", commit: "abc1234" }, null, 2) + "\n",
      );
      await writeFile(join(work, "patch1.ts"), "export const patch1 = true;\n");
      await git(work, "add", "package.json", "conformance/matrix/index.json", "patch1.ts");
      await git(work, "commit", "-m", "release: bump material to 3.21.1");
      await git(work, "push", "origin", "main");

      const notAhead = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: false,
      });
      expect(notAhead.status).toBe("version-regression");
      if (notAhead.status !== "version-regression") throw new Error("expected next version not above published to be refused");
      expect(notAhead.detail).toContain("not above the published main version 3.21.1");

      // Case 2 (next ahead): declare 3.22.0 on next while main is at 3.21.1 (version-only conflict in both files).
      await git(work, "checkout", "next");
      await git(work, "checkout", "next");
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.22.0" }, null, 2) + "\n");
      await writeFile(
        join(work, "conformance/matrix/index.json"),
        JSON.stringify({ schema: 1, material: "3.22.0", commit: "abc1234" }, null, 2) + "\n",
      );
      await git(work, "add", "package.json", "conformance/matrix/index.json");
      await git(work, "commit", "-m", "release: declare 3.22.0 on next");
      await git(work, "push", "origin", "next");

      const aheadMerged = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: false,
      });
      expect(aheadMerged.status).toBe("merged");
      if (aheadMerged.status !== "merged") throw new Error("expected version-only conflict to resolve cleanly");
      expect(aheadMerged.parents).toHaveLength(2);
      const aheadPkg = JSON.parse(await readFile(join(work, "package.json"), "utf8")) as { version: string };
      const aheadIdx = JSON.parse(await readFile(join(work, "conformance/matrix/index.json"), "utf8")) as { material: string };
      expect(aheadPkg.version).toBe("3.22.0");
      expect(aheadIdx.material).toBe("3.22.0");
      expect(await readFile(join(work, "patch1.ts"), "utf8")).toContain("patch1 = true");

      // Case 3 (conflict elsewhere): app.ts conflicts alongside version -> must still abort.
      await git(work, "checkout", "main");
      await writeFile(join(work, "app.ts"), "export const value = 100;\n");
      await git(work, "add", "app.ts");
      await git(work, "commit", "-m", "fix(app): main change");
      await git(work, "push", "origin", "main");

      await git(work, "checkout", "next");
      await writeFile(join(work, "app.ts"), "export const value = 200;\n");
      await git(work, "add", "app.ts");
      await git(work, "commit", "-m", "feat(app): next change");
      await git(work, "push", "origin", "next");

      const otherConflict = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: true,
      });
      expect(otherConflict.status).toBe("conflict");
      expect(otherConflict.ok).toBe(false);
      expect(otherConflict.pushed).toBe(false);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
});

describe("forward-merge carries the next minor version", () => {
  test("moves next to X.(Y+1).0 in package.json and conformance/matrix/index.json after a minor release (3.21.0 case)", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      await git(work, "checkout", "next");
      await mkdir(join(work, "conformance/matrix"), { recursive: true });
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.21.0" }, null, 2) + "\n");
      await writeFile(
        join(work, "conformance/matrix/index.json"),
        JSON.stringify({ schema: 1, material: "3.21.0", commit: "abc1234" }, null, 2) + "\n",
      );
      await writeFile(join(work, "next-only.txt"), "next\n");
      await git(work, "add", "package.json", "conformance/matrix/index.json", "next-only.txt");
      await git(work, "commit", "-m", "release: declare 3.21.0 on next");
      await git(work, "push", "origin", "next");

      await git(work, "checkout", "main");
      await mkdir(join(work, "conformance/matrix"), { recursive: true });
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.21.0" }, null, 2) + "\n");
      await writeFile(
        join(work, "conformance/matrix/index.json"),
        JSON.stringify({ schema: 1, material: "3.21.0", commit: "abc1234" }, null, 2) + "\n",
      );
      await writeFile(join(work, "main-only.txt"), "main\n");
      await git(work, "add", "package.json", "conformance/matrix/index.json", "main-only.txt");
      await git(work, "commit", "-m", "release: bump material to 3.21.0");
      await git(work, "push", "origin", "main");

      const merged = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.0",
        npmLatestVersion: "3.21.0",
        push: false,
      });
      expect(merged.status).toBe("merged");
      if (merged.status !== "merged") throw new Error("expected merged result");
      const pkg = JSON.parse(await readFile(join(work, "package.json"), "utf8")) as { version: string };
      const idx = JSON.parse(await readFile(join(work, "conformance/matrix/index.json"), "utf8")) as { material: string };
      expect(pkg.version).toBe("3.22.0");
      expect(idx.material).toBe("3.22.0");
      expect(await readFile(join(work, "main-only.txt"), "utf8")).toBe("main\n");
      expect(await readFile(join(work, "next-only.txt"), "utf8")).toBe("next\n");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("refuses a forward-merge when next's version is not above the published version", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      await git(work, "checkout", "main");
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.21.1" }, null, 2) + "\n");
      await writeFile(join(work, "main-only.txt"), "main\n");
      await git(work, "add", "package.json", "main-only.txt");
      await git(work, "commit", "-m", "release: bump material to 3.21.1");
      await git(work, "push", "origin", "main");
      await git(work, "checkout", "next");
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.21.0" }, null, 2) + "\n");
      await writeFile(join(work, "next-only.txt"), "next\n");
      await git(work, "add", "package.json", "next-only.txt");
      await git(work, "commit", "-m", "release: declare 3.21.0 on next");
      await git(work, "push", "origin", "next");

      const refused = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: true,
      });
      expect(refused.status).toBe("version-regression");
      expect(refused.ok).toBe(false);
      if (refused.status !== "version-regression") throw new Error("expected version-regression");
      expect(refused.detail).toContain("3.21.0");
      expect(refused.detail).toContain("3.21.1");
      const issue = formatVersionRegressionIssue("3.21.1", refused.detail);
      expect(issue.title).toContain("version guard failed");
      expect(issue.title).toContain("v3.21.1");
      expect(issue.body).toContain("not above the published main version 3.21.1");
      expect(issue.labels).toEqual(["bug"]);
      const remoteHeads = await git(work, "ls-remote", "--heads", "origin", "forward-merge/v3.21.1");
      expect(remoteHeads).toBe("");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("removes fragments whose entry already shipped in the release changelog and keeps unreleased ones", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      await git(work, "checkout", "next");
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.22.0" }, null, 2) + "\n");
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(
        join(work, ".changes/navigation-rail-fab-elevation.md"),
        "Section: Fixed\n\n**Navigation rail**: A FAB rests at elevation 0. (#2007)\n",
      );
      await writeFile(
        join(work, ".changes/unreleased-item.md"),
        "Section: Added\n\n**Button**: A later feature. (#9001)\n",
      );
      await git(work, "add", "package.json", ".changes/navigation-rail-fab-elevation.md", ".changes/unreleased-item.md");
      await git(work, "commit", "-m", "feat(next): post-cut work");
      await git(work, "push", "origin", "next");

      await git(work, "checkout", "main");
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.21.1" }, null, 2) + "\n");
      await writeFile(
        join(work, "CHANGELOG.md"),
        "# Changelog\n\n## [Unreleased]\n\n## [3.21.1] - 2026-12-21\n\n### Fixed\n\n- **Button**: Earlier fix in the same section. (#2006)\n- **Navigation rail**: A FAB rests at elevation 0. (#2007)\n",
      );
      await writeFile(join(work, "main-only.txt"), "main\n");
      await git(work, "add", "package.json", "CHANGELOG.md", "main-only.txt");
      await git(work, "commit", "-m", "release: bump material to 3.21.1");
      await git(work, "push", "origin", "main");

      const merged = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: false,
      });
      expect(merged.status).toBe("merged");
      if (merged.status !== "merged") throw new Error("expected merged result");
      const files = (await git(work, "ls-tree", "-r", "--name-only", "HEAD", ".changes")).split("\n");
      expect(files).not.toContain(".changes/navigation-rail-fab-elevation.md");
      expect(files).toContain(".changes/unreleased-item.md");
      const pkg = JSON.parse(await readFile(join(work, "package.json"), "utf8")) as { version: string };
      expect(pkg.version).toBe("3.22.0");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("an add/add conflict in unmarked README prose stops the forward merge before measurement", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      await git(work, "checkout", "next");
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.22.0" }, null, 2) + "\n");
      await writeFile(join(work, "README.md"), "# Material\nnext readme\n");
      await writeFile(join(work, "SIZES.md"), "next sizes\n");
      await writeFile(join(work, "next-only.txt"), "next\n");
      await git(work, "add", "package.json", "README.md", "SIZES.md", "next-only.txt");
      await git(work, "commit", "-m", "release: declare 3.22.0 on next");
      await git(work, "push", "origin", "next");

      await git(work, "checkout", "main");
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.21.1" }, null, 2) + "\n");
      await writeFile(join(work, "README.md"), "# Material\nmain readme\n");
      await writeFile(join(work, "SIZES.md"), "main sizes\n");
      await writeFile(join(work, "main-only.txt"), "main\n");
      await git(work, "add", "package.json", "README.md", "SIZES.md", "main-only.txt");
      await git(work, "commit", "-m", "release: bump material to 3.21.1");
      await git(work, "push", "origin", "main");

      let measured = 0;
      const merged = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: false,
        measureSize: async () => {
          measured++;
          return { sizeLine: "Size: 1 B packed." };
        },
      });
      expect(merged.status).toBe("conflict");
      expect(measured).toBe(0);
      expect(await readFile(join(work, "README.md"), "utf8")).toContain("next readme");
      expect(await readFile(join(work, "SIZES.md"), "utf8")).toContain("next sizes");
      const pkg = JSON.parse(await readFile(join(work, "package.json"), "utf8")) as { version: string };
      expect(pkg.version).toBe("3.22.0");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("forward-merge measures against the newest release tag on main", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      await git(work, "checkout", "next");
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.22.0" }, null, 2) + "\n");
      await writeFile(join(work, "next-only.txt"), "next\n");
      await git(work, "add", "package.json", "next-only.txt");
      await git(work, "commit", "-m", "release: declare 3.22.0 on next");
      await git(work, "push", "origin", "next");

      await git(work, "checkout", "main");
      await writeFile(join(work, "package.json"), JSON.stringify({ name: "material", version: "3.21.1" }, null, 2) + "\n");
      await writeFile(join(work, "main-only.txt"), "main\n");
      await git(work, "add", "package.json", "main-only.txt");
      await git(work, "commit", "-m", "release: bump material to 3.21.1");
      await git(work, "tag", "v3.21.1");
      await git(work, "push", "origin", "main", "--tags");

      let seen: { version: string; branch: string; baseTag: string | null } | undefined;
      const merged = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: false,
        measureSize: async (_cwd, context) => {
          seen = context;
          return { sizeLine: "Size: 1 B packed." };
        },
      });
      expect(merged.status).toBe("merged");
      if (merged.status !== "merged") throw new Error("expected merged result");
      expect(seen).toEqual({ version: "3.21.1", branch: "forward-merge/v3.21.1", baseTag: "v3.21.1" });
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("weekly-minor passes the newest release tag on main as the size base", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      await git(work, "checkout", "main");
      await writeFile(join(work, "main-release.txt"), "3.21.0\n");
      await git(work, "add", "main-release.txt");
      await git(work, "commit", "-m", "release: bump material to 3.21.0");
      await git(work, "tag", "v3.21.0");
      await git(work, "push", "origin", "main", "--tags");
      await git(work, "checkout", "next");
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(join(work, ".changes", "feature.md"), "Section: Added\n\n**Button**: later feature (#9001)\n");
      await git(work, "add", ".changes/feature.md");
      await git(work, "commit", "-m", "feat(button): later feature");
      await git(work, "push", "origin", "next");

      let seen: { baseTag: string | null } | undefined;
      const cut = await runWeeklyMinorInRepo({
        cwd: work,
        remote: "origin",
        nextRef: "origin/next",
        openReleaseBranches: [],
        push: false,
        prepare: async (...args: unknown[]) => {
          const [cwd, version, context] = args as [string, string, { baseTag: string | null } | undefined];
          seen = context;
          const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8")) as { version: string };
          pkg.version = version;
          await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
          await git(cwd, "add", "package.json");
          await git(cwd, "commit", "-m", `chore(release): ${version}`);
          return { sizeLine: "Size: 1 B packed." };
        },
      });
      expect(cut.status).toBe("cut");
      expect(seen?.baseTag).toBe("v3.21.0");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
});

describe("forward-merge matrix record provenance conflicts", () => {
  const hash = (digit: string): string => digit.repeat(64);
  const recordJson = (component: string, inputHash: string, measurementHash: string, measured?: string): string =>
    JSON.stringify({
      schema: 1,
      ...(measured ? { measured } : {}),
      component: { id: component },
      provenance: { inputHash, measurementHash },
    }, null, 2) + "\n";
  const indexJson = (material: string): string =>
    JSON.stringify({ schema: 1, material, measured: "2026-12-22", components: ["button", "card"], commit: "abc1234" }, null, 2) + "\n";

  const seedMatrixConflict = async (
    provenanceStub: (nextCardInputHash: string) => string,
    variant?: "hashless" | "equal-rows" | "valid-baseline" | "stale-baseline",
  ) => {
    const fixture = await createFixtureRepo();
    const { work } = fixture;
    const nextCardInput = hash("c");
    const nextCardMeasured = hash("d");
    await git(work, "checkout", "main");
    await mkdir(join(work, "conformance/matrix"), { recursive: true });
    await mkdir(join(work, "scripts"), { recursive: true });
    const baseline = "scripts/fixtures/sass-config-baseline.json";
    const checks: Record<string, string> = { "matrix:provenance": "bun scripts/matrix-provenance-stub.ts" };
    const hasBaseline = variant === "valid-baseline" || variant === "stale-baseline";
    if (hasBaseline) {
      await mkdir(join(work, "scripts/fixtures"), { recursive: true });
      await writeFile(join(work, baseline), '{ "pin": "base" }\n');
      Object.assign(checks, {
        build: 'bun -e \'if (!await Bun.file("next.txt").exists()) process.exit(1); await Bun.write("built-pin.txt", (await Bun.file("main.txt").exists()) ? "expected" : "base")\'',
        "pins:update": `bun -e 'if (await Bun.file("built-pin.txt").text() !== (await Bun.file("${baseline}").json()).pin) { console.error("stale pin"); process.exit(1); }' --`,
        "combined-stylesheet-pins:check": "bun -e 'if (!await Bun.file(\"built-pin.txt\").exists()) process.exit(1)'",
        "styles-package:check": "bun -e 'if (!await Bun.file(\"built-pin.txt\").exists()) process.exit(1)'",
      });
    }
    const writePackage = (version: string) => writeFile(join(work, "package.json"), JSON.stringify({
      name: "material", version, scripts: checks,
    }, null, 2) + "\n");
    await writePackage("3.21.0");
    await writeFile(join(work, "conformance/matrix/index.json"), indexJson("3.21.0"));
    await writeFile(join(work, "conformance/matrix/card.json"), recordJson("card", hash("a"), hash("b")));
    await writeFile(join(work, "conformance/matrix/button.json"), recordJson("button", hash("e"), hash("f")));
    await writeFile(join(work, "scripts/matrix-provenance-stub.ts"), provenanceStub(nextCardInput));
    await git(work, "add", ".");
    await git(work, "commit", "-m", "release: bump material to 3.21.0");
    await git(work, "push", "origin", "main");
    await git(work, "checkout", "next");
    await git(work, "merge", "--ff-only", "main");
    await git(work, "push", "origin", "next");

    // Main publishes 3.21.1 and refreshes the record hashes it measured.
    await git(work, "checkout", "main");
    await writePackage("3.21.1");
    await writeFile(join(work, "conformance/matrix/index.json"), indexJson("3.21.1"));
    const measured = variant === "equal-rows" ? "2026-12-26" : undefined;
    await writeFile(join(work, "conformance/matrix/card.json"), recordJson("card", hash("1"), hash("2"), measured));
    await writeFile(join(work, "conformance/matrix/button.json"), recordJson("button", hash("3"), hash("4")));
    await git(work, "add", "package.json", "conformance/matrix");
    if (hasBaseline) {
      await writeFile(join(work, baseline), '{ "pin": "main" }\n');
      await writeFile(join(work, "main.txt"), "main\n");
      await git(work, "add", baseline, "main.txt");
    }
    await git(work, "commit", "-m", "release: bump material to 3.21.1");
    await git(work, "push", "origin", "main");

    // Next declares 3.22.0 and has its own provenance hashes for the same records.
    await git(work, "checkout", "next");
    await writePackage("3.22.0");
    await writeFile(join(work, "conformance/matrix/index.json"), indexJson("3.22.0"));
    const nextCard = variant === "hashless" || variant === "equal-rows"
      ? JSON.stringify({ schema: 1, ...(measured ? { measured } : {}), component: { id: "card" } }, null, 2) + "\n"
      : recordJson("card", nextCardInput, nextCardMeasured);
    await writeFile(join(work, "conformance/matrix/card.json"), nextCard);
    await writeFile(join(work, "conformance/matrix/button.json"), recordJson("button", hash("7"), hash("8")));
    await git(work, "add", "package.json", "conformance/matrix");
    if (hasBaseline) {
      await writeFile(join(work, baseline), JSON.stringify({ pin: variant === "valid-baseline" ? "expected" : "stale" }) + "\n");
      await writeFile(join(work, "next.txt"), "next\n");
      await git(work, "add", baseline, "next.txt");
    }
    await git(work, "commit", "-m", "release: declare 3.22.0 on next");
    await git(work, "push", "origin", "next");
    return { fixture, nextCardInput, nextCardMeasured, nextCard, baseline };
  };

  test.each(["hashless", "equal-rows"] as const)("keeps next's %s matrix record", async (variant) => {
    const { fixture, nextCard } = await seedMatrixConflict(() => `
      if ((await Bun.file("conformance/matrix/card.json").json()).provenance !== undefined) process.exit(1);
    `, variant);
    try {
      const { work } = fixture;
      const merged = await runForwardMergeInRepo({
        cwd: work, remote: "origin", mainRef: "origin/main", nextRef: "origin/next",
        version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
      });
      expect(merged.status).toBe("merged");
      expect(await git(work, "show", "HEAD:conformance/matrix/card.json")).toBe(nextCard.trim());
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test.each(["valid-baseline", "stale-baseline"] as const)("checks the %s on the merged tree before accepting it", async (variant) => {
    const { fixture, baseline } = await seedMatrixConflict(() => "console.log('matrix-provenance: ok');\n", variant);
    try {
      const { work } = fixture;
      const expected = await git(work, "show", `origin/next:${baseline}`);
      const merged = await runForwardMergeInRepo({
        cwd: work, remote: "origin", mainRef: "origin/main", nextRef: "origin/next",
        version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
      });
      if (variant === "valid-baseline") {
        if (merged.status !== "merged") throw new Error(`expected merged, got ${merged.status}: ${"detail" in merged ? merged.detail : ""}`);
        expect(await git(work, "show", `HEAD:${baseline}`)).toBe(expected);
        expect(await Bun.file(join(work, "built-pin.txt")).text()).toBe("expected");
      } else {
        expect(merged).toMatchObject({ status: "conflict", pushed: false, detail: expect.stringContaining("stale pin") });
        expect(await git(work, "rev-parse", "HEAD")).toBe(await git(work, "rev-parse", "origin/next"));
      }
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("takes next's provenance hashes when only matrix provenance hash hunks conflict and verifies matrix:provenance on the merged tree", async () => {
    const { fixture, nextCardInput, nextCardMeasured } = await seedMatrixConflict(nextCardInput => `
      import { readFileSync } from "node:fs";
      const record = JSON.parse(readFileSync("conformance/matrix/card.json", "utf8"));
      if (record.provenance.inputHash !== ${JSON.stringify(nextCardInput)}) {
        console.error("matrix-provenance: merged card record does not carry next's hashes");
        process.exit(1);
      }
      console.log("matrix-provenance: checked measurement inputs and src/ content ${hash("0")}");
    `);
    try {
      const { work } = fixture;
      const merged = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: false,
      });
      expect(merged.status).toBe("merged");
      if (merged.status !== "merged") throw new Error(`expected merged, got ${merged.status}: ${"detail" in merged ? merged.detail : ""}`);
      const card = JSON.parse(await readFile(join(work, "conformance/matrix/card.json"), "utf8")) as {
        provenance: { inputHash: string; measurementHash: string };
      };
      expect(card.provenance).toEqual({ inputHash: nextCardInput, measurementHash: nextCardMeasured });
      const button = JSON.parse(await readFile(join(work, "conformance/matrix/button.json"), "utf8")) as {
        provenance: { inputHash: string; measurementHash: string };
      };
      expect(button.provenance).toEqual({ inputHash: hash("7"), measurementHash: hash("8") });
      expect(await readFile(join(work, "conformance/matrix/card.json"), "utf8")).not.toContain("<<<<<<<");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("refuses to push when matrix:provenance fails on the merged tree, with the reason", async () => {
    const { fixture } = await seedMatrixConflict(() => `
      console.error("matrix-provenance: measurement inputs changed for: card. Run bun run build and bun run conformance --matrix for the affected components, then commit their records.");
      process.exit(1);
    `);
    try {
      const { work } = fixture;
      const result = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: true,
      });
      expect(result.status).toBe("conflict");
      expect(result.pushed).toBe(false);
      if (result.status !== "conflict") throw new Error("expected conflict");
      expect(result.detail).toContain("matrix:provenance");
      expect(result.detail).toContain("measurement inputs changed for: card");
      expect(await git(work, "ls-remote", "--heads", "origin", "forward-merge/v3.21.1")).toBe("");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("still refuses a matrix record conflict outside provenance hash fields, and any other conflicting file", async () => {
    const { fixture } = await seedMatrixConflict(() => "console.log('matrix-provenance: ok');\n");
    try {
      const { work } = fixture;
      // A conflicting measured date beside the provenance hashes in the same record.
      for (const [side, measured] of [["main", "2026-12-21"], ["next", "2026-12-22"]] as const) {
        await git(work, "checkout", side);
        await writeFile(join(work, "conformance/matrix/card.json"), recordJson("card", hash(side === "main" ? "1" : "c"), hash(side === "main" ? "2" : "d"), measured));
        await git(work, "add", "conformance/matrix/card.json");
        await git(work, "commit", "-m", `record measured ${side}`);
        await git(work, "push", "origin", side);
      }
      const nonHash = await runForwardMergeInRepo({
        cwd: work, remote: "origin", mainRef: "origin/main", nextRef: "origin/next",
        version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
      });
      expect(nonHash.status).toBe("conflict");
      expect(nonHash.pushed).toBe(false);
      if (nonHash.status !== "conflict") throw new Error("expected conflict");
      expect(nonHash.detail).toContain("conformance/matrix/card.json");

      // Another conflicting file alongside a provenance-only matrix conflict still refuses.
      const fixture2 = await seedMatrixConflict(() => "console.log('matrix-provenance: ok');\n");
      try {
        const { work: work2 } = fixture2.fixture;
        for (const [side, value] of [["main", "100"], ["next", "200"]] as const) {
          await git(work2, "checkout", side);
          await writeFile(join(work2, "app.ts"), `export const value = ${value};\n`);
          await git(work2, "add", "app.ts");
          await git(work2, "commit", "-m", `app ${side}`);
          await git(work2, "push", "origin", side);
        }
        const mixed = await runForwardMergeInRepo({
          cwd: work2, remote: "origin", mainRef: "origin/main", nextRef: "origin/next",
          version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
        });
        expect(mixed.status).toBe("conflict");
        expect(mixed.pushed).toBe(false);
        if (mixed.status !== "conflict") throw new Error("expected conflict");
        expect(mixed.detail).toContain("app.ts");
      } finally {
        await rm(fixture2.fixture.root, { recursive: true, force: true });
      }
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("refuses when main changes another field in the same matrix record alongside the hash conflict", async () => {
    const { fixture } = await seedMatrixConflict(() => "console.log('matrix-provenance: ok');\n");
    try {
      const { work } = fixture;
      await git(work, "checkout", "main");
      const cardPath = join(work, "conformance/matrix/card.json");
      const card = JSON.parse(await readFile(cardPath, "utf8")) as { component: Record<string, unknown> };
      card.component.name = "Card";
      await writeFile(cardPath, JSON.stringify(card, null, 2) + "\n");
      await git(work, "add", "conformance/matrix/card.json");
      await git(work, "commit", "-m", "record: main component name");
      await git(work, "push", "origin", "main");
      const result = await runForwardMergeInRepo({
        cwd: work, remote: "origin", mainRef: "origin/main", nextRef: "origin/next",
        version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
      });
      expect(result.status).toBe("conflict");
      expect(result.pushed).toBe(false);
      if (result.status !== "conflict") throw new Error("expected conflict");
      expect(result.detail).toContain("conformance/matrix/card.json");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("keeps next's deletion when main only refreshes provenance hashes in a deleted matrix record and verifies matrix:provenance", async () => {
    let provenanceChecks = 0;
    const { fixture } = await seedMatrixConflict(() => "console.log('matrix-provenance: ok');\n");
    try {
      const { work } = fixture;
      await git(work, "checkout", "next");
      await git(work, "rm", "--", "conformance/matrix/button.json");
      await git(work, "commit", "-m", "refactor: drop retired button matrix record");
      await git(work, "push", "origin", "next");

      const result = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: false,
        verifyMatrixProvenance: async (cwd) => {
          provenanceChecks++;
          await expect(readFile(join(cwd, "conformance/matrix/button.json"), "utf8")).rejects.toThrow();
          return { ok: true };
        },
      });
      expect(result.status).toBe("merged");
      if (result.status !== "merged") throw new Error(`expected merged, got ${result.status}: ${"detail" in result ? result.detail : ""}`);
      expect(provenanceChecks).toBe(1);
      await expect(readFile(join(work, "conformance/matrix/button.json"), "utf8")).rejects.toThrow();
      expect(await git(work, "ls-files", "conformance/matrix/button.json")).toBe("");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("refuses a deleted matrix record when main changed content outside provenance hashes", async () => {
    const { fixture } = await seedMatrixConflict(() => "console.log('matrix-provenance: ok');\n");
    try {
      const { work } = fixture;
      await git(work, "checkout", "main");
      await writeFile(join(work, "conformance/matrix/button.json"), recordJson("button", hash("3"), hash("4"), "2026-12-26"));
      await git(work, "add", "conformance/matrix/button.json");
      await git(work, "commit", "-m", "record: main changed button measured date");
      await git(work, "push", "origin", "main");

      await git(work, "checkout", "next");
      await git(work, "rm", "--", "conformance/matrix/button.json");
      await git(work, "commit", "-m", "refactor: drop button matrix record");
      await git(work, "push", "origin", "next");

      const result = await runForwardMergeInRepo({
        cwd: work, remote: "origin", mainRef: "origin/main", nextRef: "origin/next",
        version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
      });
      expect(result.status).toBe("conflict");
      expect(result.pushed).toBe(false);
      if (result.status !== "conflict") throw new Error("expected conflict");
      expect(result.detail).toContain("conformance/matrix/button.json");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("refuses modify/delete for a non-matrix file and for a matrix record deleted on main but changed on next", async () => {
    // 1. Non-matrix file deleted on next and modified on main.
    const { fixture: f1 } = await seedMatrixConflict(() => "console.log('matrix-provenance: ok');\n");
    try {
      const { work } = f1;
      await git(work, "checkout", "main");
      await writeFile(join(work, "notes.txt"), "base\n");
      await git(work, "add", "notes.txt");
      await git(work, "commit", "-m", "add notes");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "-X", "ours", "main", "-m", "sync notes");
      await git(work, "rm", "--", "notes.txt");
      await git(work, "commit", "-m", "remove notes on next");
      await git(work, "push", "origin", "next");
      await git(work, "checkout", "main");
      await writeFile(join(work, "notes.txt"), "updated on main\n");
      await git(work, "add", "notes.txt");
      await git(work, "commit", "-m", "update notes on main");
      await git(work, "push", "origin", "main");

      const nonMatrix = await runForwardMergeInRepo({
        cwd: work, remote: "origin", mainRef: "origin/main", nextRef: "origin/next",
        version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
      });
      expect(nonMatrix.status).toBe("conflict");
      expect(nonMatrix.pushed).toBe(false);
      if (nonMatrix.status !== "conflict") throw new Error("expected conflict");
      expect(nonMatrix.detail).toContain("notes.txt");
    } finally {
      await rm(f1.root, { recursive: true, force: true });
    }

    // 2. Matrix record deleted on main and modified on next (stage 2 present, stage 3 absent).
    const { fixture: f2 } = await seedMatrixConflict(() => "console.log('matrix-provenance: ok');\n");
    try {
      const { work } = f2;
      await git(work, "checkout", "main");
      await git(work, "rm", "--", "conformance/matrix/button.json");
      await git(work, "commit", "-m", "remove button matrix record on main");
      await git(work, "push", "origin", "main");

      const deletedOnMain = await runForwardMergeInRepo({
        cwd: work, remote: "origin", mainRef: "origin/main", nextRef: "origin/next",
        version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
      });
      expect(deletedOnMain.status).toBe("conflict");
      expect(deletedOnMain.pushed).toBe(false);
      if (deletedOnMain.status !== "conflict") throw new Error("expected conflict");
      expect(deletedOnMain.detail).toContain("conformance/matrix/button.json");
    } finally {
      await rm(f2.root, { recursive: true, force: true });
    }
  });
});

describe("forward-merge matrix record measured stamp conflicts", () => {
  const hash = (digit: string): string => digit.repeat(64);
  const record = (
    rows: readonly string[],
    options: { measured?: string; provenance?: { inputHash: string; measurementHash: string } } = {},
  ): string => JSON.stringify({
    schema: 1,
    ...(options.measured ? { measured: options.measured } : {}),
    component: { id: "card", rows },
    ...(options.provenance ? { provenance: options.provenance } : {}),
  }, null, 2) + "\n";
  const index = (material: string): string =>
    JSON.stringify({ schema: 1, material, measured: "2026-12-22", components: ["card"], commit: "abc1234" }, null, 2) + "\n";

  const seedMeasuredStampConflict = async (spec: {
    mainRows: readonly string[];
    nextRows: readonly string[];
    mainMeasured?: string;
    nextMeasured?: string;
  }) => {
    const fixture = await createFixtureRepo();
    const { work } = fixture;
    const scripts = { "matrix:provenance": "bun scripts/matrix-provenance-stub.ts" };
    const writePackage = (version: string) => writeFile(join(work, "package.json"), JSON.stringify({
      name: "material", version, scripts,
    }, null, 2) + "\n");
    await git(work, "checkout", "main");
    await mkdir(join(work, "conformance/matrix"), { recursive: true });
    await mkdir(join(work, "scripts"), { recursive: true });
    await writePackage("3.21.0");
    await writeFile(join(work, "conformance/matrix/index.json"), index("3.21.0"));
    await writeFile(join(work, "conformance/matrix/card.json"), record(["old"], { provenance: { inputHash: hash("a"), measurementHash: hash("b") } }));
    await writeFile(join(work, "scripts/matrix-provenance-stub.ts"), "console.log('matrix-provenance: ok');\n");
    await git(work, "add", ".");
    await git(work, "commit", "-m", "release: bump material to 3.21.0");
    await git(work, "push", "origin", "main");
    await git(work, "checkout", "next");
    await git(work, "merge", "--ff-only", "main");
    await git(work, "push", "origin", "next");

    // Main publishes 3.21.1 with changed rows and refreshed provenance hashes.
    await git(work, "checkout", "main");
    await writePackage("3.21.1");
    await writeFile(join(work, "conformance/matrix/index.json"), index("3.21.1"));
    await writeFile(join(work, "conformance/matrix/card.json"), record(spec.mainRows, {
      ...(spec.mainMeasured ? { measured: spec.mainMeasured } : {}),
      provenance: { inputHash: hash("1"), measurementHash: hash("2") },
    }));
    await git(work, "add", "package.json", "conformance/matrix");
    await git(work, "commit", "-m", "release: bump material to 3.21.1");
    await git(work, "push", "origin", "main");

    // Next declares 3.22.0 with its own rows and a pre-provenance measured stamp.
    await git(work, "checkout", "next");
    await writePackage("3.22.0");
    await writeFile(join(work, "conformance/matrix/index.json"), index("3.22.0"));
    const nextCard = record(spec.nextRows, spec.nextMeasured ? { measured: spec.nextMeasured } : {});
    await writeFile(join(work, "conformance/matrix/card.json"), nextCard);
    await git(work, "add", "package.json", "conformance/matrix");
    await git(work, "commit", "-m", "release: declare 3.22.0 on next");
    await git(work, "push", "origin", "next");
    return { fixture, nextCard };
  };

  test("keeps next's record when rows are equal and only next carries a measured stamp", async () => {
    const { fixture, nextCard } = await seedMeasuredStampConflict({
      mainRows: ["new"], nextRows: ["new"], nextMeasured: "2026-12-26",
    });
    try {
      const { work } = fixture;
      const merged = await runForwardMergeInRepo({
        cwd: work, remote: "origin", mainRef: "origin/main", nextRef: "origin/next",
        version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
      });
      expect(merged.status).toBe("merged");
      if (merged.status !== "merged") throw new Error(`expected merged, got ${merged.status}: ${"detail" in merged ? merged.detail : ""}`);
      expect(await git(work, "show", "HEAD:conformance/matrix/card.json")).toBe(nextCard.trim());
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("still refuses when one row changed beside next's measured stamp", async () => {
    const { fixture } = await seedMeasuredStampConflict({
      mainRows: ["new"], nextRows: ["other"], nextMeasured: "2026-12-26",
    });
    try {
      const { work } = fixture;
      const result = await runForwardMergeInRepo({
        cwd: work, remote: "origin", mainRef: "origin/main", nextRef: "origin/next",
        version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
      });
      expect(result.status).toBe("conflict");
      expect(result.pushed).toBe(false);
      if (result.status !== "conflict") throw new Error("expected conflict");
      expect(result.detail).toContain("conformance/matrix/card.json");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("refuses when both carry measured stamps that differ", async () => {
    const { fixture } = await seedMeasuredStampConflict({
      mainRows: ["new"], nextRows: ["new"], mainMeasured: "2026-12-21", nextMeasured: "2026-12-22",
    });
    try {
      const { work } = fixture;
      const result = await runForwardMergeInRepo({
        cwd: work, remote: "origin", mainRef: "origin/main", nextRef: "origin/next",
        version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
      });
      expect(result.status).toBe("conflict");
      expect(result.pushed).toBe(false);
      if (result.status !== "conflict") throw new Error("expected conflict");
      expect(result.detail).toContain("conformance/matrix/card.json");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
});

describe("derived changelog notes on patch backport and weekly minor routes", () => {
  test("backport of a merged src/ change without a .changes/ file writes .changes/<number>.md and verify accepts it", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      await git(work, "checkout", "next");
      await git(work, "checkout", "-b", "fix-button-no-note");
      await mkdir(join(work, "src/components/button"), { recursive: true });
      await writeFile(join(work, "src/components/button/api.ts"), "export const fixed = true;\n");
      await git(work, "add", "src/components/button/api.ts");
      await git(work, "commit", "-m", "fix(button): keep focus on label update");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "fix-button-no-note", "-m", "Merge pull request #412: fix(button): keep focus on label update");
      const mergeSha = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      let fragmentSeenInPrepare = "";
      const realChangelogPrepare = async (cwd: string, version: string) => {
        fragmentSeenInPrepare = await readFile(join(cwd, ".changes/412.md"), "utf8");
        const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
        pkg.version = version;
        await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
        const changeDir = join(cwd, ".changes");
        const names = (await readdir(changeDir).catch(() => [] as string[])).filter((n) => n.endsWith(".md")).sort();
        const fragments = await Promise.all(
          names.map(async (n) => parseFragment(`.changes/${n}`, await readFile(join(changeDir, n), "utf8"))),
        );
        const existing = await readFile(join(cwd, "CHANGELOG.md"), "utf8");
        const assembled = assemble(existing, fragments, version, "2026-12-29");
        await writeFile(join(cwd, "CHANGELOG.md"), assembled.changelog);
        for (const n of names) await rm(join(changeDir, n));
        await commitPreparedRelease(cwd, ["package.json", "CHANGELOG.md", ...names.map((n) => join(".changes", n))], version, "Agent: GitHub Actions · backport");
        return { sizeLine: "Size: 1,234 B packed (+0 B since v3.20.0)." };
      };

      const res = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 412,
        prTitle: "fix(button): keep focus on label update",
        openReleaseBranches: [],
        push: true,
        prepare: realChangelogPrepare,
      });
      expect(res.status).toBe("ok");
      expect(fragmentSeenInPrepare).toContain("Section: Fixed");
      expect(fragmentSeenInPrepare).toContain("**Button**: keep focus on label update (#412)");

      // Backport commit itself carries .changes/412.md before release:prepare consumes it.
      const backportFiles = await git(work, "show", "--name-only", "--format=", "release/3.20.1~1");
      expect(backportFiles).toContain(".changes/412.md");

      await git(work, "fetch", "origin", "release/3.20.1:refs/remotes/origin/release/3.20.1");
      const verified = await verifyBackportInReleaseBranch({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 412,
        prTitle: "fix(button): keep focus on label update",
        openReleaseBranches: ["release/3.20.1"],
      });
      expect(verified.ok).toBe(true);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("backport of a merged src/ change with an underivable title stops with one clear sentence", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      await git(work, "checkout", "next");
      await git(work, "checkout", "-b", "bad-title");
      await mkdir(join(work, "src/components/button"), { recursive: true });
      await writeFile(join(work, "src/components/button/api.ts"), "export const fixed = 2;\n");
      await git(work, "add", "src/components/button/api.ts");
      await git(work, "commit", "-m", "Update button");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "bad-title", "-m", "Merge pull request #413: Update button");
      const mergeSha = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      const res = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 413,
        prTitle: "Update button",
        openReleaseBranches: [],
        push: true,
        prepare: async () => ({ sizeLine: "Size: 1,234 B packed (+0 B since v3.20.0)." }),
      });
      expect(res.ok).toBe(false);
      expect(res.pushed).toBe(false);
      if (!("detail" in res)) throw new Error("expected failure");
      expect(res.detail).toContain(".changes/413.md");
      expect(res.detail.trim().split("\n").length).toBe(1);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("backport honors a later matching note on next for an unconventional pull request title", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      await git(work, "checkout", "next");
      await git(work, "checkout", "-b", "unconventional-417");
      await mkdir(join(work, "src/components/button"), { recursive: true });
      await writeFile(join(work, "src/components/button/api.ts"), "export const fixed = 417;\n");
      await git(work, "add", "src/components/button/api.ts");
      await git(work, "commit", "-m", "Update button");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "unconventional-417", "-m", "Merge pull request #417: Update button");
      const mergeSha = await git(work, "rev-parse", "HEAD");
      // Later commit on next adds the note file for #417.
      await mkdir(join(work, ".changes"), { recursive: true });
      await writeFile(join(work, ".changes/417.md"), "Section: Fixed\n\n**Button**: keep focus when updating label (#417)\n");
      await git(work, "add", ".changes/417.md");
      await git(work, "commit", "-m", "docs(changelog): add note for #417");
      await git(work, "push", "origin", "next");

      let fragmentSeen = "";
      const prepare = async (cwd: string, version: string) => {
        fragmentSeen = await readFile(join(cwd, ".changes/417.md"), "utf8");
        const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
        pkg.version = version;
        await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
        const parsed = parseFragment(".changes/417.md", fragmentSeen);
        const assembled = assemble(await readFile(join(cwd, "CHANGELOG.md"), "utf8"), [parsed], version, "2026-12-30");
        await writeFile(join(cwd, "CHANGELOG.md"), assembled.changelog);
        await rm(join(cwd, ".changes/417.md"));
        await commitPreparedRelease(cwd, ["package.json", "CHANGELOG.md", ".changes/417.md"], version, "Agent: GitHub Actions · backport");
        return { sizeLine: "Size: 1,234 B packed (+0 B since v3.20.0)." };
      };

      const res = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 417,
        prTitle: "Update button",
        openReleaseBranches: [],
        push: true,
        prepare,
      });
      expect(res.status, "detail" in res ? res.detail : "").toBe("ok");
      expect(fragmentSeen).toContain("**Button**: keep focus when updating label (#417)");

      await git(work, "fetch", "origin", "release/3.20.1:refs/remotes/origin/release/3.20.1");
      const verified = await verifyBackportInReleaseBranch({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 417,
        prTitle: "Update button",
        openReleaseBranches: ["release/3.20.1"],
      });
      expect(verified.ok, JSON.stringify(verified)).toBe(true);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("backport refuses to overwrite an unrelated existing .changes/<n>.md on the receiving branch", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      // Seed an open release branch that already has .changes/412.md belonging to #411.
      await git(work, "checkout", "-b", "release/3.20.1", "main");
      await mkdir(join(work, ".changes"), { recursive: true });
      const existing411 = "Section: Fixed\n\n**Menu**: unrelated note for #411 (#411)\n";
      await writeFile(join(work, ".changes/412.md"), existing411);
      await git(work, "add", ".changes/412.md");
      await git(work, "commit", "-m", "chore: seed unrelated note in .changes/412.md");
      await git(work, "push", "origin", "release/3.20.1");

      await git(work, "checkout", "next");
      await git(work, "checkout", "-b", "fix-412-collide");
      await mkdir(join(work, "src/components/button"), { recursive: true });
      await writeFile(join(work, "src/components/button/api.ts"), "export const fixed = 412;\n");
      await git(work, "add", "src/components/button/api.ts");
      await git(work, "commit", "-m", "fix(button): keep focus");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "fix-412-collide", "-m", "Merge pull request #412: fix(button): keep focus");
      const mergeSha = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      const res = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 412,
        prTitle: "fix(button): keep focus",
        openReleaseBranches: ["release/3.20.1"],
        push: true,
        prepare: async () => ({ sizeLine: "Size: 1,234 B packed (+0 B since v3.20.0)." }),
      });
      expect(res.ok).toBe(false);
      expect(res.status).toBe("prepare-failed");
      expect(res.pushed).toBe(false);
      if (!("detail" in res)) throw new Error("expected failure");
      expect(res.detail).toContain(".changes/412.md");
      expect(await readFile(join(work, ".changes/412.md"), "utf8")).toBe(existing411);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("backport retains the old src/ path of a rename when deriving and verifying the note", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      await git(work, "checkout", "main");
      await mkdir(join(work, "src/components/button"), { recursive: true });
      await writeFile(join(work, "src/components/button/api.ts"), "export const moved = 1;\n");
      await git(work, "add", "src/components/button/api.ts");
      await git(work, "commit", "-m", "seed button api");
      await git(work, "push", "origin", "main");
      await git(work, "checkout", "next");
      await git(work, "merge", "--ff-only", "main");
      await git(work, "checkout", "-b", "rename-418");
      await git(work, "mv", "src/components/button/api.ts", "moved.ts");
      await git(work, "commit", "-m", "refactor(button): move api helper");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "rename-418", "-m", "Merge pull request #418: refactor(button): move api helper");
      const mergeSha = await git(work, "rev-parse", "HEAD");
      await git(work, "push", "origin", "next");

      let fragmentSeen = "";
      const prepare = async (cwd: string, version: string) => {
        fragmentSeen = await readFile(join(cwd, ".changes/418.md"), "utf8");
        const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
        pkg.version = version;
        await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
        const parsed = parseFragment(".changes/418.md", fragmentSeen);
        const assembled = assemble(await readFile(join(cwd, "CHANGELOG.md"), "utf8"), [parsed], version, "2026-12-30");
        await writeFile(join(cwd, "CHANGELOG.md"), assembled.changelog);
        await rm(join(cwd, ".changes/418.md"));
        await commitPreparedRelease(cwd, ["package.json", "CHANGELOG.md", ".changes/418.md"], version, "Agent: GitHub Actions · backport");
        return { sizeLine: "Size: 1,234 B packed (+0 B since v3.20.0)." };
      };

      const res = await runBackportInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 418,
        prTitle: "refactor(button): move api helper",
        openReleaseBranches: [],
        push: true,
        prepare,
      });
      expect(res.status, "detail" in res ? res.detail : "").toBe("ok");
      expect(fragmentSeen).toContain("**Button**: move api helper (#418)");

      await git(work, "fetch", "origin", "release/3.20.1:refs/remotes/origin/release/3.20.1");
      const verified = await verifyBackportInReleaseBranch({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        commitSha: mergeSha,
        prNumber: 418,
        prTitle: "refactor(button): move api helper",
        openReleaseBranches: ["release/3.20.1"],
      });
      expect(verified.ok, JSON.stringify(verified)).toBe(true);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("weekly minor cut cuts when only derivable feat notes exist, and skips when nothing or only fix exists", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      const stubPrepare = async (cwd: string, version: string) => {
        const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
        pkg.version = version;
        await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
        await commitPreparedRelease(cwd, ["package.json"], version, "Agent: GitHub Actions · weekly-minor");
        return { sizeLine: "Size: 1,234 B packed (+0 B since v3.20.0)." };
      };

      // 1. Nothing to release -> skips.
      const nothing = await runWeeklyMinorInRepo({
        cwd: work,
        remote: "origin",
        nextRef: "origin/next",
        openReleaseBranches: [],
        push: true,
        prepare: stubPrepare,
      });
      expect(nothing.status).toBe("skipped");

      // 2. Only derivable fix(button) -> skips (fix-only).
      await git(work, "checkout", "next");
      await git(work, "checkout", "-b", "fix-only-derived");
      await mkdir(join(work, "src/components/button"), { recursive: true });
      await writeFile(join(work, "src/components/button/a.ts"), "export const a = 1;\n");
      await git(work, "add", "src/components/button/a.ts");
      await git(work, "commit", "-m", "fix(button): small fix");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "fix-only-derived", "-m", "Merge pull request #510: fix(button): small fix");
      await git(work, "push", "origin", "next");

      const fixOnly = await runWeeklyMinorInRepo({
        cwd: work,
        remote: "origin",
        nextRef: "origin/next",
        openReleaseBranches: [],
        push: true,
        prepare: stubPrepare,
      });
      expect(fixOnly.status).toBe("skipped");

      // 3. Derivable feat(button) without any .changes/*.md file -> cuts!
      await git(work, "checkout", "next");
      await git(work, "checkout", "-b", "feat-derived");
      await writeFile(join(work, "src/components/button/b.ts"), "export const b = 2;\n");
      await git(work, "add", "src/components/button/b.ts");
      await git(work, "commit", "-m", "feat(button): add trailing icon slot");
      await git(work, "checkout", "next");
      await git(work, "merge", "--no-ff", "feat-derived", "-m", "Merge pull request #511: feat(button): add trailing icon slot");
      await git(work, "push", "origin", "next");

      const cut = await runWeeklyMinorInRepo({
        cwd: work,
        remote: "origin",
        nextRef: "origin/next",
        openReleaseBranches: [],
        push: true,
        prepare: stubPrepare,
      });
      expect(cut.status).toBe("cut");
      if (cut.status !== "cut") throw new Error("expected weekly minor cut");
      expect(cut.version).toBe("3.21.0");
      expect(cut.branch).toBe("release/3.21.0");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
});

describe("merged backport status and queued reminder", () => {
  const mergeFix = async (work: string, number: number, file = `src/fix-${number}.ts`) => {
    await git(work, "checkout", "-b", `fix/${number}`, "next");
    await mkdir(join(work, ".changes"), { recursive: true });
    await mkdir(join(work, file, ".."), { recursive: true });
    await writeFile(join(work, file), `export const value = ${number};\n`);
    await writeFile(join(work, ".changes", `fix-${number}.md`), `Section: Fixed\n\n**Button**: fix value (#${number})\n`);
    await git(work, "add", ".");
    await git(work, "commit", "-m", `fix(app): bump value to ${number}`);
    await git(work, "checkout", "next");
    await git(work, "merge", "--no-ff", `fix/${number}`, "-m", `Merge pull request #${number} from fix/${number}`);
    const sha = await git(work, "rev-parse", "HEAD");
    await git(work, "push", "origin", "next");
    return sha;
  };
  const prepareWithAssemble = async (cwd: string, version: string) => {
    const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
    pkg.version = version;
    await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
    const names = (await readdir(join(cwd, ".changes"))).filter((n) => n.endsWith(".md")).sort();
    const fragments = await Promise.all(names.map(async (n) =>
      parseFragment(`.changes/${n}`, await readFile(join(cwd, ".changes", n), "utf8"))));
    const assembled = assemble(await readFile(join(cwd, "CHANGELOG.md"), "utf8"), fragments, version, "2026-12-22");
    await writeFile(join(cwd, "CHANGELOG.md"), assembled.changelog);
    for (const n of names) await rm(join(cwd, ".changes", n));
    await commitPreparedRelease(cwd, ["package.json", "CHANGELOG.md", ...names.map((n) => join(".changes", n))], version, "Release: fixture backport");
    return { sizeLine: "Size: 1 B packed." };
  };

  test("a merged backport is green with Queued, Already in release/X.Y.N, or Shipped in vX.Y.N", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      const sha = await mergeFix(work, 2040);
      const base = {
        cwd: work, remote: "origin", mainRef: "origin/main",
        commitSha: sha, prNumber: 2040, prTitle: "fix(app): bump value to 2040",
      };
      const queued = await mergedBackportStatus({ ...base, openReleaseBranches: [] });
      expect(queued).toMatchObject({ status: "ok", ok: true, state: "queued", sentence: "Queued for the next 3.20 patch" });

      const backported = await runBackportInRepo({
        ...base,
        openReleaseBranches: [],
        push: true,
        prepare: prepareWithAssemble,
      });
      if (backported.status !== "ok") throw new Error(backported.detail);
      expect(backported.branch).toBe("release/3.20.1");

      const already = await mergedBackportStatus({ ...base, openReleaseBranches: ["release/3.20.1"] });
      expect(already).toMatchObject({ status: "ok", ok: true, state: "already", sentence: "Already in release/3.20.1" });

      await git(work, "checkout", "main");
      await git(work, "merge", "--ff-only", "release/3.20.1");
      await git(work, "push", "origin", "main");
      await git(work, "tag", "v3.20.1", "HEAD");
      const shipped = await mergedBackportStatus({ ...base, openReleaseBranches: [] });
      expect(shipped).toMatchObject({ status: "ok", ok: true, state: "shipped", sentence: "Shipped in v3.20.1" });
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("a merged backport check is red only when the merge commit or branch list is unreadable", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      const sha = await mergeFix(work, 2041);
      const base = {
        cwd: work, remote: "origin", mainRef: "origin/main",
        prNumber: 2041, prTitle: "fix(app): bump value to 2041",
      };
      const badCommit = await mergedBackportStatus({ ...base, commitSha: "0".repeat(40), openReleaseBranches: [] });
      expect(badCommit).toMatchObject({ status: "fail", ok: false, reason: "unreadable-merge-commit" });
      if (badCommit.status !== "fail") throw new Error("expected fail");
      expect(badCommit.detail).toContain("0".repeat(40));

      const badBranches = await mergedBackportStatus({
        ...base,
        commitSha: sha,
        openReleaseBranches: [],
        readOpenReleaseBranches: async () => {
          throw new Error("branch list unavailable");
        },
      });
      expect(badBranches).toMatchObject({ status: "fail", ok: false, reason: "unreadable-branch-list" });
      if (badBranches.status !== "fail") throw new Error("expected fail");
      expect(badBranches.detail).toContain("branch list unavailable");
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("the queued reminder formats its list and selects the one existing issue", () => {
    expect(BACKPORT_QUEUED_ISSUE_TITLE).toBe("merged with backport, not yet in a release");
    const body = formatBackportQueuedIssueBody([
      { number: 2040, title: "fix(app): bump value", commitSha: "a".repeat(40), mergedAt: "2026-12-29T10:00:00Z" },
      { number: 2041, title: "fix(menu): keep the layer @someone", commitSha: "b".repeat(40), mergedAt: null },
    ]);
    expect(body).toContain("#2040");
    expect(body).toContain("fix(app): bump value");
    expect(body).toContain("#2041");
    expect(body).not.toContain("2026-12-29");
    expect(body).not.toContain("@someone");
    expect(selectBackportQueuedIssue([
      { number: 9, title: "other", state: "open" },
      { number: 5, title: BACKPORT_QUEUED_ISSUE_TITLE, state: "closed" },
      { number: 3, title: BACKPORT_QUEUED_ISSUE_TITLE, state: "open" },
      { number: 2, title: BACKPORT_QUEUED_ISSUE_TITLE, state: "open", pull_request: {} },
    ])).toEqual({ number: 3, state: "open" });
  });

  test("a non-package fix says No package change and is not queued", async () => {
    const fixture = await createFixtureRepo();
    try {
      const { work } = fixture;
      const sha = await mergeFix(work, 2050, "app.ts");
      const result = await mergedBackportStatus({
        cwd: work, remote: "origin", mainRef: "origin/main",
        commitSha: sha, prNumber: 2050, prTitle: "fix(app): docs only", openReleaseBranches: [],
      });
      expect(result).toMatchObject({ status: "ok", ok: true, state: "no-package", sentence: "No package change, no backport needed" });
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  });

  test("a fix counts as shipped when its merge commit, a package commit, or its note is in main", async () => {
    // 1. The merge commit is in main and in a stable tag.
    const mergeFixture = await createFixtureRepo();
    try {
      const { work } = mergeFixture;
      const sha = await mergeFix(work, 2051);
      await git(work, "checkout", "main");
      await git(work, "merge", "--ff-only", "next");
      await git(work, "push", "origin", "main");
      await git(work, "tag", "v3.20.1", "HEAD");
      const result = await mergedBackportStatus({
        cwd: work, remote: "origin", mainRef: "origin/main",
        commitSha: sha, prNumber: 2051, prTitle: "fix(app): bump value to 2051", openReleaseBranches: [],
      });
      expect(result).toMatchObject({ status: "ok", ok: true, state: "shipped", sentence: "Shipped in v3.20.1" });
    } finally {
      await rm(mergeFixture.root, { recursive: true, force: true });
    }
    // 2. Its own package-changing commit is cherry-picked into main.
    const commitFixture = await createFixtureRepo();
    try {
      const { work } = commitFixture;
      const sha = await mergeFix(work, 2052);
      const own = (await git(work, "rev-list", "--no-merges", `${sha}^1..${sha}`)).split("\n")[0]!;
      await git(work, "checkout", "main");
      await git(work, "cherry-pick", "-x", own);
      await git(work, "push", "origin", "main");
      await git(work, "tag", "v3.20.1", "HEAD");
      const result = await mergedBackportStatus({
        cwd: work, remote: "origin", mainRef: "origin/main",
        commitSha: sha, prNumber: 2052, prTitle: "fix(app): bump value to 2052", openReleaseBranches: [],
      });
      expect(result).toMatchObject({ status: "ok", ok: true, state: "shipped", sentence: "Shipped in v3.20.1" });
    } finally {
      await rm(commitFixture.root, { recursive: true, force: true });
    }
    // 3. Only its changelog note stands in main.
    const noteFixture = await createFixtureRepo();
    try {
      const { work } = noteFixture;
      const sha = await mergeFix(work, 2053);
      await git(work, "checkout", "main");
      const changelog = await readFile(join(work, "CHANGELOG.md"), "utf8");
      const section = `## [3.20.1] - 2026-12-22\n\n### Fixed\n- **Button**: fix value (#2053)\n\n`;
      await writeFile(join(work, "CHANGELOG.md"), changelog.replace("## [Unreleased]\n\n", `## [Unreleased]\n\n${section}`));
      await git(work, "add", "CHANGELOG.md");
      await git(work, "commit", "-m", "release: 3.20.1 notes");
      await git(work, "push", "origin", "main");
      await git(work, "tag", "v3.20.1", "HEAD");
      const result = await mergedBackportStatus({
        cwd: work, remote: "origin", mainRef: "origin/main",
        commitSha: sha, prNumber: 2053, prTitle: "fix(app): bump value to 2053", openReleaseBranches: [],
      });
      expect(result).toMatchObject({ status: "ok", ok: true, state: "shipped", sentence: "Shipped in v3.20.1" });
    } finally {
      await rm(noteFixture.root, { recursive: true, force: true });
    }
  });

  test("backport concurrency gives each merged pull request its own group and the scheduled run a fixed one", async () => {
    const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
    const wf = YAML.parse(await Bun.file(".github/workflows/backport.yml").text()) as {
      concurrency: { group?: string; "cancel-in-progress"?: boolean; queue?: string };
    };
    expect(wf.concurrency["cancel-in-progress"]).toBe(false);
    expect(wf.concurrency.queue).toBeUndefined();
    const group = wf.concurrency.group ?? "";
    const forEvent = (event: { pull_request?: { number?: number } } | undefined) =>
      group.replace(/\$\{\{\s*github\.event\.pull_request\.number\s*\|\|\s*'queued'\s*\}\}/g, String(event?.pull_request?.number ?? "queued"));
    expect(forEvent({ pull_request: { number: 2501 } })).toBe("material-backport-2501");
    expect(forEvent({ pull_request: { number: 2502 } })).toBe("material-backport-2502");
    expect(forEvent(undefined)).toBe("material-backport-queued");
    expect(forEvent({})).toBe("material-backport-queued");
  });

  test("backport workflow runs the queued reminder on a schedule", async () => {
    const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
    const wf = YAML.parse(await Bun.file(".github/workflows/backport.yml").text()) as {
      on: { schedule?: { cron: string }[]; workflow_dispatch?: unknown };
      jobs: Record<string, { "timeout-minutes"?: number; permissions?: Record<string, string>; steps?: { run?: string }[] }>;
    };
    expect(wf.on.schedule?.length).toBeGreaterThan(0);
    expect(wf.on.workflow_dispatch).toBeTruthy();
    const queued = wf.jobs["backport-queued"];
    expect(queued).toBeTruthy();
    expect(queued?.["timeout-minutes"]).toBeGreaterThanOrEqual(5);
    expect(queued?.permissions).toMatchObject({ contents: "read", issues: "write", "pull-requests": "read" });
    expect(queued?.steps?.some((step) => String(step.run ?? "").includes("bun scripts/release/backport.ts --queued-issue"))).toBe(true);
  });
});
