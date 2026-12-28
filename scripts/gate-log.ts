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
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { pack, packBySeconds, runUnit, unitFailed, type Timings } from "../browser-checks/timings";
import type { BrowserSpec } from "./browser-check-command";
import { GROUPS, QUEUED_BRANCH, selectionRequiresFullGroups } from "./ci-checks";
import { changedCheckDefinitions, closedCheckScope, CLOSED_FILE_MATRIX_CHECKS, formatCheckCommand, isGateSelectorFile, laneCommands, normalizeExpectedCommand, unionCheckScripts } from "./ci-check-plan";
import { checkCommandCoverage, coverageReviewFiles, removedCheckScripts, type CheckScriptCoverage } from "./ci-command-coverage";
import { noBrowserUnitsResult, planBrowserChecks, withBrowserSpecs, type BrowserGatePlan, type BrowserGateUnit } from "./gate-browser-plan";
import { planDigest, readRunEvidence, RUN_SCOPES, type LanePacking, type RunItem, type RunMode, type RunScope, type RunStart } from "./gate-run-evidence";
import { laneOfChangedFiles, parseGateLog, resolveThemeCorePaths, type MergeEvidenceRules, type ParsedGateLog } from "./merge-evidence";
import { PACKAGE_CHECKS } from "./package-job-checks";
import { classifyReleasePr, isPackageJsonVersionOnly, type ReleaseType } from "./release-scope";

export type GateKind = "repro" | "static" | "tests" | "build" | "package" | "browser" | "extra";

export interface GuardJob {
  check: string;
  command: string;
  engine: string | null;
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
}

export type FullCiChecker = (runId: string, head: string) => FullCiVerification;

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
  extraRecords?: readonly RunRecord[];
  changedChecks?: readonly string[];
  coverageReview?: readonly string[];
  browserPlan?: BrowserGatePlan;
  /** Rules and changed files used to derive the lane; when supplied, a mismatched lane is refused. */
  rules?: MergeEvidenceRules;
  changedFiles?: readonly string[];
  extraCorePaths?: readonly string[];
}

export interface VerifyGateLogOptions {
  /** Exact passing rows demanded by the merge lane's trusted selector. */
  selectorCommands?: readonly string[];
  /** Stable releases can prove browser rows with their verified Full CI run. */
  selectorFullCi?: boolean;
  scriptCoverage?: CheckScriptCoverage;
  /** Require every browser check in `GROUPS` (e.g. for a release gate log). */
  requireFullGroups?: boolean;
  releaseType?: ReleaseType | null;
  /** Comparison metadata for formatting GROUPS commands (e.g. MATRIX_BASE_SHA=<base>). */
  comparison?: GuardComparisonRef;
  /** Optional verifier for Full CI runs referenced by the log (defaults to no-op in pure calls; CLI passes gh api verifier). */
  fullCiCheck?: FullCiChecker;
  browserPlan?: BrowserGatePlan;
  /** Changed files used to derive the lane with laneOfChangedFiles; the log Lane must match. */
  changedFiles?: readonly string[];
  extraCorePaths?: readonly string[];
  /** Trusted base and candidate script inventories, unioned for full-GROUPS coverage. */
  baseScripts?: Readonly<Record<string, string>>;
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
}

const ENGINE_ORDER = ["chromium", "firefox", "webkit"] as const;
const FULL_CI_NA_RE = /^n\/a:\s*covered by Full CI (\d{8,})$/;
const FULL_BUN_TEST_NA_RE = /^n\/a:\s*covered by full bun test\b/i;
const NO_PLAYWRIGHT_UNITS = "n/a: no Playwright units for ";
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

export function gateOfJob(job: Pick<GuardJob, "check" | "engine">): GateKind {
  if (job.engine !== null) return "browser";
  if (job.check === "build") return "build";
  if (job.check.startsWith("bun test")) return "tests";
  if (PACKAGE_CHECKS.has(job.check)) return "package";
  return "static";
}

/** Return the engines declared by `GROUPS` for a browser check, or `[]` if none. */
export function declaredEnginesOfCheck(check: string): string[] {
  for (const group of GROUPS) {
    if (group.checks.includes(check)) {
      return group.browsers.split(/\s+/).filter(Boolean);
    }
  }
  return [];
}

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

export function closedFileCoverageJobs(
  files: readonly string[] | undefined,
  comparison?: GuardComparisonRef,
  releaseType?: ReleaseType | null,
): GuardJob[] {
  const scope = files && closedCheckScope(files, releaseType);
  if (!scope) return [];
  const tests: GuardJob = { check: "bun test", command: "bun test", engine: null };
  return scope === "mixed" ? [tests] : [
    tests,
    ...CLOSED_FILE_MATRIX_CHECKS.flatMap(check => declaredEnginesOfCheck(check).map(engine => ({
      check, engine, command: formatCheckCommand(check, comparison),
    }))),
  ];
}

/** Combine required rows, preferring an engine-specific job over an unbound duplicate. */
export function unionGuardJobs(...lists: readonly (readonly GuardJob[])[]): GuardJob[] {
  const commands = new Map<string, Map<string | null, GuardJob>>();
  for (const list of lists) {
    for (const job of list) {
      let engines = commands.get(job.command);
      if (!engines) commands.set(job.command, engines = new Map());
      if (job.engine) engines.delete(null);
      else if (engines.size > 0) continue;
      const previous = engines.get(job.engine);
      if (!previous || (!previous.specs && job.specs)) engines.set(job.engine, job);
    }
  }
  const order: readonly GateKind[] = ["build", "static", "package", "tests", "browser"];
  return [...commands.values()].flatMap(engines => [...engines.values()])
    .sort((left, right) => order.indexOf(gateOfJob(left)) - order.indexOf(gateOfJob(right)));
}

