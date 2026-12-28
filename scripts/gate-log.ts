#!/usr/bin/env bun
// scripts/gate-log.ts
//
// Generate and verify `<!-- material-gate-log v1 -->` comments directly from
// `scripts/guard-checks.ts --json` so no selected check can be dropped or
// retyped.
//
// Subcommands:
//   run    Execute jobs from a guard-checks --json plan and record actual
//          command or Playwright unit results as JSONL.
//   render Build a v1 gate-log comment from a guard-checks --json plan plus
//          one or more recorded JSONL run files (never hand-typed results).
//   verify Parse a posted gate-log comment with merge-evidence's parseGateLog
//          and assert that every pick from the base branch's guard-checks.ts
//          (and every GROUPS check on a minor release) is covered verbatim.
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { pack, packBySeconds, runUnit, unitFailed, type Timings } from "../browser-checks/timings";
import type { BrowserSpec } from "./browser-check-command";
import { assertCleanCheckoutAtHead, countReferenceTests, discoverTestFiles, readBoundTestShards, runTestShard, writeBoundTestShard } from "./bun-test-shards";
import { browserShardForCheck, declaredEnginesOfCheck, enginesForBrowserCheck, GROUPS, selectionRequiresFullGroups } from "./ci-checks";
import { parseCheckManifest } from "./ci-check-manifests";
import { formatCheckCommand, normalizeExpectedCommand } from "./ci-check-plan";
import { jobAttemptProblem, jobCoverageProblem, type JobSummary } from "./main-ci-proof";
import { noBrowserUnitsResult, planBrowserChecks, withBrowserSpecs, type BrowserGatePlan, type BrowserGateUnit } from "./gate-browser-plan";
import { planDigest, readRunEvidence, RUN_SCOPES, verifyStaticBuildReceipt, type LanePacking, type RunItem, type RunMode, type RunScope, type RunStart } from "./gate-run-evidence";
import { laneOfChangedFiles, parseGateLog, resolveThemeCorePaths, type MergeEvidenceRules, type ParsedGateLog } from "./merge-evidence";
import { PACKAGE_CHECKS } from "./package-job-checks";

export type GateKind = "repro" | "static" | "tests" | "build" | "package" | "browser" | "extra";

export interface GuardJob {
  check: string;
  command: string;
  engine: string | null;
  /** All engines executed by a single multi-engine command (e.g. `matrix:check`), so one row still requires all of them on `Engines:`. */
  engines?: readonly string[];
  specs?: BrowserSpec[];
}

export interface GuardPlan {
  base: string;
  head: string;
  jobs: GuardJob[];
}

export interface GuardComparisonRef {
  base: string;
  branch: string;
  head: string;
}

export interface RunRecord {
  command: string;
  exitCode: number;
  seconds: number;
  gate?: GateKind;
  firstStderrLine?: string;
  /** Engines declared by the check's group in GROUPS (never invented from the plan). */
  declaredEngines?: string[];
  /** One planned unit, or null when every selected engine has no applicable unit. */
  planner?: { head: string; unit: string | null };
}

export interface FullCiVerification {
  ok: boolean;
  reason?: string;
  /** True when the run or a read is still in progress/transient and should wait rather than refuse. */
  pending?: boolean;
  /** Jobs of the verified run; required to prove each `n/a: covered by Full CI` row. */
  jobs?: readonly JobSummary[];
  /** Attempt whose job list was verified. */
  runAttempt?: number;
}

export type FullCiChecker = (runId: string, head: string) => FullCiVerification;

/** The head's `scripts/ci-checks.ts` and `scripts/ci-checks/*.json` texts, read as data only. */
export interface HeadCiFiles {
  ciChecksSource: string;
  manifests: Readonly<Record<string, string>>;
}

export interface HeadCiShardResult {
  ok: boolean;
  shardByCheck?: ReadonlyMap<string, string>;
  reason?: string;
}

interface CiSourceToken {
  kind: "ident" | "punct" | "string" | "number" | "template";
  value: string;
}

function tokenizeCiSource(source: string): CiSourceToken[] | null {
  const tokens: CiSourceToken[] = [];
  const length = source.length;
  let index = 0;
  const skipString = (quote: string): { value: string } | null => {
    index++;
    let value = "";
    while (index < length) {
      const ch = source[index]!;
      if (ch === quote) {
        index++;
        return { value };
      }
      if (ch === "\n" || ch === "\r") return null;
      if (ch === "\\") {
        index++;
        if (index >= length) return null;
        const escaped = source[index]!;
        index++;
        if (escaped === "n") value += "\n";
        else if (escaped === "r") value += "\r";
        else if (escaped === "t") value += "\t";
        else if (escaped === "b") value += "\b";
        else if (escaped === "f") value += "\f";
        else if (escaped === "v") value += "\v";
        else if (escaped === "0") value += "\0";
        else if (escaped === "x") {
          const hex = source.slice(index, index + 2);
          if (!/^[0-9a-fA-F]{2}$/.test(hex)) return null;
          value += String.fromCharCode(Number.parseInt(hex, 16));
          index += 2;
        } else if (escaped === "u") {
          const braced = source[index] === "{";
          const end = braced ? source.indexOf("}", index) : index + 4;
          const hex = braced ? source.slice(index + 1, end) : source.slice(index, index + 4);
          if (end < 0 || !/^[0-9a-fA-F]+$/.test(hex) || (!braced && hex.length !== 4)) return null;
          value += String.fromCodePoint(Number.parseInt(hex, 16));
          index = braced ? end + 1 : index + 4;
        } else if (escaped === "\r") {
          if (source[index] === "\n") index++;
        } else if (escaped === "\n") {
          // line continuation
        } else {
          value += escaped;
        }
        continue;
      }
      value += ch;
      index++;
    }
    return null;
  };
  const skipTemplate = (): boolean => {
    if (source[index] !== "`") return false;
    index++;
    while (index < length) {
      const ch = source[index]!;
      if (ch === "\\") {
        index += 2;
        continue;
      }
      if (ch === "`") {
        index++;
        return true;
      }
      if (ch === "$" && source[index + 1] === "{") {
        index += 2;
        let depth = 1;
        while (index < length && depth > 0) {
          const inner = source[index]!;
          if (inner === "'" || inner === '"') {
            if (!skipString(inner)) return false;
            continue;
          }
          if (inner === "`") {
            if (!skipTemplate()) return false;
            continue;
          }
          if (inner === "/" && source[index + 1] === "/") {
            index += 2;
            while (index < length && source[index] !== "\n") index++;
            continue;
          }
          if (inner === "/" && source[index + 1] === "*") {
            index += 2;
            const end = source.indexOf("*/", index);
            if (end < 0) return false;
            index = end + 2;
            continue;
          }
          if (inner === "{") depth++;
          else if (inner === "}") depth--;
          index++;
        }
        if (depth !== 0) return false;
        continue;
      }
      index++;
    }
    return false;
  };
  const regexAllowed = (): boolean => {
    const prev = tokens.at(-1);
    if (!prev) return true;
    if (prev.kind === "ident") {
      return new Set(["return", "typeof", "case", "in", "of", "new", "delete", "void", "throw", "yield", "await", "else", "do"]).has(prev.value);
    }
    if (prev.kind === "punct") return "([{:;,=!?&|+-*%^~<>".includes(prev.value);
    return false;
  };
  while (index < length) {
    const ch = source[index]!;
    if (/\s/.test(ch)) {
      index++;
      continue;
    }
    if (ch === "/" && source[index + 1] === "/") {
      index += 2;
      while (index < length && source[index] !== "\n") index++;
      continue;
    }
    if (ch === "/" && source[index + 1] === "*") {
      index += 2;
      const end = source.indexOf("*/", index);
      if (end < 0) return null;
      index = end + 2;
      continue;
    }
    if (ch === "/" && regexAllowed()) {
      index++;
      let inClass = false;
      while (index < length) {
        const c = source[index]!;
        if (c === "\\") {
          index += 2;
          continue;
        }
        if (c === "\n" || c === "\r") return null;
        if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) {
          index++;
          while (index < length && /[a-z]/i.test(source[index]!)) index++;
          break;
        }
        index++;
      }
      tokens.push({ kind: "punct", value: "/regex/" });
      continue;
    }
    if (ch === "'" || ch === '"') {
      const parsed = skipString(ch);
      if (!parsed) return null;
      tokens.push({ kind: "string", value: parsed.value });
      continue;
    }
    if (ch === "`") {
      if (!skipTemplate()) return null;
      tokens.push({ kind: "template", value: "" });
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const start = index;
      index++;
      while (index < length && /[A-Za-z0-9_$]/.test(source[index]!)) index++;
      tokens.push({ kind: "ident", value: source.slice(start, index) });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(source[index + 1] ?? ""))) {
      const match = /^(?:0[xX][0-9a-fA-F]+|0[oO][0-7]+|0[bB][01]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(source.slice(index));
      if (!match) return null;
      tokens.push({ kind: "number", value: match[0] });
      index += match[0].length;
      continue;
    }
    tokens.push({ kind: "punct", value: ch });
    index++;
  }
  return tokens;
}

function parseCiLiteral(tokens: readonly CiSourceToken[], start: number): { value: unknown; next: number } | null {
  const token = tokens[start];
  if (!token) return null;
  if (token.kind === "string") return { value: token.value, next: start + 1 };
  if (token.kind === "number") {
    const value = Number(token.value);
    return Number.isFinite(value) ? { value, next: start + 1 } : null;
  }
  if (token.kind === "ident") {
    if (token.value === "true") return { value: true, next: start + 1 };
    if (token.value === "false") return { value: false, next: start + 1 };
    if (token.value === "null") return { value: null, next: start + 1 };
    return null;
  }
  if (token.kind !== "punct") return null;
  if (token.value === "[") {
    const out: unknown[] = [];
    let cursor = start + 1;
    for (;;) {
      const next = tokens[cursor];
      if (next?.kind === "punct" && next.value === "]") return { value: out, next: cursor + 1 };
      const item = parseCiLiteral(tokens, cursor);
      if (!item) return null;
      out.push(item.value);
      cursor = item.next;
      if (tokens[cursor]?.kind === "punct" && tokens[cursor]!.value === ",") {
        cursor++;
        continue;
      }
      if (tokens[cursor]?.kind === "punct" && tokens[cursor]!.value === "]") return { value: out, next: cursor + 1 };
      return null;
    }
  }
  if (token.value === "{") {
    const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    let cursor = start + 1;
    for (;;) {
      const next = tokens[cursor];
      if (next?.kind === "punct" && next.value === "}") return { value: out, next: cursor + 1 };
      if (!next || (next.kind !== "ident" && next.kind !== "string")) return null;
      const colon = tokens[cursor + 1];
      if (!colon || colon.kind !== "punct" || colon.value !== ":") return null;
      if (Object.prototype.hasOwnProperty.call(out, next.value)) return null;
      const item = parseCiLiteral(tokens, cursor + 2);
      if (!item) return null;
      out[next.value] = item.value;
      cursor = item.next;
      if (tokens[cursor]?.kind === "punct" && tokens[cursor]!.value === ",") {
        cursor++;
        continue;
      }
      if (tokens[cursor]?.kind === "punct" && tokens[cursor]!.value === "}") return { value: out, next: cursor + 1 };
      return null;
    }
  }
  return null;
}

