// test/build/pr-check.test.ts
//
// The pre-push runner `bun run pr:check` (scripts/pr-check.ts): step order,
// merge-base resolution for changelog:check, dirty-tree and moved-HEAD guards,
// --base target resolution without fallback to HEAD, --light docs-only diff
// enforcement, and fail-fast red exit on a red step.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  PR_CHECK_STEPS,
  isDocPath,
  parseCliArgs,
  readTreeState,
  resolveMergeBase,
  resolveMergeBaseInfo,
  runPrCheck,
  stepsFor,
  stripChangelogEnv,
  type PrCheckStep,
  type TreeState,
} from "../../scripts/pr-check";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SHA_C = "c".repeat(40);
const SCRIPT_PATH = resolve("scripts/pr-check.ts");

describe("pr:check step manifest and CLI arguments", () => {
  test("lists the 11 pre-push steps in fail-fast order", () => {
    expect(PR_CHECK_STEPS.map((step) => step.name)).toEqual([
      "ts:check",
      "lint",
      "tooling:check",
      "test:types",
      "ids:check",
      "public-names:check",
      "readme:check",
      "changelog:check",
      "pins:check",
      "bun test test/styles test/build",
      "bun test",
    ]);
  });

  test("selects the docs-only subset under --light", () => {
    expect(stepsFor({ light: true }).map((step) => step.name)).toEqual([
      "ids:check",
      "public-names:check",
      "readme:check",
      "changelog:check",
    ]);
  });

  test("parses --light and --base (accepting only origin/main or origin/next), and rejects any other base or unknown argument", () => {
    expect(parseCliArgs([])).toEqual({ light: false, base: "origin/main" });
    expect(parseCliArgs(["--light"])).toEqual({ light: true, base: "origin/main" });
    expect(parseCliArgs(["--base", "origin/main"])).toEqual({ light: false, base: "origin/main" });
    expect(parseCliArgs(["--base", "origin/next", "--light"])).toEqual({ light: true, base: "origin/next" });
    expect(parseCliArgs(["--base=origin/next"])).toEqual({ light: false, base: "origin/next" });
    expect(() => parseCliArgs(["--base"])).toThrow("--base requires a target ref");
    expect(() => parseCliArgs(["--base="])).toThrow("--base requires a target ref");
    for (const invalid of ["main", "next", "HEAD", "refs/remotes/origin/main", "origin/other", "feat/branch", SHA_A]) {
      expect(() => parseCliArgs(["--base", invalid])).toThrow("--base must be origin/main or origin/next");
      expect(() => parseCliArgs([`--base=${invalid}`])).toThrow("--base must be origin/main or origin/next");
    }
    expect(() => parseCliArgs(["--base", "origin/main", "--base", "origin/next"])).toThrow("conflicting --base");
    expect(() => parseCliArgs(["--unknown"])).toThrow("unknown argument");
  });

  test("drops every inherited CHANGELOG_* variable from the environment before resolving the target or running steps", async () => {
    expect(
      stripChangelogEnv({
        PATH: "/usr/bin",
        CHANGELOG_BASE: "no-such-ref",
        CHANGELOG_BASE_REF: "next",
        CHANGELOG_HEAD: "origin/main",
        CHANGELOG_PR_BODY: "Merge-resolution: absent.ts",
      }),
    ).toEqual({ PATH: "/usr/bin" });

    const seenSteps: { name: string; env: Record<string, string | undefined> }[] = [];
    const result = await runPrCheck({
      env: {
        CHANGELOG_BASE: "no-such-ref",
        CHANGELOG_BASE_REF: "next",
        CHANGELOG_HEAD: "origin/main",
        CHANGELOG_PR_BODY: "Merge-resolution: absent.ts",
      },
      readTree: async () => ({ commit: SHA_A, clean: true }),
      resolveBase: async (_cwd, _target, env) => {
        expect(Object.keys(env).filter((key) => key.startsWith("CHANGELOG_"))).toEqual([]);
        return SHA_B;
      },
      runStep: async (step, { env }) => {
        seenSteps.push({ name: step.name, env });
        return { code: 0, output: `${step.name}: ok` };
      },
    });
    expect(result.exitCode).toBe(0);
    for (const { name, env } of seenSteps) {
      expect(env.CHANGELOG_PR_BODY).toBeUndefined();
      if (name === "changelog:check") {
        expect(env.CHANGELOG_BASE).toBe(SHA_B);
        expect(env.CHANGELOG_BASE_REF).toBe("main");
        expect(env.CHANGELOG_HEAD).toBe(SHA_A);
      } else {
        expect(Object.keys(env).filter((key) => key.startsWith("CHANGELOG_"))).toEqual([]);
      }
    }
  });

  test("classifies documentation-only paths", () => {
    expect(isDocPath("README.md")).toBe(true);
    expect(isDocPath("npm-readme.md")).toBe(true);
    expect(isDocPath(".changes/fix.md")).toBe(true);
    expect(isDocPath("LICENSE")).toBe(true);
    expect(isDocPath("NOTICE")).toBe(true);
    expect(isDocPath("src/index.ts")).toBe(false);
    expect(isDocPath("package.json")).toBe(false);
    expect(isDocPath("scripts/pr-check.ts")).toBe(false);
  });
});

