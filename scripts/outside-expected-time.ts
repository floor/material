#!/usr/bin/env bun
// Estimate when a pull request can finish its planned gates.
//
// The estimate uses only measured command times from posted `material-gate-log
// v1` comments, never `browser-checks/gate-timings.json` (those estimates are
// too low):
//
//   ceil(sum(plan command x latest measured pass seconds) / free browser slots)
//   + runs ahead
//   + measured allowance for log, signs and merge
//
// If a plan command has no measured pass row, or the plan has no commands, the
// answer is plain `today`: no hour is invented from missing data.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Measured 2026-12-28 from the last gate-log comment to merge on seven recent
// floor/material merges (#2404, #2394, #2393, #2392, #2376, #2374, #2370):
// 339, 154, 485, 144, 825, 722 and 1152 seconds; median 485 s, rounded to 480 s.
export const MEASURED_LOG_SIGNS_MERGE_ALLOWANCE_SECONDS = 480;

const ROW_RE = /^\|\s*([^|]+?)\s*\|\s*(?:`([^`]+)`|([^|]+?))\s*\|\s*([A-Za-z/]+)\s*\|\s*(\d+(?:\.\d+)?)\s*\|\s*$/;

/** Strip comparison-bound inputs so a measurement from another pull request still matches. */
export function normalizeCommand(command: string): string {
  let normalized = command.trim().replace(/\s+/g, " ");
  normalized = normalized.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:<[^>]*>|\S+)\s+)+/, "");
  normalized = normalized.replace(/^(bun run commit-messages:check)(?:\s+[a-f0-9]{7,40})?$/, "$1");
  return normalized;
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

/**
 * Read pass-row seconds from gate logs ordered oldest to newest. A later row
 * replaces an earlier measurement for the same normalized command.
 */
export function measuredSecondsFromGateLogs(logs: readonly string[]): Map<string, number> {
  const measured = new Map<string, number>();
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
    }
  }
  return measured;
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
  /** Measured allowance for log, signs and merge; defaults to the measured 480 s. */
  allowanceSeconds?: number;
  now: Date | string | number;
}

export interface ExpectedCommand {
  command: string;
  normalized: string;
  seconds: number | null;
}

export interface ExpectedTimeResult {
  hasData: boolean;
  /** `today` with no hour when data is missing; otherwise `today HH:MM` (UTC) and so on. */
  text: string;
  eta: string | null;
  totalSeconds: number | null;
  planSeconds: number | null;
  planSlotSeconds: number | null;
  runsAheadSeconds: number;
  allowanceSeconds: number;
  missingCommands: string[];
  commands: ExpectedCommand[];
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

export function formatExpectedTime(eta: Date, now: Date): string {
  const day = eta.toISOString().slice(0, 10);
  const nowDay = now.toISOString().slice(0, 10);
  const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
    .toISOString()
    .slice(0, 10);
  const hourMinute = `${pad(eta.getUTCHours())}:${pad(eta.getUTCMinutes())}`;
  if (day === nowDay) return `today ${hourMinute}`;
  if (day === tomorrow) return `tomorrow ${hourMinute}`;
  return `${day} ${hourMinute}`;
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
  const commands = input.commands !== undefined ? [...input.commands] : planCommands(input.plan);
  const measured = measuredSecondsFromGateLogs(input.gateLogs);
  const breakdown: ExpectedCommand[] = commands.map((command) => {
    const normalized = normalizeCommand(command);
    return { command, normalized, seconds: measured.get(normalized) ?? null };
  });
  const missingCommands = breakdown
    .filter((entry) => entry.seconds === null)
    .map((entry) => entry.command);
  const base = {
    runsAheadSeconds,
    allowanceSeconds,
    missingCommands,
    commands: breakdown,
  };

  if (breakdown.length === 0 || missingCommands.length > 0) {
    return {
      ...base,
      hasData: false,
      text: "today",
      eta: null,
      totalSeconds: null,
      planSeconds: null,
      planSlotSeconds: null,
      reason: breakdown.length === 0
        ? "plan has no commands"
        : `no measured pass row for: ${missingCommands.join(", ")}`,
    };
  }

  const planSeconds = breakdown.reduce((sum, entry) => sum + (entry.seconds ?? 0), 0);
  const planSlotSeconds = Math.ceil(planSeconds / freeSlots);
  const totalSeconds = planSlotSeconds + runsAheadSeconds + allowanceSeconds;
  // The printed answer has whole minutes; round up so it is not earlier than the measured work.
  const eta = new Date(now.getTime() + Math.ceil(totalSeconds / 60) * 60_000);
  return {
    ...base,
    hasData: true,
    text: formatExpectedTime(eta, now),
    eta: eta.toISOString(),
    totalSeconds,
    planSeconds,
    planSlotSeconds,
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
  json: boolean;
}

function usage(): string {
  return [
    "Usage: bun scripts/outside-expected-time.ts --plan <plan.json|-> [--gate-logs <file-or-dir...>]",
    "       --free-slots <n> [--runs-ahead-seconds <s>] [--allowance-seconds <s>] [--now <iso>] [--json]",
  ].join("\n");
}

function parseArgs(argv: readonly string[]): CliOptions {
  let planPath: string | undefined;
  const gateLogPaths: string[] = [];
  let freeSlots: string | undefined;
  let runsAhead: string | undefined;
  let allowance: string | undefined;
  let now: string | undefined;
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
  const slots = Number(freeSlots);
  if (!Number.isInteger(slots)) throw new Error("--free-slots must be an integer");
  const runs = runsAhead === undefined ? 0 : Number(runsAhead);
  const allowanceValue = allowance === undefined ? undefined : Number(allowance);
  return {
    planPath,
    gateLogPaths,
    freeBrowserSlots: slots,
    runsAheadSeconds: runs,
    allowanceSeconds: allowanceValue,
    now: now ?? new Date().toISOString(),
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
    });
    console.log(options.json ? JSON.stringify(result, null, 2) : result.text);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
