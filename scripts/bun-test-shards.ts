#!/usr/bin/env bun
// scripts/bun-test-shards.ts
//
// Deterministic 4-part sharding for `bun test` with an exact-head file and test
// count check so no file or test can be silently dropped across shards.
//
// Subcommands:
//   list [--parts 4]                        Print sorted test files and shard sizes.
//   count                                   Count files & tests at HEAD without running tests.
//   run --part <i/n> --out <receipt.json>   Run shard i/n with JUnit reporting and write receipt.
//   verify --receipt <a.json> ...           Verify all parts against HEAD's reference count.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, relative, resolve } from "node:path";

const TEST_FILE_RE = /(?:^|[._])(?:test|spec)\.(?:ts|tsx|js|jsx|mts|mjs|cts|cjs)$/;
const NEVER_MATCH_PATTERN = "^__NEVER_MATCH_GATE_COUNT__$";
const REFERENCE_RE = /Searched\s+(\d+)\s+files?\s+\(skipping\s+(\d+)\s+tests?\)/;

export interface TestReferenceCount {
  files: number;
  tests: number;
}

export interface SuiteReport {
  file: string;
  tests: number;
  failures: number;
  skipped: number;
}

export interface JunitSummary {
  totalTests: number;
  failures: number;
  skipped: number;
  suites: SuiteReport[];
}

export interface TestShardReceipt {
  type: "bun-test-shard";
  head: string;
  part: number;
  parts: number;
  expectedFiles: string[];
  reportedFiles: string[];
  tests: number;
  failures: number;
  skipped: number;
  exitCode: number;
  seconds: number;
}

/** Recursively discover test files under `testDir`, sorted lexicographically as POSIX paths. */
export function discoverTestFiles(rootDir = process.cwd(), testDir = "test"): string[] {
  const absTest = resolve(rootDir, testDir);
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && TEST_FILE_RE.test(entry.name)) {
        out.push(relative(rootDir, full).split("\\").join(posix.sep));
      }
    }
  };
  walk(absTest);
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Deterministically partition a sorted file list into `parts` disjoint shards (round-robin). */
export function shardTestFiles(files: readonly string[], parts = 4): string[][] {
  if (!Number.isSafeInteger(parts) || parts < 1) {
    throw new Error(`Invalid shard count: ${parts}`);
  }
  const shards: string[][] = Array.from({ length: parts }, () => []);
  for (let i = 0; i < files.length; i++) {
    shards[i % parts]!.push(files[i]!);
  }
  return shards;
}

/**
 * Ask `bun test` at the current head how many files and tests exist without
 * executing any test body, using an unmatchable `--test-name-pattern` and
 * JUnit reporting (which records every file and its exact test count in one
 * pass, even when `test.skip()` entries are present).
 */
