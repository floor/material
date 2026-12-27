#!/usr/bin/env bun
/**
 * Release gate-log coverage check with merge-evidence's own rules.
 *
 * merge-evidence builds its required job list from `expectedCoverageJobs` in
 * scripts/merge-evidence.ts: one job per package.json script whose command
 * references a changed browser-check or scripts/check-* file. `gate-log.ts
 * verify` instead loads picks from `guard-checks.ts`, which can narrow a check
 * to its shards (elements:check -> elements:check:a/:b). A change to
 * browser-checks/elements.pw.ts therefore needs a row for the whole
 * `bun run elements:check` as well, and verify alone cannot see that gap.
 *
 * This tool asks the same question merge-evidence asks: fetch the PR's files,
 * package.json scripts at base and head, and the gate log v1 comment at the
 * PR head, then run expectedCoverageJobs + verifyGateLogCoverage.
 *
 * Usage:
 *   bun scripts/release/gate-log-coverage.ts <pr-number>
 *     [--repo owner/name] [--head <sha>] [--log <file>] [--rules <file>]
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  expectedCoverageJobs,
  parseGateLog,
  type MergeEvidenceRules,
  type ParsedGateLog,
} from "../merge-evidence";
import { verifyGateLogCoverage } from "../gate-log";
import { classifyReleasePr, isPackageJsonVersionOnly } from "../release-scope";

export interface PullFile {
  filename: string;
  previous_filename?: string;
  status?: string;
}

export interface GateLogCoverageInput {
  pull: { baseRef: string; baseSha: string; headSha: string; labels: readonly string[] };
  files: readonly PullFile[];
  basePkg: Record<string, unknown>;
  headPkg: Record<string, unknown>;
  /** Gate log v1 comment bodies on the PR (any head). */
  gateLogBodies: readonly string[];
  rules: MergeEvidenceRules;
}

export interface GateLogCoverageResult {
  ok: boolean;
  head: string;
  base: string;
  branch: string;
  changedFiles: number;
  expectedJobs: number;
  releaseType: "minor" | "patch" | "docs";
  requireFullGroups: boolean;
  gateLogsAtHead: number;
  gaps: string[];
  missing: string[];
  failed: string[];
  invalidNa: string[];
}

const packageScripts = (pkg: Record<string, unknown>): Record<string, string> | undefined => {
  const scripts = pkg.scripts;
  if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) return undefined;
  if (!Object.values(scripts).every(value => typeof value === "string")) return undefined;
  return scripts as Record<string, string>;
};

/** Pure coverage check matching the merge-evidence status gate. */
export function checkReleaseGateLogCoverage(input: GateLogCoverageInput): GateLogCoverageResult {
  const { pull, files, rules } = input;
  const head = pull.headSha;
  const removedFiles = files.flatMap(file => {
    const out: string[] = [];
    if (file.status === "removed") out.push(file.filename);
    if (typeof file.previous_filename === "string" && file.previous_filename) out.push(file.previous_filename);
    return out;
  });
  const changedFiles = files.flatMap(file =>
    typeof file.previous_filename === "string" && file.previous_filename
      ? [file.filename, file.previous_filename]
      : [file.filename]);
  const comparison = { base: pull.baseSha, branch: pull.baseRef, head };
  const baseScripts = packageScripts(input.basePkg);
  const headScripts = packageScripts(input.headPkg);
  const changed = changedFiles.length;
  const markers = String((rules.gateLog as { marker?: unknown }).marker ?? "");
  const comments = input.gateLogBodies
    .filter(body => markers.length > 0 && body.includes(markers))
    .map(body => ({ body, parsed: parseGateLog(body, rules) }));
  const atHead = comments.filter(entry => entry.parsed.head === head);
  const gaps: string[] = [];
  if (atHead.length === 0) {
    gaps.push(`no gate log v1 comment at head ${head}`);
    for (const { parsed } of comments.filter(entry => !entry.parsed.head)) {
      gaps.push(...parsed.gaps.map(gap => `gate log: ${gap}`));
    }
  } else if (atHead.length > 1) {
    gaps.push(`${atHead.length} gate log v1 comments at head ${head}; one per head`);
  }

  const base: GateLogCoverageResult = {
    ok: false,
    head,
    base: pull.baseSha,
    branch: pull.baseRef,
    changedFiles: changed,
    expectedJobs: 0,
    releaseType: "patch",
    requireFullGroups: false,
    gateLogsAtHead: atHead.length,
    gaps,
    missing: [],
    failed: [],
    invalidNa: [],
  };
  if (atHead.length !== 1) return base;

  const entry = atHead[0]!;
  gaps.push(...entry.parsed.gaps.map(gap => `gate log: ${gap}`));
  const jobs = expectedCoverageJobs(changedFiles, comparison, {
    baseScripts,
    headScripts,
    removedFiles,
  });
  const scope = classifyReleasePr({
    files: changedFiles,
    oldVersion: typeof input.basePkg.version === "string" ? input.basePkg.version : null,
    newVersion: typeof input.headPkg.version === "string" ? input.headPkg.version : null,
    packageJsonVersionOnly: isPackageJsonVersionOnly(input.basePkg, input.headPkg),
    labels: [...pull.labels],
  });
  const releaseType: "minor" | "patch" | "docs" = scope.releaseType;
  const requireFullGroups = releaseType === "minor";
  const coverage = verifyGateLogCoverage(entry.body, jobs, rules, { requireFullGroups, comparison });
  gaps.push(...coverage.gaps.filter(gap => !entry.parsed.gaps.includes(gap)).map(gap => `gate log: ${gap}`));
  return {
    ...base,
    ok: gaps.length === 0 && coverage.failed.length === 0,
    expectedJobs: jobs.length,
    releaseType,
    requireFullGroups,
    gaps,
    missing: coverage.missing,
    failed: coverage.failed,
    invalidNa: coverage.invalidNa,
  };
}

