import { describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readdir, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assemble, parseFragment } from "../../scripts/changelog-fragments";
import { evaluateBackportLabel, isFixTitle } from "../../scripts/release/backport-label";
import {
  formatConflictComment,
  formatConflictIssue,
  formatReleasePrBody,
  nextPatchVersion,
  runBackportInRepo,
} from "../../scripts/release/backport";
import { runForwardMergeInRepo } from "../../scripts/release/forward-merge";
import { deriveMinorVersion, runWeeklyMinorInRepo } from "../../scripts/release/weekly-minor";
import { commitPreparedRelease, releaseCommitSubject } from "../../scripts/release-prepare";
import { dispatchCiForReleaseBranch, hasWorkflowDispatchTrigger, prNumberFromUrl } from "../../scripts/release/dispatch-ci";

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

  test("formats release PR body idempotently and conflict payloads clearly", () => {
    const first = formatReleasePrBody("3.20.1", [{ prNumber: 1908, title: "fix(scroll-field): border", sha: "abc1234" }]);
    expect(first).toContain("#1908");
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
});

describe("backport and forward-merge on a fixture git repository", () => {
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
});

describe("weekly minor release on a fixture git repository", () => {
  test("derives next untagged X.Y.0, skips empty weeks, cuts release/X.Y.0 with checklist, and is idempotent on rerun", async () => {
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

      // 2. Add a fragment on next: cuts release/3.21.0 and returns checklist PR.
      await git(work, "checkout", "next");
      await mkdir(join(work, ".changes"), { recursive: true });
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
      expect(cut.prBody).toContain("cross-lab");
      expect(cut.prBody).toContain(".changes/feature-a.md");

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
          if (step.uses) expect(step.uses).toMatch(pinnedSha);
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
      on: { pull_request_target: { branches: string[]; types: string[] } };
      jobs: { "backport-label": { permissions: Record<string, string>; steps: { with?: { ref?: string } }[] } };
    };
    expect(labelWf.on.pull_request_target.branches).toEqual(["next"]);
    expect(labelWf.on.pull_request_target.types).toEqual(expect.arrayContaining(["labeled", "unlabeled", "edited", "synchronize"]));
    expect(labelWf.jobs["backport-label"].permissions).toEqual({ contents: "read" });
    expect(labelWf.jobs["backport-label"].steps[0]?.with?.ref).toBe("main");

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
    // Preview planner runs without a once-per-day cap so the optional second daily run can publish new merges.
    expect(publishText).toContain('bun scripts/next-preview.ts plan "$SOURCE_SHA" "$RUNNER_TEMP/preview-registry.json" preview-source/package.json >> "$GITHUB_OUTPUT"');

    // Forward-merge never force-pushes.
    const fmSrc = await Bun.file("scripts/release/forward-merge.ts").text();
    expect(fmSrc).not.toContain("--force");
    const dispatchSrc = await Bun.file("scripts/release/dispatch-ci.ts").text();
    expect(dispatchSrc).toContain('"workflow", "run", "ci.yml"');
    expect(dispatchSrc).toContain("workflow_dispatch");
    for (const script of ["scripts/release/backport.ts", "scripts/release/forward-merge.ts", "scripts/release/weekly-minor.ts"]) {
      const src = await Bun.file(script).text();
      expect(src).toContain("dispatchCiForReleaseBranch(");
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
