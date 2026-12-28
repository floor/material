#!/usr/bin/env bun
// Estimate when a pull request can finish its planned gates.
//
// The estimate uses only measured command times from posted `material-gate-log
// v1` comments, never `browser-checks/gate-timings.json` (those estimates are
// too low):
//
//   longest packed lane of plan commands x latest measured pass seconds
//   + runs ahead
//   + slowest measured allowance for log, signs and merge
//
// A command is an indivisible item: commands are laid out with the runner's
// longest-first-into-lightest-lane packing across the free browser slots, and
// the answer is the longest lane (never less than the longest single command).
//
// If a plan command has no measured pass row, or the plan has no commands, the
// answer is plain `today`: no hour is invented from missing data.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Measured 2026-12-28 from the last gate-log comment to merge on seven recent
// floor/material merges (#2404, #2394, #2393, #2392, #2376, #2374, #2370):
// 339, 154, 485, 144, 825, 722 and 1152 seconds. Use the slowest (1152 s), not
// the middle, so the estimate errs late rather than early.
export const MEASURED_LOG_SIGNS_MERGE_ALLOWANCE_SECONDS = 1152;

export const HALF_HOUR_MS = 30 * 60_000;
const ROW_RE = /^\|\s*([^|]+?)\s*\|\s*(?:`([^`]+)`|([^|]+?))\s*\|\s*([A-Za-z/]+)\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*$/;

/** Strip comparison-bound inputs so a measurement from another pull request still matches. */
export function normalizeCommand(command: string): string {
  let normalized = command.trim().replace(/\s+/g, " ");
  normalized = normalized.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:<[^>]*>|\S*)\s+)+/, "");
  normalized = normalized.replace(/^bun test --isolate(?=\s|$)/, "bun test");
  normalized = normalized.replace(/^(bun run commit-messages:check)(?:\s+[a-f0-9]{7,40})?$/, "$1");
  return normalized;
}

/** A unit-test command invokes `bun test` on specific paths (not the whole bare suite). */
export function isUnitTestCommand(command: string): boolean {
  const tokens = normalizeCommand(command).split(" ");
  return tokens[0] === "bun" && tokens[1] === "test" && tokens.length >= 3
    && tokens.slice(2).some((token) => !token.startsWith("-"));
}

function isSingleTestFileCommand(normalized: string): boolean {
  const tokens = normalized.split(" ");
  return tokens.length === 3 && tokens[0] === "bun" && tokens[1] === "test"
    && /\.test\.tsx?$/.test(tokens[2]!);
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function planCommands(plan: unknown): string[] {
  let items: unknown[];
  if (Array.isArray(plan)) {
    items = plan;
  } else if (plan && typeof plan === "object") {
    const record = plan as Record<string, unknown>;
    if (Array.isArray(record.jobs)) items = record.jobs;
    else if (Array.isArray(record.commands)) items = record.commands;
    else if (Array.isArray(record.picks)) items = record.picks;
    else throw new Error("plan JSON must contain jobs, commands or picks, or be an array");
  } else {
    throw new Error("plan JSON must be an object or array");
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const raw = typeof item === "string"
      ? item
      : item && typeof item === "object" && typeof (item as { command?: unknown }).command === "string"
        ? (item as { command: string }).command
        : null;
    if (raw === null || raw.trim() === "") throw new Error("every plan item must have a command string");
    const key = normalizeCommand(raw);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(raw.trim());
    }
  }
  return out;
}

export interface MeasuredGateData {
  /** Latest pass-row seconds per normalized command across the ordered logs. */
  measured: Map<string, number>;
  /** Median measured pass seconds of all single test files across the ordered logs. */
  singleTestFileMedianSeconds: number | null;
}

/**
 * Read pass-row seconds from gate logs ordered oldest to newest. A later row
 * replaces an earlier measurement for the same normalized command. Single test
 * file rows are also collected for the missing-unit-test median fallback.
 */
export function measuredDataFromGateLogs(logs: readonly string[]): MeasuredGateData {
  const measured = new Map<string, number>();
  const singleTestFiles: number[] = [];
  for (const text of logs) {
    for (const line of text.split(/\r?\n/)) {
      if (!line.trimStart().startsWith("|")) continue;
      const match = ROW_RE.exec(line.trim());
      if (!match) continue;
      const [, , backticked, plain, result, secondsText] = match;
      if (result.toLowerCase() !== "pass") continue;
      const command = normalizeCommand((backticked ?? plain ?? "").trim());
      const seconds = Number(secondsText);
      if (command === "" || !Number.isFinite(seconds) || seconds < 0) continue;
      measured.set(command, seconds);
      if (isSingleTestFileCommand(command)) singleTestFiles.push(seconds);
    }
  }
  return { measured, singleTestFileMedianSeconds: median(singleTestFiles) };
}

/** Latest pass-row seconds per normalized command (without the test-file fallback). */
export function measuredSecondsFromGateLogs(logs: readonly string[]): Map<string, number> {
  return measuredDataFromGateLogs(logs).measured;
}

export interface ExpectedTimeInput {
  /** Guard plan JSON (`jobs`/`picks`/`commands`) or an array of commands. */
  plan?: unknown;
  /** Already extracted plan commands, if the caller does not have the plan object. */
  commands?: readonly string[];
  /** Gate-log markdown ordered oldest to newest; the last pass row per command wins. */
  gateLogs: readonly string[];
  /** Free browser slots available for this plan; must be a positive integer. */
  freeBrowserSlots: number;
  /** Seconds already occupied by runs ahead of this pull request in the queue. */
  runsAheadSeconds?: number;
  /** Measured allowance for log, signs and merge; defaults to the measured slowest 1152 s. */
  allowanceSeconds?: number;
  now: Date | string | number;
  /** Time told before (ISO, epoch ms, or our printed answer); if now is past it, say so. */
  toldEta?: Date | string | number | null;
}

export interface ExpectedCommand {
  command: string;
  normalized: string;
  /** Seconds used in the estimate (own measured row, or the single-test-file median fallback). */
  seconds: number | null;
  /** Own measured pass-row seconds, or null when missing. */
  measuredSeconds: number | null;
  /** Set when the value came from the single test file median instead of its own row. */
  fallback: "single-test-median" | null;
}

export interface PackedLane {
  commands: string[];
  seconds: number;
}

export interface PackedPlan {
  lanes: PackedLane[];
  longestCommandSeconds: number;
  longestLaneSeconds: number;
}

export interface ExpectedTimeResult {
  hasData: boolean;
  /** `today` with no hour when data is missing; otherwise `today by about HH:MM UTC` and so on. */
  text: string;
  /** Rounded-up half-hour time in UTC (the time told), or null when data is missing. */
  eta: string | null;
  /** Exact arithmetic time before rounding, or null when data is missing. */
  exactEta: string | null;
  totalSeconds: number | null;
  planSeconds: number | null;
  /** Longest packed lane seconds (never less than the longest single command). */
  planSlotSeconds: number | null;
  longestCommandSeconds: number | null;
  lanes: PackedLane[];
  runsAheadSeconds: number;
  allowanceSeconds: number;
  missingCommands: string[];
  fallbackCommands: string[];
  singleTestFileMedianSeconds: number | null;
  commands: ExpectedCommand[];
  missed: boolean;
  missedTold: string | null;
  reason?: string;
}

function nonNegative(name: string, value: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a finite number >= 0`);
  }
  return value;
}

