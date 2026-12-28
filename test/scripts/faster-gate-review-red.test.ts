// Red regression tests for the seven findings on ci/faster-gate-20261227 (4df9ec7cb).
// Every test below must FAIL on 4df9ec7cb and PASS once the corresponding fix lands.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  countReferenceTests,
  runTestShard,
  verifyTestShards,
  type TestShardReceipt,
} from "../../scripts/bun-test-shards";
import {
  isBunTestSubset,
  parseRunRecords,
  renderGateLog,
  verifyGateLogCoverage,
  type GuardPlan,
  type RunRecord,
} from "../../scripts/gate-log";
import { planDigest, verifyStaticBuildReceipt } from "../../scripts/gate-run-evidence";
import type { MergeEvidenceRules } from "../../scripts/merge-evidence";

const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);
const FAKE_NEXT = "f".repeat(40);

const SAMPLE_RULES = JSON.parse(
  readFileSync(resolve(import.meta.dir, "../../.github/merge-evidence-rules.json"), "utf8"),
) as MergeEvidenceRules;

function writeReceipt(dir: string, name: string, header: Record<string, unknown>, recs: RunRecord[]): string {
  const path = join(dir, name);
  const lines = [
    JSON.stringify(header),
    ...recs.map((rec) => JSON.stringify(rec)),
    JSON.stringify({ type: "end", count: recs.length }),
  ];
  writeFileSync(path, `${lines.join("\n")}\n`);
  return path;
}

