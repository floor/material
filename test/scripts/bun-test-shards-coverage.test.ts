import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { countReferenceTests, discoverTestFiles, runTestShard, verifyTestShards } from "../../scripts/bun-test-shards";

// Adversarial coverage for scripts/bun-test-shards.ts:
// 1. discoverTestFiles must cover every test file `bun test` executes (dot-prefixed,
//    symlinked, mixed-case extension).
// 2. runTestShard must handle a non-empty shard that produces no JUnit XML (a zero-test
//    file, or a test that ends the process mid-run) without a raw ENOENT crash, and
//    verifyTestShards must accept a zero-test test file.

const SOURCE = 'import { expect, test } from "bun:test";\ntest("t", () => expect(1).toBe(1));\n';
const HEAD = "a".repeat(40);

function inScratch(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "bun-test-shards-coverage-"));
  try {
    mkdirSync(join(dir, "test"), { recursive: true });
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function write(dir: string, path: string, source: string): void {
  const full = join(dir, path);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, source);
}

function bunReportedFiles(dir: string): string[] {
  const xmlPath = join(dir, "reference-junit.xml");
  Bun.spawnSync(
    [process.execPath, "test", "--test-name-pattern", "^__NEVER_MATCH_COVERAGE_COUNT__$", "--reporter=junit", `--reporter-outfile=${xmlPath}`, "test"],
    { cwd: dir, stdout: "pipe", stderr: "pipe" },
  );
  const xml = readFileSync(xmlPath, "utf8");
  return [...xml.matchAll(/<testsuite\b[^>]*\bfile="([^"]+)"/g)].map((match) => match[1]!);
}

test("discoverTestFiles covers every test file bun test executes (dot-prefixed, symlinked, mixed-case)", () => {
  inScratch((dir) => {
    write(dir, "test/a.test.ts", SOURCE);
    write(dir, "test/.hidden.test.ts", SOURCE);
    write(dir, "test/UPPER.Test.ts", SOURCE);
    write(dir, "outside/real.test.ts", SOURCE);
    symlinkSync("../outside/real.test.ts", join(dir, "test/link.test.ts"));

    const reported = bunReportedFiles(dir).map((file) => realpathSync(file.startsWith("/") ? file : join(dir, file)));
    expect(reported.length).toBeGreaterThanOrEqual(3);

    const discovered = discoverTestFiles(dir, "test");
    const discoveredReal = new Set(discovered.map((file) => realpathSync(join(dir, file))));
    const missing = reported.filter((file) => !discoveredReal.has(file));
    expect(missing).toEqual([]);
  });
});

test("runTestShard handles a shard with a zero-test file and verifyTestShards accepts it", () => {
  inScratch((dir) => {
    write(dir, "test/a.test.ts", SOURCE);
    write(dir, "test/empty.test.ts", "");
    const files = discoverTestFiles(dir, "test");
    expect(files).toContain("test/empty.test.ts");
    const reference = countReferenceTests(dir, "test");
    const receipts = [1, 2, 3, 4].map((part) => {
      try {
        return runTestShard(part, 4, { cwd: dir, testDir: "test", head: HEAD });
      } catch (error) {
        throw new Error(`shard ${part}/4 crashed on a zero-test file: ${(error as Error).message.split("\n")[0]}`);
      }
    });
    expect(receipts.every((receipt) => receipt.exitCode === 0 && receipt.failures === 0)).toBe(true);
    expect(() => verifyTestShards(receipts, reference, files, HEAD)).not.toThrow();
  });
});

test("a test that ends the process mid-run never yields a raw ENOENT or a green verified run", () => {
  inScratch((dir) => {
    write(dir, "test/a.test.ts", 'import { expect, test } from "bun:test";\ntest("a1", () => expect(1).toBe(1));\ntest("a2", () => expect(2).toBe(2));\n');
    write(dir, "test/quit.test.ts", 'import { test } from "bun:test";\ntest("q", () => { process.exit(0); });\n');
    write(dir, "test/z.test.ts", SOURCE);
    const files = discoverTestFiles(dir, "test");
    const reference = countReferenceTests(dir, "test");
    const errors: Error[] = [];
    const receipts = [1, 2, 3, 4].flatMap((part) => {
      try {
        return [runTestShard(part, 4, { cwd: dir, testDir: "test", head: HEAD })];
      } catch (error) {
        errors.push(error as Error);
        return [];
      }
    });
    for (const error of errors) {
      expect((error as NodeJS.ErrnoException).code).not.toBe("ENOENT");
    }
    if (receipts.length === 4) {
      expect(() => verifyTestShards(receipts, reference, files, HEAD)).toThrow();
    }
  });
});
