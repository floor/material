#!/usr/bin/env bun
// scripts/bun-test-shards.ts
//
// Deterministic 4-part sharding for `bun test` with an exact-head file and test
// count check so no file or test can be silently dropped across shards.
// Bound shard operations require a full checkout and intentionally reject sparse checkouts.
// Trust boundary: bound shard receipts share the same local-generation trust as
// hand-generated gate logs — bound by HEAD, HEAD^{tree}, plan digest, and the
// test file inventory rather than cryptographic signing.
// Accidental drift only. Deliberate disguise via file mode, mid-run swaps or backslashes in names is out of scope.
//
// Subcommands:
//   list [--parts 4]                        Print sorted test files and shard sizes.
//   count                                   Count files & tests at HEAD without running tests.
//   run --part <i/n> --out <receipt.json>   Run shard i/n with JUnit reporting and write receipt.
//   verify --receipt <a.json> ...           Verify all parts against HEAD's reference count.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, relative, resolve } from "node:path";
import type { GuardPlan, RunRecord } from "./gate-log";
import { planDigest } from "./gate-run-evidence";

const TEST_FILE_RE = /(?:^|[._])(?:test|spec)\.(?:ts|tsx|js|jsx|mts|mjs|cts|cjs)$/i;
const NEVER_MATCH_PATTERN = "^__NEVER_MATCH_GATE_COUNT__$";
const REFERENCE_RE = /Searched\s+(\d+)\s+files?\s+\(skipping\s+(\d+)\s+tests?\)/;
const RAN_SUMMARY_RE = /Ran\s+(\d+)\s+tests?\s+across\s+(\d+)\s+files?\./;
const EXPECTED_SHARD_PARTS = 4;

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

export interface BoundTestShardStart {
  type: "start";
  head: string;
  /** Git tree hash (`HEAD^{tree}`) proving the clean checkout tree at `head`. */
  tree: string;
  base: string;
  digest: string;
  scope: "tests";
  part: number;
  parts: number;
  expectedFiles: string[];
}

export interface VerifiedBoundShards {
  files: number;
  tests: number;
  skipped: number;
  seconds: number;
  record: RunRecord;
}

// Bun skips hidden directories, but still discovers dot-prefixed test files.
const skipsTestDirectory = (name: string): boolean => name === "node_modules" || name.startsWith(".");

/** Recursively discover test files under `testDir`, sorted lexicographically as POSIX paths. */
export function discoverTestFiles(rootDir = process.cwd(), testDir = "test"): string[] {
  const absTest = resolve(rootDir, testDir);
  const out: string[] = [];
  const visitedDirs = new Set<string>();
  const walk = (dir: string): void => {
    let realDir: string;
    try {
      realDir = realpathSync(dir);
    } catch {
      return;
    }
    if (visitedDirs.has(realDir)) return;
    visitedDirs.add(realDir);
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules") continue;
      const full = join(dir, entry.name);
      let stat;
      try {
        stat = statSync(full);
      } catch {
        continue;
      }
      if (stat.isDirectory()) {
        if (skipsTestDirectory(entry.name)) continue;
        walk(full);
      } else if (stat.isFile() && TEST_FILE_RE.test(entry.name)) {
        out.push(relative(rootDir, full).split("\\").join(posix.sep));
      }
    }
  };
  walk(absTest);
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function toRealPath(cwd: string, file: string): string {
  const abs = file.startsWith("/") ? file : resolve(cwd, file);
  return realpathSync(abs);
}

function extractBunOutputFiles(output: string, cwd: string): string[] {
  const found: string[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.endsWith(":") || line.length < 2) continue;
    const candidate = line.slice(0, -1);
    const abs = candidate.startsWith("/") ? candidate : resolve(cwd, candidate);
    if (existsSync(abs)) {
      found.push(candidate.split("\\").join(posix.sep));
    }
  }
  return found;
}