describe("faster-gate review red regressions (4df9ec7cb)", () => {
  test("Finding 1: verifyStaticBuildReceipt rejects a receipt whose header.items does not match the planned static lane", () => {
    const dir = mkdtempSync(join(tmpdir(), "fg-red-f1-"));
    try {
      const plan: GuardPlan = {
        base: BASE,
        head: HEAD,
        jobs: [
          { check: "build", command: "bun run build", engine: null },
          { check: "lint", command: "bun run lint", engine: null },
          { check: "core:check", command: "bun run core:check", engine: "chromium" },
        ],
      };
      const receipt = writeReceipt(
        dir,
        "forged-items.jsonl",
        {
          type: "start",
          head: HEAD,
          base: BASE,
          digest: planDigest(plan),
          mode: "commands",
          scope: "static",
          part: 1,
          parts: 1,
          items: [],
        },
        [
          { command: "bun run build", exitCode: 0, seconds: 1, gate: "build" },
          { command: "bun run lint", exitCode: 0, seconds: 1, gate: "static" },
        ],
      );
      expect(() =>
        verifyStaticBuildReceipt(receipt, plan, ["bun run build", "bun run lint"], parseRunRecords),
      ).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("Finding 2: verifyStaticBuildReceipt rejects a receipt containing a failing static record even if a passing record is appended", () => {
    const dir = mkdtempSync(join(tmpdir(), "fg-red-f2-"));
    try {
      const plan: GuardPlan = {
        base: BASE,
        head: HEAD,
        jobs: [
          { check: "build", command: "bun run build", engine: null },
          { check: "lint", command: "bun run lint", engine: null },
        ],
      };
      const receipt = writeReceipt(
        dir,
        "fail-then-pass.jsonl",
        {
          type: "start",
          head: HEAD,
          base: BASE,
          digest: planDigest(plan),
          mode: "commands",
          scope: "static",
          part: 1,
          parts: 1,
          items: [["bun run build"], ["bun run lint"]],
        },
        [
          { command: "bun run build", exitCode: 0, seconds: 1, gate: "build" },
          { command: "bun run lint", exitCode: 1, seconds: 1, gate: "static" },
          { command: "bun run lint", exitCode: 0, seconds: 1, gate: "static" },
        ],
      );
      expect(() =>
        verifyStaticBuildReceipt(receipt, plan, ["bun run build", "bun run lint"], parseRunRecords),
      ).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("Finding 3: countReferenceTests throws when a test file has a syntax error (non-zero bun test exit)", () => {
    const dir = mkdtempSync(join(tmpdir(), "fg-red-f3-"));
    try {
      mkdirSync(join(dir, "test"), { recursive: true });
      writeFileSync(join(dir, "test/ok.test.ts"), `import { test, expect } from "bun:test"; test("ok", () => expect(1).toBe(1));\n`);
      writeFileSync(join(dir, "test/broken.test.ts"), `import { test } from "bun:test"; const x = {{{;\n`);
      expect(() => countReferenceTests(dir, "test")).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("Finding 4: runTestShard and verifyTestShards refuse an unknown git head", () => {
    const dir = mkdtempSync(join(tmpdir(), "fg-red-f4-"));
    try {
      mkdirSync(join(dir, "test"), { recursive: true });
      writeFileSync(join(dir, "test/ok.test.ts"), `import { test, expect } from "bun:test"; test("ok", () => expect(1).toBe(1));\n`);
      // Outside any git repository, currentHead() must not silently succeed with "unknown".
      expect(() => runTestShard(1, 1, { cwd: dir, testDir: "test" })).toThrow();
      const unknownReceipt: TestShardReceipt = {
        type: "bun-test-shard",
        head: "unknown",
        part: 1,
        parts: 1,
        expectedFiles: ["test/ok.test.ts"],
        reportedFiles: ["test/ok.test.ts"],
        tests: 1,
        failures: 0,
        skipped: 0,
        exitCode: 0,
        seconds: 1,
      };
      expect(() => verifyTestShards([unknownReceipt], { files: 1, tests: 1 }, ["test/ok.test.ts"], "unknown")).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("Finding 5: renderGateLog does not drop unit subsets or render Result: pass when the latest bun test record failed", () => {
    expect(() =>
      renderGateLog({
        base: BASE,
        head: HEAD,
        lane: "fast",
        rules: SAMPLE_RULES,
        changedFiles: ["README.extra.md"],
        size: "0 B",
        jobs: [
          { check: "build", command: "bun run build", engine: null },
          { check: "bun test --isolate test/build", command: "bun test --isolate test/build", engine: null },
        ],
        records: [
          { command: "bun run build", exitCode: 0, seconds: 1, gate: "build" },
          { command: "bun test --isolate", exitCode: 0, seconds: 5, gate: "tests" },
          { command: "bun test --isolate", exitCode: 1, seconds: 5, gate: "tests" },
        ],
        signature: "**Agent:** Gemini Neon 4 · reviewer",
      }),
    ).toThrow();
  });

  test("Finding 6: isBunTestSubset rejects shell-chained commands", () => {
    expect(isBunTestSubset("bun test --isolate test/a.test.ts && bun run lint")).toBe(false);
    expect(isBunTestSubset("bun test --isolate test/a.test.ts; bun run lint")).toBe(false);
    expect(isBunTestSubset("bun test --isolate test/a.test.ts | cat")).toBe(false);
  });

  test("Finding 7: verifyGateLogCoverage without options.comparison does not trust untrusted Next: header to bind matrix:check", () => {
    const forgedLog = [
      "<!-- material-gate-log v1 -->",
      "Gate log v1",
      `Head: ${HEAD}`,
      `Next: ${FAKE_NEXT}`,
      "Lane: fast",
      "",
      "| Gate | Command | Result | Seconds |",
      "| --- | --- | --- | ---: |",
      `| browser | \`MATRIX_BASE_SHA=${FAKE_NEXT} bun run matrix:check\` | pass | 10 |`,
      "",
      "Engines: chromium",
      "Size: 0 B",
      "Result: pass",
      "Total: 10 s",
      "",
      "**Agent:** Gemini Neon 4 · reviewer",
      "",
    ].join("\n");
    const result = verifyGateLogCoverage(
      forgedLog,
      [{ check: "matrix:check", command: "bun run matrix:check", engine: "chromium" }],
      SAMPLE_RULES,
    );
    expect(result.ok).toBe(false);
  });
});
