// test/build/ci-no-browser-empty-diff.test.ts
//
// A pull request into next whose tested merge commit has the same tree as its
// first parent needs no browser check. Every other empty selection still runs
// the full matrix.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GROUPS, browserShards, checkExercises, componentFolders, componentImports, elementIndex, select,
  NO_CHANGE_SUMMARY, NO_CHANGE_TO_NEXT, testedMergeMatchesFirstParent, testedMergeTrees, testedMergeTreeLog,
} from "../../scripts/ci-checks";

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/ci.yml").text()) as {
  jobs: Record<string, { if?: string; needs?: string[]; steps: { run?: string; env?: Record<string, string>; name?: string }[]; strategy?: { matrix?: { include?: string } } }>;
};

const { scripts } = await Bun.file("package.json").json() as { scripts: Record<string, string> };
const components = await componentFolders();
const imports = await componentImports(components);
const elements = await elementIndex(components);
const exercises = await checkExercises(scripts, components, elements);
const every = GROUPS.flatMap((group) => [...group.checks]);

const context = { components, scripts, imports, elements, exercises };
const reason = "no change to next: browser jobs not needed";

const pick = (extra: Record<string, unknown> = {}) =>
  select({ files: [], event: "pull_request", base: "next", fastTier: true, ...context, ...extra });

const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "Fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.test",
  GIT_COMMITTER_NAME: "Fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.test",
};

const git = (cwd: string, args: string[]): string => {
  const run = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe", env: gitEnv });
  expect(run.exitCode, args.join(" ")).toBe(0);
  return run.stdout.toString().trim();
};

const fixture = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "ci-empty-diff-"));
  git(dir, ["init", "-b", "next"]);
  writeFileSync(join(dir, "README.md"), "base\n");
  git(dir, ["add", "README.md"]);
  git(dir, ["commit", "-m", "base"]);
  return dir;
};

const mergeSide = (dir: string, change?: string): void => {
  git(dir, ["checkout", "-b", "side"]);
  if (change === undefined) git(dir, ["commit", "--allow-empty", "-m", "same tree"]);
  else {
    writeFileSync(join(dir, "README.md"), change);
    git(dir, ["add", "README.md"]);
    git(dir, ["commit", "-m", "one byte"]);
  }
  git(dir, ["checkout", "next"]);
  git(dir, ["merge", "--no-ff", "-m", "merge side", "side"]);
};