type Json = Record<string, unknown>;

async function ghApi(args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["gh", ...args], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`gh ${args.join(" ")} failed (${code}): ${stderr.trim() || stdout.trim()}`);
  return stdout;
}

async function ghPaginated<T>(path: string): Promise<T[]> {
  const raw = await ghApi(["api", "--paginate", "--slurp", path]);
  const pages = JSON.parse(raw) as T[] | T[][];
  if (!Array.isArray(pages)) throw new Error(`${path}: unexpected response`);
  return Array.isArray(pages[0]) ? (pages as T[][]).flat() : (pages as T[]);
}

async function ghRawJson(ref: string, path: string, repo: string): Promise<Json> {
  const raw = await ghApi([
    "api",
    `repos/${repo}/contents/${path}?ref=${encodeURIComponent(ref)}`,
    "-H",
    "Accept: application/vnd.github.raw",
  ]);
  return JSON.parse(raw) as Json;
}

function parseArgs(argv: readonly string[]): { positional: string[]; flags: Map<string, string> } {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const value = argv[i + 1];
      if (value !== undefined && !value.startsWith("--")) {
        flags.set(arg.slice(2), value);
        i++;
      } else {
        flags.set(arg.slice(2), "true");
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

async function main(argv: readonly string[]): Promise<number> {
  const { positional, flags } = parseArgs(argv);
  const flag = (name: string): string | undefined => flags.get(name);
  const prArg = positional[0];
  if (!prArg) {
    console.error("Usage: bun scripts/release/gate-log-coverage.ts <pr-number> [--repo owner/name] [--head <sha>] [--log <file>] [--rules <file>]");
    return 2;
  }
  const prNumber = Number.parseInt(prArg.replace(/^.*\/pull\//, ""), 10);
  if (!Number.isFinite(prNumber)) throw new Error(`Cannot read PR number from ${prArg}`);
  const repo = flag("repo") ?? "floor/material";
  const logPath = flag("log");
  const rulesPath = flag("rules") ?? resolve(import.meta.dir, "../../.github/merge-evidence-rules.json");
  const rules = JSON.parse(readFileSync(rulesPath, "utf8")) as MergeEvidenceRules;

  const pull = JSON.parse(await ghApi(["api", `repos/${repo}/pulls/${prNumber}`])) as {
    base: { ref: string; sha: string };
    head: { sha: string };
    labels?: { name?: string }[];
  };
  const headSha = flag("head") ?? pull.head.sha;
  const files = await ghPaginated<PullFile>(`repos/${repo}/pulls/${prNumber}/files?per_page=100`);
  const [basePkg, headPkg] = await Promise.all([
    ghRawJson(pull.base.sha, "package.json", repo),
    ghRawJson(headSha, "package.json", repo),
  ]);
  let gateLogBodies: string[];
  if (logPath) {
    gateLogBodies = [readFileSync(logPath, "utf8")];
  } else {
    const comments = await ghPaginated<{ body?: string }>(`repos/${repo}/issues/${prNumber}/comments?per_page=100`);
    gateLogBodies = comments.map(comment => comment.body ?? "");
  }
  const result = checkReleaseGateLogCoverage({
    pull: {
      baseRef: pull.base.ref,
      baseSha: pull.base.sha,
      headSha,
      labels: (pull.labels ?? []).map(label => label.name ?? "").filter(Boolean),
    },
    files,
    basePkg,
    headPkg,
    gateLogBodies,
    rules,
  });
  console.log(JSON.stringify(result, null, 2));
  return result.ok ? 0 : 1;
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(code => process.exit(code)).catch(error => {
    console.error(`gate-log-coverage: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  });
}

export type { ParsedGateLog };
