import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  countReferenceTests,
  discoverTestFiles,
  runTestShard,
  shardTestFiles,
  verifyTestShards,
  type TestShardReceipt,
} from "../../scripts/bun-test-shards";

function inFixture(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "bun-test-shards-"));
  try {
    mkdirSync(join(dir, "test"), { recursive: true });
    writeFileSync(join(dir, "test/a.test.ts"), 'import { expect, test } from "bun:test"; test("a1", () => expect(1).toBe(1)); test("a2", () => expect(2).toBe(2));\n');
    writeFileSync(join(dir, "test/b.test.ts"), 'import { expect, test } from "bun:test"; test("b1", () => expect(true).toBe(true));\n');
    writeFileSync(join(dir, "test/c.test.ts"), 'import { expect, test } from "bun:test"; test("c1", () => expect(3).toBe(3)); test("c2", () => expect(4).toBe(4)); test("c3", () => expect(5).toBe(5));\n');
    writeFileSync(join(dir, "test/d.test.ts"), 'import { expect, test } from "bun:test"; test("d1", () => expect("ok").toBe("ok"));\n');
    writeFileSync(join(dir, "test/e.test.ts"), 'import { expect, test } from "bun:test"; test("e1", () => expect(0).toBe(0));\n');
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("4-part sharding covers every sorted file and matches the single-run reference count", () => inFixture((dir) => {
  const files = discoverTestFiles(dir, "test");
  expect(files).toEqual(["test/a.test.ts", "test/b.test.ts", "test/c.test.ts", "test/d.test.ts", "test/e.test.ts"]);
  const shards = shardTestFiles(files, 4);
  expect(shards).toEqual([
    ["test/a.test.ts", "test/e.test.ts"],
    ["test/b.test.ts"],
    ["test/c.test.ts"],
    ["test/d.test.ts"],
  ]);

  const reference = countReferenceTests(dir, "test");
  expect(reference).toEqual({ files: 5, tests: 8 });

  const head = "c".repeat(40);
  const receipts: TestShardReceipt[] = [1, 2, 3, 4].map((part) =>
    runTestShard(part, 4, { cwd: dir, testDir: "test", head }),
  );
  const verified = verifyTestShards(receipts, reference, files, head);
  expect(verified.files).toBe(5);
  expect(verified.tests).toBe(8);
}));

test("removing one file from one part makes verification fail (gate goes red)", () => inFixture((dir) => {
  const files = discoverTestFiles(dir, "test");
  const reference = countReferenceTests(dir, "test");
  const head = "d".repeat(40);

  // Drop test/e.test.ts from the sharded list while keeping the real reference count
  const dropped = files.filter((file) => file !== "test/e.test.ts");
  const receipts: TestShardReceipt[] = [1, 2, 3, 4].map((part) =>
    runTestShard(part, 4, { cwd: dir, testDir: "test", filesOverride: dropped, head }),
  );

  // Fails against the full file list (missing file)
  expect(() => verifyTestShards(receipts, reference, files, head)).toThrow("Missing 1 test file(s)");
  // Even if someone also tampered with `allFiles`, the single-run reference count still catches it!
  expect(() => verifyTestShards(receipts, reference, dropped, head)).toThrow("Sharded file count (4) does not match single-run reference (5)");
}));

test("a test count mismatch against the single-run reference fails verification", () => inFixture((dir) => {
  const files = discoverTestFiles(dir, "test");
  const reference = countReferenceTests(dir, "test");
  const head = "e".repeat(40);
  const receipts: TestShardReceipt[] = [1, 2, 3, 4].map((part) =>
    runTestShard(part, 4, { cwd: dir, testDir: "test", head }),
  );
  const tampered: TestShardReceipt[] = receipts.map((r, i) => (i === 0 ? { ...r, tests: r.tests - 1 } : r));
  expect(() => verifyTestShards(tampered, reference, files, head)).toThrow("Sharded test count (7) does not match single-run reference (8)");
}));

test("countReferenceTests handles files with test.skip() alongside active tests", () => inFixture((dir) => {
  writeFileSync(
    join(dir, "test/f.test.ts"),
    'import { expect, test } from "bun:test"; test.skip("f_skip", () => {}); test("f_live", () => expect(1).toBe(1));\n',
  );
  const files = discoverTestFiles(dir, "test");
  const reference = countReferenceTests(dir, "test");
  expect(reference).toEqual({ files: 6, tests: 10 });
  const head = "f".repeat(40);
  const receipts: TestShardReceipt[] = [1, 2, 3, 4].map((part) =>
    runTestShard(part, 4, { cwd: dir, testDir: "test", head }),
  );
  const verified = verifyTestShards(receipts, reference, files, head);
  expect(verified.files).toBe(6);
  expect(verified.tests).toBe(10);
  expect(verified.skipped).toBe(1);
}));

test("countReferenceTests and sharded runs agree on describe.skip suites with beforeAll/afterAll hooks", () => inFixture((dir) => {
  writeFileSync(
    join(dir, "test/bench-like.test.ts"),
    [
      'import { afterAll, beforeAll, describe, expect, test } from "bun:test";',
      'describe.skip("skipped suite", () => {',
      "  beforeAll(() => {});",
      "  afterAll(() => {});",
      '  test("one", () => expect(1).toBe(1));',
      '  test("two", () => expect(2).toBe(2));',
      "});",
      "",
    ].join("\n"),
  );
  const files = discoverTestFiles(dir, "test");
  const reference = countReferenceTests(dir, "test");
  expect(reference).toEqual({ files: 6, tests: 10 });
  const head = "1".repeat(40);
  const receipts: TestShardReceipt[] = [1, 2, 3, 4].map((part) =>
    runTestShard(part, 4, { cwd: dir, testDir: "test", head }),
  );
  const verified = verifyTestShards(receipts, reference, files, head);
  expect(verified.files).toBe(6);
  expect(verified.tests).toBe(10);
  expect(verified.skipped).toBe(2);
}));