const cli = (cwd: string, env: Record<string, string>, files = "", args: readonly string[] = []): { stdout: string; stderr: string; output: string; summary: string } => {
  const dir = mkdtempSync(join(tmpdir(), "ci-empty-cli-"));
  const changed = join(dir, "changed");
  const output = join(dir, "output");
  const summary = join(dir, "summary");
  writeFileSync(changed, files);
  writeFileSync(output, "");
  writeFileSync(summary, "");
  try {
    const run = Bun.spawnSync([process.execPath, join(import.meta.dir, "../../scripts/ci-checks.ts"), "select", ...args], {
      cwd,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...process.env,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: summary,
        CI_CHANGED_FILES: changed,
        CI_EVENT_NAME: "pull_request",
        CI_FAST_TIER: "1",
        CI_BASE_REF: "next",
        CI_LABELS: "",
        ...env,
      },
    });
    expect(run.exitCode, run.stderr.toString()).toBe(0);
    return { stdout: run.stdout.toString(), stderr: run.stderr.toString(), output: readFileSync(output, "utf8"), summary: readFileSync(summary, "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const repoRoot = join(import.meta.dir, "../..");

/** A linked checkout of this repository whose HEAD is a merge commit. `change` undefined keeps the first parent's tree. */
const repoMergeCheckout = (change?: string): string => {
  const dir = mkdtempSync(join(tmpdir(), "ci-empty-repo-"));
  git(repoRoot, ["worktree", "add", "--detach", dir, "HEAD"]);
  const base = git(dir, ["rev-parse", "HEAD"]);
  if (change === undefined) {
    git(dir, ["commit", "--allow-empty", "-m", "same tree"]);
  } else {
    writeFileSync(join(dir, "fixture-merge-change.txt"), change);
    git(dir, ["add", "fixture-merge-change.txt"]);
    git(dir, ["commit", "-m", "one byte"]);
  }
  const side = git(dir, ["rev-parse", "HEAD"]);
  git(dir, ["checkout", "--detach", base]);
  git(dir, ["merge", "--no-ff", "-m", "merge side", side]);
  return dir;
};

const removeRepoMergeCheckout = (dir: string): void => {
  Bun.spawnSync(["git", "worktree", "remove", "--force", dir], { cwd: repoRoot, stdout: "pipe", stderr: "pipe", env: gitEnv });
  rmSync(dir, { recursive: true, force: true });
  Bun.spawnSync(["git", "worktree", "prune"], { cwd: repoRoot, stdout: "pipe", stderr: "pipe", env: gitEnv });
};

describe("tree of the tested merge commit", () => {
  test("equals the first parent when the merge brings no tree change", () => {
    const dir = fixture();
    try {
      mergeSide(dir);
      const trees = testedMergeTrees(dir);
      expect(testedMergeMatchesFirstParent(dir)).toBe(true);
      expect(trees.match).toBe(true);
      expect(trees.headCommit).toBe(git(dir, ["rev-parse", "HEAD"]));
      expect(trees.firstCommit).toBe(git(dir, ["rev-parse", "HEAD^1"]));
      expect(trees.headTree).toBe(git(dir, ["rev-parse", "HEAD^{tree}"]));
      expect(trees.firstTree).toBe(git(dir, ["rev-parse", "HEAD^1^{tree}"]));
      expect(trees.headTree).toBe(trees.firstTree);
      expect(testedMergeTreeLog(trees)).toContain(`tested merge commit: ${trees.headCommit}`);
      expect(testedMergeTreeLog(trees)).toContain(`first parent commit: ${trees.firstCommit}`);
      expect(testedMergeTreeLog(trees)).toContain(`tested merge tree: ${trees.headTree}`);
      expect(testedMergeTreeLog(trees)).toContain(`first parent tree: ${trees.firstTree}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("differs from the first parent when the merge changes one byte", () => {
    const dir = fixture();
    try {
      mergeSide(dir, "basf\n");
      const trees = testedMergeTrees(dir);
      expect(testedMergeMatchesFirstParent(dir)).toBe(false);
      expect(trees.match).toBe(false);
      expect(trees.headCommit).toBe(git(dir, ["rev-parse", "HEAD"]));
      expect(trees.firstCommit).toBe(git(dir, ["rev-parse", "HEAD^1"]));
      expect(trees.headTree).toBe(git(dir, ["rev-parse", "HEAD^{tree}"]));
      expect(trees.firstTree).toBe(git(dir, ["rev-parse", "HEAD^1^{tree}"]));
      expect(trees.headTree).not.toBe(trees.firstTree);
      expect(readFileSync(join(dir, "README.md"), "utf8")).toBe("basf\n");
      expect(testedMergeTreeLog(trees)).toContain(`tested merge commit: ${trees.headCommit}`);
      expect(testedMergeTreeLog(trees)).toContain(`first parent commit: ${trees.firstCommit}`);
      expect(testedMergeTreeLog(trees)).toContain(`tested merge tree: ${trees.headTree}`);
      expect(testedMergeTreeLog(trees)).toContain(`first parent tree: ${trees.firstTree}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("is false when HEAD has one parent", () => {
    const dir = fixture();
    try {
      writeFileSync(join(dir, "README.md"), "next\n");
      git(dir, ["add", "README.md"]);
      git(dir, ["commit", "-m", "one parent"]);
      expect(testedMergeMatchesFirstParent(dir)).toBe(false);
      const trees = testedMergeTrees(dir);
      expect(testedMergeTreeLog(trees)).toContain(`tested merge commit: ${git(dir, ["rev-parse", "HEAD"])}`);
      expect(testedMergeTreeLog(trees)).toContain(`first parent commit: ${git(dir, ["rev-parse", "HEAD^1"])}`);
      expect(testedMergeTreeLog(trees)).toContain(`tested merge tree: ${git(dir, ["rev-parse", "HEAD^{tree}"])}`);
      expect(testedMergeTreeLog(trees)).toContain(`first parent tree: ${git(dir, ["rev-parse", "HEAD^1^{tree}"])}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("is false when the first parent does not resolve", () => {
    const dir = fixture();
    const shallow = mkdtempSync(join(tmpdir(), "ci-empty-shallow-"));
    try {
      mergeSide(dir);
      git(shallow, ["clone", "--depth", "1", `file://${dir}`, "."]);
      const parent = Bun.spawnSync(["git", "rev-parse", "--verify", "HEAD^1^{tree}"], { cwd: shallow, stdout: "pipe", stderr: "pipe" });
      expect(parent.exitCode).not.toBe(0);
      expect(testedMergeMatchesFirstParent(shallow)).toBe(false);
      const trees = testedMergeTrees(shallow);
      expect(trees.match).toBe(false);
      expect(trees.firstTree).toBeUndefined();
      expect(testedMergeTreeLog(trees)).toContain(`tested merge commit: ${git(shallow, ["rev-parse", "HEAD"])}`);
      expect(testedMergeTreeLog(trees)).toContain("first parent commit: unreadable");
      expect(testedMergeTreeLog(trees)).toContain(`tested merge tree: ${git(shallow, ["rev-parse", "HEAD^{tree}"])}`);
      expect(testedMergeTreeLog(trees)).toContain("first parent tree: unreadable");
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(shallow, { recursive: true, force: true });
    }
  });

  test("matches the first parent in a depth-1 clone after the first parent is fetched by id", () => {
    const dir = fixture();
    const shallow = mkdtempSync(join(tmpdir(), "ci-empty-shallow-fetch-"));
    try {
      git(dir, ["config", "uploadpack.allowAnySHA1InWant", "true"]);
      mergeSide(dir);
      git(shallow, ["clone", "--depth", "1", `file://${dir}`, "."]);
      // Before fetching the first parent, it cannot resolve and must stay false.
      expect(testedMergeMatchesFirstParent(shallow)).toBe(false);
      expect(testedMergeTrees(shallow).firstTree).toBeUndefined();

      const first = git(shallow, ["cat-file", "-p", "HEAD"])
        .split("\n")
        .find((line) => line.startsWith("parent "))!
        .slice("parent ".length)
        .trim();
      git(shallow, ["fetch", "--quiet", "--depth=1", "origin", first]);

      // HEAD is still listed in .git/shallow, so HEAD^1 cannot resolve.
      const headParent = Bun.spawnSync(["git", "rev-parse", "--verify", "HEAD^1^{tree}"], { cwd: shallow, stdout: "pipe", stderr: "pipe" });
      expect(headParent.exitCode).not.toBe(0);

      // Reading the first parent by its commit id resolves both commit and tree.
      const trees = testedMergeTrees(shallow);
      expect(testedMergeMatchesFirstParent(shallow)).toBe(true);
      expect(trees.match).toBe(true);
      expect(trees.firstCommit).toBe(first);
      expect(trees.headTree).toBe(git(shallow, ["rev-parse", "HEAD^{tree}"]));
      expect(trees.firstTree).toBe(trees.headTree);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(shallow, { recursive: true, force: true });
    }
  });

  test("is false when the tested merge tree is unreadable", () => {
    const dir = fixture();
    try {
      mergeSide(dir, "basf\n");
      const first = git(dir, ["rev-parse", "HEAD^1"]);
      const second = git(dir, ["rev-parse", "HEAD^2"]);
      const broken = join(dir, "broken-commit");
      writeFileSync(broken, [
        "tree 0000000000000000000000000000000000000000",
        `parent ${first}`,
        `parent ${second}`,
        "author Fixture <fixture@example.test> 0 +0000",
        "committer Fixture <fixture@example.test> 0 +0000",
        "",
        "unreadable tree",
        "",
      ].join("\n"));
      const sha = git(dir, ["hash-object", "-t", "commit", "-w", broken]);
      git(dir, ["update-ref", "HEAD", sha]);
      const tree = Bun.spawnSync(["git", "rev-parse", "--verify", "HEAD^{tree}"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      expect(tree.exitCode).not.toBe(0);
      expect(testedMergeMatchesFirstParent(dir)).toBe(false);
      const trees = testedMergeTrees(dir);
      expect(trees.match).toBe(false);
      expect(trees.headTree).toBeUndefined();
      expect(trees.firstTree).toBe(git(dir, ["rev-parse", "HEAD^1^{tree}"]));
      expect(testedMergeTreeLog(trees)).toContain(`tested merge commit: ${sha}`);
      expect(testedMergeTreeLog(trees)).toContain(`first parent commit: ${first}`);
      expect(testedMergeTreeLog(trees)).toContain("tested merge tree: unreadable");
      expect(testedMergeTreeLog(trees)).toContain(`first parent tree: ${trees.firstTree}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("browser selection for a pull request into next", () => {
  test("is empty when the tested merge tree equals its first parent", () => {
    const result = pick({ noChangeToNext: true });
    expect(result.full).toBe(false);
    expect(result.forced).toBe(false);
    expect(result.reason).toBe(reason);
    expect(result.checks).toEqual([]);
    expect(result.matrix).toEqual([]);
    expect(browserShards(result.matrix)).toEqual([]);
  });

  test("keeps every browser check for any other empty list", () => {
    const result = pick({ noChangeToNext: false });
    expect(result.full).toBe(true);
    expect(result.checks.length).toBe(every.length);
    expect(result.matrix.length).toBe(GROUPS.length);
  });

  test("keeps every browser check when the merge changes one byte", () => {
    const dir = fixture();
    try {
      mergeSide(dir, "basf\n");
      const result = pick({ noChangeToNext: testedMergeMatchesFirstParent(dir) });
      expect(testedMergeMatchesFirstParent(dir)).toBe(false);
      expect(result.full).toBe(true);
      expect(result.checks.length).toBe(every.length);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("keeps every browser check when the first parent is missing", () => {
    const dir = fixture();
    const shallow = mkdtempSync(join(tmpdir(), "ci-empty-shallow-"));
    try {
      mergeSide(dir);
      git(shallow, ["clone", "--depth", "1", `file://${dir}`, "."]);
      const result = pick({ noChangeToNext: testedMergeMatchesFirstParent(shallow), files: [] });
      expect(testedMergeMatchesFirstParent(shallow)).toBe(false);
      expect(result.full).toBe(true);
      expect(result.checks.length).toBe(every.length);
      expect(result.reason).not.toBe(reason);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(shallow, { recursive: true, force: true });
    }
  });

  test("keeps every browser check when the tested merge tree is unreadable", () => {
    const dir = fixture();
    try {
      mergeSide(dir, "basf\n");
      const first = git(dir, ["rev-parse", "HEAD^1"]);
      const second = git(dir, ["rev-parse", "HEAD^2"]);
      const broken = join(dir, "broken-commit");
      writeFileSync(broken, [
        "tree 0000000000000000000000000000000000000000",
        `parent ${first}`,
        `parent ${second}`,
        "author Fixture <fixture@example.test> 0 +0000",
        "committer Fixture <fixture@example.test> 0 +0000",
        "",
        "unreadable tree",
        "",
      ].join("\n"));
      git(dir, ["update-ref", "HEAD", git(dir, ["hash-object", "-t", "commit", "-w", broken])]);
      const result = pick({ noChangeToNext: testedMergeMatchesFirstParent(dir) });
      expect(testedMergeMatchesFirstParent(dir)).toBe(false);
      expect(result.full).toBe(true);
      expect(result.checks.length).toBe(every.length);
      expect(result.reason).not.toBe(reason);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("keeps every browser check when the pull request carries full-ci", () => {
    const result = pick({ noChangeToNext: true, labels: ["full-ci"] });
    expect(result.full).toBe(true);
    expect(result.forced).toBe(true);
    expect(result.checks.length).toBe(every.length);
  });

  test("keeps every browser check on a push", () => {
    const result = select({ event: "push", ref: "refs/heads/next", noChangeToNext: true, ...context });
    expect(result.reason).toContain("push to next");
    expect(result.checks.length).toBeGreaterThan(0);
  });

  test("keeps every browser check on a pull request into main", () => {
    const result = pick({ noChangeToNext: true, base: "main" });
    expect(result.full).toBe(true);
    expect(result.checks.length).toBe(every.length);
  });

  test("keeps every browser check on a release pull request", () => {
    const result = pick({ noChangeToNext: true, base: "main", releaseType: "minor", runAll: true });
    expect(result.full).toBe(true);
    expect(result.checks.length).toBe(every.length);
  });

  test("keeps every browser check on a nightly schedule", () => {
    const result = select({ event: "schedule", noChangeToNext: true, ...context });
    expect(result.full).toBe(true);
    expect(result.reason).toContain("not a pull request");
    expect(result.checks.length).toBe(every.length);
  });
});

describe("the workflow jobs that read the browser matrix", () => {
  test("prints the tested merge tree ids in the changes job and resolves them in a depth-1 clone", () => {
    const classifyStep = workflow.jobs.changes.steps.find((step) => (step.run ?? "").includes("first parent tree:"));
    expect(classifyStep?.run).toBeDefined();
    const classify = classifyStep!.run!;
    expect(classify).toContain("tested merge commit:");
    expect(classify).toContain("first parent commit:");
    expect(classify).toContain("tested merge tree:");
    expect(classify).toContain("first parent tree:");
    expect(classify).toContain("HEAD^{tree}");
    expect(classify).not.toContain("HEAD^1");

    // Execute the exact fetch + tree-reading snippet from ci.yml inside a
    // depth-1 clone from a file:// URL: it must fetch the first parent and
    // print its commit and tree ids rather than "unreadable".
    const snippetEnd = classify.indexOf('if [ "$EVENT_NAME" != "pull_request" ]');
    expect(snippetEnd).toBeGreaterThan(0);
    const snippet = classify.slice(0, snippetEnd);

    const dir = fixture();
    const shallow = mkdtempSync(join(tmpdir(), "ci-empty-shallow-yml-"));
    try {
      git(dir, ["config", "uploadpack.allowAnySHA1InWant", "true"]);
      mergeSide(dir);
      const expectedFirst = git(dir, ["rev-parse", "HEAD^1"]);
      const expectedTree = git(dir, ["rev-parse", "HEAD^{tree}"]);
      git(shallow, ["clone", "--depth", "1", `file://${dir}`, "."]);

      const run = Bun.spawnSync(["bash", "-c", snippet], {
        cwd: shallow,
        stdout: "pipe",
        stderr: "pipe",
        env: { ...gitEnv, GITHUB_OUTPUT: join(shallow, "gh-out") },
      });
      expect(run.exitCode, run.stderr.toString()).toBe(0);
      const out = run.stdout.toString();
      expect(out).toContain(`first parent commit: ${expectedFirst}`);
      expect(out).toContain(`tested merge tree: ${expectedTree}`);
      expect(out).toContain(`first parent tree: ${expectedTree}`);
      expect(out).not.toContain("unreadable");
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(shallow, { recursive: true, force: true });
    }
  });

  test("skips the browser job when the selection is empty, so a zero-entry matrix is not started", () => {
    expect(workflow.jobs.browser.if).toContain("needs.changes.outputs.browser == 'true'");
    expect(String(workflow.jobs.browser.strategy?.matrix?.include)).toBe("${{ fromJSON(needs.changes.outputs.browser_matrix) }}");
  });

  test("keeps artifact upload inside the browser job", () => {
    const uploads = workflow.jobs.browser.steps.filter((step) => (step as { uses?: string }).uses?.includes("upload-artifact"));
    expect(uploads.length).toBeGreaterThan(0);
  });

  test("lets ci-ok pass when browser and comparators were skipped and the other jobs succeeded", () => {
    const gate = workflow.jobs["ci-ok"];
    const script = gate.steps.map((step) => step.run ?? "").join("\n");
    const rendered = script
      .replace(/\$\{\{ ((?:needs\.changes\.outputs\.\w+ == 'true'(?: \|\| )?)+) \}\}/g, (_all, expression: string) =>
        String(expression.split(" || ").some((term) => {
          const name = /outputs\.(\w+)/.exec(term)![1]!;
          return ({ library: "true", checks: "true", run_all: "false", full: "false", forced: "false", browser: "false", covered: "false" } as Record<string, string>)[name] === "true";
        })))
      .replace(/\$\{\{ needs\.([\w-]+)\.result \}\}/g, (_all, job: string) =>
        job === "browser" || job === "comparators" || job === "size-comment" ? "skipped" : "success")
      .replace(/\$\{\{ needs\.changes\.outputs\.(\w+) \}\}/g, (_all, name: string) =>
        ({ library: "true", checks: "true", run_all: "false", full: "false", forced: "false", browser: "false", covered: "false" } as Record<string, string>)[name] ?? "");
    expect(rendered).not.toContain("${{");
    const run = Bun.spawnSync(["bash", "-e", "-c", rendered], {
      env: { ...process.env, LOCAL_GATES: "false", RELEASE_PR: "false", RELEASE_TYPE: "", PREVIOUS_CI: "" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(run.exitCode, run.stderr.toString()).toBe(0);
  });

  test("still requires static, tests, build and package", () => {
    const gate = workflow.jobs["ci-ok"];
    const script = gate.steps.map((step) => step.run ?? "").join("\n");
    for (const job of ["static", "tests", "build", "package"]) expect(script).toContain(`needs.${job}.result`);
    expect(workflow.jobs.static).toBeDefined();
    expect(workflow.jobs.tests).toBeDefined();
    expect(workflow.jobs.build).toBeDefined();
    expect(workflow.jobs.package).toBeDefined();
  });
});

describe("select CLI", () => {
  test("prints the no-change reason and an empty matrix for a tree-identical merge into next", () => {
    const dir = fixture();
    try {
      mergeSide(dir);
      // The selector reads the library checkout for component folders; the tree
      // comparison reads the fixture through the helper. The CLI path is covered
      // by select() once the helper reports the match.
      expect(testedMergeMatchesFirstParent(dir)).toBe(true);
      const result = pick({ noChangeToNext: testedMergeMatchesFirstParent(dir) });
      expect(result.reason).toBe(reason);
      expect(browserShards(result.matrix)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("keeps the full matrix for an empty list on a checkout whose merge changes the tree", () => {
    const dir = repoMergeCheckout("basf\n");
    try {
      const result = cli(dir, { CI_BASE_REF: "next" });
      const trees = (label: string): string | undefined =>
        new RegExp(`${label}: ([0-9a-f]{40})`).exec(result.stdout)?.[1];
      expect(result.stdout).toContain("tested merge commit:");
      expect(result.stdout).toContain("first parent commit:");
      expect(result.stdout).toContain("tested merge tree:");
      expect(result.stdout).toContain("first parent tree:");
      expect(trees("tested merge tree")).toBeDefined();
      expect(trees("tested merge tree")).not.toBe(trees("first parent tree"));
      expect(result.stdout).toContain("the pull request targets next");
      expect(result.output).toContain("browser=true");
      expect(result.output).not.toContain("browser_matrix=[]");
      expect(result.summary).not.toContain(NO_CHANGE_SUMMARY);
    } finally {
      removeRepoMergeCheckout(dir);
    }
  });

  test("prints the four tree lines only for a pull request into next", () => {
    const dir = repoMergeCheckout("basf\n");
    try {
      const intoMain = cli(dir, { CI_BASE_REF: "main" });
      expect(intoMain.stdout).not.toContain("tested merge commit:");
      expect(intoMain.stdout).not.toContain("first parent commit:");
      expect(intoMain.stdout).not.toContain("tested merge tree:");
      expect(intoMain.stdout).not.toContain("first parent tree:");
      const intoMainJson = cli(dir, { CI_BASE_REF: "main" }, "", ["--json"]);
      expect(intoMainJson.stderr).not.toContain("tested merge commit:");
      expect(intoMainJson.stderr).not.toContain("first parent commit:");
      expect(intoMainJson.stderr).not.toContain("tested merge tree:");
      expect(intoMainJson.stderr).not.toContain("first parent tree:");
      const intoNext = cli(dir, { CI_BASE_REF: "next" });
      expect(intoNext.stdout).toContain("tested merge commit:");
      expect(intoNext.stdout).toContain("first parent commit:");
      expect(intoNext.stdout).toContain("tested merge tree:");
      expect(intoNext.stdout).toContain("first parent tree:");
      const intoNextJson = cli(dir, { CI_BASE_REF: "next" }, "", ["--json"]);
      expect(intoNextJson.stderr).toContain("tested merge commit:");
      expect(intoNextJson.stderr).toContain("first parent commit:");
      expect(intoNextJson.stderr).toContain("tested merge tree:");
      expect(intoNextJson.stderr).toContain("first parent tree:");
    } finally {
      removeRepoMergeCheckout(dir);
    }
  });

  test("gives no browser jobs and the reason line for a tree-identical merge on the checkout", () => {
    const dir = repoMergeCheckout();
    try {
      const result = cli(dir, { CI_BASE_REF: "next" });
      const trees = (label: string): string | undefined =>
        new RegExp(`${label}: ([0-9a-f]{40})`).exec(result.stdout)?.[1];
      expect(trees("tested merge commit")).toBeDefined();
      expect(trees("first parent commit")).toBeDefined();
      expect(trees("tested merge commit")).not.toBe(trees("first parent commit"));
      expect(trees("tested merge tree")).toBeDefined();
      expect(trees("tested merge tree")).toBe(trees("first parent tree"));
      expect(result.stdout).toContain(NO_CHANGE_TO_NEXT);
      expect(result.stdout).not.toContain("the pull request targets next");
      expect(result.output).toContain("browser=false");
      expect(result.output).toContain("browser_matrix=[]");
      expect(result.summary.trim()).toBe(NO_CHANGE_SUMMARY);
    } finally {
      removeRepoMergeCheckout(dir);
    }
  });

  test("writes the job summary when the selection skips the browser jobs", () => {
    expect(NO_CHANGE_TO_NEXT).toBe("no change to next: browser jobs not needed");
    expect(NO_CHANGE_SUMMARY).toBe(NO_CHANGE_TO_NEXT);
    const source = readFileSync(join(import.meta.dir, "../../scripts/ci-checks.ts"), "utf8");
    expect(source).toContain("GITHUB_STEP_SUMMARY");
    expect(source).toContain(NO_CHANGE_SUMMARY);
  });
});