function extractCiDeclaration(tokens: readonly CiSourceToken[], name: string): unknown | null | undefined {
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (depth === 0 && token.kind === "ident" && token.value === "const"
      && tokens[i + 1]?.kind === "ident" && tokens[i + 1]!.value === name) {
      let cursor = i + 2;
      while (cursor < tokens.length) {
        const candidate = tokens[cursor]!;
        if (candidate.kind === "punct" && candidate.value === "=") break;
        if (candidate.kind === "punct" && candidate.value === ";") return null;
        cursor++;
      }
      if (cursor >= tokens.length) return null;
      return parseCiLiteral(tokens, cursor + 1)?.value ?? null;
    }
    if (token.kind === "punct") {
      if (token.value === "{" || token.value === "[" || token.value === "(") depth++;
      else if (token.value === "}" || token.value === "]" || token.value === ")") {
        depth--;
        if (depth < 0) return null;
      }
    }
  }
  return undefined;
}

const isRecordValue = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Parse the head's GROUPS/SHARDS and manifests statically as data; never execute PR code. */
export function parseHeadCiShards(files: HeadCiFiles | null | undefined): HeadCiShardResult {
  if (!files || typeof files.ciChecksSource !== "string" || !isRecordValue(files.manifests)) {
    return { ok: false, reason: "head CI checks could not be read" };
  }
  const tokens = tokenizeCiSource(files.ciChecksSource);
  if (!tokens) return { ok: false, reason: "head scripts/ci-checks.ts could not be parsed" };
  const shardsRaw = extractCiDeclaration(tokens, "SHARDS");
  const groupsRaw = extractCiDeclaration(tokens, "GROUPS");
  if (shardsRaw === undefined || shardsRaw === null || !isRecordValue(shardsRaw)) {
    return { ok: false, reason: "head SHARDS declaration could not be parsed" };
  }
  if (groupsRaw === undefined || groupsRaw === null || !Array.isArray(groupsRaw)) {
    return { ok: false, reason: "head GROUPS declaration could not be parsed" };
  }
  const shards: Array<{ name: string; members: string[] }> = [];
  for (const [name, membersRaw] of Object.entries(shardsRaw)) {
    if (!Array.isArray(membersRaw) || !membersRaw.every((member): member is string => typeof member === "string" && member.trim().length > 0)) {
      return { ok: false, reason: `head SHARDS entry ${name} is not a string array` };
    }
    shards.push({ name, members: membersRaw });
  }
  const groups = new Map<string, string[]>();
  for (const groupRaw of groupsRaw) {
    if (!isRecordValue(groupRaw)) return { ok: false, reason: "head GROUPS entry is not an object" };
    const group = groupRaw.group;
    const browsers = groupRaw.browsers;
    const checks = groupRaw.checks;
    if (typeof group !== "string" || !group.trim() || typeof browsers !== "string" || !browsers.trim()) {
      return { ok: false, reason: "head GROUPS entry is missing group or browsers" };
    }
    if (groupRaw.args !== undefined && typeof groupRaw.args !== "string") {
      return { ok: false, reason: `head GROUPS entry ${group} has invalid args` };
    }
    if (!Array.isArray(checks) || !checks.every((check): check is string => typeof check === "string" && check.trim().length > 0)) {
      return { ok: false, reason: `head GROUPS entry ${group} has invalid checks` };
    }
    if (groups.has(group)) return { ok: false, reason: `head GROUPS repeats group ${group}` };
    groups.set(group, checks);
  }
  const remaining = new Set(groups.keys());
  const shardByCheck = new Map<string, string>();
  for (const { name, members } of shards) {
    for (const member of members) {
      const checks = groups.get(member);
      if (!checks || !remaining.has(member)) continue;
      remaining.delete(member);
      for (const check of checks) {
        if (shardByCheck.has(check)) {
          return { ok: false, reason: `head check ${check} appears in more than one shard` };
        }
        shardByCheck.set(check, name);
      }
    }
  }
  if (remaining.size > 0) {
    return { ok: false, reason: `head browser groups without a shard: ${[...remaining].sort().join(", ")}` };
  }
  const manifestEntries = Object.entries(files.manifests);
  if (manifestEntries.length === 0) {
    return { ok: false, reason: "head scripts/ci-checks/*.json manifests are missing" };
  }
  for (const [name, text] of manifestEntries) {
    if (!/^[a-z0-9-]+\.json$/.test(name) || typeof text !== "string") {
      return { ok: false, reason: `head manifest ${name} is not a readable component JSON file` };
    }
    let manifest: ReturnType<typeof parseCheckManifest>;
    try {
      manifest = parseCheckManifest(`scripts/ci-checks/${name}`, JSON.parse(text) as unknown);
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : `head manifest ${name} could not be parsed` };
    }
    for (const check of manifest.checks) {
      if (!shardByCheck.has(check)) {
        return { ok: false, reason: `head manifest ${name} names check ${check} not in GROUPS` };
      }
    }
  }
  return { ok: true, shardByCheck };
}

/** Read head CI files from a local checkout for callers without a GitHub API reader. */
export function readHeadCiFilesFromWorkspace(root = resolve(import.meta.dir, "..")): HeadCiFiles | null {
  try {
    const sourcePath = join(root, "scripts/ci-checks.ts");
    const dir = join(root, "scripts/ci-checks");
    if (!existsSync(sourcePath) || !existsSync(dir)) return null;
    const manifests: Record<string, string> = {};
    for (const name of readdirSync(dir).sort()) {
      if (!/^[a-z0-9-]+\.json$/.test(name)) return null;
      manifests[name] = readFileSync(join(dir, name), "utf8");
    }
    return { ciChecksSource: readFileSync(sourcePath, "utf8"), manifests };
  } catch {
    return null;
  }
}

/** Read `scripts/ci-checks.ts` and every manifest from a git revision, as data only. */
export function readHeadCiFilesFromGit(head: string, repoRoot?: string): HeadCiFiles | null {
  if (!/^[0-9a-f]{40}$/.test(head)) return null;
  const git = (args: string[]) => Bun.spawnSync(
    ["git", ...(repoRoot ? ["-C", repoRoot] : []), ...args],
    { stdout: "pipe", stderr: "pipe" },
  );
  const sourceRead = git(["show", `${head}:scripts/ci-checks.ts`]);
  if (sourceRead.exitCode !== 0) return null;
  const listing = git(["ls-tree", "-r", "--name-only", "-z", head, "--", "scripts/ci-checks"]);
  if (listing.exitCode !== 0) return null;
  const manifests: Record<string, string> = {};
  for (const path of listing.stdout.toString().split("\0").filter(Boolean)) {
    const match = /^scripts\/ci-checks\/([a-z0-9-]+\.json)$/.exec(path);
    if (!match) return null;
    const read = git(["show", `${head}:${path}`]);
    if (read.exitCode !== 0) return null;
    manifests[match[1]!] = read.stdout.toString();
  }
  return { ciChecksSource: sourceRead.stdout.toString(), manifests };
}

export interface RenderGateLogOptions {
  base: string;
  head: string;
  lane: "fast" | "core";
  jobs: readonly GuardJob[];
  records: readonly RunRecord[];
  size: string;
  signature: string;
  fullCi?: string;
  fullCiCheck?: FullCiChecker;
  /** Head `scripts/ci-checks.ts` and manifests read as data; undefined or null fails closed for Full CI rows. */
  headCiFiles?: HeadCiFiles | null;
  extraRecords?: readonly RunRecord[];
  browserPlan?: BrowserGatePlan;
  /** Rules and changed files used to derive the required lane; missing either fails closed. */
  rules?: MergeEvidenceRules;
  changedFiles?: readonly string[];
  extraCorePaths?: readonly string[];
  /** Pull request base branch; main or release/X.Y.Z requires the core lane. */
  branch?: string;
  /** Release scope flag; any non-docs release requires the core lane. */
  releaseFlag?: string;
  /** Explicit total changed-file count; a larger total means the list is truncated and requires core. */
  changedFilesCount?: number;
  /** Alias for changedFilesCount. */
  fileCount?: number;
}

export interface VerifyGateLogOptions {
  /** Require every browser check in `GROUPS` (e.g. for a release gate log). */
  requireFullGroups?: boolean;
  /** Comparison metadata for formatting GROUPS commands (e.g. MATRIX_BASE_SHA=<base>). */
  comparison?: GuardComparisonRef;
  /** Optional verifier for Full CI runs referenced by the log (defaults to no-op in pure calls; CLI passes gh api verifier). */
  fullCiCheck?: FullCiChecker;
  /** Head `scripts/ci-checks.ts` and manifests read as data; undefined or null fails closed for Full CI rows. */
  headCiFiles?: HeadCiFiles | null;
  /** True when reading the head CI files failed transiently and rows should wait for pending. */
  headCiFilesPending?: boolean;
  browserPlan?: BrowserGatePlan;
  /** Changed files used to derive the lane with laneOfChangedFiles; the log Lane must match. */
  changedFiles?: readonly string[];
  extraCorePaths?: readonly string[];
  /** Release scope flag; any non-docs release requires the core lane. */
  releaseFlag?: string;
  /** Explicit total changed-file count; a larger total means the list is truncated and unreadable. */
  changedFilesCount?: number;
  /** Alias for changedFilesCount. */
  fileCount?: number;
  /** Explicit required lane (history-only syncs require core without a file list). */
  requiredLane?: "fast" | "core";
  /** Scripts map from `head`'s package.json; when provided, full-GROUPS checks not defined at `head` are skipped. */
  headScripts?: Readonly<Record<string, string>>;
}

export interface GateLogCoverageResult {
  ok: boolean;
  parsed: ParsedGateLog;
  missing: string[];
  failed: string[];
  invalidNa: string[];
  missingEngines: string[];
  gaps: string[];
  /** Subset of `gaps` that are waiting on in-progress or transient Full CI evidence. */
  pending: string[];
}

const ENGINE_ORDER = ["chromium", "firefox", "webkit"] as const;
const RELEASE_BASE_BRANCH_RE = /^release\/\d+\.\d+\.\d+$/;

const isReleaseBaseLane = (branch?: string, releaseFlag?: string): boolean =>
  (typeof branch === "string" && (branch === "main" || RELEASE_BASE_BRANCH_RE.test(branch))) ||
  (typeof releaseFlag === "string" && releaseFlag !== "" && releaseFlag !== "docs");

/** Derive the required gate-log lane from trusted changed files; unreadable inputs fail closed. */
export function requiredGateLogLane(
  changedFiles: readonly string[] | null | undefined,
  rules: MergeEvidenceRules | null | undefined,
  extraCorePaths: readonly string[] = [],
  options: { branch?: string; releaseFlag?: string; changedFilesCount?: number; fileCount?: number } = {},
): "fast" | "core" {
  if (!Array.isArray(changedFiles) || !rules || typeof rules !== "object") {
    throw new Error("Cannot derive gate log Lane: changed-file list or rules could not be read");
  }
  if (changedFiles.length === 0) {
    throw new Error("Cannot derive gate log Lane: changed-file list is empty");
  }
  if (!Array.isArray(rules.corePaths) || rules.corePaths.length === 0) {
    throw new Error("Cannot derive gate log Lane: rules.corePaths is missing or empty");
  }
  const total = options.changedFilesCount ?? options.fileCount;
  if (total !== undefined && (typeof total !== "number" || !Number.isInteger(total) || total < 0)) {
    throw new Error("Cannot derive gate log Lane: changed-file count is invalid");
  }
  if (total !== undefined && changedFiles.length < total) {
    throw new Error(`Cannot derive gate log Lane: changed-file list is truncated (${changedFiles.length} of ${total})`);
  }
  if (changedFiles.length >= 100) return "core";
  if (isReleaseBaseLane(options.branch, options.releaseFlag)) return "core";
  return laneOfChangedFiles([...changedFiles], rules, extraCorePaths);
}
const FULL_CI_NA_RE = /^n\/a:\s*covered by Full CI (\d{8,})$/;
const FULL_BUN_TEST_NA_RE = /^n\/a:\s*covered by full bun test\b/i;
const NO_PLAYWRIGHT_UNITS = "n/a: no Playwright units for ";
const BASE_BOUND_BROWSER_CHECKS: ReadonlySet<string> = new Set([
  "matrix:check",
  "bottom-app-bar-toolbar:check",
]);