function dateOf(value: Date | string | number): Date {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("now must be a valid date");
  return date;
}

const pad = (value: number): string => String(value).padStart(2, "0");
const clock = (date: Date): string => `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
const utcDay = (date: Date): string => date.toISOString().slice(0, 10);
const tomorrowDay = (now: Date): string =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString().slice(0, 10);

export function roundUpToHalfHour(ms: number): Date {
  return new Date(Math.ceil(ms / HALF_HOUR_MS) * HALF_HOUR_MS);
}

/**
 * The shared host browser lock allows four slots when the 5-minute load is
 * <= 12, otherwise two (the same threshold as conformance-browser-lock.sh).
 */
export function browserSlotsForLoad(loadavg: string): number {
  const fiveMinute = loadavg.trim().split(/\s+/)[1] ?? "";
  const match = /^(\d+)(?:\.(\d+))?$/.exec(fiveMinute);
  if (!match) return 2;
  const whole = Number(match[1]);
  const fraction = Number(match[2] ?? "0");
  return whole < 12 || (whole === 12 && fraction === 0) ? 4 : 2;
}

export function formatExpectedTime(eta: Date, now: Date): string {
  const rounded = roundUpToHalfHour(eta.getTime());
  const day = utcDay(rounded);
  const hourMinute = clock(rounded);
  if (day === utcDay(now)) {
    // A half-hour answer after 23:30 UTC belongs to tomorrow.
    if (rounded.getUTCHours() * 60 + rounded.getUTCMinutes() > 23 * 60 + 30) {
      return `tomorrow by about ${hourMinute}`;
    }
    return `today by about ${hourMinute}`;
  }
  if (day === tomorrowDay(now)) return `tomorrow by about ${hourMinute}`;
  return `${day} by about ${hourMinute}`;
}

/** Parse an ISO/epoch previously told time or one of this script's printed answers. */
export function parseToldTime(value: Date | string | number, now: Date): Date {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new Error("toldEta must be a valid date");
    return new Date(value.getTime());
  }
  if (typeof value === "number") {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new Error("toldEta must be a valid date");
    return date;
  }
  const text = value.trim();
  const phrase = /^(today|tomorrow|(\d{4}-\d{2}-\d{2})) by about (\d{2}):(\d{2}) UTC$/i.exec(text);
  if (phrase) {
    let day: string;
    if (phrase[2]) day = phrase[2];
    else {
      const base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()
        + (phrase[1]!.toLowerCase() === "tomorrow" ? 1 : 0)));
      day = base.toISOString().slice(0, 10);
    }
    const hours = Number(phrase[3]);
    const minutes = Number(phrase[4]);
    if (hours > 23 || minutes > 59) throw new Error("toldEta must be a valid date");
    const date = new Date(`${day}T${pad(hours)}:${pad(minutes)}:00.000Z`);
    if (Number.isNaN(date.getTime())) throw new Error("toldEta must be a valid date");
    return date;
  }
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed)) throw new Error("toldEta must be a valid date or earlier answer");
  return new Date(parsed);
}

function toldDisplay(told: Date, now: Date): string {
  const day = utcDay(told);
  const time = clock(told);
  if (day === utcDay(now)) return `today by about ${time}`;
  if (day === tomorrowDay(now)) return `tomorrow by about ${time}`;
  return `${day} by about ${time}`;
}

/**
 * Same longest-first-into-lightest-lane packing as
 * browser-checks/timings.ts `packBySeconds`, used by gate-log.ts scheduleLane.
 * A command is never split across lanes.
 */
export function packCommandsIntoSlots(
  commands: readonly ExpectedCommand[],
  slots: number,
): PackedPlan {
  if (!Number.isInteger(slots) || slots < 1) throw new Error("freeBrowserSlots must be a positive integer");
  const lanes: PackedLane[] = Array.from({ length: slots }, () => ({ commands: [], seconds: 0 }));
  const items = commands.map((entry) => ({ command: entry.command, seconds: entry.seconds ?? 0 }));
  const order = [...items].sort((a, b) => b.seconds - a.seconds);
  for (const item of order) {
    let lightest = 0;
    for (let index = 1; index < lanes.length; index++) {
      if (lanes[index]!.seconds < lanes[lightest]!.seconds) lightest = index;
    }
    lanes[lightest]!.commands.push(item.command);
    lanes[lightest]!.seconds += item.seconds;
  }
  const longestCommandSeconds = items.reduce((longest, item) => Math.max(longest, item.seconds), 0);
  const longestLaneSeconds = Math.max(
    longestCommandSeconds,
    ...lanes.map((lane) => lane.seconds),
  );
  return { lanes, longestCommandSeconds, longestLaneSeconds };
}

export function computeExpectedTime(input: ExpectedTimeInput): ExpectedTimeResult {
  const freeSlots = input.freeBrowserSlots;
  if (!Number.isInteger(freeSlots) || freeSlots < 1) {
    throw new Error("freeBrowserSlots must be a positive integer");
  }
  const runsAheadSeconds = nonNegative("runsAheadSeconds", input.runsAheadSeconds ?? 0);
  const allowanceSeconds = nonNegative(
    "allowanceSeconds",
    input.allowanceSeconds ?? MEASURED_LOG_SIGNS_MERGE_ALLOWANCE_SECONDS,
  );
  const now = dateOf(input.now);
  const told = input.toldEta === undefined || input.toldEta === null
    ? null
    : parseToldTime(input.toldEta, now);
  const missed = told !== null && now.getTime() > told.getTime();
  const missedNote = missed && told ? `previous time missed (${toldDisplay(told, now)}); ` : "";
  const commands = input.commands !== undefined ? [...input.commands] : planCommands(input.plan);
  const stats = measuredDataFromGateLogs(input.gateLogs);
  const medianSeconds = stats.singleTestFileMedianSeconds;
  const breakdown: ExpectedCommand[] = commands.map((command) => {
    const normalized = normalizeCommand(command);
    const own = stats.measured.get(normalized) ?? null;
    if (own !== null) {
      return { command, normalized, seconds: own, measuredSeconds: own, fallback: null };
    }
    // A missing unit test file row takes the measured median of single test
    // files; a missing browser or other command still withholds the hour.
    if (isUnitTestCommand(normalized) && medianSeconds !== null) {
      return {
        command,
        normalized,
        seconds: medianSeconds,
        measuredSeconds: null,
        fallback: "single-test-median",
      };
    }
    return { command, normalized, seconds: null, measuredSeconds: null, fallback: null };
  });
  const missingCommands = breakdown
    .filter((entry) => entry.seconds === null)
    .map((entry) => entry.command);
  const fallbackCommands = breakdown
    .filter((entry) => entry.fallback !== null)
    .map((entry) => entry.command);
  const base = {
    runsAheadSeconds,
    allowanceSeconds,
    missingCommands,
    fallbackCommands,
    singleTestFileMedianSeconds: medianSeconds,
    commands: breakdown,
    missed,
    missedTold: missed && told ? told.toISOString() : null,
  };

  if (breakdown.length === 0 || missingCommands.length > 0) {
    return {
      ...base,
      hasData: false,
      text: `${missedNote}today`,
      eta: null,
      exactEta: null,
      totalSeconds: null,
      planSeconds: null,
      planSlotSeconds: null,
      longestCommandSeconds: null,
      lanes: [],
      reason: breakdown.length === 0
        ? "plan has no commands"
        : `no measured pass row for: ${missingCommands.join(", ")}`,
    };
  }

  const planSeconds = breakdown.reduce((sum, entry) => sum + (entry.seconds ?? 0), 0);
  const packed = packCommandsIntoSlots(breakdown, freeSlots);
  const planSlotSeconds = packed.longestLaneSeconds;
  const totalSeconds = planSlotSeconds + runsAheadSeconds + allowanceSeconds;
  const exactEta = new Date(now.getTime() + totalSeconds * 1000);
  const roundedEta = roundUpToHalfHour(exactEta.getTime());
  const answer = formatExpectedTime(roundedEta, now);
  return {
    ...base,
    hasData: true,
    text: `${missedNote}${answer}`,
    eta: roundedEta.toISOString(),
    exactEta: exactEta.toISOString(),
    totalSeconds,
    planSeconds,
    planSlotSeconds,
    longestCommandSeconds: packed.longestCommandSeconds,
    lanes: packed.lanes,
  };
}

/** Expand gate-log file and directory arguments; directories sort oldest to newest by mtime. */
export function readGateLogFiles(paths: readonly string[]): string[] {
  const files: { path: string; mtimeMs: number; order: number }[] = [];
  let order = 0;
  for (const path of paths) {
    const stat = statSync(path);
    if (stat.isDirectory()) {
      const entries = readdirSync(path)
        .map((name) => ({ path: join(path, name), stat: statSync(join(path, name)) }))
        .filter((entry) => entry.stat.isFile() && !entry.path.split("/").at(-1)!.startsWith("."))
        .sort((a, b) => a.stat.mtimeMs - b.stat.mtimeMs || a.path.localeCompare(b.path));
      for (const entry of entries) files.push({ path: entry.path, mtimeMs: entry.stat.mtimeMs, order: order++ });
    } else {
      files.push({ path, mtimeMs: stat.mtimeMs, order: order++ });
    }
  }
  files.sort((a, b) => a.mtimeMs - b.mtimeMs || a.order - b.order);
  return files.map((entry) => readFileSync(entry.path, "utf8"));
}

interface CliOptions {
  planPath: string;
  gateLogPaths: string[];
  freeBrowserSlots: number;
  runsAheadSeconds: number;
  allowanceSeconds?: number;
  now: string;
  told?: string;
  json: boolean;
}

function usage(): string {
  return [
    "Usage: bun scripts/outside-expected-time.ts --plan <plan.json|-> [--gate-logs <file-or-dir...>]",
    "       --free-slots <n|auto> [--runs-ahead-seconds <s>] [--allowance-seconds <s>] [--now <iso>] [--told <iso-or-answer>] [--json]",
  ].join("\n");
}

function parseArgs(argv: readonly string[]): CliOptions {
  let planPath: string | undefined;
  const gateLogPaths: string[] = [];
  let freeSlots: string | undefined;
  let runsAhead: string | undefined;
  let allowance: string | undefined;
  let now: string | undefined;
  let told: string | undefined;
  let json = false;
  const valueAfter = (flag: string, index: number): string => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${flag} needs a value\n${usage()}`);
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--json") json = true;
    else if (arg === "--help" || arg === "-h") throw new Error(usage());
    else if (arg === "--plan") { planPath = valueAfter(arg, i); i++; }
    else if (arg === "--free-slots") { freeSlots = valueAfter(arg, i); i++; }
    else if (arg === "--runs-ahead-seconds") { runsAhead = valueAfter(arg, i); i++; }
    else if (arg === "--allowance-seconds") { allowance = valueAfter(arg, i); i++; }
    else if (arg === "--now") { now = valueAfter(arg, i); i++; }
    else if (arg === "--told") { told = valueAfter(arg, i); i++; }
    else if (arg === "--gate-logs" || arg === "--gate-log") {
      const values: string[] = [];
      while (i + 1 < argv.length && !argv[i + 1]!.startsWith("--")) values.push(argv[++i]!);
      if (values.length === 0) throw new Error(`${arg} needs a file or directory\n${usage()}`);
      gateLogPaths.push(...values);
    } else {
      throw new Error(`unknown argument: ${arg}\n${usage()}`);
    }
  }
  if (!planPath) throw new Error(`--plan is required\n${usage()}`);
  if (freeSlots === undefined) throw new Error(`--free-slots is required\n${usage()}`);
  let slots: number;
  if (freeSlots === "auto") {
    let load = "";
    try {
      load = readFileSync(process.env.BROWSER_SLOT_LOAD_FILE || "/proc/loadavg", "utf8");
    } catch {
      load = "";
    }
    slots = browserSlotsForLoad(load);
  } else {
    slots = Number(freeSlots);
    if (!Number.isInteger(slots)) throw new Error("--free-slots must be an integer or auto");
  }
  const runs = runsAhead === undefined ? 0 : Number(runsAhead);
  const allowanceValue = allowance === undefined ? undefined : Number(allowance);
  return {
    planPath,
    gateLogPaths,
    freeBrowserSlots: slots,
    runsAheadSeconds: runs,
    allowanceSeconds: allowanceValue,
    now: now ?? new Date().toISOString(),
    told,
    json,
  };
}

if (import.meta.main) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const planText = options.planPath === "-" ? await Bun.stdin.text() : readFileSync(options.planPath, "utf8");
    const plan = JSON.parse(planText) as unknown;
    const result = computeExpectedTime({
      plan,
      gateLogs: readGateLogFiles(options.gateLogPaths),
      freeBrowserSlots: options.freeBrowserSlots,
      runsAheadSeconds: options.runsAheadSeconds,
      allowanceSeconds: options.allowanceSeconds,
      now: options.now,
      toldEta: options.told,
    });
    console.log(options.json ? JSON.stringify(result, null, 2) : result.text);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