/** Merge `guard-checks --json` jobs with the full `GROUPS` browser set. */
export function withFullGroups(
  jobs: readonly GuardJob[],
  comparison?: GuardComparisonRef,
  headScripts?: Readonly<Record<string, string>>,
): GuardJob[] {
  const out: GuardJob[] = [...jobs];
  const seen = new Set(jobs.map((job) => `${job.command}\0${job.engine ?? ""}`));
  for (const job of fullGroupsJobs(comparison, headScripts)) {
    const key = `${job.command}\0${job.engine ?? ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(job);
    }
  }
  return out;
}

/** Verify via `gh api` that a GitHub Actions Full CI run is a completed success at `head`. */
export function verifyFullCiRun(runId: string, head: string, repo = "floor/material"): FullCiVerification {
  if (!/^\d{8,}$/.test(runId)) return { ok: false, reason: `invalid Full CI run id: ${runId}` };
  const child = Bun.spawnSync(
    ["gh", "api", `repos/${repo}/actions/runs/${runId}`],
    { stdout: "pipe", stderr: "pipe" },
  );
  if (child.exitCode !== 0) {
    return { ok: false, reason: `gh api failed for Full CI ${runId}: ${child.stderr.toString().trim()}` };
  }
  let data: { status?: string; conclusion?: string | null; head_sha?: string };
  try {
    data = JSON.parse(child.stdout.toString()) as { status?: string; conclusion?: string | null; head_sha?: string };
  } catch {
    return { ok: false, reason: `unparseable gh api response for Full CI ${runId}` };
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
  return { ok: true };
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
  if (options.changedFiles !== undefined && options.rules !== undefined) {
    const derived = laneOfChangedFiles([...options.changedFiles], options.rules, options.extraCorePaths);
    if (lane !== derived) throw new Error(`Gate log Lane: ${lane} does not match the lane derived from changed files: ${derived}`);
  }
  if (!size.trim()) throw new Error("Size line must not be empty");
  if (!/^\*\*Agent:\*\* .+ · .+$/.test(signature.trim())) {
    throw new Error(`Invalid Agent signature line: ${signature}`);
  }
  if (fullCi !== undefined) {
    if (!/^\d{8,}$/.test(fullCi)) throw new Error(`Invalid Full CI run id: ${fullCi}`);
    if (fullCiCheck) {
      const verified = fullCiCheck(fullCi, head);
      if (!verified.ok) throw new Error(verified.reason ?? `Full CI ${fullCi} is not a completed success at ${head}`);
    }
  }

  for (const [i, rec] of records.entries()) validateRecord(rec, i);
  for (const [i, rec] of extraRecords.entries()) validateRecord(rec, i);

  const byCommand = new Map<string, RunRecord[]>();
  for (const rec of records) {
    let list = byCommand.get(rec.command);
    if (!list) byCommand.set(rec.command, (list = []));
    list.push(rec);
  }

  // Group expected jobs by exact command in selector order.
  const grouped = new Map<string, { job: GuardJob; isBrowser: boolean }>();
  for (const job of jobs) {
    let entry = grouped.get(job.command);
    if (!entry) {
      entry = { job, isBrowser: job.engine !== null };
      grouped.set(job.command, entry);
    } else if (job.engine !== null) {
      entry.isBrowser = true;
    }
  }

  const missing: string[] = [];
  const rows: Array<{ gate: GateKind; command: string; result: string; seconds: number }> = [];
  const usedEngines = new Set<string>();

  for (const { job, isBrowser } of grouped.values()) {
    const gate = gateOfJob(job);
    const matched = byCommand.get(job.command);
    if (isBrowser) {
      if (matched && matched.length > 0) {
        if (matched.some((record) => record.planner)) {
          const check = browserPlan?.checks.get(job.command);
          if (!check) throw new Error(`No Playwright plan for ${job.command}`);
          const expected = check.units.size ? check.units : new Set([null]);
          const observed = new Set(matched.map((record) => record.planner?.unit));
          if (matched.some((record) => record.planner?.head !== head)
            || matched.length !== expected.size || [...expected].some((unit) => !observed.has(unit))) {
            throw new Error(`Incomplete or unexpected Playwright evidence for ${job.command}`);
          }
          for (const engine of check.engines) usedEngines.add(engine);
          const passed = matched.every((record) => record.exitCode === 0);
          const applicable = check.units.size > 0;
          const seconds = matched.reduce((sum, record) => sum + record.seconds, 0);
          if (!applicable && seconds !== 0) throw new Error(`Unexpected time for a check without Playwright units: ${job.command}`);
          const result = passed ? (applicable ? "pass" : noBrowserUnitsResult(check)) : "fail";
          rows.push({ gate, command: job.command, result, seconds });
          continue;
        }
        const declared = declaredEnginesOfCheck(job.check);
        for (const rec of matched) {
          for (const engine of rec.declaredEngines ?? declared) usedEngines.add(engine);
        }
        const passed = matched.every((rec) => rec.exitCode === 0);
        const seconds = matched.reduce((sum, rec) => sum + rec.seconds, 0);
        rows.push({ gate, command: job.command, result: passed ? "pass" : "fail", seconds });
      } else if (fullCi) {
        for (const engine of ENGINE_ORDER) usedEngines.add(engine);
        rows.push({ gate, command: job.command, result: `n/a: covered by Full CI ${fullCi}`, seconds: 0 });
      } else {
        missing.push(job.command);
      }
      continue;
    }

    if (!matched || matched.length === 0) {
      missing.push(job.command);
      continue;
    }
    const rec = matched[matched.length - 1]!;
    if (matched.some((record) => record.planner)) throw new Error(`Unexpected Playwright evidence for ${job.command}`);
    rows.push({
      gate: rec.gate ?? gate,
      command: job.command,
      result: rec.exitCode === 0 ? "pass" : "fail",
      seconds: rec.seconds,
    });
  }

  if (missing.length > 0) {
    throw new Error(`Missing recorded run results for ${missing.length} guard-checks pick(s): ${missing.join(", ")}`);
  }

  // Append any additional actually-run commands not already in guard-checks.
  const seenCommands = new Set(rows.map((row) => row.command));
  for (const rec of extraRecords) {
    if (seenCommands.has(rec.command)) continue;
    if (rec.planner) throw new Error(`Unexpected extra Playwright evidence for ${rec.command}`);
    seenCommands.add(rec.command);
    const gate: GateKind = rec.gate ?? (rec.declaredEngines?.length ? "browser" : "extra");
    if (gate === "browser") {
      for (const engine of rec.declaredEngines ?? []) usedEngines.add(engine);
    }
    rows.push({
      gate,
      command: rec.command,
      result: rec.exitCode === 0 ? "pass" : "fail",
      seconds: rec.seconds,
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
  if (failureDetails.length) lines.push("", "Failure diagnostics", "", ...failureDetails);
  const changedChecks = options.changedChecks?.filter(check => jobs.some(job => job.check === check));
  if (changedChecks?.length) lines.push("", `Changed check scripts: ${changedChecks.map(check => `\`${check}\``).join(", ")}`);
  if (options.coverageReview?.length) lines.push("", `Coverage review — look here: ${options.coverageReview.map(file => `\`${file}\``).join(", ")}`);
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
  if (options.changedFiles !== undefined) {
    const derived = laneOfChangedFiles([...options.changedFiles], rules, options.extraCorePaths);
    if (parsed.lane !== derived) {
      laneGaps.push(`gate log declares Lane: ${parsed.lane ?? "missing"} but changed files require ${derived}`);
    }
  }
  const scope = options.changedFiles && closedCheckScope(options.changedFiles, options.releaseType);
  const requireFullGroups = scope === "mixed" || (options.requireFullGroups ?? (
    options.releaseType !== "docs" && options.changedFiles !== undefined
    && selectionRequiresFullGroups({ files: options.changedFiles, scripts: options.headScripts }).full
  ));
  const byCommand = new Map<string, { result: string; gate: string; seconds: number }>();
  for (const row of parsed.rows) {
    byCommand.set(row.command, row);
  }
  const hasPassingFullBunTest = byCommand.get("bun test")?.result === "pass";

  const comparison = options.comparison;
  const scriptCoverage = options.scriptCoverage;
  const removed = new Set(removedCheckScripts(scriptCoverage?.baseScripts, scriptCoverage?.headScripts));
  const retiredCommands = new Set([...removed].flatMap(check => [formatCheckCommand(check, comparison), `bun run ${check}`]));
  const selectorCommands = new Set(options.selectorCommands?.filter(command => !retiredCommands.has(command)));
  const floor = unionGuardJobs(expectedJobs, closedFileCoverageJobs(options.changedFiles, comparison, options.releaseType));
  const jobsToCheck = requireFullGroups
    ? withFullGroups(floor, comparison, unionCheckScripts(options.baseScripts, options.headScripts))
    : floor;

  const expectedByCommand = new Map<string, { isBrowser: boolean }>();
  const expectedEngines = new Set<string>();
  for (const job of jobsToCheck) {
    if (removed.has(job.check)) continue;
    const command = selectorCommands.has(job.command)
      ? job.command
      : normalizeExpectedCommand(job.check, job.command, comparison);
    const prev = expectedByCommand.get(command);
    if (!prev) expectedByCommand.set(command, { isBrowser: job.engine !== null });
    else if (job.engine !== null) prev.isBrowser = true;
    if (job.engine) expectedEngines.add(job.engine);
  }

  for (const command of selectorCommands) {
    if (!expectedByCommand.has(command)) expectedByCommand.set(command, { isBrowser: false });
  }
  const missing: string[] = [];
  const failed: string[] = [];
  const invalidNa: string[] = [];
  const referencedFullCiIds = new Set<string>(parsed.fullCi);

  for (const [command, { isBrowser }] of expectedByCommand) {
    const row = byCommand.get(command);
    if (!row) {
      missing.push(command);
      continue;
    }
    if (row.result === "pass") continue;
    if (row.result === "fail") {
      failed.push(command);
      continue;
    }
    if (selectorCommands.has(command)
        && !(options.selectorFullCi && isBrowser && FULL_CI_NA_RE.test(row.result))) {
      invalidNa.push(`${command} (${row.result})`);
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
        continue;
      }
      const check = options.browserPlan?.checks.get(command);
      if (check && !check.units.size && row.gate === "browser" && row.seconds === 0 && row.result === noBrowserUnitsResult(check)) continue;
      invalidNa.push(`${command} (${row.result})`);
      continue;
    }
    if (command.startsWith("bun test ") && hasPassingFullBunTest && FULL_BUN_TEST_NA_RE.test(row.result)) {
      continue;
    }
    invalidNa.push(`${command} (${row.result})`);
  }

  const reportedEngines = new Set((parsed.engines ?? "").split(/\s+/).filter((e) => e && e !== "none"));
  const missingEngines: string[] = [];
  for (const engine of expectedEngines) {
    if (!reportedEngines.has(engine)) missingEngines.push(engine);
  }

  const fullCiGaps: string[] = [];
  if (options.fullCiCheck && parsed.head) {
    for (const runId of referencedFullCiIds) {
      const verified = options.fullCiCheck(runId, parsed.head);
      if (!verified.ok) fullCiGaps.push(verified.reason ?? `Full CI ${runId} failed verification`);
    }
  }

  const commandGaps = scriptCoverage ? checkCommandCoverage({ ...scriptCoverage, changedFiles: options.changedFiles }, new Set([
    ...jobsToCheck.filter(job => removed.has(job.check)).map(job => job.check),
    ...Object.keys(scriptCoverage.headScripts).filter(check => {
      const row = byCommand.get(formatCheckCommand(check, comparison)) ?? byCommand.get(`bun run ${check}`);
      if (row?.result === "pass") return true;
      if (!options.selectorFullCi || row?.gate !== "browser") return false;
      const full = FULL_CI_NA_RE.exec(row.result)?.[1];
      return full !== undefined && parsed.fullCi.includes(full);
    }),
  ])) : [];
  const reviewGaps: string[] = [];
  if (scriptCoverage && options.changedFiles?.length) {
    const expectedReview = coverageReviewFiles(
      options.changedFiles,
      scriptCoverage.readBaseSpec ?? (() => null),
      scriptCoverage.readHeadSpec ?? (() => null),
    );
    if (expectedReview.length) {
      const noted = new Set<string>();
      for (const match of body.matchAll(/^Coverage review — look here:\s*(.+)$/gm)) {
        for (const item of match[1]!.matchAll(/`([^`]+)`/g)) noted.add(item[1]!);
      }
      const missingReview = expectedReview.filter(file => !noted.has(file));
      if (missingReview.length) {
        reviewGaps.push(`missing coverage review note for: ${missingReview.join(", ")}`);
      }
    }
  }
  const missingSelectorCommands = missing.filter(command => selectorCommands.has(command));
  const gaps = [
    ...parsed.gaps,
    ...laneGaps,
    ...commandGaps,
    ...reviewGaps,
    ...missingSelectorCommands.map(command => `missing row for selector pick: ${command}`),
    ...missing.filter(command => !selectorCommands.has(command)).map((command) => `missing guard-checks pick: ${command}`),
    ...invalidNa.map((detail) => `disallowed n/a on required pick: ${detail}`),
    ...missingEngines.map((engine) => `missing browser engine in Engines line: ${engine}`),
    ...fullCiGaps,
  ];

  return {
    ok: gaps.length === 0 && failed.length === 0,
    parsed,
    missing,
    failed,
    invalidNa,
    missingEngines,
    gaps,
  };
}

