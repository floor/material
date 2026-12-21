#!/usr/bin/env bun
// scripts/gate-log.ts
//
// Generate and verify `<!-- material-gate-log v1 -->` comments directly from
// `scripts/guard-checks.ts --json` so no selected check can be dropped or
// retyped.
//
// Subcommands:
//   run    Execute jobs from a guard-checks --json plan and record actual
//          { command, exitCode, seconds, engine, gate } JSONL lines.
//   render Build a v1 gate-log comment from a guard-checks --json plan plus
//          one or more recorded JSONL run files (never hand-typed results).
//   verify Parse a posted gate-log comment with merge-evidence's parseGateLog
//          and assert that every pick from guard-checks --json at Next..Head
//          is covered verbatim.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { GROUPS } from "./ci-checks";
import { parseGateLog, type MergeEvidenceRules, type ParsedGateLog } from "./merge-evidence";

export type GateKind = "repro" | "static" | "tests" | "build" | "package" | "browser" | "extra";

export interface GuardJob {
  check: string;
  command: string;
  engine: string | null;
}

export interface GuardPlan {
  base: string;
  head: string;
  jobs: GuardJob[];
}

export interface RunRecord {
  command: string;
  exitCode: number;
  seconds: number;
  engine?: string | null;
  gate?: GateKind;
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
  extraRecords?: readonly RunRecord[];
}

export interface GateLogCoverageResult {
  ok: boolean;
  parsed: ParsedGateLog;
  missing: string[];
  failed: string[];
  missingEngines: string[];
  gaps: string[];
}

export interface VerifyGateLogOptions {
  /** Require every browser check in `GROUPS` (e.g. for a minor release gate log). */
  requireFullGroups?: boolean;
}

const PACKAGE_CHECKS = new Set([
  "tooling:check",
  "dist-modules:check",
  "syntax:check",
  "elements-css:check",
  "ssr-comments:check",
  "ssr-consumer:check",
  "size:check",
  "styles-package:check",
  "readme:check",
  "docs-imports:check",
  "declaration-docs:check",
  "declaration-exports:check",
  "combined-stylesheet-pins:check",
]);

const ENGINE_ORDER = ["chromium", "firefox", "webkit"] as const;

export function gateOfJob(job: Pick<GuardJob, "check" | "engine">): GateKind {
  if (job.engine !== null) return "browser";
  if (job.check === "build") return "build";
  if (job.check.startsWith("bun test")) return "tests";
  if (PACKAGE_CHECKS.has(job.check)) return "package";
  return "static";
}

/** Build the full `GROUPS` browser job list (required on minor release logs). */
export function fullGroupsJobs(engines: readonly string[] = ["chromium"]): GuardJob[] {
  const targetEngines = engines.length > 0 ? engines : ["chromium"];
  const out: GuardJob[] = [];
  for (const group of GROUPS) {
    for (const check of group.checks) {
      for (const engine of targetEngines) {
        out.push({ check, command: `bun run ${check}`, engine });
      }
    }
  }
  return out;
}

