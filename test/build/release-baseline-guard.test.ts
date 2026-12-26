// test/build/release-baseline-guard.test.ts
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { RELEASE_BASELINE_EDIT_REFUSAL, releaseBaselineEditRefusal } from "../../scripts/release-baseline-guard";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const baseline = "scripts/fixtures/sass-config-release-baseline.json";

describe("release baseline edit guard", () => {
  test("refuses an ordinary PR and allows release preparation, backport and forward-merge contexts", () => {
    expect(releaseBaselineEditRefusal({ branch: "fix/button", commitSubjects: ["fix(button): corner radius"] }))
      .toBe(RELEASE_BASELINE_EDIT_REFUSAL);
    expect(releaseBaselineEditRefusal({ branch: "fix/button", commitSubjects: [] })).toBe(RELEASE_BASELINE_EDIT_REFUSAL);
    expect(releaseBaselineEditRefusal({ branch: "release/3.23.10", commitSubjects: ["fix(button): corner radius"] })).toBeNull();
    expect(releaseBaselineEditRefusal({ branch: "forward-merge/v3.23.10", commitSubjects: ["chore(release): forward-merge v3.23.10 from main into next"] })).toBeNull();
    expect(releaseBaselineEditRefusal({ branch: "fix/release-cut", commitSubjects: ["release: bump material to 3.23.10"] })).toBeNull();
    expect(releaseBaselineEditRefusal({ branch: "fix/release-cut", commitSubjects: ["chore(release): 3.23.10"] })).toBeNull();
    expect(releaseBaselineEditRefusal({ branch: "fix/ordinary", commitSubjects: ["chore(conformance): refresh generated files after backport"] })).toBeNull();
  });

  test("the changelog check refuses an ordinary PR editing the release baseline and allows release branches", () => {
    const cwd = mkdtempSync(join(tmpdir(), "material-release-baseline-guard-"));
    roots.push(cwd);
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com",
    };
    const git = (...args: string[]) => {
      const result = Bun.spawnSync(["git", ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
      if (!result.success) throw new Error(`git ${args[0]} exited ${result.exitCode}: ${String(result.stderr)}`);
      return result.stdout.toString().trim();
    };
    const write = (path: string, content: string) => {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      writeFileSync(join(cwd, path), content);
    };
    const check = (branch: string, base: string, head: string) => Bun.spawnSync(
      [process.execPath, resolve(import.meta.dir, "../../scripts/changelog-fragments.ts"), "check"],
      { cwd, env: { ...env, GITHUB_EVENT_NAME: "pull_request", GITHUB_HEAD_REF: branch, CHANGELOG_BASE: base, CHANGELOG_BASE_REF: "next", CHANGELOG_HEAD: head, CHANGELOG_PR_BODY: "" } },
    );
    git("init", "--quiet");
    write("CHANGELOG.md", "# Changelog\n\n## [Unreleased]\n");
    write(baseline, "{}\n");
    git("add", ".");
    git("commit", "-q", "-m", "fixture base");
    const base = git("rev-parse", "HEAD");
    write(baseline, "{\"changed\":true}\n");
    git("add", baseline);
    git("commit", "-q", "-m", "fix(button): touch release baseline");
    const head = git("rev-parse", "HEAD");

    const ordinary = check("fix/button", base, head);
    expect(ordinary.exitCode).toBe(1);
    expect(String(ordinary.stderr ?? "")).toContain(RELEASE_BASELINE_EDIT_REFUSAL);

    for (const branch of ["release/3.23.10", "forward-merge/v3.23.10"]) {
      const allowed = check(branch, base, head);
      expect(allowed.exitCode, `${branch}: ${String(allowed.stderr ?? "")}`).toBe(0);
    }

    git("checkout", "-q", "-B", "release-cut", base);
    write(baseline, "{\"changed\":\"release\"}\n");
    git("add", baseline);
    git("commit", "-q", "-m", "release: bump material to 3.23.10");
    const releaseHead = git("rev-parse", "HEAD");
    const preparation = check("fix/release-cut", base, releaseHead);
    expect(preparation.exitCode, String(preparation.stderr ?? "")).toBe(0);
  });

  test("the changelog check allows the pull request that introduces the release baseline", () => {
    const cwd = mkdtempSync(join(tmpdir(), "material-release-baseline-intro-"));
    roots.push(cwd);
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com",
    };
    const git = (...args: string[]) => {
      const result = Bun.spawnSync(["git", ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
      if (!result.success) throw new Error(`git ${args[0]} exited ${result.exitCode}: ${String(result.stderr)}`);
      return result.stdout.toString().trim();
    };
    git("init", "--quiet");
    writeFileSync(join(cwd, "CHANGELOG.md"), "# Changelog\n\n## [Unreleased]\n");
    git("add", ".");
    git("commit", "-q", "-m", "fixture base");
    const base = git("rev-parse", "HEAD");
    mkdirSync(dirname(join(cwd, baseline)), { recursive: true });
    writeFileSync(join(cwd, baseline), "{}\n");
    git("add", baseline);
    git("commit", "-q", "-m", "chore(styles): introduce the release baseline");
    const head = git("rev-parse", "HEAD");
    const checked = Bun.spawnSync(
      [process.execPath, resolve(import.meta.dir, "../../scripts/changelog-fragments.ts"), "check"],
      { cwd, env: { ...env, GITHUB_EVENT_NAME: "pull_request", GITHUB_HEAD_REF: "fix/button", CHANGELOG_BASE: base, CHANGELOG_BASE_REF: "next", CHANGELOG_HEAD: head, CHANGELOG_PR_BODY: "" } },
    );
    expect(checked.exitCode, String(checked.stderr ?? "")).toBe(0);
  });
});
