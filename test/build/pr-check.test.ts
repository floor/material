// test/build/pr-check.test.ts
//
// The pre-push runner `bun run pr:check` (scripts/pr-check.ts): step order,
// merge-base resolution for changelog:check, start/end commit and tree state,
// --light selection for docs-only diffs, and fail-fast red exit on a red step.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  PR_CHECK_STEPS,
  readTreeState,
  resolveMergeBase,
  runPrCheck,
  stepsFor,
  type PrCheckStep,
  type TreeState,
} from "../../scripts/pr-check";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const SCRIPT_PATH = resolve("scripts/pr-check.ts");

describe("pr:check step manifest", () => {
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
});

describe("pr:check runner", () => {
  test("runs every step when green, sets CHANGELOG_BASE from merge base, and prints start/end state and exit codes", async () => {
    const seenEnv: Record<string, string | undefined> = {};
    const tree: TreeState = { commit: SHA_A, clean: true };
    const result = await runPrCheck({
      readTree: async () => tree,
      resolveBase: async () => SHA_B,
      runStep: async (step, { env }) => {
        if (step.name === "changelog:check") {
          seenEnv.CHANGELOG_BASE = env.CHANGELOG_BASE;
        }
        return { code: 0, output: `${step.name}: ok` };
      },
    });

    expect(result.exitCode).toBe(0);
    expect(result.failedStep).toBeUndefined();
    expect(seenEnv.CHANGELOG_BASE).toBe(SHA_B);
    expect(result.steps).toEqual(PR_CHECK_STEPS.map((step) => ({ name: step.name, exitCode: 0 })));
    expect(result.output).toContain(`pr:check start: commit ${SHA_A} (tree: clean) (CHANGELOG_BASE=${SHA_B})`);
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
      let calls = 0;
      const result = await runPrCheck({
        readTree: async () => {
          calls += 1;
          return { commit: SHA_A, clean: calls === 1 };
        },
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
      // Stops immediately at the failing step; later steps do not run.
      expect(executed).toEqual(PR_CHECK_STEPS.slice(0, index + 1).map((step) => step.name));
      expect(result.output).toContain(`${failing.name}: red failure detail\npr:check step: ${failing.name} (exit 2)`);
      for (const later of PR_CHECK_STEPS.slice(index + 1)) {
        expect(result.output).not.toContain(`${later.name}: green`);
      }
      // Prints start and end commit, whether the tree is clean, and the exit code of each step that ran.
      expect(result.output).toContain(`pr:check start: commit ${SHA_A} (tree: clean)`);
      const expectedCodes = [
        ...PR_CHECK_STEPS.slice(0, index).map((step) => `${step.name}=0`),
        `${failing.name}=2`,
      ].join(", ");
      const lastLine = result.output.trim().split("\n").at(-1)!;
      expect(lastLine).toBe(
        `pr:check end: FAIL at ${failing.name} (exit 2) commit ${SHA_A} (tree: dirty) [${expectedCodes}]`,
      );
    });
  }

  test("--light stops at a red docs step and reports --light in start output", async () => {
    const executed: string[] = [];
    const result = await runPrCheck({
      light: true,
      readTree: async () => ({ commit: SHA_A, clean: true }),
      resolveBase: async () => SHA_B,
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
    expect(result.output).toContain(`pr:check start: commit ${SHA_A} (tree: clean) --light (CHANGELOG_BASE=${SHA_B})`);
    expect(result.output).toContain("README.md: paragraph over 440 characters");
    expect(result.output.trim().split("\n").at(-1)).toBe(
      `pr:check end: FAIL at readme:check (exit 1) commit ${SHA_A} (tree: clean) [ids:check=0, public-names:check=0, readme:check=1]`,
    );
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

  test("spawns pr-check.ts in a git repository, resolves merge-base, detects clean/dirty tree, and exits non-zero on a red step", async () => {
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
        },
      }),
    );
    git(["add", "package.json"], dir);
    git(["commit", "-m", "base commit"], dir);
    const baseSha = git(["rev-parse", "HEAD"], dir);
    git(["update-ref", "refs/remotes/origin/main", baseSha], dir);

    git(["checkout", "-b", "feat/branch"], dir);
    await writeFile(join(dir, "note.txt"), "branch work\n");
    git(["add", "note.txt"], dir);
    git(["commit", "-m", "branch commit"], dir);
    const headSha = git(["rev-parse", "HEAD"], dir);

    // Clean tree state and merge base resolution.
    expect(await readTreeState(dir)).toEqual({ commit: headSha, clean: true });
    expect(await resolveMergeBase(dir, {})).toBe(baseSha);

    // Spawn the CLI on the clean tree where `lint` (step 2) fails with exit code 3.
    const cleanRun = Bun.spawnSync(["bun", SCRIPT_PATH], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    const cleanOut = `${cleanRun.stdout.toString()}${cleanRun.stderr.toString()}`;
    expect(cleanRun.exitCode).toBe(3);
    expect(cleanOut).toContain(`pr:check start: commit ${headSha} (tree: clean) (CHANGELOG_BASE=${baseSha})`);
    expect(cleanOut).toContain("ts:check passed");
    expect(cleanOut).toContain("lint failed on line 4");
    expect(cleanOut).not.toContain("should not run");
    expect(cleanOut.trim().split("\n").at(-1)).toBe(
      `pr:check end: FAIL at lint (exit 3) commit ${headSha} (tree: clean) [ts:check=0, lint=3]`,
    );

    // Dirty the tree and confirm the CLI reports (tree: dirty) at start and end.
    await writeFile(join(dir, "untracked.txt"), "dirty\n");
    expect(await readTreeState(dir)).toEqual({ commit: headSha, clean: false });
    const dirtyRun = Bun.spawnSync(["bun", SCRIPT_PATH], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    const dirtyOut = `${dirtyRun.stdout.toString()}${dirtyRun.stderr.toString()}`;
    expect(dirtyRun.exitCode).toBe(3);
    expect(dirtyOut).toContain(`pr:check start: commit ${headSha} (tree: dirty)`);
    expect(dirtyOut.trim().split("\n").at(-1)).toBe(
      `pr:check end: FAIL at lint (exit 3) commit ${headSha} (tree: dirty) [ts:check=0, lint=3]`,
    );
  });
});
