// Bound unit-shard receipt verification and gate-log integration tests.
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  countReferenceTests,
  discoverTestFiles,
  readBoundTestShards,
  runTestShard,
  writeBoundTestShard,
} from "../../scripts/bun-test-shards";
import { renderGateLog, verifyGateLogCoverage, type GuardPlan } from "../../scripts/gate-log";
import type { MergeEvidenceRules } from "../../scripts/merge-evidence";

const RULES = JSON.parse(
  readFileSync(resolve(import.meta.dir, "../../.github/merge-evidence-rules.json"), "utf8"),
) as MergeEvidenceRules;
const GATE_LOG = resolve(import.meta.dir, "../../scripts/gate-log.ts");

const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
const TREE = "e".repeat(40);
const OTHER_BASE = "c".repeat(40);
const OTHER_HEAD = "d".repeat(40);
const OTHER_TREE = "f".repeat(40);

const SAMPLE_PLAN: GuardPlan = {
  base: BASE,
  head: HEAD,
  jobs: [
    { check: "build", command: "bun run build", engine: null },
    { check: "bun test --isolate test/build", command: "bun test --isolate test/build", engine: null },
  ],
};

async function withFixture(run: (dir: string, outDir: string) => void | Promise<void>): Promise<void> {
  const scratch = mkdtempSync(join(tmpdir(), "bound-unit-shards-"));
  const dir = join(scratch, "repo");
  const outDir = join(scratch, "out");
  try {
    mkdirSync(join(dir, "test"), { recursive: true });
    mkdirSync(outDir, { recursive: true });
    for (const name of ["a", "b", "c", "d", "e"]) {
      writeFileSync(
        join(dir, `test/${name}.test.ts`),
        `import { expect, test } from "bun:test"; test("${name}", () => expect(1).toBe(1));\n`,
      );
    }
    await run(dir, outDir);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

describe("bound unit-shard receipts", () => {
  test("4 bound shard receipts verify against plan and cover unit subsets in renderGateLog", async () => {
    await withFixture((dir, outDir) => {
      const files = discoverTestFiles(dir, "test");
      const reference = countReferenceTests(dir, "test");
      const paths = [1, 2, 3, 4].map((part) => {
        const receipt = runTestShard(part, 4, { cwd: dir, testDir: "test", head: HEAD });
        const out = join(outDir, `unit-${part}.jsonl`);
        writeBoundTestShard(out, SAMPLE_PLAN, receipt, TREE);
        return out;
      });

      const verified = readBoundTestShards(paths, SAMPLE_PLAN, reference, files, TREE);
      expect(verified.files).toBe(5);
      expect(verified.tests).toBe(5);
      expect(verified.record).toMatchObject({ command: "bun test --isolate", exitCode: 0, gate: "tests" });

      // Verified `bun test --isolate` record covers `bun test --isolate test/build` subset in renderGateLog.
      const md = renderGateLog({
        base: BASE,
        head: HEAD,
        lane: "fast",
        jobs: SAMPLE_PLAN.jobs,
        records: [
          { command: "bun run build", exitCode: 0, seconds: 1, gate: "build" },
          verified.record,
        ],
        size: "0 B",
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      });
      expect(md).toContain("| tests | `bun test --isolate` | pass |");
      expect(md).toContain("Result: pass");
      const cov = verifyGateLogCoverage(md, SAMPLE_PLAN.jobs, RULES);
      expect(cov.ok, cov.gaps.join("\n")).toBe(true);
    });
  });

  test("refuses forged or unbound receipts (wrong head, wrong tree, wrong base, wrong digest, wrong end count, plain JSON)", async () => {
    await withFixture((dir, outDir) => {
      const files = discoverTestFiles(dir, "test");
      const reference = countReferenceTests(dir, "test");
      const paths = [1, 2, 3, 4].map((part) => {
        const receipt = runTestShard(part, 4, { cwd: dir, testDir: "test", head: HEAD });
        const out = join(outDir, `unit-${part}.jsonl`);
        writeBoundTestShard(out, SAMPLE_PLAN, receipt, TREE);
        return out;
      });

      // Wrong head
      expect(() =>
        readBoundTestShards(paths, { ...SAMPLE_PLAN, head: OTHER_HEAD }, reference, files, TREE),
      ).toThrow(/head/);

      // Wrong tree hash
      expect(() =>
        readBoundTestShards(paths, SAMPLE_PLAN, reference, files, OTHER_TREE),
      ).toThrow(/tree/);

      // Wrong base
      expect(() =>
        readBoundTestShards(paths, { ...SAMPLE_PLAN, base: OTHER_BASE }, reference, files, TREE),
      ).toThrow(/base/);

      // Altered plan (different digest)
      expect(() =>
        readBoundTestShards(
          paths,
          { ...SAMPLE_PLAN, jobs: [...SAMPLE_PLAN.jobs, { check: "lint", command: "bun run lint", engine: null }] },
          reference,
          files,
          TREE,
        ),
      ).toThrow(/digest/);

      // Tampered end count
      const badEnd = join(outDir, "bad-end.jsonl");
      const origLines = readFileSync(paths[0]!, "utf8").trimEnd().split("\n");
      writeFileSync(badEnd, `${origLines[0]}\n${origLines[1]}\n${JSON.stringify({ type: "end", count: 2 })}\n`);
      expect(() =>
        readBoundTestShards([badEnd, ...paths.slice(1)], SAMPLE_PLAN, reference, files, TREE),
      ).toThrow(/end count/);

      // Plain hand-written JSON receipt without start/end envelope
      const plainJson = join(outDir, "plain.json");
      writeFileSync(plainJson, `${origLines[1]}\n`);
      expect(() =>
        readBoundTestShards([plainJson, ...paths.slice(1)], SAMPLE_PLAN, reference, files, TREE),
      ).toThrow(/start, receipt, and end/);
    });
  });

  test.each([
    ["ignored extra", "test/tmp/extra.test.ts", "unit-shard test file"],
    ["assume-unchanged edit", "test/a.test.ts", "unit-shard test file"],
    ["skip-worktree deletion", "test/e.test.ts", "unit-shard test file"],
    ["ignored helper", "test/tmp/helper.ts", "ignored file under test/"],
    ["assume-unchanged helper", "test/helper.ts", "assume-unchanged"],
    ["skip-worktree helper", "helper.ts", "skip-worktree"],
  ])("both CLI modes refuse a Git-hidden %s", async (kind, path, diagnostic) => {
    await withFixture((dir, outDir) => {
      const git = (...args: string[]) => {
        const res = Bun.spawnSync(["git", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
        expect(res.exitCode, res.stderr.toString()).toBe(0);
        return res.stdout.toString().trim();
      };
      git("init", "-q");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.invalid");
      writeFileSync(join(dir, ".gitignore"), "tmp/\n");
      writeFileSync(join(dir, "test/helper.ts"), "export const helper = 1;\n");
      writeFileSync(join(dir, "helper.ts"), "export const helper = 1;\n");
      git("add", ".");
      git("commit", "-qm", "tests");
      const head = git("rev-parse", "HEAD");
      const tree = git("rev-parse", "HEAD^{tree}");
      const plan: GuardPlan = { ...SAMPLE_PLAN, base: head, head };
      const planPath = join(outDir, "plan.json");
      writeFileSync(planPath, JSON.stringify(plan));
      const shards = [1, 2, 3, 4].flatMap(part => {
        const out = join(outDir, `unit-${part}.jsonl`);
        writeBoundTestShard(out, plan, runTestShard(part, 4, { cwd: dir, head }), tree);
        return ["--unit-shards", out];
      });

      const testPath = join(dir, path);
      if (kind === "ignored extra") {
        mkdirSync(join(dir, "test/tmp"));
        writeFileSync(testPath, 'import { test } from "bun:test"; test("extra", () => {});\n');
      } else if (kind === "assume-unchanged edit") {
        git("update-index", "--assume-unchanged", path);
        writeFileSync(testPath, 'import { test } from "bun:test"; test("changed", () => {});\n');
      } else if (kind === "skip-worktree deletion") {
        git("update-index", "--skip-worktree", path);
        rmSync(testPath);
      } else if (kind === "ignored helper") {
        mkdirSync(join(dir, "test/tmp"));
        writeFileSync(testPath, "export const helper = 2;\n");
      } else if (kind === "assume-unchanged helper") {
        git("update-index", "--assume-unchanged", path);
        writeFileSync(testPath, "export const helper = 2;\n");
      } else {
        git("update-index", "--skip-worktree", path);
      }
      expect(git("status", "--porcelain=v1", "--untracked-files=all")).toBe("");

      for (const args of [
        ["run", "--unit-part", "1/4"],
        ["render", ...shards, "--lane", "fast", "--size", "0 B", "--agent", "Test"],
      ]) {
        const result = Bun.spawnSync(
          [process.execPath, GATE_LOG, ...args, "--plan", planPath, "--out", join(outDir, `${args[0]}.out`)],
          { cwd: dir, stdout: "pipe", stderr: "pipe" },
        );
        expect(result.exitCode, result.stderr.toString()).not.toBe(0);
        expect(result.stderr.toString()).toContain(diagnostic);
        expect(result.stderr.toString()).toContain(path);
      }
    });
  });

  test("CLI run --unit-part 1/4..4/4 and render --unit-shards round-trip passes verifyGateLogCoverage and refuses plain/invalid shards", async () => {
    await withFixture(async (dir, outDir) => {
      const git = (...args: string[]) => {
        const res = Bun.spawnSync(["git", ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" });
        expect(res.exitCode, res.stderr.toString()).toBe(0);
        return res.stdout.toString().trim();
      };
      git("init", "-q");
      git("config", "user.name", "Test");
      git("config", "user.email", "test@example.invalid");
      mkdirSync(join(dir, "scripts"), { recursive: true });
      writeFileSync(join(dir, "README.md"), "# base\n");
      writeFileSync(join(dir, "scripts/generate-themes.ts"), "export {};\n");
      git("add", "README.md", "scripts/generate-themes.ts");
      git("commit", "-q", "-m", "base");
      const base = git("rev-parse", "HEAD");
      git("add", "test");
      git("commit", "-q", "-m", "tests");
      const head = git("rev-parse", "HEAD");

      const plan: GuardPlan = {
        base,
        head,
        jobs: [
          { check: "bun test --isolate test/a.test.ts", command: "bun test --isolate test/a.test.ts", engine: null },
        ],
      };
      const planPath = join(outDir, "plan.json");
      writeFileSync(planPath, JSON.stringify(plan));

      // Invalid --unit-part count (must be i/4)
      const badPart = Bun.spawnSync(
        [process.execPath, GATE_LOG, "run", "--plan", planPath, "--out", join(outDir, "bad.jsonl"), "--unit-part", "1/2"],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(badPart.exitCode).not.toBe(0);

      // Run all 4 bound shards via CLI
      const shardPaths = [1, 2, 3, 4].map((part) => join(outDir, `unit-${part}.jsonl`));
      await Promise.all(shardPaths.map(async (out, index) => {
        const child = Bun.spawn(
          [process.execPath, GATE_LOG, "run", "--plan", planPath, "--out", out, "--unit-part", `${index + 1}/4`],
          { cwd: dir, stdout: "pipe", stderr: "pipe" },
        );
        const [stderr, exitCode] = await Promise.all([new Response(child.stderr).text(), child.exited]);
        expect(exitCode, stderr).toBe(0);
      }));

      // Render via CLI with --unit-shards
      const logPath = join(outDir, "gate-log.md");
      const renderRes = Bun.spawnSync(
        [
          process.execPath,
          GATE_LOG,
          "render",
          "--plan", planPath,
          ...shardPaths.flatMap((p) => ["--unit-shards", p]),
          "--lane", "fast",
          "--size", "0 B",
          "--agent", "Gemini Neon 4 · reviewer",
          "--out", logPath,
        ],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(renderRes.exitCode, renderRes.stderr.toString()).toBe(0);
      const md = readFileSync(logPath, "utf8");
      expect(md).toContain("| tests | `bun test --isolate` | pass |");
      expect(md).toContain("Result: pass");
      const cov = verifyGateLogCoverage(md, plan.jobs, RULES);
      expect(cov.ok, cov.gaps.join("\n")).toBe(true);

      // Hand-written plain JSON shard receipt is refused by render --unit-shards
      const forgedPath = join(outDir, "forged.json");
      const receiptLine = readFileSync(shardPaths[0]!, "utf8").trimEnd().split("\n")[1]!;
      writeFileSync(forgedPath, `${receiptLine}\n`);
      const forgedRes = Bun.spawnSync(
        [
          process.execPath,
          GATE_LOG,
          "render",
          "--plan", planPath,
          "--unit-shards", forgedPath,
          ...shardPaths.slice(1).flatMap((p) => ["--unit-shards", p]),
          "--lane", "fast",
          "--size", "0 B",
          "--agent", "Gemini Neon 4 · reviewer",
        ],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(forgedRes.exitCode).not.toBe(0);
      expect(forgedRes.stderr.toString()).toContain("start, receipt, and end");

      // Every shard start header binds HEAD^{tree}
      const headTree = git("rev-parse", "HEAD^{tree}");
      const parsedStart = JSON.parse(readFileSync(shardPaths[0]!, "utf8").split("\n")[0]!) as { tree?: string };
      expect(parsedStart.tree).toBe(headTree);

      // F-U1: deleting a test file locally refuses both run --unit-part and render --unit-shards
      rmSync(join(dir, "test/e.test.ts"));
      const deletedRun = Bun.spawnSync(
        [process.execPath, GATE_LOG, "run", "--plan", planPath, "--out", join(outDir, "deleted.jsonl"), "--unit-part", "1/4"],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(deletedRun.exitCode).not.toBe(0);
      expect(deletedRun.stderr.toString()).toContain("dirty working tree");
      const deletedRender = Bun.spawnSync(
        [
          process.execPath,
          GATE_LOG,
          "render",
          "--plan", planPath,
          ...shardPaths.flatMap((p) => ["--unit-shards", p]),
          "--lane", "fast",
          "--size", "0 B",
          "--agent", "Gemini Neon 4 · reviewer",
        ],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(deletedRender.exitCode).not.toBe(0);
      expect(deletedRender.stderr.toString()).toContain("dirty working tree");
      git("checkout", "--", "test/e.test.ts");

      // F-U1: editing a test file locally refuses both run --unit-part and render --unit-shards
      writeFileSync(join(dir, "test/a.test.ts"), `import { expect, test } from "bun:test"; test("a", () => expect(2).toBe(2));\n`);
      const editedRun = Bun.spawnSync(
        [process.execPath, GATE_LOG, "run", "--plan", planPath, "--out", join(outDir, "edited.jsonl"), "--unit-part", "1/4"],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(editedRun.exitCode).not.toBe(0);
      expect(editedRun.stderr.toString()).toContain("dirty working tree");
      const editedRender = Bun.spawnSync(
        [
          process.execPath,
          GATE_LOG,
          "render",
          "--plan", planPath,
          ...shardPaths.flatMap((p) => ["--unit-shards", p]),
          "--lane", "fast",
          "--size", "0 B",
          "--agent", "Gemini Neon 4 · reviewer",
        ],
        { cwd: dir, stdout: "pipe", stderr: "pipe" },
      );
      expect(editedRender.exitCode).not.toBe(0);
      expect(editedRender.stderr.toString()).toContain("dirty working tree");
    });
  });
});