/** Merge `guard-checks --json` jobs with the full `GROUPS` browser set. */
export function withFullGroups(jobs: readonly GuardJob[], engines: readonly string[] = ["chromium"]): GuardJob[] {
  const out: GuardJob[] = [...jobs];
  const seen = new Set(jobs.map((job) => `${job.command}\0${job.engine ?? ""}`));
  for (const job of fullGroupsJobs(engines)) {
    const key = `${job.command}\0${job.engine ?? ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(job);
    }
  }
  return out;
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
 * any expected job has no matching run output (or `--full-ci` for browser rows).
 */
export function renderGateLog(options: RenderGateLogOptions): string {
  const { base, head, lane, jobs, records, size, signature, fullCi, extraRecords = [] } = options;
  if (!/^[0-9a-f]{40}$/.test(head)) throw new Error(`Invalid Head SHA: ${head}`);
  if (!/^[0-9a-f]{40}$/.test(base)) throw new Error(`Invalid Next SHA: ${base}`);
  if (lane !== "fast" && lane !== "core") throw new Error(`Invalid Lane: ${lane}`);
  if (!size.trim()) throw new Error("Size line must not be empty");
  if (!/^\*\*Agent:\*\* .+ · .+$/.test(signature.trim())) {
    throw new Error(`Invalid Agent signature line: ${signature}`);
  }
  if (fullCi !== undefined && !/^\d{8,}$/.test(fullCi)) {
    throw new Error(`Invalid Full CI run id: ${fullCi}`);
  }

  for (const [i, rec] of records.entries()) validateRecord(rec, i);
  for (const [i, rec] of extraRecords.entries()) validateRecord(rec, i);

  // Index actual runs by (command, engine ?? "").
  const byKey = new Map<string, RunRecord>();
  const byCommand = new Map<string, RunRecord[]>();
  for (const rec of records) {
    const key = `${rec.command}\0${rec.engine ?? ""}`;
    byKey.set(key, rec);
    let list = byCommand.get(rec.command);
    if (!list) byCommand.set(rec.command, (list = []));
    list.push(rec);
  }

  // Group expected jobs by exact command in selector order.
  const grouped = new Map<string, { job: GuardJob; engines: string[] }>();
  for (const job of jobs) {
    let entry = grouped.get(job.command);
    if (!entry) {
      entry = { job, engines: [] };
      grouped.set(job.command, entry);
    }
    if (job.engine && !entry.engines.includes(job.engine)) entry.engines.push(job.engine);
  }

  const missing: string[] = [];
  const rows: Array<{ gate: GateKind; command: string; result: string; seconds: number }> = [];
  const usedEngines = new Set<string>();

  for (const { job, engines } of grouped.values()) {
    const gate = gateOfJob(job);
    if (engines.length > 0) {
      const matched: RunRecord[] = [];
      let allPresent = true;
      for (const engine of engines) {
        const rec = byKey.get(`${job.command}\0${engine}`) ?? (engines.length === 1 ? byCommand.get(job.command)?.[0] : undefined);
        if (rec) matched.push(rec);
        else allPresent = false;
      }
      if (allPresent && matched.length > 0) {
        for (const engine of engines) usedEngines.add(engine);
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

    const rec = byKey.get(`${job.command}\0`) ?? byCommand.get(job.command)?.[0];
    if (!rec) {
      missing.push(job.command);
      continue;
    }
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
    seenCommands.add(rec.command);
    const gate: GateKind = rec.gate ?? (rec.engine ? "browser" : "extra");
    if (gate === "browser" && rec.engine) usedEngines.add(rec.engine);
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
    "",
    signature.trim(),
  );
  return `${lines.join("\n")}\n`;
}

/**
 * Verify that a posted gate-log v1 comment parses cleanly under the vendored
 * rules AND covers every command picked by `guard-checks --json` verbatim.
 * Designed so `scripts/merge-evidence.ts` can call it directly.
 */
export function verifyGateLogCoverage(
  body: string,
  expectedJobs: readonly GuardJob[],
  rules: MergeEvidenceRules,
  options: VerifyGateLogOptions = {},
): GateLogCoverageResult {
  const parsed = parseGateLog(body, rules);
  const byCommand = new Map<string, { result: string; gate: string }>();
  for (const row of parsed.rows) {
    byCommand.set(row.command, { result: row.result, gate: row.gate });
  }

  const jobsToCheck = options.requireFullGroups ? withFullGroups(expectedJobs) : expectedJobs;
  const expectedCommands = new Set<string>();
  const expectedEngines = new Set<string>();
  for (const job of jobsToCheck) {
    // When guard-checks.ts is invoked with a historical Next SHA (no longer at
    // origin/next tip), it emits `CHANGELOG_BASE_REF= ` empty; a gate log's
    // `Next:` header identifies the destination branch as `next`.
    const command = parsed.next
      ? job.command.replace("CHANGELOG_BASE_REF= ", "CHANGELOG_BASE_REF=next ")
      : job.command;
    expectedCommands.add(command);
    if (job.engine) expectedEngines.add(job.engine);
  }

  const missing: string[] = [];
  const failed: string[] = [];
  for (const command of expectedCommands) {
    const row = byCommand.get(command);
    if (!row) {
      missing.push(command);
    } else if (row.result === "fail") {
      failed.push(command);
    }
  }

  const reportedEngines = new Set((parsed.engines ?? "").split(/\s+/).filter((e) => e && e !== "none"));
  const missingEngines: string[] = [];
  for (const engine of expectedEngines) {
    if (!reportedEngines.has(engine)) missingEngines.push(engine);
  }

  const gaps = [
    ...parsed.gaps,
    ...missing.map((command) => `missing guard-checks pick: ${command}`),
    ...missingEngines.map((engine) => `missing browser engine in Engines line: ${engine}`),
  ];

  return {
    ok: gaps.length === 0 && failed.length === 0,
    parsed,
    missing,
    failed,
    missingEngines,
    gaps,
  };
}

function loadDefaultRules(): MergeEvidenceRules {
  const path = resolve(import.meta.dir, "../.github/merge-evidence-rules.json");
  return JSON.parse(readFileSync(path, "utf8")) as MergeEvidenceRules;
}

function loadGuardPlanFromGit(base: string, head: string): GuardPlan {
  const child = Bun.spawnSync(
    ["bun", "run", resolve(import.meta.dir, "guard-checks.ts"), base, head, "--json"],
    { stdout: "pipe", stderr: "pipe" },
  );
  if (child.exitCode !== 0) {
    throw new Error(`guard-checks.ts failed (exit ${child.exitCode}): ${child.stderr.toString().trim()}`);
  }
  return JSON.parse(child.stdout.toString()) as GuardPlan;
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

function runSubcommand(argv: readonly string[]): number {
  const { flags } = parseFlags(argv);
  const planPath = flags.get("plan")?.[0];
  const outPath = flags.get("out")?.[0];
  if (!planPath || !outPath) {
    console.error("Usage: bun scripts/gate-log.ts run --plan <guard.json> --out <results.jsonl> [--only non-browser|browser] [--chunk <i/n>]");
    return 2;
  }
  const plan = JSON.parse(readFileSync(planPath, "utf8")) as GuardPlan;
  const only = flags.get("only")?.[0];
  let jobs = plan.jobs.filter((job) => {
    if (only === "browser") return job.engine !== null;
    if (only === "non-browser") return job.engine === null;
    return true;
  });

  const chunkSpec = flags.get("chunk")?.[0];
  if (chunkSpec) {
    const match = /^(\d+)\/(\d+)$/.exec(chunkSpec);
    if (!match) throw new Error(`Invalid --chunk ${chunkSpec}; expected i/n (1-indexed)`);
    const part = Number(match[1]);
    const total = Number(match[2]);
    if (part < 1 || part > total) throw new Error(`Invalid --chunk ${chunkSpec}`);
    const size = Math.ceil(jobs.length / total);
    jobs = jobs.slice((part - 1) * size, part * size);
  }

  for (const job of jobs) {
    const gate = gateOfJob(job);
    const env: Record<string, string | undefined> = { ...process.env };
    if (job.engine) env.BROWSERS = job.engine;
    const t0 = Date.now();
    const child = Bun.spawnSync(["sh", "-c", job.command], { env, stdout: "pipe", stderr: "pipe" });
    const seconds = Math.round((Date.now() - t0) / 1000);
    const record: RunRecord = {
      command: job.command,
      exitCode: child.exitCode,
      seconds,
      engine: job.engine,
      gate,
    };
    appendFileSync(outPath, `${JSON.stringify(record)}\n`);
    const status = child.exitCode === 0 ? "pass" : `FAIL(rc=${child.exitCode})`;
    console.log(`ROW|${gate}|${job.command}|${status}|${seconds}`);
    if (child.exitCode !== 0) {
      const err = `${child.stdout.toString()}\n${child.stderr.toString()}`.trim();
      if (err) console.error(err.split("\n").slice(-30).join("\n"));
      return child.exitCode;
    }
  }
  return 0;
}

function renderSubcommand(argv: readonly string[]): number {
  const { flags } = parseFlags(argv);
  const planPath = flags.get("plan")?.[0];
  const runPaths = flags.get("runs") ?? [];
  const lane = flags.get("lane")?.[0] as "fast" | "core" | undefined;
  const size = flags.get("size")?.[0];
  const agent = flags.get("agent")?.[0];
  const fullCi = flags.get("full-ci")?.[0];
  const outPath = flags.get("out")?.[0];
  const extraPaths = flags.get("extra-runs") ?? [];
  const fullGroups = flags.has("full-groups") || flags.get("release")?.[0] === "minor";

  if (!planPath || !lane || !size || !agent || (runPaths.length === 0 && !fullCi)) {
    console.error("Usage: bun scripts/gate-log.ts render --plan <guard.json> --runs <a.jsonl> [--runs <b.jsonl> ...] --lane <fast|core> --size <text> --agent '<Model · role>' [--full-ci <id>] [--full-groups] [--extra-runs <c.jsonl>] [--out <log.md>]");
    return 2;
  }

  const plan = JSON.parse(readFileSync(planPath, "utf8")) as GuardPlan;
  const jobs = fullGroups ? withFullGroups(plan.jobs) : plan.jobs;
  const records = runPaths.flatMap((p) => parseRunRecords(readFileSync(p, "utf8")));
  const extraRecords = extraPaths.flatMap((p) => parseRunRecords(readFileSync(p, "utf8")));
  const signature = agent.startsWith("**Agent:**") ? agent : `**Agent:** ${agent}`;
  const markdown = renderGateLog({
    base: plan.base,
    head: plan.head,
    lane,
    jobs,
    records,
    extraRecords,
    size,
    signature,
    fullCi,
  });

  if (outPath) writeFileSync(outPath, markdown);
  else process.stdout.write(markdown);
  return 0;
}

function verifySubcommand(argv: readonly string[]): number {
  const { positional, flags } = parseFlags(argv);
  const logPath = positional[0];
  if (!logPath) {
    console.error("Usage: bun scripts/gate-log.ts verify <log.md | -> [--plan <guard.json>] [--rules <rules.json>]");
    return 2;
  }
  const body = logPath === "-" ? readFileSync(0, "utf8") : readFileSync(logPath, "utf8");
  const rulesPath = flags.get("rules")?.[0];
  const rules = rulesPath && existsSync(rulesPath)
    ? (JSON.parse(readFileSync(rulesPath, "utf8")) as MergeEvidenceRules)
    : loadDefaultRules();

  const preliminary = parseGateLog(body, rules);
  const planPath = flags.get("plan")?.[0];
  let plan: GuardPlan;
  if (planPath) {
    plan = JSON.parse(readFileSync(planPath, "utf8")) as GuardPlan;
  } else {
    if (!preliminary.next || !preliminary.head) {
      console.error("Cannot verify coverage: gate log is missing valid Head or Next SHA.");
      for (const gap of preliminary.gaps) console.error(`  - ${gap}`);
      return 1;
    }
    plan = loadGuardPlanFromGit(preliminary.next, preliminary.head);
  }

  const fullGroups = flags.has("full-groups") || flags.get("release")?.[0] === "minor";
  const result = verifyGateLogCoverage(body, plan.jobs, rules, { requireFullGroups: fullGroups });
  const expectedCount = fullGroups ? withFullGroups(plan.jobs).length : plan.jobs.length;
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
  if (subcommand === "run") code = runSubcommand(rest);
  else if (subcommand === "render") code = renderSubcommand(rest);
  else if (subcommand === "verify") code = verifySubcommand(rest);
  else {
    console.error("Usage: bun scripts/gate-log.ts <run|render|verify> ...");
    code = 2;
  }
  process.exit(code);
}