export function countReferenceTests(cwd = process.cwd(), target = "test"): TestReferenceCount {
  const discoveredFiles = discoverTestFiles(cwd, target);
  const scratch = mkdtempSync(join(tmpdir(), "bun-test-ref-"));
  const xmlPath = join(scratch, "ref.xml");
  try {
    const child = Bun.spawnSync(
      ["bun", "test", "--test-name-pattern", NEVER_MATCH_PATTERN, "--reporter=junit", `--reporter-outfile=${xmlPath}`, target],
      { cwd, stdout: "pipe", stderr: "pipe" },
    );
    const output = `${child.stdout.toString()}\n${child.stderr.toString()}`;
    if (/# Unhandled error\b|SyntaxError:|\b\d+\s+errors?\b/.test(output)) {
      throw new Error(`bun test failed to load all test files cleanly:\n${output.trim()}`);
    }
    const unexpectedErrorLine = output.split(/\r?\n/).find(
      (line) => /^error:\s/i.test(line.trim()) && !line.includes(`regex "${NEVER_MATCH_PATTERN}" matched 0 tests`),
    );
    if (unexpectedErrorLine) {
      throw new Error(`bun test reported an error while counting tests: ${unexpectedErrorLine.trim()}`);
    }

    const match = REFERENCE_RE.exec(output);
    if (child.exitCode !== 0 && !match) {
      throw new Error(`bun test reference count exited ${child.exitCode} without zero-match summary:\n${output.trim()}`);
    }

    if (existsSync(xmlPath)) {
      const xml = readFileSync(xmlPath, "utf8");
      if (xml.includes("<testsuites")) {
        if (/<(?:failure|error)\b/.test(xml)) {
          throw new Error("bun test reference JUnit XML contains load/test errors or failures");
        }
        const summary = parseJunitReport(xml);
        if (summary.failures > 0) {
          throw new Error(`bun test reference JUnit XML reported ${summary.failures} failure(s)`);
        }
        if (summary.suites.length !== discoveredFiles.length) {
          throw new Error(`bun test reference JUnit XML reported ${summary.suites.length} file(s), expected ${discoveredFiles.length}`);
        }
        if (summary.suites.length > 0 && summary.totalTests > 0) {
          return {
            files: summary.suites.length,
            tests: summary.totalTests,
          };
        }
      }
    }
    if (match) {
      const files = Number(match[1]);
      if (files !== discoveredFiles.length) {
        throw new Error(`bun test reference count searched ${files} file(s), expected ${discoveredFiles.length}`);
      }
      return {
        files,
        tests: Number(match[2]),
      };
    }
    throw new Error(`Could not parse bun test reference count from output:\n${output.trim()}`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Parse Bun's JUnit XML output (`--reporter=junit`) into per-file and total counts. */
export function parseJunitReport(xml: string): JunitSummary {
  const rootMatch = /<testsuites\b([^>]*)>/.exec(xml);
  if (!rootMatch) {
    throw new Error("Invalid JUnit XML: missing <testsuites> root element");
  }
  const attr = (attrs: string, name: string): string | undefined => {
    const m = new RegExp(`\\b${name}="([^"]*)"`).exec(attrs);
    return m?.[1];
  };
  const num = (attrs: string, name: string): number => {
    const raw = attr(attrs, name);
    const val = raw !== undefined ? Number(raw) : NaN;
    if (!Number.isFinite(val)) throw new Error(`Invalid JUnit XML: missing numeric attribute "${name}"`);
    return val;
  };
  const suites: SuiteReport[] = [];
  const suiteRe = /<testsuite\b([^>]*)>/g;
  let m: RegExpExecArray | null;
  while ((m = suiteRe.exec(xml)) !== null) {
    const attrs = m[1]!;
    const file = attr(attrs, "file") ?? attr(attrs, "name");
    if (!file) continue;
    // Top-level file suites have a path (e.g. test/...); nested describe suites
    // repeat the same file attribute or omit path separators. Keep only the
    // outermost suite per file (first occurrence in Bun's JUnit output).
    const normalized = file.split("\\").join(posix.sep);
    if (suites.some((s) => s.file === normalized)) continue;
    suites.push({
      file: normalized,
      tests: num(attrs, "tests"),
      failures: num(attrs, "failures"),
      skipped: num(attrs, "skipped"),
    });
  }
  return {
    totalTests: num(rootMatch[1]!, "tests"),
    failures: num(rootMatch[1]!, "failures"),
    skipped: num(rootMatch[1]!, "skipped"),
    suites,
  };
}

function currentHead(cwd: string): string {
  const res = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd, stdout: "pipe", stderr: "pipe" });
  const sha = res.exitCode === 0 ? res.stdout.toString().trim() : "";
  if (res.exitCode !== 0 || !/^[0-9a-f]{40}$/.test(sha)) {
    throw new Error(`Failed to resolve git HEAD in ${cwd}: ${res.stderr.toString().trim() || "not a valid 40-hex SHA"}`);
  }
  return sha;
}

/** Run shard `part`/`parts` with JUnit output and return its receipt. */
export function runTestShard(
  part: number,
  parts: number,
  options: { cwd?: string; testDir?: string; filesOverride?: readonly string[]; head?: string } = {},
): TestShardReceipt {
  const cwd = options.cwd ?? process.cwd();
  const testDir = options.testDir ?? "test";
  const allFiles = options.filesOverride ? [...options.filesOverride] : discoverTestFiles(cwd, testDir);
  const shardFiles = shardTestFiles(allFiles, parts)[part - 1] ?? [];
  const head = options.head ?? currentHead(cwd);

  if (shardFiles.length === 0) {
    return {
      type: "bun-test-shard",
      head,
      part,
      parts,
      expectedFiles: [],
      reportedFiles: [],
      tests: 0,
      failures: 0,
      skipped: 0,
      exitCode: 0,
      seconds: 0,
    };
  }

  const scratch = mkdtempSync(join(tmpdir(), "bun-test-shard-"));
  const xmlPath = join(scratch, `part-${part}.xml`);
  try {
    const t0 = Date.now();
    const child = Bun.spawnSync(
      ["bun", "test", "--reporter=junit", `--reporter-outfile=${xmlPath}`, ...shardFiles],
      { cwd, stdout: "pipe", stderr: "pipe" },
    );
    const seconds = Math.round((Date.now() - t0) / 1000);
    const xml = readFileSync(xmlPath, "utf8");
    const summary = parseJunitReport(xml);
    return {
      type: "bun-test-shard",
      head,
      part,
      parts,
      expectedFiles: shardFiles,
      reportedFiles: summary.suites.map((s) => s.file).sort(),
      tests: summary.totalTests,
      failures: summary.failures,
      skipped: summary.skipped,
      exitCode: child.exitCode ?? 1,
      seconds,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Verify that `receipts` form a complete, passing partition of `allFiles` whose
 * summed file and test counts equal `reference` from the same head.
 */
export function verifyTestShards(
  receipts: readonly TestShardReceipt[],
  reference: TestReferenceCount,
  allFiles: readonly string[],
  expectedHead: string,
): { files: number; tests: number; skipped: number; seconds: number } {
  if (!expectedHead || !/^[0-9a-f]{40}$/.test(expectedHead)) {
    throw new Error(`verifyTestShards requires a valid 40-hex expectedHead (got ${String(expectedHead)})`);
  }
  if (receipts.length === 0) throw new Error("No bun test shard receipts provided");
  const parts = receipts[0]!.parts;
  const head = expectedHead;
  if (!Number.isSafeInteger(parts) || parts < 1) throw new Error(`Invalid parts count: ${parts}`);
  if (receipts.length !== parts) {
    throw new Error(`Expected ${parts} bun test shard receipts, got ${receipts.length}`);
  }

  const seenParts = new Set<number>();
  const seenFiles = new Set<string>();
  let totalTests = 0;
  let totalSkipped = 0;
  let totalSeconds = 0;

  for (const r of receipts) {
    if (r.type !== "bun-test-shard") throw new Error("Invalid bun test shard receipt type");
    if (r.head !== head) throw new Error(`Shard ${r.part}/${r.parts} head ${r.head} does not match ${head}`);
    if (r.parts !== parts) throw new Error(`Shard ${r.part} reports parts=${r.parts}, expected ${parts}`);
    if (r.part < 1 || r.part > parts || seenParts.has(r.part)) {
      throw new Error(`Invalid or duplicate shard part ${r.part}/${parts}`);
    }
    seenParts.add(r.part);
    if (r.exitCode !== 0 || r.failures !== 0) {
      throw new Error(`Shard ${r.part}/${parts} failed (exit=${r.exitCode}, failures=${r.failures})`);
    }
    const reportedSet = new Set(r.reportedFiles);
    for (const file of r.expectedFiles) {
      if (!reportedSet.has(file)) {
        throw new Error(`Shard ${r.part}/${parts} did not report expected file: ${file}`);
      }
    }
    for (const file of r.reportedFiles) {
      if (seenFiles.has(file)) {
        throw new Error(`Duplicate test file across shards: ${file}`);
      }
      seenFiles.add(file);
    }
    totalTests += r.tests;
    totalSkipped += r.skipped;
    totalSeconds += r.seconds;
  }

  const missingFiles = allFiles.filter((file) => !seenFiles.has(file));
  if (missingFiles.length > 0) {
    throw new Error(`Missing ${missingFiles.length} test file(s) across shards: ${missingFiles.slice(0, 5).join(", ")}`);
  }
  const expectedSet = new Set(allFiles);
  const extraFiles = [...seenFiles].filter((file) => !expectedSet.has(file));
  if (extraFiles.length > 0) {
    throw new Error(`Unexpected test file(s) reported by shards: ${extraFiles.slice(0, 5).join(", ")}`);
  }
  if (seenFiles.size !== reference.files) {
    throw new Error(`Sharded file count (${seenFiles.size}) does not match single-run reference (${reference.files})`);
  }
  if (totalTests !== reference.tests) {
    throw new Error(`Sharded test count (${totalTests}) does not match single-run reference (${reference.tests})`);
  }

  return { files: seenFiles.size, tests: totalTests, skipped: totalSkipped, seconds: totalSeconds };
}

function parseFlags(argv: readonly string[]): Map<string, string[]> {
  const flags = new Map<string, string[]>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const val = argv[i + 1];
    if (val === undefined || val.startsWith("--")) {
      flags.set(key, [...(flags.get(key) ?? []), "true"]);
    } else {
      i++;
      flags.set(key, [...(flags.get(key) ?? []), val]);
    }
  }
  return flags;
}

if (import.meta.main) {
  const [cmd, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);
  try {
    if (cmd === "list") {
      const parts = Number(flags.get("parts")?.[0] ?? "4");
      const files = discoverTestFiles();
      const shards = shardTestFiles(files, parts);
      console.log(JSON.stringify({ total: files.length, parts, counts: shards.map((s) => s.length) }));
    } else if (cmd === "count") {
      const ref = countReferenceTests();
      console.log(JSON.stringify(ref));
    } else if (cmd === "run") {
      const spec = flags.get("part")?.[0] ?? "";
      const outPath = flags.get("out")?.[0];
      const m = /^(\d+)[/](\d+)$/.exec(spec);
      if (!m || !outPath) {
        console.error("Usage: bun scripts/bun-test-shards.ts run --part <i/n> --out <receipt.json>");
        process.exit(2);
      }
      const receipt = runTestShard(Number(m[1]), Number(m[2]));
      writeFileSync(outPath, `${JSON.stringify(receipt, null, 2)}\n`);
      console.log(`SHARD|${receipt.part}/${receipt.parts}|files=${receipt.reportedFiles.length}|tests=${receipt.tests}|failures=${receipt.failures}|${receipt.seconds}s`);
      process.exit(receipt.exitCode);
    } else if (cmd === "verify") {
      const paths = flags.get("receipt") ?? [];
      const receipts = paths.map((p) => JSON.parse(readFileSync(p, "utf8")) as TestShardReceipt);
      const allFiles = discoverTestFiles();
      const reference = countReferenceTests();
      const summary = verifyTestShards(receipts, reference, allFiles, currentHead(process.cwd()));
      console.log(`VERIFIED|files=${summary.files}/${reference.files}|tests=${summary.tests}/${reference.tests}|skipped=${summary.skipped}|${summary.seconds}s`);
    } else {
      console.error("Usage: bun scripts/bun-test-shards.ts <list|count|run|verify> ...");
      process.exit(2);
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
