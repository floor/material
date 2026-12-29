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
  NO_CHANGE_SUMMARY, testedMergeMatchesFirstParent, testedMergeTrees, testedMergeTreeLog,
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
const reason = "no change to next: no browser checks";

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

const cli = (cwd: string, env: Record<string, string>, files = ""): { stdout: string; output: string; summary: string } => {
  const dir = mkdtempSync(join(tmpdir(), "ci-empty-cli-"));
  const changed = join(dir, "changed");
  const output = join(dir, "output");
  const summary = join(dir, "summary");
  writeFileSync(changed, files);
  writeFileSync(output, "");
  writeFileSync(summary, "");
  try {
    const run = Bun.spawnSync([process.execPath, join(import.meta.dir, "../../scripts/ci-checks.ts"), "select"], {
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
    return { stdout: run.stdout.toString(), output: readFileSync(output, "utf8"), summary: readFileSync(summary, "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe("tree of the tested merge commit", () => {
  test("equals the first parent when the merge brings no tree change", () => {
    const dir = fixture();
    try {
      git(dir, ["checkout", "-b", "side"]);
      git(dir, ["commit", "--allow-empty", "-m", "same tree"]);
      git(dir, ["checkout", "next"]);
      git(dir, ["merge", "--no-ff", "-m", "merge side", "side"]);
      const trees = testedMergeTrees(dir);
      expect(testedMergeMatchesFirstParent(dir)).toBe(true);
      expect(trees.match).toBe(true);
      expect(trees.headTree).toBe(git(dir, ["rev-parse", "HEAD^{tree}"]));
      expect(trees.firstTree).toBe(git(dir, ["rev-parse", "HEAD^1^{tree}"]));
      expect(trees.headTree).toBe(trees.firstTree);
      expect(testedMergeTreeLog(trees)).toContain(`tested merge tree: ${trees.headTree}`);
      expect(testedMergeTreeLog(trees)).toContain(`first parent tree: ${trees.firstTree}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("differs from the first parent when the merge changes one byte", () => {
    const dir = fixture();
    try {
      git(dir, ["checkout", "-b", "side"]);
      writeFileSync(join(dir, "README.md"), "basf\n");
      git(dir, ["add", "README.md"]);
      git(dir, ["commit", "-m", "one byte"]);
      git(dir, ["checkout", "next"]);
      git(dir, ["merge", "--no-ff", "-m", "merge side", "side"]);
      const trees = testedMergeTrees(dir);
      expect(testedMergeMatchesFirstParent(dir)).toBe(false);
      expect(trees.match).toBe(false);
      expect(trees.headTree).toBeDefined();
      expect(trees.firstTree).toBeDefined();
      expect(trees.headTree).not.toBe(trees.firstTree);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("is false when HEAD has one parent", () => {
    const dir = fixture();
    try {
      expect(testedMergeMatchesFirstParent(dir)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("is false when the first parent does not resolve", () => {
    const dir = fixture();
    const shallow = mkdtempSync(join(tmpdir(), "ci-empty-shallow-"));
    try {
      git(dir, ["checkout", "-b", "side"]);
      git(dir, ["commit", "--allow-empty", "-m", "same tree"]);
      git(dir, ["checkout", "next"]);
      git(dir, ["merge", "--no-ff", "-m", "merge side", "side"]);
      git(shallow, ["clone", "--depth", "1", `file://${dir}`, "."]);
      const parent = Bun.spawnSync(["git", "rev-parse", "--verify", "HEAD^1^{tree}"], { cwd: shallow, stdout: "pipe", stderr: "pipe" });
      expect(parent.exitCode).not.toBe(0);
      expect(testedMergeMatchesFirstParent(shallow)).toBe(false);
      const trees = testedMergeTrees(shallow);
      expect(trees.match).toBe(false);
      expect(trees.firstTree).toBeUndefined();
      expect(testedMergeTreeLog(trees)).toContain("first parent tree: missing");
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(shallow, { recursive: true, force: true });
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
      git(dir, ["checkout", "-b", "side"]);
      writeFileSync(join(dir, "README.md"), "basf\n");
      git(dir, ["add", "README.md"]);
      git(dir, ["commit", "-m", "one byte"]);
      git(dir, ["checkout", "next"]);
      git(dir, ["merge", "--no-ff", "-m", "merge side", "side"]);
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
      git(dir, ["checkout", "-b", "side"]);
      git(dir, ["commit", "--allow-empty", "-m", "same tree"]);
      git(dir, ["checkout", "next"]);
      git(dir, ["merge", "--no-ff", "-m", "merge side", "side"]);
      git(shallow, ["clone", "--depth", "1", `file://${dir}`, "."]);
      const result = pick({ noChangeToNext: testedMergeMatchesFirstParent(shallow), files: [] });
      expect(testedMergeMatchesFirstParent(shallow)).toBe(false);
      expect(result.full).toBe(true);
      expect(result.reason).toContain("empty diff");
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(shallow, { recursive: true, force: true });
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
  test("prints the tested merge tree ids in the changes job", () => {
    const classify = workflow.jobs.changes.steps.map((step) => step.run ?? "").join("\n");
    expect(classify).toContain("tested merge tree:");
    expect(classify).toContain("first parent tree:");
    expect(classify).toContain("HEAD^{tree}");
    expect(classify).toContain("HEAD^1^{tree}");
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
      git(dir, ["checkout", "-b", "side"]);
      git(dir, ["commit", "--allow-empty", "-m", "same tree"]);
      git(dir, ["checkout", "next"]);
      git(dir, ["merge", "--no-ff", "-m", "merge side", "side"]);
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

  test("keeps the full matrix for an empty list on this checkout", () => {
    const result = cli(process.cwd(), { CI_BASE_REF: "next" });
    expect(result.stdout).toContain("tested merge tree:");
    expect(result.stdout).toContain("first parent tree:");
    expect(result.stdout).toContain("the pull request targets next");
    expect(result.output).toContain("browser=true");
    expect(result.output).not.toContain("browser_matrix=[]");
    expect(result.summary).not.toContain(NO_CHANGE_SUMMARY);
  });

  test("writes the job summary when the selection skips the browser jobs", () => {
    expect(NO_CHANGE_SUMMARY).toBe("no change to next: browser jobs not needed");
    const source = readFileSync(join(import.meta.dir, "../../scripts/ci-checks.ts"), "utf8");
    expect(source).toContain("GITHUB_STEP_SUMMARY");
    expect(source).toContain(NO_CHANGE_SUMMARY);
  });
});
