// test/build/ci-release-candidate.test.ts
//
// The step of the package job that says whether a run is a release candidate,
// run for real: the workflow's own script, in bash, in a repository made for
// the test, with `gh` replaced by a function. A release candidate compares
// the release tables and checks the combined stylesheet pins. On the merge
// queue the pull request's title is not in the event, so it is read from the
// queued pull request: when it cannot be read and the version did not change,
// the step must fail. Passing without `candidate=true` would skip both checks.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as { jobs: { package: { steps: { name?: string; run?: string }[] } } };
const script = workflow.jobs.package.steps.find((step) => step.name === "Choose the size baseline")!.run!;

// A repository with a release tag, a base commit, and two heads: one that keeps the version, one that changes it.
const repo = mkdtempSync(join(tmpdir(), "material-release-candidate-"));
const git = (...args: string[]): string => {
  const child = Bun.spawnSync(["git", "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], { cwd: repo, stdout: "pipe", stderr: "pipe" });
  if (child.exitCode !== 0) throw new Error(child.stderr.toString());
  return child.stdout.toString().trim();
};
const commit = (version: string, message: string): string => {
  writeFileSync(join(repo, "package.json"), JSON.stringify({ name: "fixture", version }));
  git("add", "package.json");
  git("commit", "-q", "--allow-empty", "-m", message);
  return git("rev-parse", "HEAD");
};
git("init", "-q", "-b", "main");
const released = commit("1.0.0", "release 1.0.0");
git("tag", "v1.0.0");
const base = commit("1.0.0", "unreleased base changes");
const sameVersion = commit("1.0.0", "a fix");
git("checkout", "-q", "-b", "bump", base);
const bumped = commit("1.1.0", "release 1.1.0");
git("checkout", "-q", "-b", "moved", base);
const moved = commit("1.0.0", "base moved again");

const testedMerge = (baseSha: string, pullHead: string): string =>
  git("commit-tree", `${pullHead}^{tree}`, "-p", baseSha, "-p", pullHead, "-m", "Tested PR merge");


afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

interface Run { code: number; candidate: boolean; sha?: string; tag?: string; log: string }
const run = (event: string, head: string, env: Record<string, string>, gh: string, tested = event === "pull_request" ? testedMerge(base, head) : head): Run => {
  git("checkout", "-q", tested);
  const output = join(repo, `output-${Math.random().toString(36).slice(2)}.txt`);
  writeFileSync(output, "");
  // `gh` is a shell function for the run: what the API would answer, or a failure.
  const child = Bun.spawnSync(["bash", "-e", "-o", "pipefail", "-c", `gh() { ${gh}; }\n${script}`], {
    cwd: repo,
    stdout: "pipe",
    stderr: "pipe",
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: output, GITHUB_SHA: tested, GITHUB_REPOSITORY: "owner/library", BASE_SHA: base, PR_BASE_SHA: base, PR_HEAD_SHA: head, PR_TITLE: "", MERGE_GROUP_REF: "", ...env },
  });
  const outputs = new URLSearchParams(readFileSync(output, "utf8").trim().replaceAll("\n", "&"));
  return { code: child.exitCode, candidate: outputs.get("candidate") === "true", sha: outputs.get("sha") ?? undefined, tag: outputs.get("tag") ?? undefined, log: child.stdout.toString() + child.stderr.toString() };
};
const queued = "refs/heads/gh-readonly-queue/main/pr-42-" + "a".repeat(40);
const answers = (title: string): string => `printf '%s\\n' ${JSON.stringify(title)}`;
const fails = "return 1";

describe("a pull request", () => {
  test("is a release candidate by its title", () => {
    expect(run("pull_request", sameVersion, { PR_TITLE: "release: 1.0.1" }, fails)).toMatchObject({ code: 0, candidate: true, sha: released, tag: "v1.0.0" });
  });
  test("is a release candidate by its version", () => {
    expect(run("pull_request", bumped, { PR_TITLE: "chore: bump" }, fails)).toMatchObject({ code: 0, candidate: true, sha: released, tag: "v1.0.0" });
  });
  test("is not one otherwise, and reads nothing from the API", () => {
    expect(run("pull_request", sameVersion, { PR_TITLE: "fix: a thing" }, fails)).toMatchObject({
      code: 0, candidate: false, sha: base, tag: undefined,
    });
  });
  test("uses the tested merge parent if the event base moved", () => {
    const result = run("pull_request", sameVersion, { PR_BASE_SHA: base }, fails, testedMerge(moved, sameVersion));
    expect(result).toMatchObject({ code: 0, candidate: false, sha: moved, tag: undefined });
  });
  test("refuses a checkout that is not a two-parent merge of the event head", () => {
    for (const checkout of [sameVersion, testedMerge(moved, bumped)]) {
      const result = run("pull_request", sameVersion, {}, fails, checkout);
      expect(result.code).not.toBe(0);
      expect(result.sha).toBeUndefined();
      expect(result.log).toContain("Unexpected tested pull request merge parents");
    }
  });
  test("requires the event base SHA even when another revision is available", () => {
    const result = run("pull_request", sameVersion, { PR_BASE_SHA: "", BASE_SHA: base }, fails);
    expect(result.code).not.toBe(0);
    expect(result.sha).toBeUndefined();
    expect(result.log).toContain("Missing or invalid pull request base SHA");
  });
});

describe("the merge queue", () => {
  test("a version change is a release candidate, with no title to read", () => {
    expect(run("merge_group", bumped, { MERGE_GROUP_REF: "" }, fails)).toMatchObject({ code: 0, candidate: true, sha: released, tag: "v1.0.0" });
  });
  test("a release title on the queued pull request is a release candidate", () => {
    expect(run("merge_group", sameVersion, { MERGE_GROUP_REF: queued }, answers("release: prepare 1.0.1"))).toMatchObject({ code: 0, candidate: true, sha: released, tag: "v1.0.0" });
  });
  test("another title is not, and the step passes", () => {
    expect(run("merge_group", sameVersion, { MERGE_GROUP_REF: queued }, answers("fix: a thing"))).toMatchObject({ code: 0, candidate: false, sha: released, tag: "v1.0.0" });
  });

  // Fail closed: with no version change, not knowing the title is a failure.
  const unknown: Record<string, [Record<string, string>, string]> = {
    "the group's ref names no pull request": [{ MERGE_GROUP_REF: "refs/heads/gh-readonly-queue/main/something-else" }, answers("release: x")],
    "the group's ref is missing": [{ MERGE_GROUP_REF: "" }, answers("release: x")],
    "the API call fails": [{ MERGE_GROUP_REF: queued }, fails],
    "the title comes back empty": [{ MERGE_GROUP_REF: queued }, answers("")],
  };
  for (const [name, [env, gh]] of Object.entries(unknown)) {
    test(`fails the step when ${name} and the version did not change`, () => {
      const result = run("merge_group", sameVersion, env, gh);
      expect(result.code).not.toBe(0);
      expect(result.candidate).toBe(false);
      expect(result.log).toContain("::error::");
    });
  }
});

describe("a push to main and the nightly", () => {
  test("are never release candidates here", () => {
    for (const event of ["push", "schedule", "workflow_dispatch"]) {
      expect(run(event, sameVersion, {}, fails)).toMatchObject({ code: 0, candidate: false, sha: released, tag: "v1.0.0" });
    }
  });
});