/** The check a gate-log command runs, after stripping comparison env prefixes. */
export const checkOfGateCommand = (command: string): string | null => {
  const stripped = command.trim().replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)+/, "");
  if (!stripped.startsWith("bun run ")) return null;
  const check = stripped.slice("bun run ".length).trim().split(/\s+/)[0];
  return check || null;
};

/** The CI `browser (<shard>)` job that runs a gate-log row, or null when no shard runs it. */
export const fullCiJobForGateCommand = (
  command: string,
  shardByCheck?: ReadonlyMap<string, string>,
): string | null => {
  const check = checkOfGateCommand(command);
  if (!check) return null;
  const shard = shardByCheck ? shardByCheck.get(check) ?? null : browserShardForCheck(check);
  return shard === null ? null : `browser (${shard})`;
};

/** Whether `command` is a plain isolated unit test subset already executed by whole-suite `bun test --isolate`. */
const BUN_TEST_SUBSET_RE = /^bun test --isolate(?:\s+(?!-)[A-Za-z0-9_./-]+)+$/;
export function isBunTestSubset(command: string): boolean {
  return BUN_TEST_SUBSET_RE.test(command) && !command.includes("test/benchmarks/");
}
const MAX_STDERR_LINE_LENGTH = 240;

function redactDiagnostic(text: string): string {
  return stripVTControlCharacters(text)
    .replace(/\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]+/g, "[REDACTED]")
    .replace(/\bnpm_[A-Za-z0-9]{20,}\b/g, "[REDACTED]")
    .replace(/(\bBearer[ \t]+)[\w.~+/=-]+/gi, "$1[REDACTED]")
    .replace(/((?:\b|[_-])(?:key|token|secret)[ \t]*=[ \t]*["']?)[\w+./-]{24,}={0,2}/gi, "$1[REDACTED]");
}

function summarizeStderrLine(line: string): string {
  // Clip after redaction so a token cut at the limit cannot leak its prefix.
  const redacted = redactDiagnostic(line);
  return redacted.length <= MAX_STDERR_LINE_LENGTH
    ? redacted
    : `${redacted.slice(0, MAX_STDERR_LINE_LENGTH - 1)}…`;
}

export function gateOfJob(job: Pick<GuardJob, "check" | "engine" | "engines">): GateKind {
  if (job.engine !== null || (job.engines && job.engines.length > 0)) return "browser";
  if (job.check === "build") return "build";
  if (job.check.startsWith("bun test")) return "tests";
  if (PACKAGE_CHECKS.has(job.check)) return "package";
  return "static";
}

export { declaredEnginesOfCheck };

/**
 * Detect whether a gate log or change belongs to a release PR (into `main`),
 * without requiring an explicit `--full-groups` or `--release` flag.
 */
export function isReleaseGateLog(options: {
  changedFiles?: readonly string[];
  branch?: string;
  fullCi?: string | readonly string[];
  body?: string;
  releaseFlag?: string;
}): boolean {
  if (options.releaseFlag === "docs") return false;
  if (options.releaseFlag) return true;
  if (options.branch === "main") return true;
  if (Array.isArray(options.fullCi) ? options.fullCi.length > 0 : Boolean(options.fullCi)) return true;
  if (options.body && (options.body.includes("CHANGELOG_BASE_REF=main") || /^Full CI:\s*\d{8,}/m.test(options.body))) {
    return true;
  }
  if (options.changedFiles?.includes("CHANGELOG.md")) return true;
  return false;
}

/**
 * Build the full `GROUPS` browser job list (required on release logs),
 * using the comparison base for `matrix:check`
 * and each group's declared `browsers` engines.
 */
export function fullGroupsJobs(
  comparison?: GuardComparisonRef,
  headScripts?: Readonly<Record<string, string>>,
): GuardJob[] {
  const out: GuardJob[] = [];
  for (const group of GROUPS) {
    const engines = group.browsers.split(/\s+/).filter(Boolean);
    const targetEngines = engines.length > 0 ? engines : ["chromium"];
    for (const check of group.checks) {
      if (headScripts && !(check in headScripts)) continue;
      const command = formatCheckCommand(check, comparison);
      for (const engine of targetEngines) {
        out.push({ check, command, engine });
      }
    }
  }
  return out;
}

/** Merge `guard-checks --json` jobs with the full `GROUPS` browser set. */
export function withFullGroups(
  jobs: readonly GuardJob[],
  comparison?: GuardComparisonRef,
  headScripts?: Readonly<Record<string, string>>,
): GuardJob[] {
  const out: GuardJob[] = [...jobs];
  const seen = new Set<string>();
  for (const job of jobs) {
    const engines = job.engines?.length ? job.engines : [job.engine ?? ""];
    for (const engine of engines) seen.add(`${job.command}\0${engine}`);
  }
  for (const job of fullGroupsJobs(comparison, headScripts)) {
    const key = `${job.command}\0${job.engine ?? ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(job);
    }
  }
  return out;
}

/** Verify via `gh api` that a GitHub Actions Full CI run is a completed success at `head`, with its complete job list. */
export function verifyFullCiRun(runId: string, head: string, repo = "floor/material"): FullCiVerification {
  if (!/^\d{8,}$/.test(runId)) return { ok: false, reason: `invalid Full CI run id: ${runId}` };
  const read = (path: string): { ok: boolean; data?: unknown; reason?: string } => {
    const child = Bun.spawnSync(["gh", "api", path], { stdout: "pipe", stderr: "pipe" });
    if (child.exitCode !== 0) {
      return { ok: false, reason: `gh api failed for Full CI ${runId}: ${child.stderr.toString().trim()}` };
    }
    try {
      return { ok: true, data: JSON.parse(child.stdout.toString()) as unknown };
    } catch {
      return { ok: false, reason: `unparseable gh api response for Full CI ${runId}` };
    }
  };
  const runRead = read(`repos/${repo}/actions/runs/${runId}`);
  if (!runRead.ok) return { ok: false, reason: runRead.reason ?? `gh api failed for Full CI ${runId}` };
  const data = runRead.data as {
    status?: string;
    conclusion?: string | null;
    head_sha?: string;
    path?: string;
    run_attempt?: number;
  } | null;
  if (!data || typeof data !== "object") {
    return { ok: false, reason: `unparseable gh api response for Full CI ${runId}` };
  }
  if (data.path !== ".github/workflows/ci.yml") {
    return { ok: false, reason: `Full CI ${runId} workflow path is ${data.path ?? "missing"} (expected .github/workflows/ci.yml)` };
  }
  if (data.status !== "completed") {
    return { ok: false, reason: `Full CI ${runId} status is ${data.status ?? "unknown"} (expected completed)` };
  }
  if (data.conclusion !== "success") {
    return { ok: false, reason: `Full CI ${runId} conclusion is ${data.conclusion ?? "none"} (expected success)` };
  }
  if (data.head_sha !== head) {
    return { ok: false, reason: `Full CI ${runId} head_sha is ${data.head_sha ?? "missing"} (expected ${head})` };
  }
  if (typeof data.run_attempt !== "number" || !Number.isInteger(data.run_attempt) || data.run_attempt < 1) {
    return { ok: false, reason: `Full CI ${runId} run_attempt is ${String(data.run_attempt ?? "missing")} (expected a positive integer)` };
  }
  const runAttempt = data.run_attempt;
  const jobs: JobSummary[] = [];
  let totalCount: number | undefined;
  for (let page = 1; ; page++) {
    if (page > 1000) return { ok: false, reason: `Full CI ${runId} jobs list did not finish paginating` };
    const jobRead = read(`repos/${repo}/actions/runs/${runId}/attempts/${runAttempt}/jobs?per_page=100&page=${page}`);
    if (!jobRead.ok) {
      return { ok: false, reason: `gh api failed for Full CI ${runId} jobs page ${page}: ${jobRead.reason ?? "unknown failure"}` };
    }
    const pageData = jobRead.data as { total_count?: unknown; jobs?: unknown } | null;
    if (!pageData || typeof pageData !== "object" || !Array.isArray(pageData.jobs)) {
      return { ok: false, reason: `unparseable gh api jobs response for Full CI ${runId} page ${page}` };
    }
    const pageTotal = pageData.total_count;
    if (typeof pageTotal !== "number" || !Number.isInteger(pageTotal) || pageTotal < 0) {
      return {
        ok: false,
        reason: `Full CI ${runId} jobs page ${page} total_count is ${String(pageTotal ?? "missing")} (expected a non-negative integer)`,
      };
    }
    if (totalCount === undefined) totalCount = pageTotal;
    else if (totalCount !== pageTotal) {
      return {
        ok: false,
        reason: `Full CI ${runId} jobs page ${page} total_count ${pageTotal} does not match ${totalCount}`,
      };
    }
    for (const raw of pageData.jobs) {
      const job = raw as { name?: unknown; conclusion?: unknown; status?: unknown; run_attempt?: unknown } | null;
      if (!job || typeof job !== "object" || typeof job.name !== "string" || !job.name) {
        return { ok: false, reason: `unparseable gh api job in Full CI ${runId} page ${page}` };
      }
      if (typeof job.run_attempt !== "number" || job.run_attempt !== runAttempt) {
        return {
          ok: false,
          reason: `Full CI ${runId} job ${job.name} run_attempt ${String(job.run_attempt ?? "missing")} does not match ${runAttempt}`,
        };
      }
      jobs.push({
        name: job.name,
        conclusion: typeof job.conclusion === "string" ? job.conclusion : null,
        status: typeof job.status === "string" ? job.status : null,
        run_attempt: job.run_attempt,
      });
    }
    if (pageData.jobs.length < 100) break;
    if (jobs.length >= pageTotal) break;
  }
  if (totalCount === undefined || jobs.length !== totalCount) {
    return { ok: false, reason: `Full CI ${runId} jobs list is incomplete (${jobs.length} of total_count ${totalCount ?? "unknown"})` };
  }
  return { ok: true, jobs, runAttempt };
}

function validateRecord(record: RunRecord, index: number): void {
  if (!record || typeof record.command !== "string" || !record.command.trim()) {
    throw new Error(`Run record #${index + 1} is missing a command`);
  }
  if (typeof record.exitCode !== "number" || !Number.isInteger(record.exitCode)) {
    throw new Error(`Run record for "${record.command}" has non-integer exitCode`);
  }
  if (typeof record.seconds !== "number" || !Number.isInteger(record.seconds) || record.seconds < 0) {
    throw new Error(`Run record for "${record.command}" has invalid seconds (${record.seconds})`);
  }
  if (record.firstStderrLine !== undefined &&
    (typeof record.firstStderrLine !== "string" || record.firstStderrLine.length > MAX_STDERR_LINE_LENGTH ||
      /[\r\n]/.test(record.firstStderrLine))) {
    throw new Error(`Run record for "${record.command}" has an invalid stderr line`);
  }
  if (record.planner !== undefined && (!record.planner
    || !/^[0-9a-f]{40}$/.test(record.planner.head)
    || (record.planner.unit !== null && typeof record.planner.unit !== "string"))) {
    throw new Error(`Run record for "${record.command}" has invalid Playwright evidence`);
  }
}

export function parseRunRecords(jsonl: string): RunRecord[] {
  const out: RunRecord[] = [];
  for (const [index, raw] of jsonl.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const parsed = JSON.parse(line) as RunRecord;
    validateRecord(parsed, index);
    out.push(parsed);
  }
  return out;
}

/**
 * Build a `<!-- material-gate-log v1 -->` comment from `guard-checks --json`
 * jobs and actual recorded run outputs (`exitCode` and `seconds`). Throws if
 * any expected job has no matching run output (or verified `--full-ci` for
 * browser rows).
 */
export function renderGateLog(options: RenderGateLogOptions): string {
  const { base, head, lane, jobs, records, size, signature, fullCi, fullCiCheck, extraRecords = [], browserPlan } = options;
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error(`Invalid Head SHA: ${head}`);
  if (!/^[0-9a-f]{40}$/.test(base)) throw new Error(`Invalid Next SHA: ${base}`);
  if (lane !== "fast" && lane !== "core") throw new Error(`Invalid Lane: ${lane}`);
  const requiredLane = requiredGateLogLane(
    options.changedFiles,
    options.rules,
    options.extraCorePaths,
    {
      branch: options.branch,
      releaseFlag: options.releaseFlag,
      changedFilesCount: options.changedFilesCount,
      fileCount: options.fileCount,
    },
  );
  // Lane equality is strict in both directions: core is also refused where fast is required (#2243).
  if (lane !== requiredLane) {
    throw new Error(
      `Gate log Lane: ${lane} (passed) does not match the required lane derived from changed files: ${requiredLane}`,
    );
  }
  if (!size.trim()) throw new Error("Size line must not be empty");
  if (!/^\*\*Agent:\*\* .+ · .+$/.test(signature.trim())) {
    throw new Error(`Invalid Agent signature line: ${signature}`);
  }
  let fullCiVerification: FullCiVerification | undefined;
  if (fullCi !== undefined) {
    if (!/^\d{8,}$/.test(fullCi)) throw new Error(`Invalid Full CI run id: ${fullCi}`);
    if (fullCiCheck) {
      fullCiVerification = fullCiCheck(fullCi, head);
    }
  }
  const resolvedHeadShards = parseHeadCiShards(options.headCiFiles);
  const fullCiFailureReasons = new Map<string, string>();
  const fullCiRowProblem = (command: string): string | null => {
    if (!fullCi) return null;
    if (!resolvedHeadShards.ok || !resolvedHeadShards.shardByCheck) {
      return `head CI groups could not be read: ${resolvedHeadShards.reason ?? "unreadable head CI files"}`;
    }
    const job = fullCiJobForGateCommand(command, resolvedHeadShards.shardByCheck);
    if (!job) return `no CI browser shard maps ${command}`;
    if (!fullCiVerification) return `Full CI ${fullCi} jobs were not read`;
    if (!fullCiVerification.ok) return fullCiVerification.reason ?? `Full CI ${fullCi} failed verification`;
    if (!fullCiVerification.jobs) return `Full CI ${fullCi} jobs were not read`;
    if (fullCiVerification.runAttempt !== undefined) {
      const attemptProblem = jobAttemptProblem(fullCiVerification.jobs, fullCiVerification.runAttempt);
      if (attemptProblem) return `Full CI ${fullCi} ${attemptProblem}`;
    }
    const problem = jobCoverageProblem(fullCiVerification.jobs, job);
    return problem ? `Full CI ${fullCi} ${problem}` : null;
  };

  for (const [i, rec] of records.entries()) validateRecord(rec, i);
  for (const [i, rec] of extraRecords.entries()) validateRecord(rec, i);

  const byCommand = new Map<string, RunRecord[]>();
  for (const rec of records) {
    let list = byCommand.get(rec.command);
    if (!list) byCommand.set(rec.command, (list = []));
    list.push(rec);
  }
  const allBunTestRecords = [...records, ...extraRecords].filter((rec) => rec.command === "bun test --isolate");
  const hasPassingFullBunTest = allBunTestRecords.length > 0 && allBunTestRecords.every((rec) => rec.exitCode === 0);

  // Group expected jobs by canonical command in selector order.
  // matrix:check and bottom-app-bar-toolbar:check keep the comparison-bound
  // row as required; a plain row is rendered separately when that form ran.
  const renderComparison: GuardComparisonRef = { base, branch: "next", head };
  const baseBoundJobChecks = new Set<string>();
  const explicitPlainChecks = new Set<string>();
  const grouped = new Map<string, { job: GuardJob; command: string; isBrowser: boolean }>();
  for (const job of jobs) {
    if (BASE_BOUND_BROWSER_CHECKS.has(job.check)) {
      baseBoundJobChecks.add(job.check);
      if (job.command === job.check || job.command === `bun run ${job.check}`) {
        explicitPlainChecks.add(job.check);
      }
    }
    const command = BASE_BOUND_BROWSER_CHECKS.has(job.check)
      ? formatCheckCommand(job.check, renderComparison)
      : job.command;
    let entry = grouped.get(command);
    const isBrowser = job.engine !== null || Boolean(job.engines?.length);
    if (!entry) {
      entry = { job, command, isBrowser };
      grouped.set(command, entry);
    } else if (isBrowser) {
      entry.isBrowser = true;
    }
  }

  const extraByCommand = new Map<string, RunRecord[]>();
  for (const rec of extraRecords) {
    if (rec.planner) throw new Error(`Unexpected extra Playwright evidence for ${rec.command}`);
    let list = extraByCommand.get(rec.command);
    if (!list) extraByCommand.set(rec.command, (list = []));
    list.push(rec);
  }

  const missing: string[] = [];
  const rows: Array<{ gate: GateKind; command: string; result: string; seconds: number }> = [];
  const usedEngines = new Set<string>();
  const recordedBoundForms: string[] = [];
  const matchedBoundChecks = new Set<string>();
  let coveredUnitSubset = false;

  for (const { job, command, isBrowser } of grouped.values()) {
    const gate = gateOfJob(job);
    const matched = byCommand.get(command);
    if (isBrowser) {
      if (matched && matched.length > 0) {
        if (BASE_BOUND_BROWSER_CHECKS.has(job.check)) {
          recordedBoundForms.push(command);
          matchedBoundChecks.add(job.check);
        }
        if (matched.some((record) => record.planner)) {
          const check = browserPlan?.checks.get(command) ?? browserPlan?.checks.get(job.command);
          if (!check) throw new Error(`No Playwright plan for ${command}`);
          const expected = check.units.size ? check.units : new Set([null]);
          const observed = new Set(matched.map((record) => record.planner?.unit));
          if (matched.some((record) => record.planner?.head !== head)
            || matched.length !== expected.size || [...expected].some((unit) => !observed.has(unit))) {
            throw new Error(`Incomplete or unexpected Playwright evidence for ${command}`);
          }
          for (const engine of check.engines) usedEngines.add(engine);
          const passed = matched.every((record) => record.exitCode === 0);
          const applicable = check.units.size > 0;
          const seconds = matched.reduce((sum, record) => sum + record.seconds, 0);
          if (!applicable && seconds !== 0) throw new Error(`Unexpected time for a check without Playwright units: ${command}`);
          const result = passed ? (applicable ? "pass" : noBrowserUnitsResult(check)) : "fail";
          rows.push({ gate, command, result, seconds });
          continue;
        }
        const declared = declaredEnginesOfCheck(job.check);
        for (const rec of matched) {
          for (const engine of rec.declaredEngines ?? declared) usedEngines.add(engine);
        }
        const passed = matched.every((rec) => rec.exitCode === 0);
        const seconds = matched.reduce((sum, rec) => sum + rec.seconds, 0);
        rows.push({ gate, command, result: passed ? "pass" : "fail", seconds });
      } else if (fullCi) {
        const problem = fullCiRowProblem(command);
        if (problem) {
          missing.push(command);
          fullCiFailureReasons.set(command, problem);
        } else {
          for (const engine of ENGINE_ORDER) usedEngines.add(engine);
          rows.push({ gate, command, result: `n/a: covered by Full CI ${fullCi}`, seconds: 0 });
        }
      } else {
        missing.push(command);
      }
      continue;
    }

    if (!matched || matched.length === 0) {
      // A unit subset already inside whole-suite `bun test` does not need a
      // separate re-run when `bun test` itself passed.
      if (isBunTestSubset(command) && hasPassingFullBunTest) {
        coveredUnitSubset = true;
        continue;
      }
      missing.push(command);
      continue;
    }
    const rec = matched[matched.length - 1]!;
    if (matched.some((record) => record.planner)) throw new Error(`Unexpected Playwright evidence for ${command}`);
    const passed = matched.every((record) => record.exitCode === 0);
    const seconds = matched.reduce((sum, record) => sum + record.seconds, 0);
    rows.push({
      gate: rec.gate ?? gate,
      command,
      result: passed ? "pass" : "fail",
      seconds,
    });
  }

  // A base-bound check can also run in its plain form. Keep that row beside
  // the comparison-bound row, and refuse to hide a missing plain run when the
  // comparison-bound row was recorded or the plan required the plain form.
  const plainFormCommands = new Set([...BASE_BOUND_BROWSER_CHECKS].map((check) => `bun run ${check}`));
  for (const check of BASE_BOUND_BROWSER_CHECKS) {
    if (!baseBoundJobChecks.has(check)) continue;
    const plainCommand = `bun run ${check}`;
    const plainRecords = [
      ...(byCommand.get(plainCommand) ?? []),
      ...(extraByCommand.get(plainCommand) ?? []),
    ];
    const required = matchedBoundChecks.has(check) || explicitPlainChecks.has(check);
    if (plainRecords.length === 0) {
      if (fullCi) {
        const problem = fullCiRowProblem(plainCommand);
        if (problem) {
          missing.push(plainCommand);
          fullCiFailureReasons.set(plainCommand, problem);
        } else {
          rows.push({
            gate: "browser",
            command: plainCommand,
            result: `n/a: covered by Full CI ${fullCi}`,
            seconds: 0,
          });
        }
      } else if (required) {
        missing.push(plainCommand);
      }
      continue;
    }
    const declared = declaredEnginesOfCheck(check);
    for (const rec of plainRecords) {
      for (const engine of rec.declaredEngines ?? declared) usedEngines.add(engine);
    }
    const passed = plainRecords.every((rec) => rec.exitCode === 0);
    const seconds = plainRecords.reduce((sum, rec) => sum + rec.seconds, 0);
    const first = plainRecords[0]!;
    rows.push({
      gate: first.gate ?? "browser",
      command: plainCommand,
      result: passed ? "pass" : "fail",
      seconds,
    });
  }

  if (missing.length > 0) {
    const details: string[] = [];
    if (missing.some((command) => plainFormCommands.has(command))) {
      details.push("plain form required alongside the comparison-bound row");
    }
    for (const [command, reason] of fullCiFailureReasons) details.push(`${command}: ${reason}`);
    const detail = details.length ? ` (${details.join("; ")})` : "";
    throw new Error(`Missing recorded run results for ${missing.length} guard-checks pick(s): ${missing.join(", ")}${detail}`);
  }
  if (fullCiVerification && !fullCiVerification.ok) {
    throw new Error(fullCiVerification.reason ?? `Full CI ${fullCi} is not a completed success at ${head}`);
  }

  // When a passing full `bun test --isolate` record (e.g. from verified unit
  // shards) covered skipped unit subsets without `bun test --isolate` appearing
  // in `jobs` or `extraRecords`, emit the `bun test --isolate` row so
  // verification sees it.
  if (
    coveredUnitSubset
    && !rows.some((row) => row.command === "bun test --isolate")
    && !extraRecords.some((rec) => rec.command === "bun test --isolate")
  ) {
    const bunTestRecords = records.filter((rec) => rec.command === "bun test --isolate");
    if (bunTestRecords.length > 0) {
      rows.push({
        gate: "tests",
        command: "bun test --isolate",
        result: "pass",
        seconds: bunTestRecords.reduce((sum, rec) => sum + rec.seconds, 0),
      });
    }
  }

  // Append any additional actually-run commands not already in guard-checks.
  // Any failing record for an extra command forces that row to `fail`.
  const seenCommands = new Set(rows.map((row) => row.command));
  for (const [command, list] of extraByCommand) {
    if (seenCommands.has(command)) continue;
    seenCommands.add(command);
    const first = list[0]!;
    const gate: GateKind = first.gate ?? (first.declaredEngines?.length ? "browser" : "extra");
    if (gate === "browser") {
      for (const rec of list) {
        for (const engine of rec.declaredEngines ?? []) usedEngines.add(engine);
      }
    }
    const passed = list.every((rec) => rec.exitCode === 0);
    const seconds = list.reduce((sum, rec) => sum + rec.seconds, 0);
    rows.push({
      gate,
      command,
      result: passed ? "pass" : "fail",
      seconds,
    });
  }

  const hasBrowserRow = rows.some((row) => row.gate === "browser");
  const orderedEngines = ENGINE_ORDER.filter((e) => usedEngines.has(e));
  const enginesLine = hasBrowserRow
    ? (orderedEngines.length > 0 ? orderedEngines.join(" ") : "chromium")
    : "none";
  const allOk = rows.every((row) => row.result === "pass" || row.result.startsWith("n/a"));
  const total = rows.reduce((sum, row) => sum + row.seconds, 0);
  const failedCommands = new Set(rows.filter((row) => row.result === "fail").map((row) => row.command));
  const failureDetails = [...records, ...extraRecords].flatMap(({ command, exitCode, firstStderrLine }) =>
    exitCode !== 0 && firstStderrLine && failedCommands.has(command)
      ? [`    stderr (${command.replace(/[\r\n]/g, " ")}): ${summarizeStderrLine(firstStderrLine)}`]
      : [],
  );

  const lines: string[] = [
    "<!-- material-gate-log v1 -->",
    "Gate log v1",
    `Head: ${head}`,
    `Next: ${base}`,
    `Lane: ${lane}`,
  ];
  if (fullCi) lines.push(`Full CI: ${fullCi}`);
  lines.push(
    "",
    "| Gate | Command | Result | Seconds |",
    "| --- | --- | --- | ---: |",
    ...rows.map((row) => `| ${row.gate} | \`${row.command}\` | ${row.result} | ${row.seconds} |`),
    "",
    `Engines: ${enginesLine}`,
    `Size: ${size.trim()}`,
    `Result: ${allOk ? "pass" : "fail"}`,
    `Total: ${total} s`,
  );
  if (recordedBoundForms.length > 0) {
    lines.push("", `Note: Comparison-bound form ran: ${recordedBoundForms.map((c) => `\`${c}\``).join(", ")}.`);
  }
  if (failureDetails.length) lines.push("", "Failure diagnostics", "", ...failureDetails);
  lines.push("", signature.trim());
  return `${lines.join("\n")}\n`;
}

/**
 * Verify that a posted gate-log v1 comment parses cleanly under the vendored
 * rules AND covers every command picked by `guard-checks --json` (and every
 * `GROUPS` check when `requireFullGroups` is true) verbatim.
 * Designed so `scripts/merge-evidence.ts` can call it directly.
 */
export function verifyGateLogCoverage(
  body: string,
  expectedJobs: readonly GuardJob[],
  rules: MergeEvidenceRules,
  options: VerifyGateLogOptions = {},
): GateLogCoverageResult {
  const parsed = parseGateLog(body, rules);
  const laneGaps: string[] = [];
  const branch = options.comparison?.branch;
  let requiredLane: "fast" | "core" | undefined = options.requiredLane;
  if (options.requiredLane !== undefined) {
    // Explicit required lane (e.g. history-only sync requires core without a file list).
  } else if (options.changedFiles !== undefined) {
    requiredLane = requiredGateLogLane(
      options.changedFiles,
      rules,
      options.extraCorePaths,
      {
        branch,
        releaseFlag: options.releaseFlag,
        changedFilesCount: options.changedFilesCount,
        fileCount: options.fileCount,
      },
    );
  } else if (isReleaseBaseLane(branch, options.releaseFlag)) {
    requiredLane = "core";
  }
  // Strict equality in both directions: core is also a mismatch where fast is required (#2243).
  if (requiredLane !== undefined && parsed.lane !== requiredLane) {
    const actual = parsed.lane ?? "missing";
    laneGaps.push(`gate log declares Lane: ${actual} but changed files require ${requiredLane} (expected ${requiredLane}, got ${actual})`);
  }
  const requireFullGroups = options.requireFullGroups ?? (
    options.changedFiles !== undefined
    && selectionRequiresFullGroups({ files: options.changedFiles, scripts: options.headScripts }).full
  );
  const byCommand = new Map<string, { result: string; gate: string; seconds: number }>();
  for (const row of parsed.rows) {
    byCommand.set(row.command, row);
  }
  const hasPassingFullBunTest = byCommand.get("bun test --isolate")?.result === "pass";

  const comparison = options.comparison;
  const jobsToCheck = requireFullGroups ? withFullGroups(expectedJobs, comparison, options.headScripts) : expectedJobs;

  const expectedByCommand = new Map<string, { isBrowser: boolean }>();
  const expectedEngines = new Set<string>();
  const comparisonGaps: string[] = [];
  for (const job of jobsToCheck) {
    if (BASE_BOUND_BROWSER_CHECKS.has(job.check) && !comparison && (job.command === job.check || job.command === `bun run ${job.check}`)) {
      comparisonGaps.push(`comparison-bound check ${job.check} requires a trusted comparison ref`);
    }
    const command = normalizeExpectedCommand(job.check, job.command, comparison);
    const jobEngines = job.engines?.length ? job.engines : (job.engine ? [job.engine] : []);
    const isBrowser = job.engine !== null || jobEngines.length > 0;
    const prev = expectedByCommand.get(command);
    if (!prev) expectedByCommand.set(command, { isBrowser });
    else if (isBrowser) prev.isBrowser = true;
    for (const engine of jobEngines) expectedEngines.add(engine);
  }

  const missing: string[] = [];
  const failed: string[] = [];
  const invalidNa: string[] = [];
  const referencedFullCiIds = new Set<string>();
  for (const row of parsed.rows) {
    const m = FULL_CI_NA_RE.exec(row.result);
    if (m) referencedFullCiIds.add(m[1]!);
  }
  const fullCiChecks = new Map<string, FullCiVerification>();
  const fullCiGaps: string[] = [];
  const pendingFullCiGaps = new Set<string>();
  if (options.fullCiCheck && parsed.head) {
    for (const runId of referencedFullCiIds) {
      const verified = options.fullCiCheck(runId, parsed.head);
      fullCiChecks.set(runId, verified);
      if (!verified.ok) {
        const reason = verified.reason ?? `Full CI ${runId} failed verification`;
        fullCiGaps.push(reason);
        if (verified.pending) pendingFullCiGaps.add(reason);
      }
    }
  }
  const rowProofGaps: string[] = [];
  const pendingRowProofGaps = new Set<string>();
  const pendingMissing: string[] = [];
  const resolvedHeadShards = parseHeadCiShards(options.headCiFiles);
  const addMissing = (command: string, pending = false): void => {
    if (!missing.includes(command)) missing.push(command);
    if (pending && !pendingMissing.includes(command)) pendingMissing.push(command);
  };
  const fullCiRowProblem = (command: string, runId: string): { reason: string; pending: boolean } | null => {
    if (!resolvedHeadShards.ok || !resolvedHeadShards.shardByCheck) {
      return {
        reason: `head CI groups could not be read: ${resolvedHeadShards.reason ?? "unreadable head CI files"}`,
        pending: options.headCiFilesPending === true,
      };
    }
    const job = fullCiJobForGateCommand(command, resolvedHeadShards.shardByCheck);
    if (!job) return { reason: `no CI browser shard maps ${command}`, pending: false };
    const verified = fullCiChecks.get(runId);
    if (!verified) return { reason: `Full CI ${runId} jobs were not read`, pending: false };
    if (!verified.ok) {
      return { reason: verified.reason ?? `Full CI ${runId} failed verification`, pending: Boolean(verified.pending) };
    }
    if (!verified.jobs) return { reason: `Full CI ${runId} jobs were not read`, pending: false };
    if (verified.runAttempt !== undefined) {
      const attemptProblem = jobAttemptProblem(verified.jobs, verified.runAttempt);
      if (attemptProblem) return { reason: `Full CI ${runId} ${attemptProblem}`, pending: false };
    }
    const problem = jobCoverageProblem(verified.jobs, job);
    return problem ? { reason: `Full CI ${runId} ${problem}`, pending: false } : null;
  };
  const proofChecked = new Set<string>();

  for (const [command, { isBrowser }] of expectedByCommand) {
    const row = byCommand.get(command);
    if (!row) {
      if (isBunTestSubset(command) && hasPassingFullBunTest) continue;
      missing.push(command);
      continue;
    }
    if (row.result === "pass") continue;
    if (row.result === "fail") {
      failed.push(command);
      continue;
    }
    // Only specific, justified n/a forms may cover a required pick:
    // - browser pick: `n/a: covered by Full CI <runId>` (and <runId> must be in Full CI header)
    // - browser pick with no Playwright units in the exact-head plan
    // - focused `bun test <path>` pick: `n/a: covered by full bun test...` when `bun test` passed
    if (isBrowser) {
      const m = FULL_CI_NA_RE.exec(row.result);
      if (m) {
        referencedFullCiIds.add(m[1]!);
        if (!parsed.fullCi.includes(m[1]!)) {
          invalidNa.push(`${command} (references Full CI ${m[1]} not listed in Full CI header)`);
        }
        const problem = fullCiRowProblem(command, m[1]!);
        if (problem) {
          addMissing(command, problem.pending);
          const gap = `${command}: ${problem.reason}`;
          rowProofGaps.push(gap);
          if (problem.pending) pendingRowProofGaps.add(gap);
        }
        proofChecked.add(command);
        continue;
      }
      const check = options.browserPlan?.checks.get(command);
      if (check && !check.units.size && row.gate === "browser" && row.seconds === 0 && row.result === noBrowserUnitsResult(check)) continue;
      invalidNa.push(`${command} (${row.result})`);
      continue;
    }
    if (command.startsWith("bun test --isolate ") && hasPassingFullBunTest && FULL_BUN_TEST_NA_RE.test(row.result)) {
      continue;
    }
    invalidNa.push(`${command} (${row.result})`);
  }

  // Every Full CI n/a row, including extra rows outside the expected picks,
  // must prove its exact browser shard job in the named run.
  for (const row of parsed.rows) {
    if (proofChecked.has(row.command)) continue;
    const m = FULL_CI_NA_RE.exec(row.result);
    if (!m) continue;
    const problem = fullCiRowProblem(row.command, m[1]!);
    if (problem) {
      addMissing(row.command, problem.pending);
      const gap = `${row.command}: ${problem.reason}`;
      rowProofGaps.push(gap);
      if (problem.pending) pendingRowProofGaps.add(gap);
    }
  }

  const reportedEngines = new Set((parsed.engines ?? "").split(/\s+/).filter((e) => e && e !== "none"));
  const missingEngines: string[] = [];
  for (const engine of expectedEngines) {
    if (!reportedEngines.has(engine)) missingEngines.push(engine);
  }

  const gaps = [
    ...parsed.gaps,
    ...laneGaps,
    ...comparisonGaps,
    ...missing.map((command) => `missing guard-checks pick: ${command}`),
    ...invalidNa.map((detail) => `disallowed n/a on required pick: ${detail}`),
    ...missingEngines.map((engine) => `missing browser engine in Engines line: ${engine}`),
    ...fullCiGaps,
    ...rowProofGaps,
  ];
  const pendingSet = new Set([
    ...fullCiGaps.filter((gap) => pendingFullCiGaps.has(gap)),
    ...pendingMissing.map((command) => `missing guard-checks pick: ${command}`),
    ...rowProofGaps.filter((gap) => pendingRowProofGaps.has(gap)),
  ]);
  const pending = gaps.filter((gap) => pendingSet.has(gap));

  return {
    ok: gaps.length === 0 && failed.length === 0,
    parsed,
    missing,
    failed,
    invalidNa,
    missingEngines,
    gaps,
    pending,
  };
}

function loadDefaultRules(): MergeEvidenceRules {
  const path = resolve(import.meta.dir, "../.github/merge-evidence-rules.json");
  return JSON.parse(readFileSync(path, "utf8")) as MergeEvidenceRules;
}

/**
 * Run the base commit's own `scripts/guard-checks.ts` from a detached worktree
 * checked out at `base`, never the current working tree's selector.
 */
export function loadGuardPlanFromBase(
  base: string,
  head: string,
  repoRoot = resolve(import.meta.dir, ".."),
  selectorRef = base,
): GuardPlan {
  const gitDirRes = Bun.spawnSync(["git", "-C", repoRoot, "rev-parse", "--absolute-git-dir"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (gitDirRes.exitCode !== 0) {
    throw new Error(`rev-parse --absolute-git-dir failed: ${gitDirRes.stderr.toString().trim()}`);
  }
  const gitDir = gitDirRes.stdout.toString().trim();
  const tempDir = mkdtempSync(join(tmpdir(), "gate-log-base."));
  const tarPath = join(tempDir, ".base-archive.tar");
  try {
    const archive = Bun.spawnSync(["git", "-C", repoRoot, "archive", "-o", tarPath, selectorRef], {
      stdout: "pipe",
      stderr: "pipe",
    });
    if (archive.exitCode !== 0) {
      throw new Error(`git archive at ${selectorRef} failed: ${archive.stderr.toString().trim()}`);
    }
    const untar = Bun.spawnSync(["tar", "-xf", tarPath, "-C", tempDir], {
      stdout: "pipe",
      stderr: "pipe",
    });
    rmSync(tarPath, { force: true });
    if (untar.exitCode !== 0) {
      throw new Error(`tar extract at ${selectorRef} failed: ${untar.stderr.toString().trim()}`);
    }
    const repoNodeModules = join(repoRoot, "node_modules");
    const wtNodeModules = join(tempDir, "node_modules");
    if (existsSync(repoNodeModules) && !existsSync(wtNodeModules)) {
      symlinkSync(repoNodeModules, wtNodeModules, "dir");
    }
    const child = Bun.spawnSync(
      ["bun", "run", join(tempDir, "scripts/guard-checks.ts"), base, head, "--json"],
      { cwd: tempDir, env: { ...process.env, GIT_DIR: gitDir }, stdout: "pipe", stderr: "pipe" },
    );
    if (child.exitCode !== 0) {
      throw new Error(`base guard-checks.ts (${base.slice(0, 9)}) failed (exit ${child.exitCode}): ${child.stderr.toString().trim()}`);
    }
    return JSON.parse(child.stdout.toString()) as GuardPlan;
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

function parseFlags(argv: readonly string[]): { positional: string[]; flags: Map<string, string[]> } {
  const positional: string[] = [];
  const flags = new Map<string, string[]>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const val = argv[i + 1];
      if (val === undefined || val.startsWith("--")) {
        let list = flags.get(key);
        if (!list) flags.set(key, (list = []));
        list.push("true");
      } else {
        i++;
        let list = flags.get(key);
        if (!list) flags.set(key, (list = []));
        list.push(val);
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function buildRunEnv(baseEnv: Record<string, string | undefined>, planHead?: string): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...baseEnv };
  delete env.GIT_AUTHOR_NAME;
  delete env.GIT_AUTHOR_EMAIL;
  delete env.GIT_COMMITTER_NAME;
  delete env.GIT_COMMITTER_EMAIL;
  delete env.EMAIL;
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = "/dev/null";
  const parsedCount = Number(env.GIT_CONFIG_COUNT);
  const idx = Number.isInteger(parsedCount) && parsedCount >= 0 ? parsedCount : 0;
  env.GIT_CONFIG_COUNT = String(idx + 1);
  env[`GIT_CONFIG_KEY_${idx}`] = "user.useConfigOnly";
  env[`GIT_CONFIG_VALUE_${idx}`] = "true";
  if (planHead) env.MTRL_CATALOGUE_COMMIT = planHead;
  return env;
}

/**
 * Prepare `.prototype-baseline` inside `worktreeRoot` at `baseSha` with its
 * own `bun install --frozen-lockfile` and `bun run scripts/build.ts`, matching
 * `.github/workflows/ci.yml` for `bottom-app-bar-toolbar:check`.
 * Returns a cleanup callback that removes the baseline worktree.
 */
export function preparePrototypeBaseline(
  baseSha: string,
  worktreeRoot = process.cwd(),
  env: Record<string, string | undefined> = process.env,
): () => void {
  const baselineDir = join(worktreeRoot, ".prototype-baseline");
  const cleanup = () => {
    Bun.spawnSync(["git", "-C", worktreeRoot, "worktree", "remove", "--force", baselineDir], {
      stdout: "pipe",
      stderr: "pipe",
    });
    rmSync(baselineDir, { recursive: true, force: true });
  };

  if (!baseSha) {
    throw new Error("Cannot prepare .prototype-baseline: plan.base is empty");
  }
  if (existsSync(baselineDir)) {
    throw new Error(`Cannot prepare .prototype-baseline: ${baselineDir} already exists; remove it first`);
  }

  const add = Bun.spawnSync(
    ["git", "-C", worktreeRoot, "worktree", "add", "--detach", "--quiet", baselineDir, baseSha],
    { stdout: "pipe", stderr: "pipe", env },
  );
  if (add.exitCode !== 0) {
    if (existsSync(baselineDir)) cleanup();
    const err = add.stderr.toString().trim() || add.stdout.toString().trim();
    throw new Error(`Failed to prepare .prototype-baseline at ${baseSha}: git worktree add failed: ${err}`);
  }

  try {
    const rev = Bun.spawnSync(["git", "-C", baselineDir, "rev-parse", "HEAD"], {
      stdout: "pipe",
      stderr: "pipe",
      env,
    });
    const actualHead = rev.stdout.toString().trim();
    if (rev.exitCode !== 0 || actualHead !== baseSha) {
      throw new Error(
        `Failed to prepare .prototype-baseline: expected HEAD ${baseSha}, got ${actualHead || "(none)"}`,
      );
    }

    const install = Bun.spawnSync(["bun", "install", "--frozen-lockfile"], {
      cwd: baselineDir,
      stdout: "pipe",
      stderr: "pipe",
      env,
    });
    if (install.exitCode !== 0) {
      const err = install.stderr.toString().trim() || install.stdout.toString().trim();
      throw new Error(`Failed to prepare .prototype-baseline: bun install --frozen-lockfile failed: ${err}`);
    }

    const build = Bun.spawnSync(["bun", "run", "scripts/build.ts"], {
      cwd: baselineDir,
      stdout: "pipe",
      stderr: "pipe",
      env,
    });
    if (build.exitCode !== 0) {
      const err = build.stderr.toString().trim() || build.stdout.toString().trim();
      throw new Error(`Failed to prepare .prototype-baseline: bun run scripts/build.ts failed: ${err}`);
    }
  } catch (err) {
    cleanup();
    throw err;
  }

  return cleanup;
}

/** Rebuild planner coverage from the exact head, even when verifying from the base. */
function browserPlanAtHead(jobs: readonly GuardJob[], head: string): BrowserGatePlan {
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error(`Invalid planner head: ${head}`);
  const read = (file: string): string => {
    const result = Bun.spawnSync(["git", "show", `${head}:${file}`], { stdout: "pipe", stderr: "pipe" });
    if (result.exitCode !== 0) throw new Error(`Cannot read ${file} at ${head}: ${result.stderr.toString().trim()}`);
    return result.stdout.toString();
  };
  const { scripts } = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
  const data = Bun.spawnSync(["git", "show", `${head}:browser-checks/timings.json`], { stdout: "pipe", stderr: "pipe" });
  const timings = data.exitCode === 0 ? JSON.parse(data.stdout.toString()) as Timings : {};
  return planBrowserChecks(withBrowserSpecs(jobs, scripts), read, timings);
}

function browserRunner(flags: ReadonlyMap<string, string[]>): RunMode {
  const configPath = flags.get("config")?.[0];
  const config = configPath
    ? JSON.parse(readFileSync(configPath, "utf8")) as { browserRunner?: string }
    : {};
  const mode = flags.get("browser-runner")?.[0] ?? config.browserRunner ?? "commands";
  if (mode !== "commands" && mode !== "planner") throw new Error(`Unknown browser runner: ${mode}`);
  return mode;
}

export interface GateLaneTimings {
  commands: ReadonlyMap<string, number>;
  units: ReadonlyMap<string, number>;
}

function gateLaneTimingsAtHead(head: string): GateLaneTimings {
  const result = Bun.spawnSync(["git", "show", `${head}:browser-checks/gate-timings.json`], { stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) return { commands: new Map(), units: new Map() };
  const data = JSON.parse(result.stdout.toString()) as {
    commands: Record<string, number>;
    units: [file: string, engine: string, grep: string | null, seconds: number][];
  };
  return {
    commands: new Map(Object.entries(data.commands)),
    units: new Map(data.units.map(([file, engine, grep, seconds]) => [JSON.stringify([file, engine, grep]), seconds])),
  };
}

export function scheduleLane(
  jobs: readonly GuardJob[],
  scope: RunScope,
  part: number,
  parts: number,
  browserPlan?: BrowserGatePlan,
  timings?: GateLaneTimings,
): { commands: GuardJob[]; units: BrowserGateUnit[]; empty: string[]; items: RunItem[] } {
  const seen = new Set<string>();
  const hasFullBunTest = jobs.some((job) => job.command === "bun test --isolate");
  const eligible = jobs.filter((job) => {
    const gate = gateOfJob(job);
    if (scope !== "all" && scope !== gate && !(scope === "non-browser" && gate !== "browser")
      && !(scope === "static" && gate === "build")) return false;
    if (hasFullBunTest && isBunTestSubset(job.command)) return false;
    if (browserPlan?.checks.has(job.command) || seen.has(job.command)) return false;
    seen.add(job.command);
    return true;
  });
  const gateRank = (job: GuardJob): number => {
    const gate = gateOfJob(job);
    if (gate === "static" || gate === "build") return 0;
    if (gate === "browser") return 2;
    return 1;
  };
  const ordered = scope === "all" || scope === "non-browser"
    ? [...eligible].sort((a, b) => gateRank(a) - gateRank(b))
    : eligible;
  let commands: GuardJob[];
  let units: BrowserGateUnit[];
  if (timings) {
    const work = [
      ...ordered.map(job => ({ job, seconds: timings.commands.get(job.check) ?? 10 })),
      ...(browserPlan?.units ?? []).map(unit => ({ ...unit, seconds: timings.units.get(unit.spec) ?? unit.seconds })),
    ];
    const lane = packBySeconds(work, parts)[part - 1]!;
    const chosen = new Set(lane.flatMap(item => "job" in item ? [item.job] : []));
    commands = ordered.filter(job => chosen.has(job));
    units = lane.filter((item): item is BrowserGateUnit => !("job" in item));
  } else {
    // Older receipts are bound to the original command slices and unit lanes.
    const size = Math.ceil(ordered.length / parts);
    commands = ordered.slice((part - 1) * size, part * size);
    units = browserPlan ? pack(browserPlan.units, parts)[part - 1]! : [];
  }
  const empty = browserPlan && part === 1
    ? [...browserPlan.checks].filter(([, check]) => !check.units.size).map(([command]) => command)
    : [];
  const items: RunItem[] = [
    ...commands.map(({ command }): RunItem => [command]),
    ...empty.map((command): RunItem => [command, null]),
    ...units.flatMap((unit) => unit.commands.map((command): RunItem => [command, unit.spec])),
  ];
  return { commands, units, empty, items };
}

async function runBrowserLanes(
  browserPlan: BrowserGatePlan,
  head: string,
  record: (result: RunRecord) => void,
  env: Record<string, string | undefined>,
  units: BrowserGateUnit[],
  empty: string[],
  part: number,
  parts: number,
): Promise<number> {
  if (part === 1) {
    for (const [command, check] of browserPlan.checks) {
      for (const { file, engine, reason } of check.omitted) console.log(`NONE\t${file}\t${engine}\t${reason}\t${command}`);
    }
  }
  for (const command of empty) record({ command, exitCode: 0, seconds: 0, gate: "browser", planner: { head, unit: null } });
  const started = performance.now();
  let failedUnits = 0;
  for (const unit of units) {
    const result = await runUnit(unit.file, unit.engine, { grep: unit.grep, cwd: process.cwd(), env });
    const exitCode = unitFailed(result.status) ? 1 : 0;
    failedUnits += exitCode;
    console.log(`UNIT\t${unit.file}\t${unit.engine}\t${result.status}\t${result.seconds.toFixed(1)}\t${result.message}`);
    for (const command of unit.commands) {
      record({ command, exitCode, seconds: Math.round(result.seconds), gate: "browser", planner: { head, unit: unit.spec } });
    }
  }
  const seconds = Math.round((performance.now() - started) / 1000);
  const expected = Math.round(units.reduce((total, unit) => total + unit.seconds, 0));
  console.log(`LANE\t${part}/${parts}\t${units.length} units\t${seconds}s\texpected ${expected}s\t${failedUnits} failed`);
  return failedUnits ? 1 : 0;
}

function runCommands(
  jobs: readonly GuardJob[],
  base: string,
  env: Record<string, string | undefined>,
  record: (result: RunRecord) => void,
): number {
  for (const job of jobs) {
    const gate = gateOfJob(job);
    const declaredEngines = gate === "browser" ? enginesForBrowserCheck(job.check) : [];
    const cleanupBaseline = job.check === "bottom-app-bar-toolbar:check"
      ? preparePrototypeBaseline(base, process.cwd(), env)
      : null;
    try {
      const t0 = Date.now();
      const child = Bun.spawnSync(["sh", "-c", job.command], {
        stdout: "pipe",
        stderr: "pipe",
        env,
      });
      const seconds = Math.round((Date.now() - t0) / 1000);
      const stderrLines = child.exitCode === 0 ? [] : child.stderr.toString().trim().split(/\r?\n/);
      const firstStderrLine = stderrLines[0] && summarizeStderrLine(stderrLines[0]);
      if (firstStderrLine) stderrLines[0] = firstStderrLine;
      const result: RunRecord = {
        command: job.command,
        exitCode: child.exitCode ?? 1,
        seconds,
        gate,
        ...(firstStderrLine ? { firstStderrLine } : {}),
        ...(declaredEngines.length > 0 ? { declaredEngines } : {}),
      };
      record(result);
      const status = child.exitCode === 0 ? "pass" : `FAIL(rc=${child.exitCode})`;
      console.log(`ROW|${gate}|${job.command}|${status}|${seconds}`);
      if (child.exitCode !== 0) {
        const output = `${child.stdout.toString()}\n${stderrLines.join("\n")}`.trim();
        if (output) {
          const lines = output.split(/\r?\n/);
          const excerpt = firstStderrLine && stderrLines.length > 30
            ? [firstStderrLine, ...lines.slice(-29)]
            : lines.slice(-30);
          console.error(excerpt.map(redactDiagnostic).join("\n"));
        }
        return child.exitCode ?? 1;
      }
    } finally {
      cleanupBaseline?.();
    }
  }
  return 0;
}

async function runSubcommand(argv: readonly string[]): Promise<number> {
  const { flags } = parseFlags(argv);
  const planPath = flags.get("plan")?.[0];
  const outPath = flags.get("out")?.[0];
  if (!planPath || !outPath) {
    console.error("Usage: bun scripts/gate-log.ts run --plan <guard.json> --out <results.jsonl> [--only static|tests|package|browser|non-browser] [--unit-part <i/4> | --chunk <i/n> | --part <i/n> --static-receipt <static.jsonl>] [--browser-runner commands|planner] [--config <merge-gate.json>]");
    return 2;
  }
  const plan = JSON.parse(readFileSync(planPath, "utf8")) as GuardPlan;
  const unitPartFlag = flags.get("unit-part")?.[0];
  const partFlag = flags.get("part")?.[0];
  const chunkFlag = flags.get("chunk")?.[0];
  const onlyFlag = flags.get("only")?.[0];
  if (unitPartFlag) {
    if (partFlag || chunkFlag || (onlyFlag && onlyFlag !== "tests")) {
      throw new Error("--unit-part i/4 runs unit-test shards only (cannot combine with --part, --chunk, or non-tests --only)");
    }
    const unitMatch = /^(\d+)[/](\d+)$/.exec(unitPartFlag);
    const unitPart = Number(unitMatch?.[1]);
    const unitParts = Number(unitMatch?.[2]);
    if (!Number.isSafeInteger(unitPart) || !Number.isSafeInteger(unitParts) || unitParts !== 4 || unitPart < 1 || unitPart > unitParts) {
      throw new Error(`Invalid --unit-part ${unitPartFlag}; expected i/4 (1-indexed)`);
    }
    const tree = assertCleanCheckoutAtHead(process.cwd(), plan.head);
    const receipt = runTestShard(unitPart, unitParts, { head: plan.head });
    writeBoundTestShard(outPath, plan, receipt, tree);
    console.log(`UNIT_SHARD|${receipt.part}/${receipt.parts}|files=${receipt.reportedFiles.length}|tests=${receipt.tests}|failures=${receipt.failures}|${receipt.seconds}s`);
    return receipt.exitCode;
  }
  if (partFlag && chunkFlag) {
    throw new Error("Pass either --part i/n or --chunk i/n, not both");
  }
  if (partFlag && onlyFlag && onlyFlag !== "browser") {
    throw new Error(`--part ${partFlag} is browser-only (cannot combine with --only ${onlyFlag})`);
  }
  const scope = RUN_SCOPES.find((name) => name === (partFlag ? "browser" : (onlyFlag ?? "all")));
  if (!scope) throw new Error(`Unknown run scope: ${onlyFlag}`);
  const chunk = partFlag ?? chunkFlag ?? "1/1";
  const match = /^(\d+)[/](\d+)$/.exec(chunk);
  const part = Number(match?.[1]);
  const parts = Number(match?.[2]);
  if (!Number.isSafeInteger(part) || !Number.isSafeInteger(parts) || part < 1 || part > parts) {
    throw new Error(`Invalid run chunk ${chunk}; expected i/n (1-indexed)`);
  }

  const actual = Bun.spawnSync(["git", "rev-parse", "HEAD"], { stdout: "pipe", stderr: "pipe" });
  if (actual.exitCode !== 0 || actual.stdout.toString().trim() !== plan.head) {
    throw new Error(`Gate run needs a checkout at ${plan.head}`);
  }
  const comparison: GuardComparisonRef = { base: plan.base, branch: flags.get("branch")?.[0] ?? "next", head: plan.head };
  const fullGroups = flags.has("full-groups") || flags.get("release")?.[0] === "minor";
  const jobs = fullGroups ? withFullGroups(plan.jobs, comparison) : plan.jobs;

  const staticReceipt = flags.get("static-receipt")?.[0];
  if (partFlag || staticReceipt) {
    if (partFlag && !staticReceipt) {
      throw new Error(`--part ${partFlag} refuses to start without --static-receipt <static.jsonl> proving static and build passed at ${plan.head}`);
    }
    const requiredStatic = [...new Set(
      jobs
        .filter((job) => {
          const gate = gateOfJob(job);
          return gate === "static" || gate === "build";
        })
        .map((job) => job.command),
    )];
    verifyStaticBuildReceipt(
      staticReceipt!,
      plan,
      requiredStatic,
      parseRunRecords,
      (header) => scheduleLane(jobs, header.scope, header.part, header.parts).items,
    );
  }
  const wanted = browserRunner(flags);
  const browserPlan = wanted === "planner" && (scope === "all" || scope === "browser") && existsSync("browser-checks/timings.ts")
    ? browserPlanAtHead(jobs, plan.head)
    : undefined;
  const packing: LanePacking | undefined = parts > 1 ? "seconds" : undefined;
  const timings = packing ? gateLaneTimingsAtHead(plan.head) : undefined;
  const scheduled = scheduleLane(jobs, scope, part, parts, browserPlan, timings);
  const start: RunStart = {
    type: "start", head: plan.head, base: plan.base, digest: planDigest(plan),
    mode: browserPlan ? "planner" : "commands", scope, part, parts, packing, items: scheduled.items,
  };
  writeFileSync(outPath, `${JSON.stringify(start)}\n`, { flag: "wx" });
  let count = 0;
  const record = (result: RunRecord): void => {
    appendFileSync(outPath, `${JSON.stringify(result)}\n`);
    count++;
  };
  const env = buildRunEnv(process.env, plan.head);
  const commandExit = runCommands(scheduled.commands, plan.base, env, record);
  const exitCode = commandExit || (browserPlan
    ? await runBrowserLanes(browserPlan, plan.head, record, env, scheduled.units, scheduled.empty, part, parts)
    : 0);
  appendFileSync(outPath, `${JSON.stringify({ type: "end", count })}\n`);
  return exitCode;
}

function changedFilesBetween(base: string, head: string): string[] {
  const res = Bun.spawnSync(["git", "diff", "--name-only", "--no-renames", `${base}...${head}`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (res.exitCode !== 0) {
    throw new Error(`could not derive changed files for ${base.slice(0, 9)}...${head.slice(0, 9)}: ${res.stderr.toString().trim()}`);
  }
  return res.stdout.toString().split(/\r?\n/).map(line => line.trim()).filter(Boolean).sort();
}

function detectBaseBranch(base: string): string | undefined {
  const res = Bun.spawnSync(["git", "for-each-ref", "--format=%(refname:short)", "--contains", base, "refs/heads"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (res.exitCode !== 0) return undefined;
  const branches = [...new Set(res.stdout.toString().split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
  if (branches.length === 1) return branches[0];
  const release = branches.filter((branch) => RELEASE_BASE_BRANCH_RE.test(branch));
  return release.length === 1 ? release[0] : undefined;
}

const parseChangedFilesCount = (raw: string | undefined): number | undefined =>
  raw === undefined ? undefined : Number(raw);

async function changedFilesAndCorePaths(base: string, head: string): Promise<{ changedFiles: string[]; extraCorePaths: string[] }> {
  const changedFiles = changedFilesBetween(base, head);
  const extraCorePaths = await resolveThemeCorePaths(async file => {
    const res = Bun.spawnSync(["git", "show", `${base}:${file}`], { stdout: "pipe", stderr: "pipe" });
    return res.exitCode === 0 ? res.stdout.toString() : null;
  });
  return { changedFiles, extraCorePaths };
}

function readHeadPackageScripts(head: string): Record<string, string> | undefined {
  const res = Bun.spawnSync(["git", "show", `${head}:package.json`], { stdout: "pipe", stderr: "pipe" });
  if (res.exitCode !== 0) return undefined;
  try {
    const parsed = JSON.parse(res.stdout.toString()) as { scripts?: Record<string, string> };
    return parsed.scripts && typeof parsed.scripts === "object" ? parsed.scripts : undefined;
  } catch {
    return undefined;
  }
}

async function renderSubcommand(argv: readonly string[]): Promise<number> {
  const { flags } = parseFlags(argv);
  const planPath = flags.get("plan")?.[0];
  const runPaths = flags.get("runs") ?? [];
  const unitShardPaths = flags.get("unit-shards") ?? [];
  const lane = flags.get("lane")?.[0] as "fast" | "core" | undefined;
  const size = flags.get("size")?.[0];
  const agent = flags.get("agent")?.[0];
  const fullCi = flags.get("full-ci")?.[0];
  const outPath = flags.get("out")?.[0];
  const extraPaths = flags.get("extra-runs") ?? [];
  const extraPlanPath = flags.get("extra-plan")?.[0];
  const releaseFlag = flags.get("release")?.[0];
  const fullGroups = flags.has("full-groups") || (Boolean(releaseFlag) && releaseFlag !== "docs");
  const explicitBranch = flags.get("branch")?.[0];
  const changedFilesCount = parseChangedFilesCount(flags.get("changed-files-count")?.[0] ?? flags.get("file-count")?.[0]);
  const repo = flags.get("repo")?.[0] ?? "floor/material";

  if (!planPath || !lane || !size || !agent || (runPaths.length === 0 && unitShardPaths.length === 0 && !fullCi)) {
    console.error("Usage: bun scripts/gate-log.ts render --plan <guard.json> --runs <a.jsonl> [--runs <b.jsonl> ...] [--unit-shards <u.jsonl> ...] --lane <fast|core> --size <text> --agent '<Model · role>' [--full-ci <id>] [--full-groups] [--extra-plan <extra.json> --extra-runs <c.jsonl>] [--out <log.md>]");
    return 2;
  }

  const plan = JSON.parse(readFileSync(planPath, "utf8")) as GuardPlan;
  const headScripts = readHeadPackageScripts(plan.head);
  const envBranch = process.env.GITHUB_BASE_REF?.trim();
  let branch = explicitBranch
    ?? (envBranch || (isReleaseGateLog({ branch: explicitBranch, fullCi, releaseFlag }) ? "main" : "next"));
  if (isReleaseGateLog({ branch, fullCi, releaseFlag }) && !fullGroups) {
    console.error("gate-log render: refusing to render a release gate log without --full-groups (release PRs must cover the full GROUPS + guard-checks set).");
    return 1;
  }
  const comparison: GuardComparisonRef = { base: plan.base, branch, head: plan.head };
  const jobs = fullGroups ? withFullGroups(plan.jobs, comparison, headScripts) : plan.jobs;
  let browserPlan: BrowserGatePlan | undefined;
  let timings: GateLaneTimings | undefined;
  const timingsFor = (header: RunStart) => header.packing ? (timings ??= gateLaneTimingsAtHead(plan.head)) : undefined;
  const records = runPaths.length > 0
    ? readRunEvidence(runPaths, plan, (header) => {
        if (header.mode === "planner") {
          if (header.scope !== "all" && header.scope !== "browser") throw new Error("planner evidence must include browser work");
          browserPlan ??= browserPlanAtHead(jobs, plan.head);
        }
        return scheduleLane(jobs, header.scope, header.part, header.parts, header.mode === "planner" ? browserPlan : undefined, timingsFor(header)).items;
      }, parseRunRecords)
    : [];
  const extraRecords: RunRecord[] = [];
  if (unitShardPaths.length > 0) {
    const tree = assertCleanCheckoutAtHead(process.cwd(), plan.head);
    const verified = readBoundTestShards(unitShardPaths, plan, countReferenceTests(), discoverTestFiles(), tree);
    if (jobs.some((job) => job.command === "bun test --isolate")) records.push(verified.record);
    else extraRecords.push(verified.record);
  }
  if (extraPaths.length || extraPlanPath) {
    if (!extraPlanPath || !extraPaths.length) throw new Error("--extra-runs and --extra-plan must be supplied together");
    const extraPlan = JSON.parse(readFileSync(extraPlanPath, "utf8")) as GuardPlan;
    if (extraPlan.head !== plan.head || extraPlan.base !== plan.base) throw new Error(`${extraPlanPath}: extra plan head or base differs`);
    const planned = new Set(jobs.map((job) => job.command));
    if (extraPlan.jobs.some((job) => planned.has(job.command))) throw new Error(`${extraPlanPath}: extra plan overlaps the guard plan`);
    extraRecords.push(...readRunEvidence(extraPaths, extraPlan, (header) => {
      if (header.mode !== "commands") throw new Error("extra evidence must use commands mode");
      return scheduleLane(extraPlan.jobs, header.scope, header.part, header.parts, undefined, timingsFor(header)).items;
    }, parseRunRecords));
    const recorded = new Set(extraRecords.map((record) => record.command));
    const missing = extraPlan.jobs.find((job) => !recorded.has(job.command));
    if (missing) throw new Error(`${extraPlanPath}: missing extra evidence for ${missing.command}`);
  }
  const { changedFiles, extraCorePaths } = await changedFilesAndCorePaths(plan.base, plan.head);
  const detectedRelease = isReleaseGateLog({ changedFiles, branch: explicitBranch, fullCi, releaseFlag });
  branch = explicitBranch ?? (envBranch || (detectedRelease ? "main" : detectBaseBranch(plan.base)));
  if (!branch) {
    throw new Error("gate-log render: cannot determine target branch or release context; pass --branch or --release");
  }
  if (isReleaseGateLog({ changedFiles, branch, fullCi, releaseFlag }) && !fullGroups) {
    console.error("gate-log render: refusing to render a release gate log without --full-groups (release PRs must cover the full GROUPS + guard-checks set).");
    return 1;
  }
  const signature = agent.startsWith("**Agent:**") ? agent : `**Agent:** ${agent}`;
  const rules = loadDefaultRules();
  let markdown: string;
  try {
    markdown = renderGateLog({
      base: plan.base,
      head: plan.head,
      lane,
      jobs,
      records,
      extraRecords,
      size,
      signature,
      fullCi,
      fullCiCheck: fullCi ? (id, head) => verifyFullCiRun(id, head, repo) : undefined,
      headCiFiles: readHeadCiFilesFromGit(plan.head),
      browserPlan,
      rules,
      changedFiles,
      extraCorePaths,
      branch,
      releaseFlag,
      changedFilesCount,
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }

  const enginesByUnit = new Map(browserPlan?.units.map((unit) => [unit.spec, unit.engine]));
  const failedEngines = new Set<string>();
  for (const { command, exitCode, planner } of records) {
    const engine = planner?.unit && enginesByUnit.get(planner.unit);
    if (engine && exitCode !== 0) failedEngines.add(`${command} failed in ${engine}`);
  }
  for (const failure of failedEngines) console.error(failure);

  if (outPath) writeFileSync(outPath, markdown);
  else process.stdout.write(markdown);
  return 0;
}

async function verifySubcommand(argv: readonly string[]): Promise<number> {
  const { positional, flags } = parseFlags(argv);
  const logPath = positional[0];
  if (!logPath) {
    console.error("Usage: bun scripts/gate-log.ts verify <log.md | -> [--plan <guard.json>] [--base <sha>] [--branch <next|main>] [--full-groups | --release minor] [--rules <rules.json>] [--repo <owner/name>]");
    return 2;
  }
  const body = logPath === "-" ? readFileSync(0, "utf8") : readFileSync(logPath, "utf8");
  const rulesPath = flags.get("rules")?.[0];
  const rules = rulesPath && existsSync(rulesPath)
    ? (JSON.parse(readFileSync(rulesPath, "utf8")) as MergeEvidenceRules)
    : loadDefaultRules();

  const preliminary = parseGateLog(body, rules);
  const planPath = flags.get("plan")?.[0];
  const baseOverride = flags.get("base")?.[0];
  const explicitBranch = flags.get("branch")?.[0];
  const releaseFlag = flags.get("release")?.[0];
  const changedFilesCount = parseChangedFilesCount(flags.get("changed-files-count")?.[0] ?? flags.get("file-count")?.[0]);
  const repo = flags.get("repo")?.[0] ?? "floor/material";
  let plan: GuardPlan;
  if (planPath) {
    plan = JSON.parse(readFileSync(planPath, "utf8")) as GuardPlan;
  } else {
    const base = baseOverride ?? preliminary.next;
    if (!base || !preliminary.head) {
      console.error("Cannot verify coverage: gate log is missing valid Head or Next SHA.");
      for (const gap of preliminary.gaps) console.error(`  - ${gap}`);
      return 1;
    }
    const selectorRef = flags.get("selector-ref")?.[0] ?? base;
    plan = loadGuardPlanFromBase(base, preliminary.head, undefined, selectorRef);
  }

  if (plan.head !== preliminary.head || plan.base !== (baseOverride ?? preliminary.next)) {
    throw new Error("Gate log head or base does not match the plan");
  }
  const { changedFiles, extraCorePaths } = await changedFilesAndCorePaths(plan.base, plan.head);
  const detectedRelease = isReleaseGateLog({
    changedFiles,
    branch: explicitBranch,
    fullCi: preliminary.fullCi,
    body,
    releaseFlag,
  });
  const branch = explicitBranch ?? (detectedRelease ? "main" : baseOverride ? "main" : "next");
  const headScripts = readHeadPackageScripts(plan.head);
  const selectionFull = releaseFlag !== "docs"
    && selectionRequiresFullGroups({ files: changedFiles, scripts: headScripts }).full;
  const fullGroups = flags.has("full-groups") || (Boolean(releaseFlag) && releaseFlag !== "docs") || detectedRelease || selectionFull;
  const comparison: GuardComparisonRef = { base: plan.base, branch, head: plan.head };
  const needsBrowserPlan = preliminary.rows.some((row) => row.result.startsWith(NO_PLAYWRIGHT_UNITS));
  const browserPlan = needsBrowserPlan
    ? browserPlanAtHead(fullGroups ? withFullGroups(plan.jobs, comparison, headScripts) : plan.jobs, plan.head)
    : undefined;
  const result = verifyGateLogCoverage(body, plan.jobs, rules, {
    requireFullGroups: fullGroups,
    comparison,
    fullCiCheck: (id, head) => verifyFullCiRun(id, head, repo),
    headCiFiles: readHeadCiFilesFromGit(plan.head),
    browserPlan,
    changedFiles,
    extraCorePaths,
    releaseFlag,
    changedFilesCount,
    headScripts,
  });
  const expectedCount = fullGroups ? withFullGroups(plan.jobs, comparison, headScripts).length : plan.jobs.length;
  if (result.ok) {
    console.log(`gate-log verify: pass (${expectedCount} ${fullGroups ? "full-GROUPS + guard-checks" : "guard-checks"} picks covered at ${plan.head.slice(0, 9)} over ${plan.base.slice(0, 9)})`);
    return 0;
  }
  console.error(`gate-log verify: FAIL (${result.gaps.length} gap(s), ${result.missing.length} missing pick(s))`);
  for (const gap of result.gaps) console.error(`  - ${gap}`);
  return 1;
}

if (import.meta.main) {
  const [subcommand, ...rest] = process.argv.slice(2);
  let code: number;
  if (subcommand === "run") code = await runSubcommand(rest);
  else if (subcommand === "render") code = await renderSubcommand(rest);
  else if (subcommand === "verify") code = await verifySubcommand(rest);
  else {
    console.error("Usage: bun scripts/gate-log.ts <run|render|verify> ...");
    code = 2;
  }
  process.exit(code);
}