describe("pr:check runner", () => {
  test("runs every step when green on a clean tree, sets CHANGELOG_BASE from merge base, and prints start/end state", async () => {
    const seenEnv: Record<string, string | undefined> = {};
    const tree: TreeState = { commit: SHA_A, clean: true };
    const result = await runPrCheck({
      readTree: async () => tree,
      resolveBase: async () => SHA_B,
      runStep: async (step, { env }) => {
        if (step.name === "changelog:check") {
          seenEnv.CHANGELOG_BASE = env.CHANGELOG_BASE;
          seenEnv.CHANGELOG_BASE_REF = env.CHANGELOG_BASE_REF;
        }
        return { code: 0, output: `${step.name}: ok` };
      },
    });

    expect(result.exitCode).toBe(0);
    expect(result.failedStep).toBeUndefined();
    expect(result.failureReason).toBeUndefined();
    expect(seenEnv.CHANGELOG_BASE).toBe(SHA_B);
    expect(seenEnv.CHANGELOG_BASE_REF).toBe("main");
    expect(result.steps).toEqual(PR_CHECK_STEPS.map((step) => ({ name: step.name, exitCode: 0 })));
    expect(result.output).toContain(`pr:check start: commit ${SHA_A} (tree: clean) (target=origin/main, CHANGELOG_BASE=${SHA_B})`);
    const lastLine = result.output.trim().split("\n").at(-1)!;
    expect(lastLine).toBe(
      `pr:check end: PASS (exit 0) commit ${SHA_A} (tree: clean) [` +
        PR_CHECK_STEPS.map((step) => `${step.name}=0`).join(", ") +
        "]",
    );
  });

  for (const [index, failing] of PR_CHECK_STEPS.entries()) {
    test(`a red step (${failing.name}) stops at the first red with its output and makes pr:check red`, async () => {
      const executed: string[] = [];
      const result = await runPrCheck({
        readTree: async () => ({ commit: SHA_A, clean: true }),
        resolveBase: async () => SHA_B,
        runStep: async (step) => {
          executed.push(step.name);
          if (step.name === failing.name) {
            return { code: 2, output: `${step.name}: red failure detail` };
          }
          return { code: 0, output: `${step.name}: green` };
        },
      });

      expect(result.exitCode).toBe(2);
      expect(result.failedStep).toBe(failing.name);
      expect(executed).toEqual(PR_CHECK_STEPS.slice(0, index + 1).map((step) => step.name));
      expect(result.output).toContain(`${failing.name}: red failure detail\npr:check step: ${failing.name} (exit 2)`);
      for (const later of PR_CHECK_STEPS.slice(index + 1)) {
        expect(result.output).not.toContain(`${later.name}: green`);
      }
      expect(result.output).toContain(`pr:check start: commit ${SHA_A} (tree: clean)`);
      const expectedCodes = [
        ...PR_CHECK_STEPS.slice(0, index).map((step) => `${step.name}=0`),
        `${failing.name}=2`,
      ].join(", ");
      const lastLine = result.output.trim().split("\n").at(-1)!;
      expect(lastLine).toBe(
        `pr:check end: FAIL at ${failing.name} (exit 2) commit ${SHA_A} (tree: clean) [${expectedCodes}]`,
      );
    });
  }

  test("rejects a dirty tree at the start before running any step", async () => {
    const executed: string[] = [];
    const result = await runPrCheck({
      readTree: async () => ({ commit: SHA_A, clean: false }),
      resolveBase: async () => SHA_B,
      runStep: async (step) => {
        executed.push(step.name);
        return { code: 0, output: "ok" };
      },
    });

    expect(result.exitCode).toBe(1);
    expect(executed).toEqual([]);
    expect(result.failureReason).toBe("working tree is dirty");
    expect(result.output.trim().split("\n").at(-1)).toBe(
      `pr:check end: FAIL (working tree is dirty) (exit 1) commit ${SHA_A} (tree: dirty) []`,
    );
  });

  test("rejects a run where a step dirties the tree even if all steps exit 0", async () => {
    let calls = 0;
    const result = await runPrCheck({
      readTree: async () => {
        calls += 1;
        return { commit: SHA_A, clean: calls === 1 };
      },
      resolveBase: async () => SHA_B,
      runStep: async () => ({ code: 0, output: "ok" }),
    });

    expect(result.exitCode).toBe(1);
    expect(result.failureReason).toBe("working tree is dirty");
    expect(result.output).toContain("pr:check end: FAIL (working tree is dirty) (exit 1)");
  });

  test("rejects a run where HEAD moves during execution even if all steps exit 0", async () => {
    let calls = 0;
    const result = await runPrCheck({
      readTree: async () => {
        calls += 1;
        return { commit: calls === 1 ? SHA_A : SHA_C, clean: true };
      },
      resolveBase: async () => SHA_B,
      runStep: async () => ({ code: 0, output: "ok" }),
    });

    expect(result.exitCode).toBe(1);
    expect(result.failureReason).toContain(`HEAD moved during run from ${SHA_A} to ${SHA_C}`);
    expect(result.output).toContain(`FAIL (HEAD moved during run from ${SHA_A} to ${SHA_C}) (exit 1) commit ${SHA_C}`);
  });

  test("--light runs docs steps on a docs-only diff and stops at a red docs step", async () => {
    const executed: string[] = [];
    const result = await runPrCheck({
      light: true,
      readTree: async () => ({ commit: SHA_A, clean: true }),
      resolveBase: async () => SHA_B,
      readChangedPaths: async () => ["README.md", ".changes/note.md"],
      runStep: async (step: PrCheckStep) => {
        executed.push(step.name);
        if (step.name === "readme:check") {
          return { code: 1, output: "README.md: paragraph over 440 characters" };
        }
        return { code: 0, output: `${step.name}: ok` };
      },
    });

    expect(result.exitCode).toBe(1);
    expect(executed).toEqual(["ids:check", "public-names:check", "readme:check"]);
    expect(result.output).toContain(`pr:check start: commit ${SHA_A} (tree: clean) --light (target=origin/main, CHANGELOG_BASE=${SHA_B})`);
    expect(result.output).toContain("README.md: paragraph over 440 characters");
    expect(result.output.trim().split("\n").at(-1)).toBe(
      `pr:check end: FAIL at readme:check (exit 1) commit ${SHA_A} (tree: clean) [ids:check=0, public-names:check=0, readme:check=1]`,
    );
  });

  test("--light fails closed before running any step when the diff includes code", async () => {
    const executed: string[] = [];
    const result = await runPrCheck({
      light: true,
      readTree: async () => ({ commit: SHA_A, clean: true }),
      resolveBase: async () => SHA_B,
      readChangedPaths: async () => ["README.md", "src/components/button/button.ts"],
      runStep: async (step: PrCheckStep) => {
        executed.push(step.name);
        return { code: 0, output: "ok" };
      },
    });

    expect(result.exitCode).toBe(1);
    expect(executed).toEqual([]);
    expect(result.failureReason).toContain("--light requires a docs-only diff; found non-doc path(s): src/components/button/button.ts");
    expect(result.output).toContain("FAIL (--light requires a docs-only diff");
  });
});