function isZeroTestFile(cwd: string, file: string, outputFilesReal: ReadonlySet<string>): boolean {
  const real = toRealPath(cwd, file);
  if (outputFilesReal.has(real)) return true;
  const probe = Bun.spawnSync(
    ["bun", "test", "--test-name-pattern", NEVER_MATCH_PATTERN, file],
    { cwd, stdout: "pipe", stderr: "pipe" },
  );
  const out = `${probe.stdout.toString()}\n${probe.stderr.toString()}`;
  const ranZero = RAN_SUMMARY_RE.exec(out);
  return probe.exitCode === 0 && ranZero !== null && Number(ranZero[1]) === 0 && Number(ranZero[2]) === 1;
}

function assertFileSetsMatch(
  cwd: string,
  discoveredFiles: readonly string[],
  suiteFiles: readonly string[],
  outputFilesReal: ReadonlySet<string>,
): void {
  const discoveredByReal = new Map<string, string>();
  for (const file of discoveredFiles) {
    discoveredByReal.set(toRealPath(cwd, file), file);
  }
  const suiteByReal = new Map<string, string>();
  for (const file of suiteFiles) {
    suiteByReal.set(toRealPath(cwd, file), file);
  }
  const missedByDiscovery: string[] = [];
  for (const [real, file] of suiteByReal) {
    if (!discoveredByReal.has(real)) missedByDiscovery.push(file);
  }
  const zeroTestFiles: string[] = [];
  const extraInDiscovery: string[] = [];
  for (const [real, file] of discoveredByReal) {
    if (suiteByReal.has(real)) continue;
    if (isZeroTestFile(cwd, file, outputFilesReal)) zeroTestFiles.push(file);
    else extraInDiscovery.push(file);
  }
  if (zeroTestFiles.length > 0) {
    throw new Error(`Test file(s) without tests: ${zeroTestFiles.join(", ")}`);
  }
  if (missedByDiscovery.length > 0 || extraInDiscovery.length > 0) {
    const parts: string[] = [];
    if (missedByDiscovery.length > 0) {
      parts.push(`missed by discoverTestFiles: ${missedByDiscovery.slice(0, 5).join(", ")}`);
    }
    if (extraInDiscovery.length > 0) {
      parts.push(`not discovered by bun test: ${extraInDiscovery.slice(0, 5).join(", ")}`);
    }
    throw new Error(`discoverTestFiles disagrees with bun test file list (${parts.join("; ")})`);
  }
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
      ["bun", "test", "--isolate", "--test-name-pattern", NEVER_MATCH_PATTERN, "--reporter=junit", `--reporter-outfile=${xmlPath}`, target],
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

    const outputFilesReal = new Set(extractBunOutputFiles(output, cwd).map((f) => toRealPath(cwd, f)));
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
        const zeroSuites = summary.suites.filter((s) => s.tests === 0).map((s) => s.file);
        if (zeroSuites.length > 0) {
          throw new Error(`Test file(s) without tests: ${zeroSuites.join(", ")}`);
        }
        const suiteFiles = summary.suites.map((s) => s.file);
        assertFileSetsMatch(cwd, discoveredFiles, suiteFiles, outputFilesReal);
        // Sum deduplicated per-file outermost suites rather than <testsuites tests="...">:
        // under `--isolate`, Bun 1.4.5's directory scan visits symlinked test files twice,
        // whereas sharded runs pass each discovered file once.
        const uniqueTests = summary.suites.reduce((sum, s) => sum + s.tests, 0);
        return {
          files: discoveredFiles.length,
          tests: uniqueTests,
        };
      }
    }
    if (match) {
      assertFileSetsMatch(cwd, discoveredFiles, [], outputFilesReal);
      return {
        files: discoveredFiles.length,
        tests: Number(match[2]),
      };
    }
    const ranZero = RAN_SUMMARY_RE.exec(output);
    if (child.exitCode === 0 && ranZero && Number(ranZero[1]) === 0) {
      assertFileSetsMatch(cwd, discoveredFiles, [], outputFilesReal);
      return {
        files: discoveredFiles.length,
        tests: 0,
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
  // Bun 1.4.5's JUnit reporter emits synthetic `<testcase name="(unnamed)" ...>`
  // placeholders (with no `line=` attribute) for skipped beforeAll/afterAll hooks
  // inside `describe.skip(...)` during real runs, while omitting them under
  // `--test-name-pattern`. Exclude those hook placeholders from per-file and
  // total counts so sharded runs and the reference count measure the exact same
  // set of real tests.
  const unnamedByFile = new Map<string, number>();
  let totalUnnamedHooks = 0;
  for (const tc of xml.matchAll(/<testcase\b([^>]*)>/g)) {
    const attrs = tc[1]!;
    if (attr(attrs, "name") !== "(unnamed)" || attr(attrs, "line") !== undefined) continue;
    totalUnnamedHooks++;
    const file = attr(attrs, "file");
    if (file) {
      const normalized = file.split("\\").join(posix.sep);
      unnamedByFile.set(normalized, (unnamedByFile.get(normalized) ?? 0) + 1);
    }
  }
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
    const unnamed = unnamedByFile.get(normalized) ?? 0;
    suites.push({
      file: normalized,
      tests: Math.max(0, num(attrs, "tests") - unnamed),
      failures: num(attrs, "failures"),
      skipped: Math.max(0, num(attrs, "skipped") - unnamed),
    });
  }
  return {
    totalTests: Math.max(0, num(rootMatch[1]!, "tests") - totalUnnamedHooks),
    failures: num(rootMatch[1]!, "failures"),
    skipped: Math.max(0, num(rootMatch[1]!, "skipped") - totalUnnamedHooks),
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
  const head = options.head ?? currentHead(cwd);
  if (!options.filesOverride) {
    // Compare discoverTestFiles against bun's own file list up front so any
    // mismatch fails the run itself, not only the later verify step.
    countReferenceTests(cwd, testDir);
  }
  const shardFiles = shardTestFiles(allFiles, parts)[part - 1] ?? [];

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
      ["bun", "test", "--isolate", "--reporter=junit", `--reporter-outfile=${xmlPath}`, ...shardFiles],
      { cwd, stdout: "pipe", stderr: "pipe" },
    );
    const seconds = Math.round((Date.now() - t0) / 1000);
    const output = `${child.stdout.toString()}\n${child.stderr.toString()}`;
    const ranMatch = RAN_SUMMARY_RE.exec(output);

    if (!existsSync(xmlPath)) {
      if (child.exitCode === 0 && ranMatch && Number(ranMatch[1]) === 0) {
        throw new Error(`Shard ${part}/${parts}: test file(s) without tests: ${shardFiles.join(", ")}`);
      }
      throw new Error(
        `Shard ${part}/${parts} produced no JUnit XML report (exit=${child.exitCode ?? "null"}) for file(s): ${shardFiles.join(", ")}`,
      );
    }

    if (!ranMatch) {
      throw new Error(
        `Shard ${part}/${parts} exited without a completion summary (exit=${child.exitCode ?? "null"}) for file(s): ${shardFiles.join(", ")}`,
      );
    }

    const xml = readFileSync(xmlPath, "utf8");
    const summary = parseJunitReport(xml);
    const reportedByReal = new Set(summary.suites.filter((s) => s.tests > 0).map((s) => toRealPath(cwd, s.file)));
    const reportedFiles = [...summary.suites.map((s) => s.file)];
    // Map symlinked/canonicalized XML file paths back to the shard's expected paths.
    const normalizedReported: string[] = [];
    const expectedByReal = new Map(shardFiles.map((f) => [toRealPath(cwd, f), f]));
    for (const file of reportedFiles) {
      const mapped = expectedByReal.get(toRealPath(cwd, file)) ?? file;
      if (!normalizedReported.includes(mapped)) normalizedReported.push(mapped);
    }
    if (child.exitCode === 0 && Number(ranMatch[2]) === shardFiles.length) {
      const zeroTestFiles = shardFiles.filter((file) => !reportedByReal.has(toRealPath(cwd, file)));
      if (zeroTestFiles.length > 0) {
        throw new Error(`Shard ${part}/${parts}: test file(s) without tests: ${zeroTestFiles.join(", ")}`);
      }
    }
    return {
      type: "bun-test-shard",
      head,
      part,
      parts,
      expectedFiles: shardFiles,
      reportedFiles: normalizedReported.sort(),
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
  if (parts !== EXPECTED_SHARD_PARTS) {
    throw new Error(`Expected ${EXPECTED_SHARD_PARTS} bun test shard parts, got ${parts}`);
  }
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Check the discovered files against the commit tree, independently of the Git index. */
function assertTestFilesAtTree(cwd: string, tree: string): void {
  const listed = Bun.spawnSync(["git", "ls-tree", "-r", "-z", tree, "--", "test/"], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (listed.exitCode !== 0) {
    throw new Error(`Failed to list test files in the plan tree: ${listed.stderr.toString().trim()}`);
  }
  const expected = new Map<string, string>();
  for (const entry of listed.stdout.toString().split("\0")) {
    if (!entry) continue;
    const separator = entry.indexOf("\t");
    const [, type, hash] = entry.slice(0, separator).split(" ");
    const path = entry.slice(separator + 1);
    const segments = path.split("/");
    if (type !== "blob" || !hash || !TEST_FILE_RE.test(segments.pop() ?? "") || segments.some(skipsTestDirectory)) continue;
    expected.set(path, hash);
  }

  const paths = discoverTestFiles(cwd);
  const discovered = new Set(paths);
  for (const path of paths) {
    if (!expected.has(path)) throw new Error(`Unexpected unit-shard test file absent from HEAD: ${path}`);
  }
  for (const path of expected.keys()) {
    if (!discovered.has(path)) throw new Error(`Missing unit-shard test file from HEAD: ${path}`);
  }
  if (paths.length === 0) return;

  // Git accepts C-style quoted lines here, including names with line breaks.
  const quotedPaths = paths.map(path => `"${path.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n").replaceAll("\r", "\\r")}"`);
  const hashed = spawnSync("git", ["hash-object", "--no-filters", "--stdin-paths"], {
    cwd,
    input: `${quotedPaths.join("\n")}\n`,
    encoding: "utf8",
  });
  const hashes = (hashed.stdout ?? "").trimEnd().split("\n");
  if (hashed.status !== 0 || hashes.length !== paths.length) {
    throw new Error(`Failed to hash unit-shard test files: ${(hashed.stderr ?? "").trim() || "invalid hash list"}`);
  }
  for (const [index, path] of paths.entries()) {
    if (hashes[index] !== expected.get(path)) throw new Error(`Unit-shard test file differs from HEAD: ${path}`);
  }
}

/**
 * Assert that `cwd` is checked out at `expectedHead` with a completely clean
 * working tree (no modified, deleted, staged, or untracked files — ignoring
 * only a symlinked `node_modules` worktree link). Also verify the discovered
 * test file set and contents against the commit tree. Return `HEAD^{tree}`.
 */
export function assertCleanCheckoutAtHead(cwd: string, expectedHead: string): string {
  if (!/^[0-9a-f]{40}$/.test(expectedHead)) {
    throw new Error(`Expected a 40-hex commit SHA, got ${String(expectedHead)}`);
  }
  const actualHead = currentHead(cwd);
  if (actualHead !== expectedHead) {
    throw new Error(`Unit-shard checkout HEAD ${actualHead} does not match plan head ${expectedHead}`);
  }
  const treeRes = Bun.spawnSync(["git", "rev-parse", "HEAD^{tree}"], { cwd, stdout: "pipe", stderr: "pipe" });
  const tree = treeRes.exitCode === 0 ? treeRes.stdout.toString().trim() : "";
  if (treeRes.exitCode !== 0 || !/^[0-9a-f]{40}$/.test(tree)) {
    throw new Error(`Failed to resolve git HEAD^{tree} in ${cwd}: ${treeRes.stderr.toString().trim() || "invalid tree SHA"}`);
  }
  const statusRes = Bun.spawnSync(["git", "status", "--porcelain=v1", "--untracked-files=all"], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (statusRes.exitCode !== 0) {
    throw new Error(`Failed to inspect git working tree in ${cwd}: ${statusRes.stderr.toString().trim()}`);
  }
  const dirty = statusRes.stdout
    .toString()
    .split(/\r?\n/)
    .filter((line) => line.length > 0)
    .filter((line) => {
      if (line === "?? node_modules") {
        try {
          return !lstatSync(join(cwd, "node_modules")).isSymbolicLink();
        } catch {
          return true;
        }
      }
      return true;
    });
  if (dirty.length > 0) {
    throw new Error(
      `Refusing unit-shard operation on a dirty working tree (${dirty.length} path(s), e.g. ${dirty.slice(0, 3).join(", ")})`,
    );
  }
  assertTestFilesAtTree(cwd, tree);

  // Index flags can hide edits outside the test inventory, including helpers.
  const index = Bun.spawnSync(["git", "ls-files", "-v", "-z"], { cwd, stdout: "pipe", stderr: "pipe" });
  if (index.exitCode !== 0) {
    throw new Error(`Failed to inspect Git index flags: ${index.stderr.toString().trim()}`);
  }
  const flagged = index.stdout.toString().split("\0").find(entry => /^[a-zS] /.test(entry));
  if (flagged) {
    const flag = flagged[0]?.toUpperCase() === "S" ? "skip-worktree" : "assume-unchanged";
    throw new Error(`Refusing unit-shard operation with ${flag} on ${flagged.slice(2)}`);
  }

  const ignored = Bun.spawnSync(["git", "ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--", "test/"], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (ignored.exitCode !== 0) {
    throw new Error(`Failed to list ignored files under test/: ${ignored.stderr.toString().trim()}`);
  }
  if (ignored.stdout.length > 0) {
    const [path] = ignored.stdout.toString().split("\0");
    throw new Error(`Refusing unit-shard operation with an ignored file under test/: ${path}`);
  }
  return tree;
}

/**
 * Write a bound JSONL unit-shard receipt tied to `plan` (`head`, `tree`,
 * `base`, `planDigest(plan)`, `expectedFiles`, and `end.count`), matching the
 * evidence envelope enforced by `scripts/gate-run-evidence.ts`.
 */
export function writeBoundTestShard(
  outPath: string,
  plan: GuardPlan,
  receipt: TestShardReceipt,
  tree: string,
): void {
  if (receipt.head !== plan.head) {
    throw new Error(`Unit shard receipt head ${receipt.head} does not match plan head ${plan.head}`);
  }
  if (!/^[0-9a-f]{40}$/.test(tree)) {
    throw new Error(`Unit shard receipt requires a valid 40-hex HEAD^{tree} hash (got ${String(tree)})`);
  }
  const start: BoundTestShardStart = {
    type: "start",
    head: plan.head,
    tree,
    base: plan.base,
    digest: planDigest(plan),
    scope: "tests",
    part: receipt.part,
    parts: receipt.parts,
    expectedFiles: [...receipt.expectedFiles],
  };
  const end = { type: "end", count: 1 };
  writeFileSync(
    outPath,
    `${JSON.stringify(start)}\n${JSON.stringify(receipt)}\n${JSON.stringify(end)}\n`,
    { flag: "wx" },
  );
}

/**
 * Read and verify all 4 bound JSONL unit-shard receipts against `plan`
 * (`head`, `expectedTree`, `base`, `planDigest(plan)`, `expectedFiles`, and
 * `end.count`) and against HEAD's exact `reference` counts and `allFiles`
 * inventory.
 */
export function readBoundTestShards(
  paths: readonly string[],
  plan: GuardPlan,
  reference: TestReferenceCount,
  allFiles: readonly string[],
  expectedTree: string,
): VerifiedBoundShards {
  if (!/^[0-9a-f]{40}$/.test(expectedTree)) {
    throw new Error(`readBoundTestShards requires a valid 40-hex expectedTree (got ${String(expectedTree)})`);
  }
  if (paths.length === 0) throw new Error("No bound unit-shard receipt files provided");
  const digest = planDigest(plan);
  const expectedShards = shardTestFiles(allFiles, EXPECTED_SHARD_PARTS);
  const receipts: TestShardReceipt[] = [];

  for (const path of paths) {
    const raw = readFileSync(path, "utf8").trimEnd();
    const lines = raw ? raw.split(/\r?\n/) : [];
    if (lines.length < 3) {
      throw new Error(`${path}: bound unit-shard receipt must contain start, receipt, and end lines`);
    }
    let start: unknown;
    let end: unknown;
    let bodyLines: unknown[];
    try {
      start = JSON.parse(lines[0]!);
      end = JSON.parse(lines.at(-1)!);
      bodyLines = lines.slice(1, -1).map((line) => JSON.parse(line));
    } catch (error) {
      throw new Error(`${path}: invalid JSON in bound unit-shard receipt`, { cause: error });
    }
    if (!isPlainObject(start) || start.type !== "start") {
      throw new Error(`${path}: missing bound unit-shard start header`);
    }
    if (start.head !== plan.head) {
      throw new Error(`${path}: unit-shard head ${String(start.head)} does not match plan head ${plan.head}`);
    }
    if (start.tree !== expectedTree) {
      throw new Error(`${path}: unit-shard tree ${String(start.tree)} does not match HEAD^{tree} ${expectedTree}`);
    }
    if (start.base !== plan.base) {
      throw new Error(`${path}: unit-shard base ${String(start.base)} does not match plan base ${plan.base}`);
    }
    if (start.digest !== digest) {
      throw new Error(`${path}: unit-shard plan digest does not match`);
    }
    if (start.scope !== "tests") {
      throw new Error(`${path}: unit-shard scope must be "tests" (got ${String(start.scope)})`);
    }
    if (
      typeof start.part !== "number"
      || typeof start.parts !== "number"
      || !Number.isSafeInteger(start.part)
      || !Number.isSafeInteger(start.parts)
      || start.parts !== EXPECTED_SHARD_PARTS
      || start.part < 1
      || start.part > start.parts
    ) {
      throw new Error(`${path}: invalid unit-shard part ${String(start.part)}/${String(start.parts)}`);
    }
    if (!Array.isArray(start.expectedFiles)) {
      throw new Error(`${path}: missing unit-shard expectedFiles inventory`);
    }
    const plannedFiles = expectedShards[start.part - 1] ?? [];
    if (JSON.stringify(start.expectedFiles) !== JSON.stringify(plannedFiles)) {
      throw new Error(`${path}: unit-shard ${start.part}/${start.parts} expectedFiles does not match deterministic partition`);
    }
    if (!isPlainObject(end) || end.type !== "end") {
      throw new Error(`${path}: missing bound unit-shard end marker`);
    }
    if (end.count !== bodyLines.length || bodyLines.length !== 1) {
      throw new Error(`${path}: unit-shard end count (${String(end.count)}) does not match record count (${bodyLines.length})`);
    }
    const rec = bodyLines[0];
    if (!isPlainObject(rec) || rec.type !== "bun-test-shard") {
      throw new Error(`${path}: invalid unit-shard receipt record`);
    }
    const receipt = rec as unknown as TestShardReceipt;
    if (receipt.head !== start.head || receipt.part !== start.part || receipt.parts !== start.parts) {
      throw new Error(`${path}: unit-shard receipt metadata disagrees with start header`);
    }
    if (JSON.stringify(receipt.expectedFiles) !== JSON.stringify(start.expectedFiles)) {
      throw new Error(`${path}: unit-shard receipt expectedFiles disagrees with start header`);
    }
    receipts.push(receipt);
  }

  const verified = verifyTestShards(receipts, reference, allFiles, plan.head);
  return {
    ...verified,
    record: {
      command: "bun test --isolate",
      exitCode: 0,
      seconds: verified.seconds,
      gate: "tests",
    },
  };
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
