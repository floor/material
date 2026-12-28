// Red regression tests for Finding 11 on ci/faster-gate-20261227.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { verifyTestShards, type TestShardReceipt } from "../../scripts/bun-test-shards";
import { isBunTestSubset, parseRunRecords, type GuardPlan, type RunRecord } from "../../scripts/gate-log";
import { planDigest, verifyStaticBuildReceipt } from "../../scripts/gate-run-evidence";

const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);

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

describe("Finding 11 regressions", () => {
  test("verifyStaticBuildReceipt rejects an all-scope receipt with green static rows and a red browser row", () => {
    const dir = mkdtempSync(join(tmpdir(), "fg-f11-all-red-"));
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
        "all-red-browser.jsonl",
        {
          type: "start",
          head: HEAD,
          base: BASE,
          digest: planDigest(plan),
          mode: "commands",
          scope: "all",
          part: 1,
          parts: 1,
          items: [["bun run build"], ["bun run lint"], ["bun run core:check"]],
        },
        [
          { command: "bun run build", exitCode: 0, seconds: 1, gate: "build" },
          { command: "bun run lint", exitCode: 0, seconds: 1, gate: "static" },
          { command: "bun run core:check", exitCode: 1, seconds: 5, gate: "browser" },
        ],
      );
      expect(() =>
        verifyStaticBuildReceipt(
          receipt,
          plan,
          ["bun run build", "bun run lint"],
          parseRunRecords,
          () => [["bun run build"], ["bun run lint"], ["bun run core:check"]],
        ),
      ).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("isBunTestSubset requires --isolate and rejects flag arguments like --preload", () => {
    expect(isBunTestSubset("bun test test/build")).toBe(false);
    expect(isBunTestSubset("bun test --isolate test/build --preload x")).toBe(false);
    expect(isBunTestSubset("bun test --isolate --preload x test/build")).toBe(false);
    expect(isBunTestSubset("bun test --isolate -t foo test/build")).toBe(false);
    expect(isBunTestSubset("bun test --isolate test/build")).toBe(true);
  });

  test("verifyTestShards rejects 2 parts of 2 instead of 4 parts", () => {
    const receipts: TestShardReceipt[] = [
      {
        type: "bun-test-shard",
        head: HEAD,
        part: 1,
        parts: 2,
        expectedFiles: ["test/a.test.ts"],
        reportedFiles: ["test/a.test.ts"],
        tests: 1,
        failures: 0,
        skipped: 0,
        exitCode: 0,
        seconds: 1,
      },
      {
        type: "bun-test-shard",
        head: HEAD,
        part: 2,
        parts: 2,
        expectedFiles: ["test/b.test.ts"],
        reportedFiles: ["test/b.test.ts"],
        tests: 1,
        failures: 0,
        skipped: 0,
        exitCode: 0,
        seconds: 1,
      },
    ];
    expect(() =>
      verifyTestShards(receipts, { files: 2, tests: 2 }, ["test/a.test.ts", "test/b.test.ts"], HEAD),
    ).toThrow();
  });
});