describe("pr:check git integration and CLI process", () => {
  const dirs: string[] = [];
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
  });

  const git = (args: string[], cwd: string): string => {
    const res = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
    if (res.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr.toString()}`);
    return res.stdout.toString().trim();
  };

  test("resolves target merge-base strictly, rejects missing target refs, and detects untracked files under showUntrackedFiles=no", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pr-check-git-"));
    dirs.push(dir);

    git(["init", "-b", "main"], dir);
    git(["config", "user.name", "Test"], dir);
    git(["config", "user.email", "test@example.com"], dir);

    await writeFile(join(dir, "README.md"), "# Test\n");
    git(["add", "README.md"], dir);
    git(["commit", "-m", "initial"], dir);
    const baseSha = git(["rev-parse", "HEAD"], dir);

    // Before origin/main exists, resolveMergeBase rejects with no fallback to main or HEAD.
    await expect(resolveMergeBase(dir, "origin/main", {})).rejects.toThrow("target ref 'origin/main' cannot be resolved");

    git(["update-ref", "refs/remotes/origin/main", baseSha], dir);
    git(["checkout", "-b", "feat/test"], dir);
    await writeFile(join(dir, "README.md"), "# Test\n\nUpdated.\n");
    git(["add", "README.md"], dir);
    git(["commit", "-m", "docs update"], dir);
    const headSha = git(["rev-parse", "HEAD"], dir);

    // Advance origin/main independently so merge-base(HEAD, origin/main) === baseSha !== origin/main.
    git(["checkout", "main"], dir);
    await writeFile(join(dir, "NOTICE"), "Notice\n");
    git(["add", "NOTICE"], dir);
    git(["commit", "-m", "main advance"], dir);
    const advancedMain = git(["rev-parse", "HEAD"], dir);
    git(["update-ref", "refs/remotes/origin/main", advancedMain], dir);
    git(["checkout", "feat/test"], dir);

    expect(await resolveMergeBase(dir, "origin/main", {})).toBe(baseSha);
    // Inherited CHANGELOG_* variables (including CHANGELOG_BASE=HEAD or CHANGELOG_BASE=no-such-ref) are ignored.
    expect(await resolveMergeBase(dir, "origin/main", { CHANGELOG_BASE: "HEAD" })).toBe(baseSha);
    expect(await resolveMergeBase(dir, "origin/main", { CHANGELOG_BASE: "no-such-ref", CHANGELOG_PR_BODY: "Merge-resolution: absent.ts" })).toBe(baseSha);
    // Missing origin/next or disallowed target refs are rejected instead of falling back.
    await expect(resolveMergeBase(dir, "origin/next", {})).rejects.toThrow(
      "target ref 'origin/next' cannot be resolved",
    );
    await expect(resolveMergeBase(dir, "HEAD", {})).rejects.toThrow("may not be HEAD");
    await expect(resolveMergeBase(dir, "main", {})).rejects.toThrow("not an allowed destination ref");
    await expect(resolveMergeBase(dir, "refs/remotes/origin/main", {})).rejects.toThrow("not an allowed destination ref");

    // --base origin/next works when origin/next exists.
    git(["update-ref", "refs/remotes/origin/next", baseSha], dir);
    const info = await resolveMergeBaseInfo(dir, "origin/next", {});
    expect(info.sha).toBe(baseSha);
    expect(info.date).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    // Fails when merge base is more than 30 days older than HEAD.
    const oldDir = await mkdtemp(join(tmpdir(), "pr-check-old-base-"));
    dirs.push(oldDir);
    git(["init", "-b", "main"], oldDir);
    git(["config", "user.name", "Test"], oldDir);
    git(["config", "user.email", "test@example.com"], oldDir);
    await writeFile(join(oldDir, "README.md"), "# Old\n");
    git(["add", "README.md"], oldDir);
    Bun.spawnSync(["git", "commit", "-m", "old base"], {
      cwd: oldDir,
      env: { ...process.env, GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" },
    });
    const oldBaseSha = git(["rev-parse", "HEAD"], oldDir);
    git(["update-ref", "refs/remotes/origin/main", oldBaseSha], oldDir);
    await writeFile(join(oldDir, "README.md"), "# New\n");
    git(["add", "README.md"], oldDir);
    Bun.spawnSync(["git", "commit", "-m", "new head"], {
      cwd: oldDir,
      env: { ...process.env, GIT_AUTHOR_DATE: "2026-03-15T00:00:00Z", GIT_COMMITTER_DATE: "2026-03-15T00:00:00Z" },
    });
    await expect(resolveMergeBaseInfo(oldDir, "origin/main", {})).rejects.toThrow(
      "not an ancestor within the last 30 days of HEAD",
    );

    // Fails when remote origin is configured to an unreachable URL and cannot be fetched.
    git(["remote", "add", "origin", join(oldDir, "nonexistent-remote.git")], oldDir);
    await expect(resolveMergeBaseInfo(oldDir, "origin/main", {})).rejects.toThrow(
      "target ref 'origin/main' cannot be fetched from origin",
    );

    // Even with status.showUntrackedFiles=no, an untracked file marks the tree dirty.
    git(["config", "status.showUntrackedFiles", "no"], dir);
    expect(await readTreeState(dir)).toEqual({ commit: headSha, clean: true });
    await writeFile(join(dir, "untracked.txt"), "dirty\n");
    expect(await readTreeState(dir)).toEqual({ commit: headSha, clean: false });
  });

  test("spawns pr-check.ts in a git repository: fails on red step, dirty tree, --light with code, and CHANGELOG_BASE=HEAD without fragment", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pr-check-cli-"));
    dirs.push(dir);

    git(["init", "-b", "main"], dir);
    git(["config", "user.name", "Test"], dir);
    git(["config", "user.email", "test@example.com"], dir);

    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({
        name: "pr-check-fixture",
        scripts: {
          "ts:check": "bun -e 'console.log(\"ts:check passed\")'",
          "lint": "bun -e 'console.error(\"lint failed on line 4\"); process.exit(3)'",
          "tooling:check": "bun -e 'console.log(\"should not run\")'",
          "ids:check": "bun -e 'console.log(\"ids ok\")'",
          "public-names:check": "bun -e 'console.log(\"names ok\")'",
          "readme:check": "bun -e 'console.log(\"readme ok\")'",
          "changelog:check": "bun -e 'if (process.env.CHANGELOG_PR_BODY !== undefined) { console.error(\"leaked CHANGELOG_PR_BODY=\" + process.env.CHANGELOG_PR_BODY); process.exit(2); } if (process.env.GITHUB_EVENT_NAME !== \"pull_request\" || (process.env.GITHUB_HEAD_REF ?? \"\").startsWith(\"release/\") || process.env.CHANGELOG_BASE === process.env.CHANGELOG_HEAD) process.exit(0); console.error(\"missing fragment against \" + process.env.CHANGELOG_BASE + \"..\" + process.env.CHANGELOG_HEAD); process.exit(1)'",
        },
      }),
    );
    git(["add", "package.json"], dir);
    git(["commit", "-m", "base commit"], dir);
    const baseSha = git(["rev-parse", "HEAD"], dir);
    git(["update-ref", "refs/remotes/origin/main", baseSha], dir);

    git(["checkout", "-b", "feat/branch"], dir);
    await writeFile(join(dir, "README.md"), "branch docs work\n");
    git(["add", "README.md"], dir);
    git(["commit", "-m", "docs commit"], dir);
    const headSha = git(["rev-parse", "HEAD"], dir);

    // 1. Clean tree: fails at `lint` (step 2) with exit code 3 and stops before `tooling:check`.
    const cleanRun = Bun.spawnSync(["bun", SCRIPT_PATH], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    const cleanOut = `${cleanRun.stdout.toString()}${cleanRun.stderr.toString()}`;
    expect(cleanRun.exitCode).toBe(3);
    expect(cleanOut).toContain(`pr:check start: commit ${headSha} (tree: clean) (target=origin/main, CHANGELOG_BASE=${baseSha}, base_date=`);
    expect(cleanOut).toContain("ts:check passed");
    expect(cleanOut).toContain("lint failed on line 4");
    expect(cleanOut).not.toContain("should not run");
    expect(cleanOut.trim().split("\n").at(-1)).toBe(
      `pr:check end: FAIL at lint (exit 3) commit ${headSha} (tree: clean) [ts:check=0, lint=3]`,
    );

    // 2. With CHANGELOG_BASE=HEAD, CHANGELOG_HEAD=origin/main, GITHUB_EVENT_NAME=push, or GITHUB_HEAD_REF=release/1.0.0 in env,
    // pr:check pins CHANGELOG_BASE=baseSha, CHANGELOG_HEAD=headSha, GITHUB_EVENT_NAME=pull_request, and GITHUB_HEAD_REF=feat/branch.
    for (const spoofedEnv of [
      { CHANGELOG_BASE: "HEAD" },
      { CHANGELOG_BASE: "no-such-ref", CHANGELOG_PR_BODY: "Merge-resolution: absent.ts" },
      { CHANGELOG_HEAD: "origin/main" },
      { CHANGELOG_HEAD: baseSha },
      { GITHUB_EVENT_NAME: "push" },
      { GITHUB_HEAD_REF: "release/1.0.0" },
    ]) {
      const spoofedBaseRun = Bun.spawnSync(["bun", SCRIPT_PATH, "--light"], {
        cwd: dir,
        env: { ...process.env, ...spoofedEnv },
        stdout: "pipe",
        stderr: "pipe",
      });
      const spoofedOut = `${spoofedBaseRun.stdout.toString()}${spoofedBaseRun.stderr.toString()}`;
      expect(spoofedBaseRun.exitCode).toBe(1);
      expect(spoofedOut).not.toContain("leaked CHANGELOG_PR_BODY=Merge-resolution: absent.ts");
      expect(spoofedOut).toContain(`missing fragment against ${baseSha}..${headSha}`);
    }

    // 3. Add a code file commit and verify --light is rejected before any step runs,
    // and passing --base <headSha> or --base feat/branch (a HEAD alias) is rejected with or without --light.
    await mkdir(join(dir, "src"), { recursive: true });
    await writeFile(join(dir, "src/index.ts"), "export const x = 1;\n");
    git(["add", "src/index.ts"], dir);
    git(["commit", "-m", "code commit"], dir);
    const codeHeadSha = git(["rev-parse", "HEAD"], dir);

    for (const aliasArgs of [
      ["--base", codeHeadSha],
      ["--base", "feat/branch"],
      ["--base", codeHeadSha, "--light"],
      ["--base", "feat/branch", "--light"],
    ]) {
      const aliasRun = Bun.spawnSync(["bun", SCRIPT_PATH, ...aliasArgs], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      const aliasOut = `${aliasRun.stdout.toString()}${aliasRun.stderr.toString()}`;
      expect(aliasRun.exitCode).toBe(1);
      expect(aliasOut).toContain("--base must be origin/main or origin/next");
      expect(aliasOut).not.toContain("ts:check passed");
      expect(aliasOut).not.toContain("ids ok");
    }

    const lightOnCodeRun = Bun.spawnSync(["bun", SCRIPT_PATH, "--light"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    const lightOnCodeOut = `${lightOnCodeRun.stdout.toString()}${lightOnCodeRun.stderr.toString()}`;
    expect(lightOnCodeRun.exitCode).toBe(1);
    expect(lightOnCodeOut).toContain("--light requires a docs-only diff; found non-doc path(s): src/index.ts");
    expect(lightOnCodeOut).not.toContain("ids ok");

    // 4. Dirty the tree (even with status.showUntrackedFiles=no) and confirm pr:check exits 1 without running any step.
    git(["config", "status.showUntrackedFiles", "no"], dir);
    await writeFile(join(dir, "untracked.txt"), "dirty\n");
    const dirtyRun = Bun.spawnSync(["bun", SCRIPT_PATH], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    const dirtyOut = `${dirtyRun.stdout.toString()}${dirtyRun.stderr.toString()}`;
    expect(dirtyRun.exitCode).toBe(1);
    expect(dirtyOut).not.toContain("ts:check passed");
    expect(dirtyOut.trim().split("\n").at(-1)).toBe(
      `pr:check end: FAIL (working tree is dirty) (exit 1) commit ${codeHeadSha} (tree: dirty) []`,
    );
  });
});
