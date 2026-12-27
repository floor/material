import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { countReferenceTests, discoverTestFiles, runTestShard, verifyTestShards } from "../../scripts/bun-test-shards";

// Adversarial coverage for scripts/bun-test-shards.ts:
// 1. discoverTestFiles matches exactly what `bun test` itself discovers: covers
//    dot-prefixed test files, symlinked files, and mixed-case extensions while
//    skipping hidden directories (`test/.hidden/`) just as `bun test` does.
// 2. A test file without tests fails RED naming that file (no silent pass, no
//    raw ENOENT crash).
// 3. A test that ends the process mid-run never yields a raw ENOENT or a green
//    verified run.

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

test("discoverTestFiles matches exactly what bun test discovers (includes dot-prefixed, symlinked, mixed-case; skips hidden dirs)", () => {
  inScratch((dir) => {
    write(dir, "test/a.test.ts", SOURCE);
    write(dir, "test/.hidden.test.ts", SOURCE);
    write(dir, "test/.hidden/ignored.test.ts", SOURCE);
    write(dir, "test/sub/.dotdir/deep.test.ts", SOURCE);
    write(dir, "test/UPPER.Test.ts", SOURCE);
    write(dir, "outside/real.test.ts", SOURCE);
    symlinkSync("../outside/real.test.ts", join(dir, "test/link.test.ts"));

    const reported = bunReportedFiles(dir).map((file) => realpathSync(file.startsWith("/") ? file : join(dir, file)));
    expect(reported.length).toBe(4);

    const discovered = discoverTestFiles(dir, "test");
    expect(discovered).not.toContain("test/.hidden/ignored.test.ts");
    expect(discovered).not.toContain("test/sub/.dotdir/deep.test.ts");
    const discoveredReal = new Set(discovered.map((file) => realpathSync(join(dir, file))));
    const reportedReal = new Set(reported);
    expect([...discoveredReal].sort()).toEqual([...reportedReal].sort());

    const reference = countReferenceTests(dir, "test");
    expect(reference).toEqual({ files: 4, tests: 4 });
  });
});

test("a test file without tests fails RED with its filename (no raw ENOENT)", () => {
  inScratch((dir) => {
    write(dir, "test/a.test.ts", SOURCE);
    write(dir, "test/empty.test.ts", "");
    const files = discoverTestFiles(dir, "test");
    expect(files).toContain("test/empty.test.ts");

    expect(() => countReferenceTests(dir, "test")).toThrow(/without tests.*test\/empty\.test\.ts/);
    expect(() => runTestShard(1, 4, { cwd: dir, testDir: "test", head: HEAD })).toThrow(
      /without tests.*test\/empty\.test\.ts/,
    );
    try {
      runTestShard(1, 1, { cwd: dir, testDir: "test", filesOverride: ["test/empty.test.ts"], head: HEAD });
      throw new Error("expected runTestShard to fail on a zero-test shard");
    } catch (error) {
      expect((error as NodeJS.ErrnoException).code).not.toBe("ENOENT");
      expect((error as Error).message).toMatch(/without tests.*test\/empty\.test\.ts/);
    }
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