function loadDefaultRules(): MergeEvidenceRules {
  const path = resolve(import.meta.dir, "../.github/merge-evidence-rules.json");
  return JSON.parse(readFileSync(path, "utf8")) as MergeEvidenceRules;
}

function withSelectorArchive<T>(repoRoot: string, selectorRef: string, run: (dir: string) => T): T {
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
    return run(tempDir);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export interface LaneSelection {
  picks: readonly string[];
  engines: Readonly<Record<string, readonly string[]>>;
  baseCoverage?: readonly GuardJob[];
  baseScripts?: Readonly<Record<string, string>>;
}

export interface LaneCoverageContext {
  comparison: GuardComparisonRef;
  removedFiles?: readonly string[];
  labels?: readonly string[];
}

/** Run the deployed lane profile from the trusted branch's checkout. */
function readArchivedLaneSelection(
  base: string,
  files: readonly string[],
  repoRoot: string,
  releaseType?: ReleaseType | null,
  coverage?: LaneCoverageContext,
): LaneSelection {
  if (!files.length) return { picks: [], engines: {} };
  return withSelectorArchive(repoRoot, base, dir => {
    const changedFiles = join(dir, ".lane-changed-files");
    writeFileSync(changedFiles, `${files.join("\n")}\n`);
    const child = Bun.spawnSync(["bun", "scripts/ci-checks.ts", "select", "--json"], {
      cwd: dir,
      env: {
        ...process.env,
        CI_CHANGED_FILES: changedFiles,
        CI_EVENT_NAME: "pull_request",
        // The deployed merge lane uses main's fast tier even for a PR into next.
        CI_BASE_REF: QUEUED_BRANCH,
        CI_FAST_TIER: "1",
        CI_LABELS: "",
        CI_RUN_ALL: "",
        CI_RELEASE_TYPE: releaseType === "docs" ? "docs" : "",
        CI_BASE_SHA: "",
        CI_HEAD_SHA: "",
        GITHUB_OUTPUT: "",
        GH_TOKEN: undefined,
        GITHUB_TOKEN: undefined,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    if (child.exitCode !== 0) throw new Error(`lane selector (${base.slice(0, 9)}) failed: ${child.stderr.toString().trim()}`);
    const { picks } = JSON.parse(child.stdout.toString()) as { picks?: unknown };
    if (!Array.isArray(picks) || picks.length === 0 || !picks.every(pick => typeof pick === "string" && pick.length > 0)) {
      throw new Error(`lane selector (${base.slice(0, 9)}) did not return valid picks`);
    }
    if (coverage) {
      writeFileSync(join(dir, ".lane-coverage"), JSON.stringify({ ...coverage, files }));
    }
    const policy = Bun.spawnSync(["bun", "--no-install", "--eval", `
      import { existsSync } from "node:fs";
      import * as selector from "./scripts/ci-checks.ts";
      const declarations = selector.GROUPS ?? [];
      const engines = Object.fromEntries(declarations.flatMap(group =>
        group.checks.map(check => [check, group.browsers.split(/\\s+/).filter(Boolean)])));
      let baseCoverage;
      let baseScripts;
      if (existsSync(".lane-coverage") && existsSync("scripts/merge-evidence.ts")) {
        const { expectedCoverageJobs } = await import("./scripts/merge-evidence.ts");
        const { comparison, files, removedFiles, labels } = await Bun.file(".lane-coverage").json();
        ({ scripts: baseScripts } = await Bun.file("package.json").json());
        baseCoverage = expectedCoverageJobs(files, comparison, { baseScripts, removedFiles, labels });
      }
      console.log(JSON.stringify({ engines, baseCoverage, baseScripts }));
    `], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    if (policy.exitCode !== 0) throw new Error(`could not read trusted lane policy at ${base}: ${policy.stderr.toString().trim()}`);
    const requirements = JSON.parse(policy.stdout.toString().trim().split("\n").at(-1)!) as Omit<LaneSelection, "picks">;
    return { picks, ...requirements };
  });
}

/** Use the pinned base locally. The hosted verifier supplies the live GitHub base tip. */
export function loadLaneSelectionAtBase(
  base: string,
  head: string,
  repoRoot = process.cwd(),
  releaseType?: ReleaseType | null,
  coverage?: LaneCoverageContext,
): LaneSelection {
  return readArchivedLaneSelection(base, changedFilesBetween(base, head, repoRoot), repoRoot, releaseType, coverage);
}

const runLaneGit = (repo: string, args: readonly string[]) => {
  const result = Bun.spawnSync(["git", "-C", repo, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    timeout: 60_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return { exitCode: result.exitCode, stderr: result.stderr.toString().trim() };
};

/** Fetch only the verified base tip. Candidate code never enters this checkout. */
export function readRemoteLaneSelection(
  repository: string,
  base: string,
  files: readonly string[],
  releaseType: ReleaseType | null,
  coverage: LaneCoverageContext,
  git: typeof runLaneGit = runLaneGit,
): LaneSelection {
  if (!files.length) return { picks: [], engines: {} };
  if (!/^[0-9a-f]{40}$/.test(base) || !/^[\w.-]+\/[\w.-]+$/.test(repository)) {
    throw new Error("invalid trusted lane base or repository");
  }
  const repo = mkdtempSync(join(tmpdir(), "gate-lane-git."));
  try {
    const run = (args: readonly string[]) => {
      const { exitCode, stderr } = git(repo, args);
      if (exitCode !== 0) throw new Error(`could not read trusted lane base ${base}: ${stderr}`);
    };
    run(["init", "--bare", "--quiet"]);
    run(["fetch", "--quiet", "--no-tags", "--depth=1", `https://github.com/${repository}.git`, base]);
    return readArchivedLaneSelection(base, files, repo, releaseType, coverage);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

/** Format the lane inventory with the browser engines declared by its groups. */
export function laneCoverageJobs(selection: LaneSelection, comparison: GuardComparisonRef): GuardJob[] {
  return selection.picks.flatMap(check => {
    const engines = selection.engines[check] ?? [];
    return laneCommands([check], comparison).flatMap(command =>
      (engines.length ? engines : [null]).map(engine => ({ check, command, engine })),
    );
  });
}

/** Run the base commit's own guard selector in a trusted archive. */
export function loadGuardPlanFromBase(
  base: string,
  head: string,
  repoRoot = resolve(import.meta.dir, ".."),
  selectorRef = base,
  branch?: string,
): GuardPlan {
  const gitDirRes = Bun.spawnSync(["git", "-C", repoRoot, "rev-parse", "--absolute-git-dir"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (gitDirRes.exitCode !== 0) {
    throw new Error(`rev-parse --absolute-git-dir failed: ${gitDirRes.stderr.toString().trim()}`);
  }
  const gitDir = gitDirRes.stdout.toString().trim();
  return withSelectorArchive(repoRoot, selectorRef, tempDir => {
    const repoNodeModules = join(repoRoot, "node_modules");
    const wtNodeModules = join(tempDir, "node_modules");
    if (existsSync(repoNodeModules) && !existsSync(wtNodeModules)) {
      symlinkSync(repoNodeModules, wtNodeModules, "dir");
    }
    const child = Bun.spawnSync(
      ["bun", "run", join(tempDir, "scripts/guard-checks.ts"), base, head, "--json"],
      { cwd: tempDir, env: { ...process.env, GIT_DIR: gitDir, CI_GUARD_BASE_REF: branch }, stdout: "pipe", stderr: "pipe" },
    );
    if (child.exitCode !== 0) {
      throw new Error(`base guard-checks.ts (${base.slice(0, 9)}) failed (exit ${child.exitCode}): ${child.stderr.toString().trim()}`);
    }
    return JSON.parse(child.stdout.toString()) as GuardPlan;
  });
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
  const eligible = jobs.filter((job) => {
    const gate = gateOfJob(job);
    if (scope !== "all" && scope !== gate && !(scope === "non-browser" && gate !== "browser")
      && !(scope === "static" && gate === "build")) return false;
    if (browserPlan?.checks.has(job.command) || seen.has(job.command)) return false;
    seen.add(job.command);
    return true;
  });
  let commands: GuardJob[];
  let units: BrowserGateUnit[];
  if (timings) {
    const work = [
      ...eligible.map(job => ({ job, seconds: timings.commands.get(job.check) ?? 10 })),
      ...(browserPlan?.units ?? []).map(unit => ({ ...unit, seconds: timings.units.get(unit.spec) ?? unit.seconds })),
    ];
    const lane = packBySeconds(work, parts)[part - 1]!;
    const chosen = new Set(lane.flatMap(item => "job" in item ? [item.job] : []));
    commands = eligible.filter(job => chosen.has(job));
    units = lane.filter((item): item is BrowserGateUnit => !("job" in item));
  } else {
    // Older receipts are bound to the original command slices and unit lanes.
    const size = Math.ceil(eligible.length / parts);
    commands = eligible.slice((part - 1) * size, part * size);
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
  comparison: GuardComparisonRef,
  env: Record<string, string | undefined>,
  record: (result: RunRecord) => void,
): number {
  for (const job of jobs) {
    const gate = gateOfJob(job);
    const declaredEngines = gate === "browser" ? declaredEnginesOfCheck(job.check) : [];
    const toolbar = job.check === "bottom-app-bar-toolbar:check";
    const cleanupBaseline = toolbar ? preparePrototypeBaseline(comparison.base, process.cwd(), env) : null;
    const jobEnv = toolbar ? { ...env, PROTOTYPE_BASE_SHA: comparison.base }
      : job.command === "bun run changelog:check" ? {
        ...env,
        CHANGELOG_BASE: comparison.base,
        CHANGELOG_BASE_REF: comparison.branch,
        CHANGELOG_HEAD: comparison.head,
      } : env;
    try {
      const t0 = Date.now();
      const child = Bun.spawnSync(["sh", "-c", job.command], {
        stdout: "pipe",
        stderr: "pipe",
        env: jobEnv,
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
    console.error("Usage: bun scripts/gate-log.ts run --plan <guard.json> --out <results.jsonl> [--only static|tests|package|browser|non-browser] [--chunk <i/n>] [--browser-runner commands|planner] [--config <merge-gate.json>]");
    return 2;
  }
  const plan = JSON.parse(readFileSync(planPath, "utf8")) as GuardPlan;
  const scope = RUN_SCOPES.find((name) => name === (flags.get("only")?.[0] ?? "all"));
  if (!scope) throw new Error(`Unknown run scope: ${flags.get("only")?.[0]}`);
  const chunk = flags.get("chunk")?.[0] ?? "1/1";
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
  const releaseFlag = flags.get("release")?.[0];
  const comparison: GuardComparisonRef = {
    base: plan.base, branch: flags.get("branch")?.[0] ?? (releaseFlag === "docs" ? "main" : "next"), head: plan.head,
  };
  const docs = comparison.branch === "main"
    && gateReleaseType(comparison, changedFilesBetween(plan.base, plan.head)) === "docs";
  const fullGroups = !docs && (flags.has("full-groups") || releaseFlag === "minor");
  const baseScripts = readHeadPackageScripts(plan.base);
  const headScripts = readHeadPackageScripts(plan.head);
  const scripts = unionCheckScripts(baseScripts, headScripts);
  const removed = new Set(removedCheckScripts(baseScripts, headScripts));
  const allJobs = fullGroups ? withFullGroups(plan.jobs, comparison, scripts)
    : docs ? plan.jobs.filter(job => gateOfJob(job) !== "browser") : plan.jobs;
  const jobs = allJobs.filter(job => !removed.has(job.check));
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
  const commandExit = runCommands(scheduled.commands, comparison, env, record);
  const exitCode = commandExit || (browserPlan
    ? await runBrowserLanes(browserPlan, plan.head, record, env, scheduled.units, scheduled.empty, part, parts)
    : 0);
  appendFileSync(outPath, `${JSON.stringify({ type: "end", count })}\n`);
  return exitCode;
}

export function changedFilesBetween(base: string, head: string, repoRoot = process.cwd(), removedOnly = false): string[] {
  const res = Bun.spawnSync(["git", "-C", repoRoot, "diff", "--name-only", "--no-renames",
    ...(removedOnly ? ["--diff-filter=D"] : []), `${base}...${head}`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (res.exitCode !== 0) {
    throw new Error(`could not derive changed files for ${base.slice(0, 9)}...${head.slice(0, 9)}: ${res.stderr.toString().trim()}`);
  }
  return res.stdout.toString().split(/\r?\n/).map(line => line.trim()).filter(Boolean).sort();
}

async function changedFilesAndCorePaths(base: string, head: string): Promise<{ changedFiles: string[]; extraCorePaths: string[] }> {
  const changedFiles = changedFilesBetween(base, head);
  const extraCorePaths = await resolveThemeCorePaths(async file => {
    const res = Bun.spawnSync(["git", "show", `${base}:${file}`], { stdout: "pipe", stderr: "pipe" });
    return res.exitCode === 0 ? res.stdout.toString() : null;
  });
  return { changedFiles, extraCorePaths };
}

export function readCommittedFile(ref: string, file: string, repoRoot = process.cwd()): string | null {
  const result = Bun.spawnSync(["git", "-C", repoRoot, "show", `${ref}:${file}`], { stdout: "pipe", stderr: "pipe" });
  return result.exitCode === 0 ? result.stdout.toString() : null;
}

function readPackageAt(ref: string, repoRoot = process.cwd()): Record<string, unknown> | null {
  const contents = readCommittedFile(ref, "package.json", repoRoot);
  if (contents === null) return null;
  try {
    return JSON.parse(contents) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function scriptsOf(manifest: Record<string, unknown> | null): Record<string, string> | undefined {
  const scripts = manifest?.scripts;
  return scripts && typeof scripts === "object" ? scripts as Record<string, string> : undefined;
}

function readHeadPackageScripts(head: string): Record<string, string> | undefined {
  return scriptsOf(readPackageAt(head));
}

export function gateReleaseType(
  comparison: GuardComparisonRef,
  files: readonly string[],
  labels: readonly string[] = [],
  repoRoot = process.cwd(),
): ReleaseType | null {
  if (comparison.branch !== "main") return null;
  const base = readPackageAt(comparison.base, repoRoot);
  const head = readPackageAt(comparison.head, repoRoot);
  return classifyReleasePr({
    files,
    oldVersion: typeof base?.version === "string" ? base.version : null,
    newVersion: typeof head?.version === "string" ? head.version : null,
    packageJsonVersionOnly: isPackageJsonVersionOnly(base, head),
    labels,
  }).releaseType;
}

async function renderSubcommand(argv: readonly string[]): Promise<number> {
  const { flags } = parseFlags(argv);
  const planPath = flags.get("plan")?.[0];
  const runPaths = flags.get("runs") ?? [];
  const lane = flags.get("lane")?.[0] as "fast" | "core" | undefined;
  const size = flags.get("size")?.[0];
  const agent = flags.get("agent")?.[0];
  const fullCi = flags.get("full-ci")?.[0];
  const outPath = flags.get("out")?.[0];
  const extraPaths = flags.get("extra-runs") ?? [];
  const extraPlanPath = flags.get("extra-plan")?.[0];
  const releaseFlag = flags.get("release")?.[0];
  const branch = flags.get("branch")?.[0] ?? (releaseFlag === "docs" ? "main" : "next");
  const repo = flags.get("repo")?.[0] ?? "floor/material";

  if (!planPath || !lane || !size || !agent || (runPaths.length === 0 && !fullCi)) {
    console.error("Usage: bun scripts/gate-log.ts render --plan <guard.json> --runs <a.jsonl> [--runs <b.jsonl> ...] --lane <fast|core> --size <text> --agent '<Model · role>' [--full-ci <id>] [--full-groups] [--extra-plan <extra.json> --extra-runs <c.jsonl>] [--out <log.md>]");
    return 2;
  }

  const plan = JSON.parse(readFileSync(planPath, "utf8")) as GuardPlan;
  const { changedFiles, extraCorePaths } = await changedFilesAndCorePaths(plan.base, plan.head);
  const comparison: GuardComparisonRef = { base: plan.base, branch, head: plan.head };
  const releaseType = gateReleaseType(comparison, changedFiles);
  const docs = releaseType === "docs";
  const fullGroups = !docs && (closedCheckScope(changedFiles, releaseType) === "mixed"
    || flags.has("full-groups") || (Boolean(releaseFlag) && releaseFlag !== "docs"));
  if (!docs && isReleaseGateLog({ changedFiles, branch, fullCi, releaseFlag }) && !fullGroups) {
    console.error("gate-log render: refusing to render a release gate log without --full-groups (release PRs must cover the full GROUPS + guard-checks set).");
    return 1;
  }
  const baseScripts = readHeadPackageScripts(plan.base);
  const headScripts = readHeadPackageScripts(plan.head);
  const scripts = unionCheckScripts(baseScripts, headScripts);
  const removed = new Set(removedCheckScripts(baseScripts, headScripts));
  const allJobs = fullGroups ? withFullGroups(plan.jobs, comparison, scripts)
    : docs ? plan.jobs.filter(job => gateOfJob(job) !== "browser") : plan.jobs;
  const jobs = allJobs.filter(job => !removed.has(job.check));
  if (changedFiles.length) assertTrustedSelectorRef(plan.base, branch);
  const laneSelection = loadLaneSelectionAtBase(plan.base, plan.head, process.cwd(), releaseType, {
    comparison, removedFiles: changedFilesBetween(plan.base, plan.head, process.cwd(), true),
  });
  const selectorCommands = laneCommands(laneSelection.picks.filter(check => !removed.has(check)), comparison);
  const planned = new Set(jobs.map(job => job.command));
  const required = [...selectorCommands, ...closedFileCoverageJobs(changedFiles, comparison, releaseType).map(job => job.command)];
  const missing = [...new Set(required.filter(command => !planned.has(command)))];
  if (missing.length) {
    console.error(`gate-log render: plan is missing selector picks: ${missing.join(", ")}`);
    return 1;
  }
  {
    const baseGuardJobs = changedFiles.some(isGateSelectorFile)
      ? loadGuardPlanFromBase(plan.base, plan.head, process.cwd(), plan.base, branch).jobs
      : [];
    const missingBaseline = [...new Set([...baseGuardJobs, ...(laneSelection.baseCoverage ?? [])]
      .filter(job => (!docs || gateOfJob(job) !== "browser") && !removed.has(job.check))
      .map(job => normalizeExpectedCommand(job.check, job.command, comparison))
      .filter(command => !planned.has(command)))];
    if (missingBaseline.length) {
      console.error(`gate-log render: plan is missing base guard picks: ${missingBaseline.join(", ")}`);
      return 1;
    }
  }
  const commandGaps = checkCommandCoverage({
    baseScripts: laneSelection.baseScripts ?? readHeadPackageScripts(plan.base) ?? {},
    headScripts: headScripts ?? {},
    baseEngines: laneSelection.engines,
    changedFiles,
    readBaseSpec: file => readCommittedFile(plan.base, file),
    readHeadSpec: file => readCommittedFile(plan.head, file),
  }, new Set(allJobs.map(job => job.check)));
  if (commandGaps.length) {
    for (const gap of commandGaps) console.error(`gate-log render: ${gap}`);
    return 1;
  }
  let browserPlan: BrowserGatePlan | undefined;
  let timings: GateLaneTimings | undefined;
  const timingsFor = (header: RunStart) => header.packing ? (timings ??= gateLaneTimingsAtHead(plan.head)) : undefined;
  const records = readRunEvidence(runPaths, plan, (header) => {
    if (header.mode === "planner") {
      if (header.scope !== "all" && header.scope !== "browser") throw new Error("planner evidence must include browser work");
      browserPlan ??= browserPlanAtHead(jobs, plan.head);
    }
    return scheduleLane(jobs, header.scope, header.part, header.parts, header.mode === "planner" ? browserPlan : undefined, timingsFor(header)).items;
  }, parseRunRecords);
  let extraRecords: RunRecord[] = [];
  if (extraPaths.length || extraPlanPath) {
    if (!extraPlanPath || !extraPaths.length) throw new Error("--extra-runs and --extra-plan must be supplied together");
    const extraPlan = JSON.parse(readFileSync(extraPlanPath, "utf8")) as GuardPlan;
    if (extraPlan.head !== plan.head || extraPlan.base !== plan.base) throw new Error(`${extraPlanPath}: extra plan head or base differs`);
    const planned = new Set(jobs.map((job) => job.command));
    if (extraPlan.jobs.some((job) => planned.has(job.command))) throw new Error(`${extraPlanPath}: extra plan overlaps the guard plan`);
    extraRecords = readRunEvidence(extraPaths, extraPlan, (header) => {
      if (header.mode !== "commands") throw new Error("extra evidence must use commands mode");
      return scheduleLane(extraPlan.jobs, header.scope, header.part, header.parts, undefined, timingsFor(header)).items;
    }, parseRunRecords);
    const recorded = new Set(extraRecords.map((record) => record.command));
    const missing = extraPlan.jobs.find((job) => !recorded.has(job.command));
    if (missing) throw new Error(`${extraPlanPath}: missing extra evidence for ${missing.command}`);
  }
  const signature = agent.startsWith("**Agent:**") ? agent : `**Agent:** ${agent}`;
  const rules = loadDefaultRules();
  const markdown = renderGateLog({
    base: plan.base,
    head: plan.head,
    lane,
    jobs,
    records,
    extraRecords,
    changedChecks: changedCheckDefinitions(baseScripts, headScripts),
    coverageReview: coverageReviewFiles(changedFiles, file => readCommittedFile(plan.base, file), file => readCommittedFile(plan.head, file)),
    size,
    signature,
    fullCi,
    fullCiCheck: fullCi ? (id, head) => verifyFullCiRun(id, head, repo) : undefined,
    browserPlan,
    rules,
    changedFiles,
    extraCorePaths,
  });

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

function assertTrustedSelectorRef(ref: string, branch: string): void {
  if (!/^[0-9a-f]{40}$/.test(ref) || !/^[a-zA-Z0-9._/-]+$/.test(branch)) {
    throw new Error("invalid trusted selector ref or branch");
  }
  const remotes = [`refs/remotes/origin/${branch}`, "refs/remotes/origin/main", "refs/remotes/origin/next"];
  // A deliberately offline checkout can pin a selector explicitly. When
  // protected remote refs are present the pin must be part of their history.
  const refs = remotes.filter(protectedRef =>
    Bun.spawnSync(["git", "show-ref", "--verify", "--quiet", protectedRef]).exitCode === 0,
  );
  if (refs.length && !refs.some(protectedRef =>
    Bun.spawnSync(["git", "merge-base", "--is-ancestor", ref, protectedRef]).exitCode === 0,
  )) throw new Error(`selector ref ${ref} is outside protected branch history`);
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
  const repo = flags.get("repo")?.[0] ?? "floor/material";
  const base = baseOverride ?? preliminary.next;
  const head = preliminary.head;
  if (!base || !head) {
    console.error("Cannot verify coverage: gate log is missing valid Head or Next SHA.");
    for (const gap of preliminary.gaps) console.error(`  - ${gap}`);
    return 1;
  }
  const { changedFiles, extraCorePaths } = await changedFilesAndCorePaths(base, head);
  const detectedRelease = isReleaseGateLog({
    changedFiles,
    branch: explicitBranch,
    fullCi: preliminary.fullCi,
    body,
    releaseFlag,
  });
  const branch = explicitBranch ?? (detectedRelease || baseOverride || releaseFlag === "docs" ? "main" : "next");
  const comparison: GuardComparisonRef = { base, branch, head };
  if (changedFiles.length) assertTrustedSelectorRef(base, branch);
  const selectorRefArg = flags.get("selector-ref")?.[0];
  const selectorRef = selectorRefArg
    ? Bun.spawnSync(["git", "rev-parse", "--verify", "--end-of-options", `${selectorRefArg}^{commit}`], {
      stdout: "pipe", stderr: "pipe",
    }).stdout.toString().trim()
    : base;
  if (changedFiles.length || selectorRefArg) assertTrustedSelectorRef(selectorRef, branch);

  const plan: GuardPlan = planPath ? JSON.parse(readFileSync(planPath, "utf8")) as GuardPlan
    : loadGuardPlanFromBase(base, head, process.cwd(), base, branch);
  if (plan.head !== head || plan.base !== base) throw new Error("Gate log head or base does not match the plan");
  const baseJobs = planPath && changedFiles.some(isGateSelectorFile)
    ? loadGuardPlanFromBase(base, head, process.cwd(), base, branch).jobs
    : [];
  const baseScripts = readHeadPackageScripts(base);
  const headScripts = readHeadPackageScripts(head);
  const scripts = unionCheckScripts(baseScripts, headScripts);
  const releaseType = gateReleaseType(comparison, changedFiles);
  const docs = releaseType === "docs";
  const selectionFull = !docs && selectionRequiresFullGroups({ files: changedFiles, scripts }).full;
  const fullGroups = !docs && (flags.has("full-groups") || (Boolean(releaseFlag) && releaseFlag !== "docs")
    || detectedRelease || selectionFull);
  const context = { comparison, removedFiles: changedFilesBetween(base, head, process.cwd(), true) };
  const selectionRefs = [...new Set([base, selectorRef])];
  const selections = selectionRefs.map(ref => readArchivedLaneSelection(ref, changedFiles, process.cwd(), releaseType, context));
  const selectorCommands = laneCommands(selections.flatMap(selection => selection.picks), comparison);
  const union = unionGuardJobs(baseJobs, plan.jobs, ...selections.flatMap(selection => [
    selection.baseCoverage ?? [],
    laneCoverageJobs(selection, comparison),
  ]));
  const jobs = docs ? union.filter(job => gateOfJob(job) !== "browser") : union;
  const needsBrowserPlan = preliminary.rows.some((row) => row.result.startsWith(NO_PLAYWRIGHT_UNITS));
  const browserPlan = needsBrowserPlan
    ? browserPlanAtHead(fullGroups ? withFullGroups(jobs, comparison, scripts) : jobs, head)
    : undefined;
  const result = verifyGateLogCoverage(body, jobs, rules, {
    selectorCommands,
    selectorFullCi: releaseType === "minor" || releaseType === "patch",
    scriptCoverage: baseScripts && headScripts ? {
      baseScripts,
      headScripts,
      baseEngines: selections[0]?.engines,
      readBaseSpec: file => readCommittedFile(base, file),
      readHeadSpec: file => readCommittedFile(head, file),
    } : undefined,
    requireFullGroups: fullGroups,
    releaseType,
    comparison,
    fullCiCheck: (id, verifiedHead) => verifyFullCiRun(id, verifiedHead, repo),
    browserPlan,
    changedFiles,
    extraCorePaths,
    baseScripts,
    headScripts,
  });
  const expectedCount = fullGroups ? withFullGroups(jobs, comparison, scripts).length : jobs.length;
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
