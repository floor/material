// Read the merge evidence for one pull request from GitHub and post the
// `merge-evidence` commit status on its head. It never checks out or runs the
// pull request's code: every input comes from the GitHub API.
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import {
  checkPublishJobs,
  checkRequiredJobs,
  isIgnoredCiLabelRun,
  isOutsideContributor,
  isTeamCommit,
  listOpenPulls,
  matchesPullRequestRun,
  otherOpenPullsAtHead,
  readCommitAgentTrailer,
  requiresOutsideCommitTrailer,
  type JobSummary,
  type OpenPullHead,
} from "./main-ci-proof";
import { CLAIM_LABEL, CLOSING_ISSUES_QUERY, carriedPullNumbers, checkOutsideClaims, fixedIssueResult, isClaimExemptPull, parseClosingIssuesReferencesResponse } from "./outside-claims";
import { prPolicyRequest, resolvePrPolicyTargets, type PrSignalRequest, type SignalPull } from "./pr-policy-signal";
import { isVerifiedReleaseBotCommit, mentionedModelLabs, RELEASE_BOT_BRANCH_RE, RELEASE_BOT_LOGIN, verifyCrossLabSign } from "./release-on-merge";
import { gateOfJob, verifyGateLogCoverage, type GuardJob } from "./gate-log";
import { checksReferencingFile, formatCheckCommand } from "./ci-check-plan";
import {
  ALWAYS_SINGLE_ENGINE_CHECKS,
  declaredEnginesOfCheck,
  enginesForBrowserCheck,
  filterSelectedChecks,
  FIXED_BROWSER_ENGINES,
  GROUPS,
  MissingSelectionContextError,
  selectDiffChecks,
  selectionRequiresFullGroups,
} from "./ci-checks";
import { PACKAGE_CHECKS } from "./package-job-checks";
import { classifyReleasePr, isPackageJsonVersionOnly } from "./release-scope";
import {
  attributeHistoryOnlySync,
  parseHistorySyncDeclaration,
  type HistorySyncReleaseProof,
  type HistorySyncReplay,
} from "./history-sync";
import { replayHistorySyncInGitRepo } from "./history-sync-replay";

const DEFAULT_TEAM_LOGINS: readonly string[] = ["floor", "drjonze"];

type PackageScripts = Readonly<Record<string, string>>;

export interface ExpectedCoverageOptions {
  baseScripts?: PackageScripts;
  headScripts?: PackageScripts;
  /** Paths removed at head (deleted files or previous paths of renames), which cannot be passed to `bun test <file>`. */
  removedFiles?: readonly string[];
  /** Pull request labels (e.g. `browser:firefox`, `browser:webkit`) for engine and fixed-engine selection. */
  labels?: readonly string[];
  /** Trusted repository root containing `scripts/ci-checks/*.json` and `src/` selection context. */
  contextRoot?: string;
}

const KNOWN_GROUP_CHECKS = new Set<string>(GROUPS.flatMap((group) => [...group.checks]));
const NON_BROWSER_DIFF_CHECKS = new Set<string>([
  "matrix:provenance",
  ...PACKAGE_CHECKS,
]);

const isPlaywrightCommand = (command: string): boolean => /\bplaywright\s+test\b/.test(command);
const isDirectCheckFile = (file: string): boolean =>
  file.startsWith("browser-checks/") || file.startsWith("scripts/check-");

const packageScripts = (pkg: Record<string, unknown> | null): PackageScripts | undefined => {
  const scripts = pkg?.scripts;
  if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) return undefined;
  if (!Object.values(scripts).every(script => typeof script === "string")) return undefined;
  return scripts as PackageScripts;
};

export const expectedCoverageJobs = (
  changedFiles: readonly string[],
  comparison: { base: string; branch: string; head: string },
  options: ExpectedCoverageOptions = {},
): GuardJob[] => {
  const jobs: GuardJob[] = [
    { check: "build", command: "bun run build", engine: null },
    { check: "lint", command: "bun run lint", engine: null },
    { check: "ts:check", command: "bun run ts:check", engine: null },
    { check: "test:naming", command: "bun run test:naming", engine: null },
    { check: "test:types", command: "bun run test:types", engine: null },
    { check: "tooling:check", command: "bun run tooling:check", engine: null },
    { check: "size:check", command: "bun run size:check", engine: null },
    { check: "ids:check", command: "bun run ids:check", engine: null },
    { check: "public-names:check", command: "bun run public-names:check", engine: null },
    { check: "prefix:check", command: "bun run prefix:check", engine: null },
    {
      check: "changelog:check",
      command: formatCheckCommand("changelog:check", comparison),
      engine: null,
    },
    { check: "bun test --isolate test/build", command: "bun test --isolate test/build", engine: null },
  ];
  const byCommand = new Map<string, GuardJob>(jobs.map(job => [job.command, job]));
  const addJob = (job: GuardJob): void => {
    const existing = byCommand.get(job.command);
    if (!existing) {
      byCommand.set(job.command, job);
      jobs.push(job);
      return;
    }
    const merged = [
      ...new Set([
        ...(existing.engines ?? (existing.engine ? [existing.engine] : [])),
        ...(job.engines ?? (job.engine ? [job.engine] : [])),
      ]),
    ];
    if (merged.length > 0) {
      existing.engine = merged[0]!;
      if (merged.length > 1) existing.engines = merged;
      else delete existing.engines;
    }
  };
  const makeBrowserJob = (check: string, command: string, engines: readonly string[]): GuardJob => ({
    check,
    command,
    engine: engines[0] ?? null,
    ...(engines.length > 1 ? { engines: [...engines] } : {}),
  });
  const effectiveScripts = options.headScripts ?? options.baseScripts;
  const labels = options.labels ?? [];
  const diffSelection = selectDiffChecks({
    files: changedFiles,
    labels,
    scripts: effectiveScripts,
    includeCoreSetOnFull: false,
    requireContext: true,
    root: options.contextRoot,
  });
  const selectedChecks = filterSelectedChecks(diffSelection.checks, {
    labels,
    scripts: effectiveScripts,
    stylesheetFiles: diffSelection.stylesheetFiles,
    explicitlyNamed: diffSelection.explicitlyNamed,
  });
  for (const { check } of selectedChecks) {
    const command = formatCheckCommand(check, comparison);
    if (check.startsWith("bun test") || NON_BROWSER_DIFF_CHECKS.has(check)) {
      addJob({ check, command, engine: null });
      continue;
    }
    addJob(makeBrowserJob(check, command, enginesForBrowserCheck(check, labels, effectiveScripts)));
  }
  const removed = new Set(options.removedFiles ?? []);
  for (const file of changedFiles) {
    if (removed.has(file) || !file.startsWith("test/") || !file.endsWith(".test.ts")) continue;
    const command = `bun test --isolate ${file}`;
    addJob({ check: command, command, engine: null });
  }
  // Resolve each revision before deduplicating the required job keys. A
  // candidate can keep a script name while changing the file it invokes.
  for (const scripts of [options.baseScripts, options.headScripts]) {
    if (!scripts) continue;
    for (const file of changedFiles.filter(isDirectCheckFile)) {
      for (const check of checksReferencingFile(file, scripts, KNOWN_GROUP_CHECKS)) {
        const command = formatCheckCommand(check, comparison);
        if (
          declaredEnginesOfCheck(check).length > 0
          || FIXED_BROWSER_ENGINES.has(check)
          || ALWAYS_SINGLE_ENGINE_CHECKS.has(check)
          || isPlaywrightCommand(scripts[check] ?? "")
        ) {
          addJob(makeBrowserJob(check, command, enginesForBrowserCheck(check, labels, scripts)));
        } else {
          addJob({ check, command, engine: null });
        }
      }
    }
  }
  return jobs;
};

export type { JobSummary };

export interface MergeEvidenceRules {
  source: { repository: string; path: string; commit: string };
  repository: string;
  bases: string[];
  lanes: Record<string, { reviewers: number; distinctLabs?: boolean }>;
  corePaths: string[];
  labs: Record<string, { models: string[] }>;
  labMatch: string;
  gateLog: Record<string, unknown>;
}

export interface Pull {
  number: number;
  state: string;
  draft: boolean;
  author_association?: string;
  updated_at?: string;
  base: { ref: string; sha: string };
  head: { sha: string; ref?: string; repo?: { id?: number; full_name?: string; fork?: boolean } | null };
  commits?: number;
  changed_files?: number;
  title?: string | null;
  body?: string | null;
  labels?: { name?: string }[];
  user?: { login?: string; type?: string };
}

export interface Commit {
  sha: string;
  parents?: { sha: string }[];
  author?: { login?: string; type?: string } | null;
  committer?: { login?: string; type?: string } | null;
  commit: {
    message: string;
    author?: { name?: string | null; date?: string } | null;
    committer?: { name?: string | null; date?: string } | null;
    tree?: { sha?: string } | null;
    verification?: { verified?: boolean; reason?: string; signature?: string | null } | null;
  };
}

export interface CarriedPullEvidence {
  pull: Pick<Pull, "number" | "user" | "author_association"> & { base?: { repo?: { full_name?: string } | null } | null };
  commits: readonly { sha: string }[];
}

interface ReleasePullSource {
  number: number;
  merged?: boolean;
  merged_at?: string | null;
  merge_commit_sha?: string | null;
  commits?: number;
  base: { sha: string; repo?: { full_name?: string } | null };
  head: { sha: string; ref?: string };
  author_association?: string;
  user?: { login?: string; type?: string };
}

interface ReleaseCommitFile {
  filename: string;
  previous_filename?: string;
  status?: string;
  sha?: string;
  additions?: number;
  deletions?: number;
  patch?: string;
}

interface ReleaseSourceEvidence {
  pull: ReleasePullSource;
  commits: Commit[];
}

export interface Comment {
  id?: number;
  user?: { login?: string; type?: string };
  author_association?: string;
  created_at: string;
  body: string | null;
  isMinimized?: boolean;
}

export interface Review {
  id?: number;
  user?: { login?: string; type?: string };
  author_association?: string;
  body: string | null;
  state: string;
  commit_id?: string;
  submitted_at?: string;
  isMinimized?: boolean;
}

export interface CompareInfo {
  status: string;
  ahead_by?: number;
  behind_by?: number;
  /** Commits of the compared head that the base does not have, and how many there are in all. */
  commits?: Commit[];
  total_commits?: number;
}

export interface RunInfo {
  id: number | string;
  name?: string;
  path?: string;
  display_title?: string;
  event?: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  head_branch?: string;
  head_repository?: { id?: number } | null;
  pull_requests?: { number: number }[];
  html_url?: string;
}

export interface GateLogRow {
  gate: string;
  command: string;
  result: string;
  seconds: number;
}

export interface ParsedGateLog {
  rows: GateLogRow[];
  head?: string;
  next?: string;
  lane?: string;
  engines?: string;
  size?: string;
  fullCi: string[];
  result?: string;
  total?: number;
  signatureLab: string | null;
  gaps: string[];
}

export interface EvidenceInput {
  rules: MergeEvidenceRules;
  head: string;
  pull: Pull;
  branchTip: string;
  changedFiles: string[];
  removedFiles?: string[];
  fileCount?: number;
  extraCorePaths?: string[];
  openPulls?: OpenPullHead[];
  claimedIssues?: ReadonlySet<number>;
  confirmedIssues?: ReadonlySet<number>;
  headRuns?: RunInfo[];
  commits: Commit[];
  comments: Comment[];
  reviews: Review[];
  teamLogins?: readonly string[];
  expectedJobs?: readonly GuardJob[];
  requireFullGroups?: boolean;
  /** Trusted repository root containing `scripts/ci-checks/*.json` and `src/` selection context. */
  contextRoot?: string;
  readPackageJson?: (ref: string) => Record<string, unknown> | null | Promise<Record<string, unknown> | null>;
  compare: (base: string, head: string) => CompareInfo | null | Promise<CompareInfo | null>;
  run: (id: string) => RunInfo | null | Promise<RunInfo | null>;
  runJobs: (id: string) => JobSummary[] | null | Promise<JobSummary[] | null>;
  readCarriedPull?: (number: number) => CarriedPullEvidence | null | Promise<CarriedPullEvidence | null>;
  readReleasePull?: (number: number) => ReleaseSourceEvidence | null | Promise<ReleaseSourceEvidence | null>;
  readReleaseAssociations?: (sha: string) => ReleasePullSource[] | null | Promise<ReleasePullSource[] | null>;
  readReleaseFiles?: (sha: string) => ReleaseCommitFile[] | null | Promise<ReleaseCommitFile[] | null>;
  readReleaseHistory?: (base: string, head: string) => Commit[] | null | Promise<Commit[] | null>;
  /** Read-only replay facts and release-branch proof for a standalone two-parent history sync. */
  historySync?: {
    replay: HistorySyncReplay;
    releaseProof?: HistorySyncReleaseProof;
  };
}

export interface EvidenceResult {
  ok: boolean;
  pending: boolean;
  gaps: string[];
  missing: string[];
  refused: string[];
  notes?: string[];
  lane?: string;
  reviewerLabs: string[];
  authorLabs: string[];
  fullCi: string[];
  behindBy: number | null;
  historySync?: {
    historyOnly: boolean;
    declaration?: { secondParent: string; releaseBranch: string };
    baseTip: string;
  };
}

type GateLogRules = {
  marker?: string;
  header?: string;
  head?: string;
  next?: string;
  lane?: string;
  row?: string;
  engines?: string;
  size?: string;
  fullCi?: string;
  result?: string;
  total?: string;
  signature?: string;
};

const CI_WORKFLOW_NAME = "CI";
const CI_WORKFLOW_PATH = ".github/workflows/ci.yml";
const AGENT_LINE = /^\s*(?:\*\*)?Agent:\s*(?:\*\*)?\s*(.+?)\s*$/mi;
const APPROVE_LINE = /^\s*(?:[*_`~]+)?(?:approve[ds]?|sign(?:ed)?|lgtm)\b/i;
// Keep approval syntax aligned with the lane reader; verdict ordering and
// trust checks below are intentionally stricter than that reader.
const STANDALONE_APPROVAL = /^Approve at `?([a-f\d]{40})`?\.?[ \t]*$/im;
const REVIEW_AGENT = /^[ \t]*(?:Agent:|\*\*Agent:\*\*|\*\*Agent\*\*:)[ \t]*([^\r\n]+)$/im;
// Stripped lines used only to ensure the Agent line is not hidden inside a
// comment, fence, quote, or HTML container. Approvals themselves must occupy
// raw line 1, which defeats every wrapping without parsing HTML/Markdown.
function reviewTextLines(body: string): string[] {
  let fence: string | undefined;
  let htmlEnd: string | undefined;
  let inQuote = false;
  return body.split(/\r?\n/).map(line => {
    if (htmlEnd) {
      if (line.toLowerCase().includes(htmlEnd)) htmlEnd = undefined;
      return "";
    }
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = undefined;
      return "";
    }
    if (/^ {0,3}>/.test(line)) inQuote = true;
    if (inQuote) {
      if (line.trim() === "") inQuote = false;
      return "";
    }
    fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) return "";
    if (/^ {0,3}<!--/.test(line)) {
      if (!line.includes("-->")) htmlEnd = "-->";
      return "";
    }
    const html = /^ {0,3}<(pre|code|blockquote|details|script)(?:[ \t>])/i.exec(line)?.[1]?.toLowerCase();
    if (html) {
      const closeTag = `</${html}>`;
      if (!line.toLowerCase().includes(closeTag)) htmlEnd = closeTag;
      return "";
    }
    return /^(?: {4}|\t)/.test(line) ? "" : line;
  });
}

function reviewerAgent(body: string): string | undefined {
  const line = REVIEW_AGENT.exec(body)?.[1]?.trim();
  const visible = REVIEW_AGENT.exec(reviewTextLines(body).join("\n"))?.[1]?.trim();
  return line === visible && line?.endsWith(" · reviewer") ? line : undefined;
}

const CHANGES_LINE = /^\s*(?:[*_`~]+)?(?:changes\s+(?:needed|requested)|request(?:ed)?\s+changes|blocking|blocked|do\s+not\s+merge|not\s+approved)\b/i;

/** The first Agent line's text (model · role) in a comment, review or commit message. */
export const agentLineOf = (body: string | null | undefined): string | null => {
  const match = (body ?? "").match(AGENT_LINE);
  return match ? match[1]!.trim() : null;
};

/** Map an Agent line to its lab: the first lab whose model prefixes the model text before " · ". */
export const labOf = (agentText: string, rules: MergeEvidenceRules): string | null => {
  const model = agentText.split("·", 1)[0]!.trim().toLowerCase();
  if (!model) return null;
  for (const [lab, entry] of Object.entries(rules.labs)) {
    if ((entry.models ?? []).some(prefix => model.startsWith(prefix.toLowerCase()))) return lab;
  }
  return null;
};

function reviewerLabOf(agentText: string, rules: MergeEvidenceRules): string | null {
  const model = agentText.split(" · ", 1)[0]?.trim() ?? "";
  if (!model) return null;
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let matchedLab: string | null = null;
  for (const [family, entry] of Object.entries(rules.labs)) {
    if (entry.models?.some(prefix => new RegExp(`^${escape(prefix)}(?![a-z0-9_])`, "i").test(model))) {
      matchedLab = family;
      break;
    }
  }
  if (!matchedLab) return null;
  const mentions = new Set([matchedLab, ...mentionedModelLabs(model)]);
  for (const [family, entry] of Object.entries(rules.labs)) {
    if (entry.models?.some(prefix => new RegExp(escape(prefix), "i").test(model))) {
      mentions.add(family);
    }
  }
  return mentions.size === 1 ? matchedLab : null;
}

export { isVerifiedReleaseBotCommit, readCommitAgentTrailer as commitAgentTrailer };

/** Branches the release workflow opens: forward-merge and release PRs. */
export const RELEASE_BOT_BRANCH = RELEASE_BOT_BRANCH_RE;
export const FORWARD_MERGE_BRANCH = /^forward-merge\/v(\d+\.\d+\.\d+)$/;

export const isReleaseBotPr = (pull: Pull, repository: string): boolean =>
  pull.user?.login === RELEASE_BOT_LOGIN &&
  Boolean(pull.head.ref && RELEASE_BOT_BRANCH.test(pull.head.ref)) &&
  pull.head.repo?.full_name === repository;

/** Labs named by terminal Agent trailers, in commit order. */
export const authorLabs = (commits: Commit[], rules: MergeEvidenceRules, headRef?: string, includeMerges = false): string[] => {
  const labs: string[] = [];
  for (const commit of commits) {
    if (!includeMerges && (commit.parents?.length ?? 0) > 1) continue;
    if (isVerifiedReleaseBotCommit(commit, headRef)) continue;
    const model = readCommitAgentTrailer(commit.commit?.message);
    if (!model) continue;
    const lab = labOf(model, rules);
    if (lab && !labs.includes(lab)) labs.push(lab);
  }
  return labs;
};

const lineMatches = (pattern: string | undefined, lines: string[]): RegExpMatchArray[] => {
  if (!pattern) return [];
  let regex: RegExp;
  try {
    regex = new RegExp(pattern);
  } catch {
    return [];
  }
  const matches: RegExpMatchArray[] = [];
  for (const line of lines) {
    const match = line.match(regex);
    if (match) matches.push(match);
  }
  return matches;
};

/** Parse one gate log v1 comment against the vendored rules. */
export const parseGateLog = (body: string, rules: MergeEvidenceRules): ParsedGateLog => {
  const spec = rules.gateLog as GateLogRules;
  const lines = body.split(/\r?\n/);
  const gaps: string[] = [];
  const parsed: ParsedGateLog = { rows: [], fullCi: [], signatureLab: null, gaps };

  if (!spec.marker || !body.includes(spec.marker)) gaps.push("marker missing");
  if (lineMatches(spec.header, lines).length !== 1) gaps.push("Gate log v1 header missing or repeated");

  const one = (pattern: string | undefined, label: string): string | undefined => {
    const matches = lineMatches(pattern, lines);
    if (matches.length === 0) {
      gaps.push(`${label} missing`);
      return undefined;
    }
    if (matches.length > 1) gaps.push(`${label} appears ${matches.length} times`);
    return (matches[0]![1] ?? matches[0]![0]).trim();
  };
  parsed.head = one(spec.head, "Head");
  parsed.next = one(spec.next, "Next");
  parsed.lane = one(spec.lane, "Lane");
  parsed.engines = one(spec.engines, "Engines");
  parsed.size = one(spec.size, "Size");
  parsed.result = one(spec.result, "Result");
  const total = one(spec.total, "Total");
  if (total !== undefined) {
    const value = Number.parseInt(total, 10);
    if (Number.isFinite(value)) parsed.total = value;
    else gaps.push("Total is not a number");
  }

  const rowPattern = spec.row;
  let rowRegex: RegExp | null = null;
  if (rowPattern) {
    try {
      rowRegex = new RegExp(rowPattern);
    } catch {
      gaps.push("row pattern cannot be read");
    }
  }
  for (const line of lines) {
    if (!line.trimStart().startsWith("|")) continue;
    const rowMatch = rowRegex?.exec(line);
    if (rowMatch) {
      const [, gate, command, result, seconds] = rowMatch;
      parsed.rows.push({ gate: gate!, command: command!.trim(), result: result!, seconds: Number(seconds) });
      if (result === "fail") gaps.push(`row failed: ${gate} ${command!.trim()}`);
      continue;
    }
    const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(cell => cell.trim());
    const header = cells[0]?.toLowerCase() === "gate" && cells.some(cell => /^command$/i.test(cell));
    const separator = cells.length > 0 && cells.every(cell => /^:?-+:?$/.test(cell));
    if (!header && !separator) gaps.push(`malformed row: ${line.trim()}`);
  }
  if (parsed.rows.length === 0) gaps.push("no rows");

  if (parsed.engines !== undefined) {
    const hasBrowserRow = parsed.rows.some(row => row.gate === "browser");
    if (hasBrowserRow && parsed.engines === "none") gaps.push("Engines: none with a browser row");
    if (!hasBrowserRow && parsed.engines !== "none") gaps.push("Engines must be none when there is no browser row");
  }

  if (parsed.result !== undefined && parsed.result !== "pass") gaps.push(`Result is ${parsed.result}`);

  const signaturePattern = spec.signature ?? "^\\*\\*Agent:\\*\\* (.+?) · (.+)$";
  const signatures = lineMatches(signaturePattern, lines);
  if (signatures.length === 0) gaps.push("Agent signature missing");
  for (const match of signatures) {
    const agent = `${match[1]!.trim()} · ${match[2]!.trim()}`;
    parsed.signatureLab = labOf(agent, rules);
    if (!parsed.signatureLab) gaps.push(`signature model ${JSON.stringify(match[1]!.trim())} has no known lab`);
  }

  const fullCi: string[] = [];
  const addFullCi = (id: string): void => {
    if (!fullCi.includes(id)) fullCi.push(id);
  };
  const addRunIdsFrom = (text: string): void => {
    const withoutShas = text.replace(/\b[0-9a-f]{40}\b/gi, "");
    for (const match of withoutShas.matchAll(/(?<![0-9a-f])(\d{8,})(?![0-9a-f])/gi)) {
      addFullCi(match[1]!);
    }
  };
  const fullCiExact = typeof spec.fullCi === "string" ? new RegExp(spec.fullCi) : null;
  for (const line of lines) {
    if (!/^\s*Full CI:/i.test(line)) continue;
    const exact = fullCiExact ? fullCiExact.exec(line) : null;
    if (exact?.[1]) {
      addFullCi(exact[1].trim());
    } else {
      gaps.push(`malformed Full CI line: ${line.trim()}`);
      addRunIdsFrom(line);
    }
  }
  for (const row of parsed.rows) {
    addRunIdsFrom(row.result);
    addRunIdsFrom(row.command);
  }
  parsed.fullCi = fullCi;

  return parsed;
};

const hexBoundary = (char: string | undefined): boolean => char !== undefined && /[0-9a-f]/i.test(char);
const containsFullHead = (line: string, head: string): boolean => {
  const lower = line.toLowerCase();
  const needle = head.toLowerCase();
  if (needle.length !== 40) return false;
  for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, at + 1)) {
    if (!hexBoundary(lower[at - 1]) && !hexBoundary(lower[at + needle.length])) return true;
  }
  return false;
};

const NUMBERED_FINDING_LINE = /^\s*1\.\s+\S/m;

/** Recognize approvals only on raw line 1; changes and findings match anywhere. */
const commentVerdict = (body: string, head: string): "approve" | "changes" | "wrong-head" | null => {
  const lines = body.split(/\r?\n/);
  if (lines.some(line => CHANGES_LINE.test(line) && containsFullHead(line, head))) return "changes";
  const firstLine = lines[0] ?? "";
  if (reviewerAgent(body) !== undefined) {
    const approval = STANDALONE_APPROVAL.exec(firstLine)?.[1]?.toLowerCase();
    if (approval !== undefined) return approval === head.toLowerCase() ? "approve" : "wrong-head";
    if (APPROVE_LINE.test(firstLine) && !containsFullHead(firstLine, head)) return "wrong-head";
  }
  if (NUMBERED_FINDING_LINE.test(body) && containsFullHead(body, head)) return "changes";
  return null;
};

/**
 * GitHub REST API pagination caps:
 * - List commits on a pull request: max 250 commits
 *   https://docs.github.com/en/rest/pulls/pulls#list-commits-on-a-pull-request
 * - List pull requests files: max 3000 files
 *   https://docs.github.com/en/rest/pulls/pulls#list-pull-requests-files
 */
export const PR_COMMITS_CAP = 250;
export const PR_FILES_CAP = 3000;

/** The gate's own files are always core, even if edited out of the vendored rules. */
export const GATE_CORE_PATHS: readonly string[] = [
  "scripts/merge-evidence.ts",
  ".github/merge-evidence-rules.json",
  "scripts/main-ci-proof.ts",
  "scripts/pr-policy-signal.ts",
  "scripts/release/backport-label.ts",
  "scripts/history-sync.ts",
  "scripts/history-sync-replay.ts",
  "scripts/outside-claims.ts",
];

/** Our signatures and gate logs come from the organization account (owner or member). */
const TRUSTED_ASSOCIATIONS = new Set(["OWNER", "MEMBER"]);
const trustedAuthor = (item: { author_association?: string }): boolean =>
  TRUSTED_ASSOCIATIONS.has(item.author_association ?? "");

const compileGlob = (glob: string): RegExp => {
  let source = "^";
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i]!;
    if (char === "*") {
      if (glob[i + 1] === "*") {
        source += ".*";
        i++;
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`${source}$`);
};

/** Derive the lane from the pull request's changed files against the rules' corePaths, built-in gate paths and resolved base theme imports. */
export const laneOfChangedFiles = (
  changedFiles: string[],
  rules: MergeEvidenceRules,
  extraCorePaths: readonly string[] = [],
): "fast" | "core" => {
  const patterns = (Array.isArray(rules.corePaths) ? rules.corePaths : []).map(compileGlob);
  const extra = new Set([...GATE_CORE_PATHS, ...extraCorePaths]);
  return changedFiles.some(file => extra.has(file) || patterns.some(pattern => pattern.test(file))) ? "core" : "fast";
};

const RELATIVE_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

/** Resolve files under src/theme/ transitively imported by scripts/generate-themes.ts at the PR's base. */
export const resolveThemeCorePaths = async (
  readBaseFile: (path: string) => Promise<string | null>,
): Promise<string[]> => {
  const entry = "scripts/generate-themes.ts";
  const entryText = await readBaseFile(entry);
  if (entryText === null) throw new Error(`${entry} could not be read at base`);

  const resolved = new Set<string>();
  const visited = new Set<string>([entry]);
  const queue: { path: string; text: string }[] = [{ path: entry, text: entryText }];

  while (queue.length > 0) {
    const current = queue.pop()!;
    for (const match of current.text.matchAll(RELATIVE_IMPORT)) {
      const spec = match[1]!;
      if (!spec.startsWith(".")) continue;
      const base = posix.normalize(posix.join(posix.dirname(current.path), spec));
      if (base !== "src/theme" && !base.startsWith("src/theme/")) continue;
      const hasExt = /\.(?:ts|tsx|js|mjs)$/.test(base);
      const candidates = hasExt
        ? [base]
        : [`${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}/index.ts`, `${base}/index.js`];
      for (const candidate of candidates) {
        if (visited.has(candidate)) break;
        const text = await readBaseFile(candidate);
        if (text === null) continue;
        visited.add(candidate);
        resolved.add(candidate);
        queue.push({ path: candidate, text });
        break;
      }
    }
  }
  return [...resolved].sort();
};

const LANE_RANK: Record<string, number> = { fast: 1, core: 2 };
const stricterLane = (derived: "fast" | "core", logged: "fast" | "core"): "fast" | "core" =>
  LANE_RANK[derived]! >= LANE_RANK[logged]! ? derived : logged;

interface SignatureEvent {
  lab: string;
  verdict: "approve" | "changes" | "wrong-head";
  at: string;
  seq: number;
}

interface SignatureScan {
  events: SignatureEvent[];
  unknownLabSigners: string[];
}

const signatureEvents = (comments: Comment[], reviews: Review[], rules: MergeEvidenceRules, head: string): SignatureScan => {
  const events: SignatureEvent[] = [];
  const unknownLabSigners: string[] = [];
  const marker = String(rules.gateLog.marker ?? "");
  let seq = 0;
  for (const comment of comments) {
    if (comment.isMinimized) continue;
    if (!trustedAuthor(comment)) continue;
    const body = comment.body ?? "";
    if (marker && body.includes(marker)) continue;
    const verdict = commentVerdict(body, head);
    if (!verdict) continue;
    const line = verdict === "changes" ? agentLineOf(body) : reviewerAgent(body);
    const lab = line ? (verdict === "changes" ? labOf(line, rules) : reviewerLabOf(line, rules)) : null;
    if (!lab) {
      if (line && (verdict === "approve" || verdict === "wrong-head") && !unknownLabSigners.includes(line)) {
        unknownLabSigners.push(line);
      }
      continue;
    }
    events.push({ lab, verdict, at: comment.created_at ?? "", seq: seq++ });
  }
  for (const review of reviews) {
    if (review.isMinimized || !trustedAuthor(review)) continue;
    const body = review.body ?? "";
    let verdict: "approve" | "changes" | "wrong-head" | null = null;
    if (review.state === "APPROVED") {
      const declared = commentVerdict(body, head);
      if (declared === "approve") verdict = review.commit_id === head ? "approve" : "wrong-head";
      else if (declared === "wrong-head" || declared === "changes") verdict = declared;
    } else if (review.state === "CHANGES_REQUESTED") {
      verdict = review.commit_id === head ? "changes" : null;
    } else if (review.state === "COMMENTED" && commentVerdict(body, head) === "changes") {
      verdict = "changes";
    }
    if (!verdict) continue;
    const line = verdict === "changes" ? agentLineOf(body) : reviewerAgent(body);
    const lab = line ? (verdict === "changes" ? labOf(line, rules) : reviewerLabOf(line, rules)) : null;
    if (!lab) {
      if (line && (verdict === "approve" || verdict === "wrong-head") && !unknownLabSigners.includes(line)) {
        unknownLabSigners.push(line);
      }
      continue;
    }
    events.push({ lab, verdict, at: review.submitted_at ?? "", seq: seq++ });
  }
  return { events, unknownLabSigners };
};

const READ_ATTEMPTS = 3;
const MAX_RETRY_WAIT_MS = 5_000;

export class TransientEvidenceReadError extends Error {
  constructor(message: string, readonly retryAfterMs = 0) {
    super(message);
  }
}

class InvalidPackageEvidence extends Error {}

async function retryEvidenceRead<T>(read: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof TransientEvidenceReadError) || attempt === READ_ATTEMPTS ||
          error.retryAfterMs > MAX_RETRY_WAIT_MS) throw error;
      await Bun.sleep(Math.max(100 * attempt, error.retryAfterMs));
    }
  }
}

async function readAvailable<T>(read: () => T | null | Promise<T | null>) {
  try {
    return { value: await retryEvidenceRead(async () => read()), transient: false };
  } catch (error) {
    if (!(error instanceof TransientEvidenceReadError)) throw error;
    return { value: null, transient: true };
  }
}

async function readGitHubResponse(label: string, read: () => Promise<Response>): Promise<Response> {
  let response: Response;
  try {
    response = await read();
  } catch (error) {
    if (error instanceof TypeError || (error instanceof Error &&
        (/^(TimeoutError|AbortError|SystemError)$/.test(error.name) ||
         ("code" in error && /^(EAI_AGAIN|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|FailedToOpenSocket)$/.test(String(error.code)))))) {
      throw new TransientEvidenceReadError(`${label} network request failed`);
    }
    throw error;
  }
  const retryAfter = response.headers.get("retry-after");
  const remaining = response.headers.get("x-ratelimit-remaining");
  const rateLimited = response.status === 429 || (response.status === 403 &&
    (retryAfter !== null || remaining === "0" || /\brate limit (?:exceeded|reached)\b|\bexceeded\b[^.\n]*\brate limit\b/i.test(await response.clone().text())));
  if (rateLimited) {
    const reset = response.headers.get("x-ratelimit-reset");
    const retryAt = retryAfter !== null
      ? (/^\d+$/.test(retryAfter) ? Date.now() + Number(retryAfter) * 1000 : Date.parse(retryAfter))
      : remaining === "0" && reset !== null ? Number(reset) * 1000 : NaN;
    const wait = Number.isFinite(retryAt) ? Math.max(0, retryAt - Date.now()) : 60_000;
    throw new TransientEvidenceReadError(`${label} returned ${response.status} (rate limit)`, wait);
  }
  if (response.status >= 500) throw new TransientEvidenceReadError(`${label} returned ${response.status}`);
  return response;
}

const RELEASE_HEAD_RE = /^release\/\d+\.\d+\.\d+$/;

/** Gated bases: the vendored rules plus any patch release branch `release/X.Y.Z`. */
export const isGatedBase = (base: string, rules: Pick<MergeEvidenceRules, "bases">): boolean =>
  rules.bases.includes(base) || RELEASE_HEAD_RE.test(base);

/**
 * The commits a release PR into main is judged by when GitHub cannot list them all, or null
 * for every other PR. A release carries all of next since the last one, often more than the
 * 250 commits GitHub lists for a pull request. What is in next came in through this gate, so
 * such a release answers for the commits next does not have. An incomplete answer is a gap.
 */
const releaseCommits = async (input: EvidenceInput): Promise<{ commits: Commit[]; gap?: string } | null> => {
  const { pull, head, rules } = input;
  if (pull.base.ref !== "main" || !RELEASE_HEAD_RE.test(pull.head.ref ?? "")) return null;
  if (pull.head.repo?.full_name !== rules.repository) return null;
  if (Math.max(input.commits.length, pull.commits ?? 0) < PR_COMMITS_CAP) return null;
  const compared = await retryEvidenceRead(async () => input.compare("next", head));
  const commits = compared?.commits;
  const total = compared?.total_commits;
  if (!Array.isArray(commits) || typeof total !== "number" || total !== commits.length || total >= PR_COMMITS_CAP) {
    const listed = Array.isArray(commits) ? commits.length : "none";
    return { commits: [], gap: `release commits not in next cannot be verified (${total ?? "unknown"} in total, ${listed} listed)` };
  }
  return { commits };
};

const FULL_SHA = /^[0-9a-f]{40}$/;
const CARRY_RECORD = /^Release-Carry: #([1-9]\d*) ([0-9a-f]{40})$/;
const LEGACY_CARRY = /^Apply the reviewed patch delta from #([1-9]\d*) \(([0-9a-f]{40}) against ([0-9a-f]{40})\) to the \d+\.\d+\.\d+ release line\. This is local release preparation while the bundle awaits merge into next\.$/;
const CHERRY_SOURCE = /^\(cherry picked from commit ([0-9a-f]{40})\)$/;
const RELEASE_FILES = new Set([
  "CHANGELOG.md", "changelog.json", "README.md", "SIZES.md", "HEAP.md", "heap-budgets.json",
  "package.json", "scripts/fixtures/sass-config-baseline.json", "test/styles/full-stylesheet.snapshot.json",
]);

function releaseBookkeepingFile(path: string): boolean {
  return RELEASE_FILES.has(path) || /^\.changes\/[^/]+\.md$/.test(path) ||
    /^conformance\/matrix\/[a-z0-9-]+\.json$/.test(path);
}

function releaseCarryRecord(message: string) {
  const lines = message.trim().split(/\r?\n/);
  const records = lines.filter(line => /^Release-Carry\s*:/i.test(line));
  const legacy = LEGACY_CARRY.exec(lines[2] ?? "");
  const record = records.length === 1 ? CARRY_RECORD.exec(records[0]!) : null;
  const number = Number(record?.[1] ?? legacy?.[1]);
  const cherry = CHERRY_SOURCE.exec(lines.at(-1) ?? "")?.[1];
  const invalid = (records.length > 0 && (!record || legacy !== null || (cherry && cherry !== record[2]))) ||
    ((record || legacy) && !Number.isSafeInteger(number));
  if (invalid) return { invalid: true } as const;
  if (record) return { number, sha: record[2]! };
  if (legacy) return { number, sha: legacy[2]!, base: legacy[3]!, cherry };
  return { sha: cherry };
}

function mergedReleaseSource(pull: ReleasePullSource, repository: string): boolean {
  const timestamp = pull.merged_at;
  const parsed = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
  const datedMerge = typeof timestamp === "string" && Number.isFinite(parsed) &&
    new Date(parsed).toISOString() === timestamp.replace(/(:\d{2})Z$/, "$1.000Z");
  return pull.merged !== false && (pull.merged === true || datedMerge) &&
    (timestamp == null || datedMerge) && pull.base?.repo?.full_name === repository && FULL_SHA.test(pull.merge_commit_sha ?? "");
}

function completeCommitHistory(commits: unknown, total: number | undefined, head: string | undefined): commits is Commit[] {
  return Array.isArray(commits) && Number.isSafeInteger(total) && commits.length > 0 && commits.length === total &&
    commits.every(commit => typeof commit?.sha === "string" && FULL_SHA.test(commit.sha) &&
      typeof commit.commit?.message === "string") &&
    new Set(commits.map(commit => commit.sha)).size === commits.length &&
    commits.some(commit => commit.sha === head);
}

function completeReleaseSource(source: ReleaseSourceEvidence): boolean {
  return completeCommitHistory(source.commits, source.pull.commits, source.pull.head?.sha);
}

function releasePatch(files: ReleaseCommitFile[]): string | null {
  if (files.length === 0) return null;
  const entries = [];
  for (const file of files) {
    const names = [file.filename, ...(file.previous_filename ? [file.previous_filename] : [])];
    if (names.every(name => name !== "package.json" && releaseBookkeepingFile(name))) continue;
    if (!file.status) return null;
    const lines = file.patch?.split("\n").map(line =>
      line.replace(/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/, "@@"));
    if (lines && (lines.filter(line => line.startsWith("+")).length !== file.additions ||
        lines.filter(line => line.startsWith("-")).length !== file.deletions)) return null;
    if (!lines && !FULL_SHA.test(file.sha ?? "")) return null;
    entries.push(JSON.stringify([names, file.status, lines ?? file.sha]));
  }
  return JSON.stringify(entries.sort());
}

async function verifyReleaseReplay(input: EvidenceInput, commit: string, source: string): Promise<boolean | null> {
  const files = await Promise.all([commit, source].map(async sha =>
    (await readAvailable(() => input.readReleaseFiles?.(sha) ?? null)).value));
  const [picked, original] = files.map(fileList => fileList ? releasePatch(fileList) : null);
  return picked == null || original == null ? null : picked === original;
}

async function releaseSourceLabs(input: EvidenceInput, commits: Commit[], missing: string[], refused: string[]): Promise<string[]> {
  const { pull, rules } = input;
  if (pull.base.ref !== "main" || !RELEASE_HEAD_RE.test(pull.head.ref ?? "") ||
      pull.head.repo?.full_name !== rules.repository) return [];
  const labs = new Set<string>();
  const sourceReads = new Map<number, Promise<ReleaseSourceEvidence | null>>();
  const readSource = (number: number) => {
    let read = sourceReads.get(number);
    if (!read) {
      read = readAvailable(() => input.readReleasePull?.(number) ?? null).then(result => result.value);
      sourceReads.set(number, read);
    }
    return read;
  };
  const history = Math.max(input.commits.length, pull.commits ?? 0) >= PR_COMMITS_CAP
    ? (await readAvailable(() => input.readReleaseHistory?.(pull.base.sha, input.head) ?? null)).value
    : commits;
  if (!completeCommitHistory(history, pull.commits, input.head)) {
    missing.push("release source history could not be read completely");
    return [];
  }
  for (const lab of authorLabs(history, rules, pull.head.ref)) labs.add(lab);
  for (const commit of history) {
    const short = commit.sha.slice(0, 12);
    const record = releaseCarryRecord(commit.commit.message);
    if (record.invalid) {
      refused.push(`release commit ${short} has a malformed or duplicate Release-Carry record`);
      continue;
    }
    const declared = record.number !== undefined;
    const sourceSha = record.sha ?? commit.sha;
    const associated = declared ? [] :
      (await readAvailable(() => input.readReleaseAssociations?.(sourceSha) ?? null)).value;
    if (associated === null) {
      missing.push(`release commit ${short} has unreadable source pull request associations`);
      continue;
    }
    const candidates = declared ? [record.number!] : [...new Set(associated.filter(candidate =>
      candidate.number !== pull.number && mergedReleaseSource(candidate, rules.repository)).map(candidate => candidate.number))];
    let found = false;
    let unreadable = false;
    for (const number of candidates) {
      const source = await readSource(number);
      if (!source || !completeReleaseSource(source)) {
        missing.push(`release commit ${short}: carried PR #${number} could not be read completely`);
        unreadable = true;
        continue;
      }
      if (number === pull.number || source.pull.number !== number || !mergedReleaseSource(source.pull, rules.repository)) {
        refused.push(`release commit ${short}: carried PR #${number} is not a merged PR in ${rules.repository}`);
        unreadable = true;
        continue;
      }
      if (record.cherry && record.cherry !== source.pull.merge_commit_sha) {
        refused.push(`release commit ${short}: carried PR #${number} has a contradictory cherry-pick source`);
        unreadable = true;
        continue;
      }
      const matches = record.base !== undefined
        ? source.pull.base.sha === record.base && source.pull.head.sha === sourceSha
        : source.pull.merge_commit_sha === sourceSha || source.commits.some(entry => entry.sha === sourceSha);
      if (!matches) {
        if (declared) refused.push(`release commit ${short}: source identity does not match carried PR #${number}`);
        continue;
      }
      if (record.sha) {
        const original = record.base !== undefined ? source.pull.merge_commit_sha! : sourceSha;
        const replay = await verifyReleaseReplay(input, commit.sha, original);
        if (replay !== true) {
          const detail = `release commit ${short}: replay of carried PR #${number}`;
          if (replay === null) missing.push(`${detail} could not be read completely`);
          else refused.push(`${detail} differs from its source changes`);
          unreadable = true;
          continue;
        }
      }
      found = true;
      for (const lab of authorLabs(source.commits, rules, source.pull.head.ref, true)) labs.add(lab);
    }
    if (found || unreadable || declared) continue;
    if (record.sha) {
      refused.push(`release commit ${short}: cherry-pick source ${sourceSha.slice(0, 12)} has no matching merged PR`);
      continue;
    }
    const { value: files } = await readAvailable(() => input.readReleaseFiles?.(commit.sha) ?? null);
    const names = files?.flatMap(file => file.previous_filename ? [file.filename, file.previous_filename] : [file.filename]);
    if (!names?.length) {
      missing.push(`release commit ${short} has an unreadable file list`);
    } else if (names.some(file => !releaseBookkeepingFile(file))) {
      refused.push(`release commit ${short} changes files outside release bookkeeping without a verified source PR`);
    } else if (names.includes("package.json")) {
      const parent = commit.parents?.[0]?.sha;
      const { value: previous } = await readAvailable(() => parent ? input.readPackageJson?.(parent) ?? null : null);
      const { value: current } = await readAvailable(() => input.readPackageJson?.(commit.sha) ?? null);
      if (!previous || !current) missing.push(`release commit ${short} has unreadable package.json version evidence`);
      else if (!isPackageJsonVersionOnly(previous, current)) {
        refused.push(`release commit ${short} changes package.json beyond its version without a verified source PR`);
      }
    }
  }
  return [...labs];
}

/** The complete evidence check; returns every gap split into refused and missing instead of stopping at the first. */
export const verifyEvidence = async (input: EvidenceInput): Promise<EvidenceResult> => {
  const { rules, head, pull, branchTip, changedFiles, comments, reviews } = input;
  const release = await releaseCommits(input);
  const commits = release?.commits ?? input.commits;
  const refused: string[] = release?.gap ? [release.gap] : [];
  const missing: string[] = [];

  if (pull.state !== "open") refused.push(`PR is ${pull.state}, not open`);
  if (pull.draft) missing.push("PR is a draft");
  const releaseBase = RELEASE_HEAD_RE.test(pull.base.ref);
  const gatedBase = isGatedBase(pull.base.ref, rules);
  if (!gatedBase) missing.push(`base ${pull.base.ref} is not a gated base`);
  if (pull.head.sha !== head) refused.push(`PR head ${pull.head.sha.slice(0, 12)} is not the checked head ${head.slice(0, 12)}`);

  const commitCount = release ? commits.length : Math.max(commits.length, typeof pull.commits === "number" ? pull.commits : 0);
  if (commitCount >= PR_COMMITS_CAP) {
    refused.push(`PR commits reached GitHub API cap (${commitCount} >= ${PR_COMMITS_CAP}); full commit list cannot be verified`);
  }
  const fileCount = Math.max(input.fileCount ?? changedFiles.length, typeof pull.changed_files === "number" ? pull.changed_files : 0);
  if (fileCount >= PR_FILES_CAP) {
    refused.push(`PR files reached GitHub API cap (${fileCount} >= ${PR_FILES_CAP}); full file list cannot be verified`);
  }

  if (Array.isArray(input.openPulls)) {
    const otherOpenPrs = otherOpenPullsAtHead(input.openPulls, head, pull.number);
    if (otherOpenPrs.length > 0) {
      refused.push(`head ${head.slice(0, 12)} is carried by multiple open PRs (also #${otherOpenPrs.join(", #")}); status is per commit`);
    }
  }

  const releaseBotPr = isReleaseBotPr(pull, rules.repository);
  const outsidePr = !releaseBotPr && isOutsideContributor(pull);
  if (!outsidePr && Array.isArray(input.openPulls)) {
    const branchCommits = new Set(commits.map(commit => commit.sha));
    const claimCheck = checkOutsideClaims(
      pull,
      input.openPulls,
      input.claimedIssues ?? new Set(),
      rules.repository,
      branchCommits,
      input.confirmedIssues,
    );
    if (claimCheck.conflict) refused.push(claimCheck.conflict);
    for (const notice of claimCheck.notices) console.log(`merge-evidence: ${notice}`);
  }
  const sameRepoHead = !pull.head.repo?.full_name || pull.head.repo.full_name === rules.repository;
  const { events: signatureEventsAtHead, unknownLabSigners } = outsidePr
    ? { events: [] as SignatureEvent[], unknownLabSigners: [] as string[] }
    : signatureEvents(comments, reviews, rules, head);
  const latestSignatures = new Map<string, SignatureEvent>();
  for (const event of signatureEventsAtHead.slice().sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq)) {
    latestSignatures.set(event.lab, event);
  }
  const integrationApprovals = [...latestSignatures.values()]
    .filter(event => event.verdict === "approve")
    .map(event => event.lab)
    .sort();
  const integrationChanges = [...latestSignatures.values()]
    .filter(event => event.verdict === "changes")
    .map(event => event.lab)
    .sort();
  const ownAuthors = authorLabs(commits, rules, pull.head.ref);
  const carriedAuthors = await releaseSourceLabs(input, commits, missing, refused);
  const authors = [...new Set([...ownAuthors, ...carriedAuthors])];
  const notes: string[] = [];
  const hasVerifiedBotCommit = commits.some(commit => isVerifiedReleaseBotCommit(commit, pull.head.ref));
  let unattributedCommits = 0;
  let hasCarriedOutsideCommit = false;
  const carriedPullCache = new Map<number, CarriedPullEvidence | null>();
  const carriedNumbers = !outsidePr ? carriedPullNumbers(pull.body) : new Set<number>();
  const isCarriedOutsideSha = async (sha: string): Promise<boolean> => {
    if (carriedNumbers.size === 0 || !input.readCarriedPull) return false;
    for (const number of carriedNumbers) {
      let carried = carriedPullCache.get(number);
      if (carried === undefined) {
        carried = await input.readCarriedPull(number);
        carriedPullCache.set(number, carried);
      }
      if (!carried || !isOutsideContributor(carried.pull)) continue;
      if (carried.pull.base?.repo?.full_name && carried.pull.base.repo.full_name !== rules.repository) continue;
      if (carried.commits.some(entry => entry.sha === sha)) return true;
    }
    return false;
  };
  for (const commit of commits) {
    if ((commit.parents?.length ?? 0) > 1) continue;
    if (isVerifiedReleaseBotCommit(commit, pull.head.ref)) continue;
    const teamCommit = isTeamCommit(commit);
    const model = readCommitAgentTrailer(commit.commit?.message);
    if (model !== null) {
      if (!labOf(model, rules)) {
        if (outsidePr && !teamCommit) {
          const note = `commit ${commit.sha.slice(0, 12)} has unrecognized Agent trailer ${JSON.stringify(model)} (lab unknown)`;
          notes.push(note);
          console.log(`merge-evidence: note: ${note}`);
          continue;
        }
        if (!outsidePr && !teamCommit && await isCarriedOutsideSha(commit.sha)) {
          const note = `carried commit ${commit.sha.slice(0, 12)} has unrecognized Agent trailer ${JSON.stringify(model)} (lab unknown; requires 2 distinct lab approvals)`;
          notes.push(note);
          console.log(`merge-evidence: note: ${note}`);
          hasCarriedOutsideCommit = true;
          continue;
        }
        unattributedCommits++;
        refused.push(`commit ${commit.sha.slice(0, 12)} has unrecognized Agent trailer ${JSON.stringify(model)}`);
      }
      continue;
    }
    if (requiresOutsideCommitTrailer(commit)) {
      unattributedCommits++;
      refused.push(`commit ${commit.sha.slice(0, 12)} has no terminal Agent trailer`);
      continue;
    }
    if (outsidePr) continue;
    if (await isCarriedOutsideSha(commit.sha)) {
      hasCarriedOutsideCommit = true;
      continue;
    }
    unattributedCommits++;
    refused.push(`commit ${commit.sha.slice(0, 12)} has no terminal Agent trailer`);
  }
  const forwardMergeMatch = sameRepoHead && pull.base.ref === "next" && pull.user?.login === RELEASE_BOT_LOGIN && pull.head.ref
    ? FORWARD_MERGE_BRANCH.exec(pull.head.ref)
    : null;
  const headCommit = commits.find(c => c.sha === head);
  const marker = String(rules.gateLog.marker ?? "");
  const hasHumanGateLog = comments.some(comment =>
    !comment.isMinimized && trustedAuthor(comment) && typeof comment.body === "string" && comment.body.includes(marker));
  const isDelegatedBotForwardMerge = !!(
    forwardMergeMatch &&
    headCommit &&
    (headCommit.parents?.length ?? 0) === 2 &&
    isVerifiedReleaseBotCommit(headCommit, pull.head.ref) &&
    !hasHumanGateLog
  );

  if (isDelegatedBotForwardMerge && refused.length === 0 && missing.length === 0) {
    const derivedLane = laneOfChangedFiles(changedFiles, rules, input.extraCorePaths);
    return {
      ok: false,
      pending: true,
      gaps: ["checked by the auto-merge workflow"],
      missing: ["checked by the auto-merge workflow"],
      refused: [],
      lane: derivedLane,
      reviewerLabs: [],
      authorLabs: authors,
      fullCi: [],
      behindBy: null,
    };
  }

  const historySyncSameRepo = typeof pull.head.repo?.full_name === "string" && pull.head.repo.full_name === rules.repository;
  const historySyncCandidate = Boolean(input.historySync) && pull.base.ref === "next" && !outsidePr;
  let historySyncDecision: ReturnType<typeof attributeHistoryOnlySync> | undefined;
  if (historySyncCandidate && input.historySync) {
    historySyncDecision = attributeHistoryOnlySync({
      base: branchTip,
      head,
      pullBaseRef: pull.base.ref,
      sameRepo: historySyncSameRepo,
      body: pull.body,
      replay: input.historySync.replay,
      releaseProof: input.historySync.releaseProof,
      integrationApprovals,
      integrationChangesRequested: [],
      requiredReviewers: 2,
    });
  }
  const historyOnlyValid = historySyncDecision?.historyOnly === true && historySyncDecision.ok === true;
  // A combined train may mention an embedded sync in its body. Only block for
  // a valid declaration or a head that actually looks like a standalone sync
  // (two parents, first parent is the live target tip, equal trees); other
  // PRs keep the ordinary strict rules unchanged.
  const historySyncReplayFacts = input.historySync?.replay;
  const looksLikeStandaloneSync = Boolean(historySyncReplayFacts
    && historySyncReplayFacts.ok
    && !historySyncReplayFacts.truncated
    && historySyncReplayFacts.parents.length === 2
    && historySyncReplayFacts.parents[0] === branchTip
    && historySyncReplayFacts.treeEqualsFirstParent);
  const hasSyncDeclaration = parseHistorySyncDeclaration(pull.body).ok;
  if (historySyncCandidate && historySyncDecision && !historyOnlyValid && (hasSyncDeclaration || looksLikeStandaloneSync)) {
    refused.push(...historySyncDecision.gaps.map(gap => `history-only sync: ${gap}`));
  }
  const effectiveAuthors = historyOnlyValid ? [] : authors;

  if (!outsidePr && !historyOnlyValid && authors.length === 0 && unattributedCommits === 0 && !hasVerifiedBotCommit) {
    refused.push("author lab unknown: no non-merge commit has a recognized Agent trailer");
  }
  const hasCorePaths = Array.isArray(rules.corePaths) && rules.corePaths.length > 0;
  if (!hasCorePaths) refused.push("rules have no corePaths to derive the lane");
  const derivedLane = laneOfChangedFiles(changedFiles, rules, input.extraCorePaths);

  let loggedLane: string | undefined;
  let next: string | undefined;
  let fullCi: string[] = [];

  if (outsidePr) {
    const matchingCi = (input.headRuns ?? [])
      .filter(run => run.event === "pull_request" && run.path === CI_WORKFLOW_PATH && !isIgnoredCiLabelRun(run) && matchesPullRequestRun(pull, run))
      .sort((a, b) => Number(b.id) - Number(a.id));
    const latestCi = matchingCi[0];
    if (!latestCi || latestCi.status !== "completed") {
      missing.push(`outside PR requires a green pull_request CI run at head ${head.slice(0, 12)}`);
    } else if (latestCi.conclusion !== "success") {
      refused.push(`outside PR requires a green pull_request CI run at head ${head.slice(0, 12)}`);
    } else {
      const id = String(latestCi.id);
      const { value: jobs, transient } = await readAvailable(() => input.runJobs(id));
      if (!jobs) {
        (transient ? missing : refused).push(`outside PR CI run ${id} jobs could not be read${transient ? "" : " (not found)"}`);
      } else {
        // The workflow's aggregate knows which browser and comparator jobs
        // were required. A local-gate shortcut can also report green, but its
        // changes job never classified the pull request.
        const changes = jobs.find((job) => job.name === "changes");
        const aggregate = jobs.find((job) => job.name === "ci-ok");
        if (changes?.conclusion !== "success") {
          refused.push(`outside PR CI run ${id} changes classification: ${changes?.conclusion ?? "missing"}`);
        } else if (aggregate?.conclusion !== "success") {
          refused.push(`outside PR CI run ${id} aggregate ci-ok: ${aggregate?.conclusion ?? "missing"}`);
        } else {
          fullCi = [id];
        }
      }
    }
  } else {
    const marker = String(rules.gateLog.marker ?? "");
    const gateComments = comments.filter(comment =>
      !comment.isMinimized && trustedAuthor(comment) && typeof comment.body === "string" && comment.body.includes(marker));
    const parsedComments = gateComments
      .map(comment => ({ comment, parsed: parseGateLog(comment.body ?? "", rules) }));
    const atHead = parsedComments.filter(entry => entry.parsed.head === head);

    if (atHead.length === 0) {
      const malformed = parsedComments.filter(({ parsed }) => !parsed.head);
      for (const { parsed } of malformed) refused.push(...parsed.gaps.map(gap => `gate log: ${gap}`));
      missing.push("no gate log v1 comment on the PR at this head");
    } else if (atHead.length > 1) {
      refused.push(`${atHead.length} gate log v1 comments at head ${head}; one per head`);
    } else if (!gatedBase) {
      refused.push(...atHead[0]!.parsed.gaps.map(gap => `gate log: ${gap}`));
    } else {
      const { comment: gateComment, parsed } = atHead[0]!;
      refused.push(...parsed.gaps.map(gap => `gate log: ${gap}`));
      loggedLane = parsed.lane;
      next = parsed.next;
      fullCi = parsed.fullCi;
      const comparison = { base: next ?? branchTip, branch: pull.base.ref, head };
      let requireFullGroups: boolean;
      let releaseType: "minor" | "patch" | "docs" | null = null;
      const needsDirectScripts = input.expectedJobs === undefined && changedFiles.some(isDirectCheckFile);
      const pullLabels = (pull.labels ?? []).map(label => label.name ?? "").filter(Boolean);
      const effectiveCoverage: ExpectedCoverageOptions = {
        removedFiles: input.removedFiles,
        labels: pullLabels,
        contextRoot: input.contextRoot,
      };
      let basePkg: Record<string, unknown> | null = null;
      let headPkg: Record<string, unknown> | null = null;
      let coverageUnavailable = false;
      let packageEvidenceInvalid = false;
      if (pull.base.ref === "main" || needsDirectScripts) {
        const refs = [
          { side: "base", ref: pull.base.sha },
          { side: "head", ref: head },
        ] as const;
        const reads = await Promise.allSettled(refs.map(async ({ ref }) =>
          readAvailable(() => input.readPackageJson?.(ref) ?? null),
        ));
        for (const [index, read] of reads.entries()) {
          const side = refs[index]!.side;
          const pkg = read.status === "fulfilled" ? read.value.value : null;
          const scripts = packageScripts(pkg);
          const unavailable = read.status === "fulfilled" && read.value.transient;
          if (unavailable) {
            missing.push(`${side} package.json could not be read`);
            coverageUnavailable = true;
          } else if (read.status === "rejected") {
            if (!(read.reason instanceof InvalidPackageEvidence)) throw read.reason;
            refused.push(`${side} package.json is invalid: ${read.reason.message}`);
            packageEvidenceInvalid = true;
          } else if (needsDirectScripts && scripts === undefined) {
            refused.push(`cannot read ${side} package.json scripts: missing or invalid scripts map`);
            packageEvidenceInvalid = true;
          } else if (input.readPackageJson && pkg === null) {
            refused.push(`${side} package.json was not found`);
            packageEvidenceInvalid = true;
          }
          if (side === "base") {
            basePkg = pkg;
            effectiveCoverage.baseScripts = unavailable || read.status === "rejected" ? {} : scripts;
          } else {
            headPkg = pkg;
            effectiveCoverage.headScripts = unavailable || read.status === "rejected" ? {} : scripts;
          }
        }
      }
      let selectionContextError: string | null = null;
      if (input.requireFullGroups !== undefined) {
        requireFullGroups = input.requireFullGroups;
      } else if (pull.base.ref === "main") {
        const scope = classifyReleasePr({
          files: changedFiles,
          oldVersion: typeof basePkg?.version === "string" ? basePkg.version : null,
          newVersion: typeof headPkg?.version === "string" ? headPkg.version : null,
          packageJsonVersionOnly: isPackageJsonVersionOnly(basePkg, headPkg),
          labels: pullLabels,
        });
        releaseType = scope.releaseType;
        requireFullGroups = releaseType === "minor" || releaseType === "patch";
      } else {
        try {
          requireFullGroups = !historyOnlyValid && selectionRequiresFullGroups({
            files: changedFiles,
            scripts: effectiveCoverage.headScripts,
            labels: pullLabels,
            requireContext: input.expectedJobs === undefined,
            root: input.contextRoot,
          }).full;
        } catch (error) {
          if (!(error instanceof MissingSelectionContextError)) throw error;
          requireFullGroups = false;
          selectionContextError = error.message;
        }
      }
      let allJobs: readonly GuardJob[] | null = null;
      if (selectionContextError === null) {
        try {
          allJobs = input.expectedJobs ?? expectedCoverageJobs(changedFiles, comparison, effectiveCoverage);
        } catch (error) {
          if (!(error instanceof MissingSelectionContextError)) throw error;
          selectionContextError = error.message;
        }
      }
      if (selectionContextError !== null) {
        refused.push(`gate log: cannot verify coverage: ${selectionContextError}`);
      } else {
        const requiredJobs = releaseType === "docs"
          ? allJobs!.filter(job => gateOfJob(job) === "static")
          : allJobs!;
        const coverage = verifyGateLogCoverage(gateComment.body ?? "", requiredJobs, rules, {
          requireFullGroups,
          comparison,
          headScripts: effectiveCoverage.headScripts,
          changedFiles: historyOnlyValid ? undefined : changedFiles,
          extraCorePaths: historyOnlyValid ? undefined : input.extraCorePaths,
        });
        for (const gap of coverage.gaps) {
          if (!parsed.gaps.includes(gap)) refused.push(`gate log: ${gap}`);
        }
      }
      if (!historyOnlyValid && parsed.signatureLab && !(ownAuthors.length === 0 && hasVerifiedBotCommit) && !ownAuthors.includes(parsed.signatureLab)) {
        refused.push(`gate log signature lab ${parsed.signatureLab} is not the author's lab (${ownAuthors.join(", ") || "unknown"})`);
      }
      if (historyOnlyValid && next !== branchTip) {
        refused.push(`history-only sync gate base ${next ? next.slice(0, 12) : "missing"} does not equal the live next tip ${branchTip.slice(0, 12)}`);
      }
      if (next) {
        const checkedNext = next;
        const { value: headContains, transient: headContainsDeferred } = await readAvailable(() => input.compare(checkedNext, head));
        if (!headContains) {
          (headContainsDeferred ? missing : refused).push(`comparison with gate log Next ${next.slice(0, 12)} could not be read${headContainsDeferred ? "" : " (not found)"}`);
        } else if (!["ahead", "identical"].includes(headContains.status)) {
          refused.push(`head ${head.slice(0, 12)} does not contain gate log Next ${next.slice(0, 12)}`);
        }
        const { value: baseContains, transient: baseContainsDeferred } = await readAvailable(() => input.compare(checkedNext, branchTip));
        if (!baseContains) {
          (baseContainsDeferred ? missing : refused).push(`comparison of the live base with gate log Next ${next.slice(0, 12)} could not be read${baseContainsDeferred ? "" : " (not found)"}`);
        } else if (!["ahead", "identical"].includes(baseContains.status)) {
          refused.push(`gate log Next ${next.slice(0, 12)} is not an ancestor of ${pull.base.ref} tip ${branchTip.slice(0, 12)}`);
        }
      }
      const fullCiLineRe = typeof rules.gateLog.fullCi === "string" ? new RegExp(rules.gateLog.fullCi) : null;
      const headerFullCiIds = new Set<string>();
      if (fullCiLineRe) {
        for (const line of (gateComment.body ?? "").split(/\r?\n/)) {
          const match = fullCiLineRe.exec(line);
          if (match?.[1]) headerFullCiIds.add(match[1].trim());
        }
      }
      let greenHeaderFullCi = 0;
      let pendingHeaderFullCi = false;
      for (const id of fullCi) {
        const { value: run, transient } = await readAvailable(() => input.run(id));
        if (!run) {
          (transient ? missing : refused).push(`named full CI run ${id} could not be read${transient ? "" : " (not found)"}`);
          pendingHeaderFullCi ||= transient && headerFullCiIds.has(id);
        } else if (run.name !== CI_WORKFLOW_NAME || run.path !== CI_WORKFLOW_PATH) {
          refused.push(`named full CI run ${id} is workflow ${JSON.stringify(run.name ?? "unknown")}, not the CI workflow`);
        } else if (run.head_sha !== head) {
          refused.push(`named full CI run ${id} is for ${run.head_sha.slice(0, 12)}, not head ${head.slice(0, 12)}`);
        } else if (run.status !== "completed") {
          missing.push(`named full CI run ${id} is ${run.status}; waiting for completion`);
          pendingHeaderFullCi ||= headerFullCiIds.has(id);
        } else if (run.conclusion !== "success") {
          refused.push(`named full CI run ${id} conclusion is ${run.conclusion ?? "none"}, not success`);
        } else {
          const { value: jobs, transient: jobsDeferred } = await readAvailable(() => input.runJobs(id));
          if (!jobs) {
            (jobsDeferred ? missing : refused).push(`named full CI run ${id} jobs could not be read${jobsDeferred ? "" : " (not found)"}`);
            pendingHeaderFullCi ||= jobsDeferred && headerFullCiIds.has(id);
          } else {
            const badFamilies = pull.base.ref === "main"
              ? (coverageUnavailable && !packageEvidenceInvalid ? [] : checkPublishJobs(jobs, releaseType ?? "minor"))
              : checkRequiredJobs(jobs);
            if (badFamilies.length > 0) {
              refused.push(`named full CI run ${id} full job families: ${badFamilies.join("; ")}`);
            } else if (headerFullCiIds.has(id)) {
              greenHeaderFullCi++;
            }
          }
        }
      }
      if (pull.base.ref === "main" && releaseType !== "docs" && greenHeaderFullCi === 0 && !pendingHeaderFullCi) {
        if (fullCi.length === 0) {
          missing.push("release PR into main names no green Full CI run at this head");
        } else {
          refused.push("release PR into main names no green Full CI run at this head");
        }
      }
    }
  }

  const computedLane = outsidePr
    ? derivedLane
    : (loggedLane === "fast" || loggedLane === "core" ? stricterLane(derivedLane, loggedLane) : undefined);
  // A release branch and a history-only sync carry the core lane's two-lab floor.
  const lane = historyOnlyValid || (releaseBase && computedLane !== undefined) ? "core" : computedLane;

  let reviewerLabs: string[] = [];
  if (!outsidePr) {
    reviewerLabs = historyOnlyValid
      ? integrationApprovals
      : [...latestSignatures.values()]
        .filter(event => event.verdict === "approve" && !authors.includes(event.lab))
        .map(event => event.lab)
        .sort();
    const authorApprovals = [...latestSignatures.values()]
      .filter(event => event.verdict === "approve" && effectiveAuthors.includes(event.lab))
      .map(event => event.lab)
      .sort();
    for (const lab of authorApprovals) {
      refused.push(`signature at head from author lab ${lab}`);
    }
    const wrongHeadSigners = [...latestSignatures.values()]
      .filter(event => event.verdict === "wrong-head")
      .map(event => event.lab)
      .sort();
    for (const lab of wrongHeadSigners) {
      missing.push(`signature at an older head from ${lab}; needs a sign at this head`);
    }
    for (const signer of unknownLabSigners) {
      refused.push(`signature from unrecognized Agent lab ${JSON.stringify(signer)}`);
    }
    const changesRequested = integrationChanges;
    if (changesRequested.length > 0) {
      refused.push(`changes needed at head from ${changesRequested.join(", ")}`);
    }

    const effectiveLane = lane ?? (releaseBase ? "core" : derivedLane);
    const laneRule = rules.lanes[effectiveLane];
    const requiredReviewers = laneRule
      ? (hasCarriedOutsideCommit ? Math.max(laneRule.reviewers, 2) : laneRule.reviewers)
      : 0;
    if (!laneRule) {
      refused.push(`rules have no lane ${effectiveLane}`);
    } else if (reviewerLabs.length < requiredReviewers) {
      missing.push(`cross-lab signatures at head (${effectiveLane} lane): need ${requiredReviewers} distinct lab(s), have ${reviewerLabs.length} (${reviewerLabs.join(", ") || "none"})`);
    }

    if (pull.base.ref === "main") {
      const teamLogins = input.teamLogins ?? DEFAULT_TEAM_LOGINS;
      const issueComments = comments
        .filter(comment => !comment.isMinimized && trustedAuthor(comment))
        .filter(comment => {
          const body = comment.body ?? "";
          if (!/^Approve\b/i.test(body.trimStart())) return true;
          const end = body.trimEnd().split(/\r?\n/).at(-1) ?? "";
          const firstAgent = reviewerAgent(body);
          const lastAgent = reviewerAgent(end);
          const lab = firstAgent ? reviewerLabOf(firstAgent, rules) : null;
          return commentVerdict(body, head) === "approve" && lab !== null &&
            lastAgent !== undefined && lab === reviewerLabOf(lastAgent, rules);
        })
        .map(comment => ({
          id: comment.id ?? 0,
          body: comment.body ?? null,
          user: comment.user?.login ? { login: comment.user.login } : null,
        }));
      const signAuthorLabs = ownAuthors.length === 0 && hasVerifiedBotCommit ? [...authors, "github-actions"] : authors;
      const releaseSign = verifyCrossLabSign(issueComments, head, signAuthorLabs, teamLogins);
      if (releaseSign.ok === false) {
        const reason = "reason" in releaseSign ? releaseSign.reason : "missing cross-lab sign";
        const isMissingSign = (reason.startsWith("no Approve at ") && reviewerLabs.length === 0)
          || reason.startsWith("release-bot head requires ");
        if (isMissingSign) {
          missing.push(`release sign (main): ${reason}`);
        } else {
          refused.push(`release sign (main): ${reason}`);
        }
      }
    }
  }

  const { value: behindCompare, transient: behindDeferred } = await readAvailable(() => input.compare(branchTip, head));
  let behindBy: number | null = null;
  if (!behindCompare) {
    (behindDeferred ? missing : refused).push(`base comparison ${branchTip.slice(0, 12)}...${head.slice(0, 12)} could not be read; behind count unknown`);
  } else if (typeof behindCompare.behind_by !== "number") {
    refused.push(`base comparison ${branchTip.slice(0, 12)}...${head.slice(0, 12)} returned no behind count`);
  } else {
    behindBy = Math.max(0, behindCompare.behind_by);
  }

  const gaps = [...refused, ...missing];
  const ok = gaps.length === 0;
  const pending = refused.length === 0 && missing.length > 0;
  return {
    ok,
    pending,
    gaps,
    missing,
    refused,
    ...(notes.length > 0 ? { notes } : {}),
    lane,
    reviewerLabs,
    authorLabs: effectiveAuthors,
    fullCi,
    behindBy,
    ...(historySyncDecision
      ? {
          historySync: {
            historyOnly: historyOnlyValid,
            ...(historySyncDecision.declaration ? { declaration: historySyncDecision.declaration } : {}),
            baseTip: branchTip,
          },
        }
      : {}),
  };
};

const pendingLabel = (gap: string): string => {
  if (gap === "no gate log v1 comment on the PR at this head") return "gate log v1 at this head";
  if (gap === "PR is a draft") return "draft PR to be marked ready";
  const signMatch = /^cross-lab signatures at head \((fast|core) lane\): need (\d+) distinct lab\(s\), have (\d+)/.exec(gap);
  if (signMatch) {
    const lane = signMatch[1]!;
    const need = Number(signMatch[2]!);
    const have = Number(signMatch[3]!);
    const remaining = Math.max(1, need - have);
    const noun = remaining === 1 ? "sign" : "signs";
    return have === 0
      ? `${remaining} cross-lab ${noun}`
      : `${remaining} more cross-lab ${noun} (${lane} lane)`;
  }
  if (gap.startsWith("release PR into main names no green Full CI run")) return "full CI run";
  if (gap.startsWith("release sign (main):")) return "release sign";
  if (gap.startsWith("outside PR requires a green pull_request CI run")) return "pull_request CI run";
  return gap;
};

function withUnavailableEvidence(result: EvidenceResult | undefined, reason: string): EvidenceResult {
  return {
    lane: undefined, reviewerLabs: [], authorLabs: [], fullCi: [], behindBy: null, refused: [],
    ...result,
    ok: false,
    pending: !result?.refused.length,
    missing: [...(result?.missing ?? []), reason],
    gaps: [...(result?.gaps ?? []), reason],
  };
}

export const historySyncPublishFailure = (result: EvidenceResult, reason: string): EvidenceResult => ({
  ...result,
  ok: false,
  pending: false,
  gaps: result.gaps.includes(reason) ? result.gaps : [...result.gaps, reason],
  refused: result.refused.includes(reason) ? result.refused : [...result.refused, reason],
});

export const historySyncRecheckOutcome = (
  result: EvidenceResult,
  recheck: { ok: true } | { ok: false; reason: string; transient?: boolean },
): EvidenceResult => {
  if ("reason" in recheck) return recheck.transient
    ? withUnavailableEvidence(result, recheck.reason)
    : historySyncPublishFailure(result, recheck.reason);
  return result;
};

export const mergeEvidenceStatus = (
  result: Pick<EvidenceResult, "ok" | "pending" | "missing" | "refused">,
): { state: "success" | "pending" | "failure"; description: string } => ({
  state: result.pending ? "pending" : (result.ok ? "success" : "failure"),
  description: statusDescription(result.ok, result.pending ? result.missing : result.refused, result.pending),
});

export const statusDescription = (ok: boolean, gaps: string[], pending = false): string => {
  let text: string;
  if (ok) {
    text = "Merge evidence passes at this head";
  } else if (pending) {
    if (gaps.length === 1 && gaps[0] === "checked by the auto-merge workflow") {
      text = gaps[0];
    } else {
      const labels: string[] = [];
      for (const gap of gaps) {
        const label = pendingLabel(gap);
        if (!labels.includes(label)) labels.push(label);
      }
      text = `waiting for: ${labels.join(", ") || "evidence"}`;
    }
  } else {
    text = gaps.join("; ") || "Merge evidence missing";
  }
  return text.length <= 140 ? text : `${text.slice(0, 137).trimEnd()}...`;
};

export const prNumberFromEvent = (eventName: string, payload: unknown): number | null => {
  const data = payload as { issue?: { number?: unknown; pull_request?: unknown } } | null;
  if (eventName !== "issue_comment" || !data?.issue?.pull_request) return null;
  const number = data.issue.number;
  return typeof number === "number" && Number.isSafeInteger(number) && number > 0 ? number : null;
};

type Request = PrSignalRequest;

const list = async <T>(api: Request, path: string): Promise<T[]> => {
  const values: T[] = [];
  for (let page = 1; ; page++) {
    const response = await api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    if (!response.ok) throw new Error(`${path} page ${page} returned ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error(`${path} page ${page} did not return a JSON array`);
    values.push(...(data as T[]));
    if (!/rel="next"/.test(response.headers.get("link") ?? "")) return values;
  }
};

async function readReleasePage<T>(read: Request, path: string): Promise<{ data: T; next: boolean } | null> {
  const response = await read(path);
  if (!response.ok) return null;
  try {
    return { data: await response.json() as T, next: /rel="next"/.test(response.headers.get("link") ?? "") };
  } catch {
    return null;
  }
}

async function collectReleasePages<T, Page>(
  read: Request, path: string, rows: (page: Page) => T[] | undefined, cap = Infinity,
): Promise<T[] | null> {
  const result: T[] = [];
  for (let page = 1; ; page++) {
    const response = await readReleasePage<Page>(read, `${path}?per_page=100&page=${page}`);
    if (!response) return null;
    const items = rows(response.data);
    if (!Array.isArray(items)) return null;
    result.push(...items);
    if (result.length >= cap) return null;
    if (!response.next) return result;
    if (items.length === 0) return null;
  }
}

async function readReleasePullSource(read: Request, number: number): Promise<ReleaseSourceEvidence | null> {
  const metadata = await readReleasePage<ReleasePullSource>(read, `pulls/${number}`);
  if (!metadata?.data?.head || !metadata.data.base) return null;
  const commits = await collectReleasePages<Commit, Commit[]>(read, `pulls/${number}/commits`, page => page, PR_COMMITS_CAP + 1);
  return commits ? { pull: metadata.data, commits } : null;
}

async function readReleaseCommitFiles(read: Request, sha: string): Promise<ReleaseCommitFile[] | null> {
  const files = await collectReleasePages<ReleaseCommitFile, { sha: string; files?: ReleaseCommitFile[] }>(
    read, `commits/${sha}`, page => page?.sha === sha ? page.files : undefined, PR_FILES_CAP,
  );
  return files && files.every(file => typeof file?.filename === "string" && file.filename.length > 0) ? files : null;
}

async function readReleaseHistory(read: Request, base: string, head: string): Promise<Commit[] | null> {
  let total: number | undefined;
  const commits = await collectReleasePages<Commit, CompareInfo>(read, `compare/${base}...${head}`, page => {
    if (!page || typeof page.total_commits !== "number" || (total !== undefined && page.total_commits !== total)) return undefined;
    total = page.total_commits;
    return page.commits;
  });
  return completeCommitHistory(commits, total, head) ? commits : null;
}

async function readClaimedIssues(
  read: Request,
  pull: Pull,
  repository: string,
): Promise<{ claimedIssues: Set<number>; confirmedIssues: Set<number> }> {
  const claimedIssues = new Set<number>();
  const confirmedIssues = new Set<number>();
  if (isOutsideContributor(pull)) return { claimedIssues, confirmedIssues };
  if (isClaimExemptPull(pull, repository)) return { claimedIssues, confirmedIssues };
  const fixed = fixedIssueResult(pull.body, pull.title);
  if (fixed.overLimit || !fixed.issues.size) return { claimedIssues, confirmedIssues };
  for (const number of fixed.issues) {
    const status = await retryEvidenceRead(async () => {
      const response = await read(`issues/${number}`);
      if (response.status === 404 || response.status === 410) return { confirmed: false, claimed: false };
      if (!response.ok) throw new TransientEvidenceReadError(`issue #${number} returned ${response.status}`);
      let issue: unknown;
      try {
        issue = await response.json();
      } catch {
        throw new TransientEvidenceReadError(`issue #${number} returned invalid JSON`);
      }
      if (!issue || typeof issue !== "object" || Array.isArray(issue)) {
        throw new TransientEvidenceReadError(`issue #${number} returned unexpected payload`);
      }
      const record = issue as { labels?: { name?: string }[] | null; pull_request?: unknown };
      if (record.pull_request) return { confirmed: false, claimed: false };
      return {
        confirmed: true,
        claimed: (record.labels ?? []).some(label => label.name === CLAIM_LABEL),
      };
    });
    if (status.confirmed) confirmedIssues.add(number);
    if (status.claimed) claimedIssues.add(number);
  }
  return { claimedIssues, confirmedIssues };
}

const readCarriedPullEvidence = async (read: Request, number: number): Promise<CarriedPullEvidence | null> => {
  const carriedPull = await retryEvidenceRead(async () => {
    const response = await read(`pulls/${number}`);
    if (response.status === 404 || response.status === 410) return null;
    if (!response.ok) throw new TransientEvidenceReadError(`carried PR #${number} returned ${response.status}`);
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new TransientEvidenceReadError(`carried PR #${number} returned invalid JSON`);
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new TransientEvidenceReadError(`carried PR #${number} returned unexpected payload`);
    }
    return data as CarriedPullEvidence["pull"];
  });
  if (!carriedPull) return null;
  if (!isOutsideContributor(carriedPull)) return { pull: carriedPull, commits: [] };
  const commits: { sha: string }[] = [];
  for (let page = 1; ; page++) {
    const { items, hasNext } = await retryEvidenceRead(async () => {
      const response = await read(`pulls/${number}/commits?per_page=100&page=${page}`);
      if (!response.ok) throw new TransientEvidenceReadError(`carried PR #${number} commits page ${page} returned ${response.status}`);
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        throw new TransientEvidenceReadError(`carried PR #${number} commits page ${page} returned invalid JSON`);
      }
      if (!Array.isArray(data)) {
        throw new TransientEvidenceReadError(`carried PR #${number} commits page ${page} did not return a JSON array`);
      }
      return {
        items: data as { sha: string }[],
        hasNext: /rel="next"/.test(response.headers.get("link") ?? ""),
      };
    });
    commits.push(...items);
    if (!hasNext) return { pull: carriedPull, commits };
  }
};

const listRunJobs = async (request: Request, id: string): Promise<JobSummary[] | null> => {
  const jobs: JobSummary[] = [];
  for (let page = 1; ; page++) {
    const response = await request(`actions/runs/${id}/jobs?per_page=100&page=${page}`);
    if (response.status === 404) return null;
    const data = await readJson<{ total_count?: number; jobs?: { name?: unknown; conclusion?: unknown }[] }>(response, `run ${id} jobs`);
    if (!Array.isArray(data.jobs)) throw new Error(`run ${id} jobs page ${page} did not return a jobs array`);
    const pageJobs = data.jobs;
    for (const job of pageJobs) {
      jobs.push({ name: String(job.name ?? ""), conclusion: typeof job.conclusion === "string" ? job.conclusion : null });
    }
    if (pageJobs.length < 100 || jobs.length >= (data.total_count ?? jobs.length)) return jobs;
  }
};

const branchPath = (branch: string): string => branch.split("/").map(encodeURIComponent).join("/");

const readClosingIssuesReferencesGraphQL = async (
  repository: string,
  token: string,
  pr: number,
  base: string,
): Promise<number[]> => {
  const [owner, name] = repository.split("/");
  if (!owner || !name) throw new Error(`invalid repository ${repository}`);
  const response = await readGitHubResponse(`graphql closingIssuesReferences PR #${pr}`, () => fetch(`${base}/graphql`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: CLOSING_ISSUES_QUERY, variables: { owner, name, number: pr } }),
  }));
  if (!response.ok) {
    throw new TransientEvidenceReadError(`graphql closingIssuesReferences PR #${pr} returned ${response.status}`);
  }
  let payload: { errors?: { message?: string }[]; data?: unknown };
  try {
    payload = await response.json();
  } catch {
    throw new TransientEvidenceReadError(`graphql closingIssuesReferences PR #${pr} returned invalid JSON`);
  }
  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    throw new TransientEvidenceReadError(
      `graphql closingIssuesReferences PR #${pr} failed: ${payload.errors.map(e => e.message ?? "error").join("; ")}`,
    );
  }
  try {
    return parseClosingIssuesReferencesResponse(payload.data, pr, repository);
  } catch (error) {
    throw new TransientEvidenceReadError(error instanceof Error ? error.message : String(error));
  }
};

const attachOutsideClosingReferences = async (
  pull: Pull,
  openPulls: OpenPullHead[],
  confirmedIssues: ReadonlySet<number>,
  repository: string,
  token: string,
  apiBase: string,
): Promise<OpenPullHead[]> => {
  if (isOutsideContributor(pull) || isClaimExemptPull(pull, repository)) return openPulls;
  const fixed = fixedIssueResult(pull.body, pull.title);
  if (fixed.overLimit || !confirmedIssues.size) return openPulls;
  const enriched: OpenPullHead[] = [];
  for (const entry of openPulls) {
    if (
      entry.number === pull.number
      || entry.state !== "open"
      || (entry.base?.repo?.full_name && entry.base.repo.full_name !== repository)
      || !isOutsideContributor(entry)
      || Array.isArray(entry.closingIssuesReferences)
    ) {
      enriched.push(entry);
      continue;
    }
    const refs = await retryEvidenceRead(() => readClosingIssuesReferencesGraphQL(repository, token, entry.number, apiBase));
    enriched.push({ ...entry, closingIssuesReferences: refs });
  }
  return enriched;
};

const COMMENTS_QUERY = `
query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      comments(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          databaseId
          author { login }
          authorAssociation
          createdAt
          body
          isMinimized
        }
      }
    }
  }
}`;

const listCommentsGraphQL = async (
  repository: string,
  token: string,
  pr: number,
  base: string,
): Promise<Comment[]> => {
  const [owner, name] = repository.split("/");
  if (!owner || !name) throw new Error(`invalid repository ${repository}`);
  const comments: Comment[] = [];
  let after: string | null = null;
  for (let page = 1; ; page++) {
    const response = await readGitHubResponse(`graphql comments page ${page}`, () => fetch(`${base}/graphql`, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: COMMENTS_QUERY, variables: { owner, name, number: pr, after } }),
    }));
    if (!response.ok) throw new Error(`graphql comments page ${page} returned ${response.status}`);
    const payload = await response.json() as {
      errors?: { message?: string }[];
      data?: {
        repository?: {
          pullRequest?: {
            comments?: {
              pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
              nodes?: {
                databaseId?: number;
                author?: { login?: string } | null;
                authorAssociation?: string;
                createdAt?: string;
                body?: string | null;
                isMinimized?: boolean;
              }[];
            };
          };
        };
      };
    };
    if (Array.isArray(payload.errors) && payload.errors.length > 0) {
      throw new Error(`graphql comments page ${page} failed: ${payload.errors.map(e => e.message ?? "error").join("; ")}`);
    }
    const conn = payload.data?.repository?.pullRequest?.comments;
    if (!conn || !Array.isArray(conn.nodes)) {
      throw new Error(`graphql comments page ${page} returned no comments connection`);
    }
    for (const node of conn.nodes) {
      comments.push({
        id: node.databaseId,
        user: node.author ? { login: node.author.login } : undefined,
        author_association: node.authorAssociation,
        created_at: node.createdAt ?? "",
        body: node.body ?? null,
        isMinimized: Boolean(node.isMinimized),
      });
    }
    if (!conn.pageInfo?.hasNextPage) return comments;
    after = conn.pageInfo.endCursor ?? null;
  }
};

const readJson = async <T>(response: Response, label: string): Promise<T> => {
  if (!response.ok) throw new Error(`${label} returned ${response.status}`);
  return await response.json() as T;
};

export interface HistorySyncRecheckInput {
  baseRef: string;
  baseTip: string;
  declaration?: { secondParent: string; releaseBranch: string };
  request: (path: string) => Promise<Response>;
  readJson: <T>(response: Response, label: string) => Promise<T>;
}

const readHistorySyncReleaseProof = async (
  declaration: NonNullable<HistorySyncRecheckInput["declaration"]>,
  request: HistorySyncRecheckInput["request"],
  readResponse: HistorySyncRecheckInput["readJson"],
): Promise<HistorySyncReleaseProof> => {
  const { releaseBranch, secondParent } = declaration;
  const ref = await readResponse<{ ref?: string; object?: { sha?: string } }>(
    await request(`git/ref/heads/${releaseBranch}`),
    `ref ${releaseBranch}`,
  );
  const branchTip = ref?.object?.sha ?? "";
  if (ref?.ref !== `refs/heads/${releaseBranch}` || !/^[0-9a-f]{40}$/.test(branchTip)) {
    throw new Error(`release branch ${releaseBranch} ref is missing or does not match the declaration`);
  }
  const compared = await readResponse<CompareInfo>(
    await request(`compare/${secondParent}...${branchTip}`),
    `compare ${secondParent.slice(0, 8)}...${branchTip.slice(0, 8)}`,
  );
  return {
    declaredBranch: releaseBranch,
    branchTip,
    sameRepo: true,
    secondParentIsAncestor: compared?.behind_by === 0 && ["ahead", "identical"].includes(compared.status),
  };
};

const readSecondParentDistinctHistory = async (
  baseTip: string,
  declaration: NonNullable<HistorySyncRecheckInput["declaration"]>,
  request: HistorySyncRecheckInput["request"],
  readResponse: HistorySyncRecheckInput["readJson"],
): Promise<{ ok: true; count: number } | { ok: false; reason: string }> => {
  if (!/^[0-9a-f]{40}$/.test(baseTip) || !/^[0-9a-f]{40}$/.test(declaration.secondParent)) {
    return { ok: false, reason: "distinct history from the declared second parent outside the first parent could not be read: base or second parent is not a full SHA; failing closed" };
  }
  const compared = await readResponse<CompareInfo>(
    await request(`compare/${baseTip}...${declaration.secondParent}`),
    `compare ${baseTip.slice(0, 8)}...${declaration.secondParent.slice(0, 8)}`,
  );
  const ahead = compared?.ahead_by;
  if (
    typeof compared?.status !== "string"
    || !["ahead", "behind", "diverged", "identical"].includes(compared.status)
    || typeof ahead !== "number"
    || !Number.isSafeInteger(ahead)
    || ahead < 0
  ) {
    return { ok: false, reason: `distinct history from declared second parent ${declaration.secondParent.slice(0, 12)} outside ${baseTip.slice(0, 12)} could not be read (inconclusive compare result); failing closed` };
  }
  if (ahead === 0) {
    return { ok: false, reason: `declared second parent ${declaration.secondParent.slice(0, 12)} contributes no distinct history outside first parent ${baseTip.slice(0, 12)}` };
  }
  if (!["ahead", "diverged"].includes(compared.status)) {
    return { ok: false, reason: `distinct history from declared second parent ${declaration.secondParent.slice(0, 12)} outside ${baseTip.slice(0, 12)} has contradictory compare status ${compared.status} with ahead_by ${ahead}; failing closed` };
  }
  return { ok: true, count: ahead };
};

/** Recheck live refs, release ancestry and positive distinct second-parent history before publishing a sync decision. */
export const recheckHistorySyncAtPublish = async (
  input: HistorySyncRecheckInput,
): Promise<{ ok: true } | { ok: false; reason: string; transient?: boolean }> => {
  const { baseRef, baseTip, declaration, request, readJson: readResponse } = input;
  if (!declaration) return { ok: false, reason: "history sync declaration is missing at publish" };
  try {
    const latest = await readResponse<{ commit?: { sha?: string } }>(
      await request(`branches/${branchPath(baseRef)}`),
      `branch ${baseRef} (pre-publish)`,
    );
    const tip = latest?.commit?.sha;
    if (!tip || !/^[0-9a-f]{40}$/.test(tip)) {
      return { ok: false, reason: `live target branch ${baseRef} has no readable tip` };
    }
    if (tip !== baseTip) {
      return { ok: false, reason: `live target tip moved from ${baseTip.slice(0, 12)} to ${tip.slice(0, 12)}` };
    }
    const proof = await readHistorySyncReleaseProof(declaration, request, readResponse);
    if (!proof.secondParentIsAncestor) {
      return { ok: false, reason: `declared second parent ${declaration.secondParent.slice(0, 12)} is no longer an ancestor of ${declaration.releaseBranch}` };
    }
    const distinct = await readSecondParentDistinctHistory(baseTip, declaration, request, readResponse);
    if (!distinct.ok) return distinct;
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: `history sync recheck could not read evidence: ${error instanceof Error ? error.message : String(error)}`,
      transient: error instanceof TransientEvidenceReadError,
    };
  }
};

export async function main(env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const args = process.argv.slice(2);
  const argValue = (name: string): string | undefined => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const rulesPath = argValue("--rules") ?? env.MERGE_EVIDENCE_RULES ?? ".github/merge-evidence-rules.json";
  const rules = JSON.parse(readFileSync(rulesPath, "utf8")) as MergeEvidenceRules;
  const token = env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is required");
  const repository = env.GITHUB_REPOSITORY || rules.repository;
  if (repository !== rules.repository) throw new Error(`repository ${repository} does not match vendored rules ${rules.repository}`);

  const apiBase = env.GITHUB_API_URL ?? "https://api.github.com";
  const rawRequest = prPolicyRequest(repository, token, apiBase);
  const readRequest: Request = path => readGitHubResponse(path.split("?")[0]!, () => rawRequest(path));
  const request: Request = (path, method, body) => method && method !== "GET"
    ? rawRequest(path, method, body)
    : retryEvidenceRead(() => readRequest(path));
  const prArg = Number(argValue("--pr"));
  const targets: { pr: number; pull?: Pull }[] = [];
  if (Number.isSafeInteger(prArg) && prArg >= 1) {
    targets.push({ pr: prArg });
  } else {
    const eventName = env.GITHUB_EVENT_NAME ?? "";
    const payload = env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")) : null;
    if (eventName === "workflow_run") {
      const resolved = await resolvePrPolicyTargets<Pull & SignalPull>(request, payload, repository, { allowReview: true, allowCi: true });
      if (!resolved.length) {
        console.log("merge-evidence: signal does not identify a current pull request");
        return 0;
      }
      for (const entry of resolved) targets.push({ pr: entry.number, pull: entry });
    } else {
      const fromEvent = prNumberFromEvent(eventName, payload);
      if (fromEvent === null) {
        console.error(`merge-evidence: no pull request in ${eventName || "the event"}`);
        return 2;
      }
      targets.push({ pr: fromEvent });
    }
  }

  const runUrl = env.GITHUB_SERVER_URL && env.GITHUB_RUN_ID
    ? `${env.GITHUB_SERVER_URL}/${repository}/actions/runs/${env.GITHUB_RUN_ID}`
    : undefined;

  for (const target of targets) {
    const pr = target.pr;
    let pull = target.pull;
    if (!pull) {
      const pullResponse = await request(`pulls/${pr}`);
      if (pullResponse.status === 404) throw new Error(`PR #${pr} not found in ${repository}`);
      pull = await readJson<Pull>(pullResponse, `pull #${pr}`);
    }
    const head = pull.head.sha;
    const baseSha = pull.base.sha;
    const readBaseFile = async (filePath: string): Promise<string | null> => {
      const encoded = filePath.split("/").map(encodeURIComponent).join("/");
      const response = await request(`contents/${encoded}?ref=${encodeURIComponent(baseSha)}`);
      if (response.status === 404) return null;
      const data = await readJson<{ content?: unknown; encoding?: unknown }>(response, `contents ${filePath} at ${baseSha.slice(0, 12)}`);
      if (typeof data.content !== "string") throw new Error(`contents ${filePath} returned no content`);
      return Buffer.from(data.content, data.encoding === "base64" ? "base64" : "utf8").toString("utf8");
    };

    const refuseReadError = async (error: unknown): Promise<never> => {
      const reason = error instanceof Error ? error.message : String(error);
      const response = await request(`statuses/${head}`, "POST", {
        state: "error",
        context: "merge-evidence",
        description: statusDescription(false, [`evidence read failed: ${reason}`]),
        ...(runUrl ? { target_url: runUrl } : {}),
      });
      if (!response.ok) throw new Error(`${reason}; POST statuses/${head} returned ${response.status}`);
      throw error;
    };

    let result: EvidenceResult;
    try {
      const outsidePr = isOutsideContributor(pull);
      const settled = await Promise.allSettled([
        list<Commit>(request, `pulls/${pr}/commits`),
        retryEvidenceRead(() => listCommentsGraphQL(repository, token, pr, apiBase)),
        list<Review>(request, `pulls/${pr}/reviews`),
        list<{ filename: string; previous_filename?: string }>(request, `pulls/${pr}/files`),
        request(`branches/${branchPath(pull.base.ref)}`).then(res => readJson<{ commit: { sha: string } }>(res, `branch ${pull.base.ref}`)),
        resolveThemeCorePaths(readBaseFile),
        listOpenPulls(request),
        outsidePr
          ? request(`actions/workflows/ci.yml/runs?head_sha=${head}&per_page=100`).then(async res => {
            const data = await readJson<{ workflow_runs?: RunInfo[] }>(res, `ci runs at ${head.slice(0, 12)}`);
            if (!Array.isArray(data.workflow_runs)) throw new Error(`ci runs at ${head.slice(0, 12)} did not return a workflow_runs array`);
            return data.workflow_runs;
          })
          : Promise.resolve<RunInfo[]>([]),
        readClaimedIssues(readRequest, pull, repository),
      ]);
      for (const outcome of settled) {
        if (outcome.status === "rejected") throw outcome.reason;
      }
      const [commits, comments, reviews, files, branch, extraCorePaths, openPulls, headRuns, issueClaims] = [
        (settled[0] as PromiseFulfilledResult<Commit[]>).value,
        (settled[1] as PromiseFulfilledResult<Comment[]>).value,
        (settled[2] as PromiseFulfilledResult<Review[]>).value,
        (settled[3] as PromiseFulfilledResult<{ filename: string; previous_filename?: string; status?: string }[]>).value,
        (settled[4] as PromiseFulfilledResult<{ commit: { sha: string } }>).value,
        (settled[5] as PromiseFulfilledResult<string[]>).value,
        (settled[6] as PromiseFulfilledResult<OpenPullHead[]>).value,
        (settled[7] as PromiseFulfilledResult<RunInfo[]>).value,
        (settled[8] as PromiseFulfilledResult<{ claimedIssues: Set<number>; confirmedIssues: Set<number> }>).value,
      ];
      const { claimedIssues, confirmedIssues } = issueClaims;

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

      let historySync: EvidenceInput["historySync"];
      const mentionsSync = /history[- ]?(?:only )?sync|merge\s+-s\s+ours/i.test(pull.body ?? "");
      if (pull.base.ref === "next" && !outsidePr && mentionsSync) {
        const gitAuthEnv: NodeJS.ProcessEnv = token
          ? {
              GIT_CONFIG_COUNT: "1",
              GIT_CONFIG_KEY_0: "http.https://github.com/.extraHeader",
              GIT_CONFIG_VALUE_0: `Authorization: Bearer ${token}`,
            }
          : {};
        const replay = await replayHistorySyncInGitRepo({
          source: `https://github.com/${repository}.git`,
          head,
          fetchRefs: [`refs/heads/${pull.base.ref}`, `refs/pull/${pr}/head`],
          env: gitAuthEnv,
        });
        let releaseProof: HistorySyncReleaseProof | undefined;
        const declarationResult = parseHistorySyncDeclaration(pull.body);
        if (declarationResult.ok) {
          try {
            releaseProof = await readHistorySyncReleaseProof(declarationResult.declaration, request, readJson);
          } catch (error) {
            if (error instanceof TransientEvidenceReadError) throw error;
            // Incomplete release data cannot prove the ancestry requirement.
            releaseProof = undefined;
          }
        }
        historySync = { replay, ...(releaseProof ? { releaseProof } : {}) };
      }

      const openPullsWithRefs = await attachOutsideClosingReferences(pull, openPulls, confirmedIssues, repository, token, apiBase);

      result = await verifyEvidence({
        rules,
        head,
        pull,
        branchTip: branch.commit.sha,
        changedFiles,
        historySync,
        fileCount: files.length,
        extraCorePaths,
        openPulls: openPullsWithRefs,
        claimedIssues,
        confirmedIssues,
        headRuns,
        commits,
        comments,
        reviews,
        compare: async (base, h) => {
          const response = await readRequest(`compare/${base}...${h}`);
          if (response.status === 404) return null;
          return await readJson<CompareInfo>(response, `compare ${base.slice(0, 8)}...${h.slice(0, 8)}`);
        },
        run: async id => {
          const response = await readRequest(`actions/runs/${id}`);
          if (response.status === 404) return null;
          return await readJson<RunInfo>(response, `run ${id}`);
        },
        runJobs: id => listRunJobs(readRequest, id),
        readCarriedPull: number => readCarriedPullEvidence(readRequest, number),
        readReleasePull: number => readReleasePullSource(readRequest, number),
        readReleaseAssociations: sha => collectReleasePages<ReleasePullSource, ReleasePullSource[]>(
          readRequest, `commits/${sha}/pulls`, page => page,
        ),
        readReleaseFiles: sha => readReleaseCommitFiles(readRequest, sha),
        readReleaseHistory: (base, h) => readReleaseHistory(readRequest, base, h),
        removedFiles,
        readPackageJson: async ref => {
          const label = `package.json at ${ref.slice(0, 12)}`;
          const response = await readRequest(`contents/package.json?ref=${encodeURIComponent(ref)}`);
          if (response.status === 404) return null;
          if (!response.ok) throw new Error(`${label} returned ${response.status}`);
          let parsed: unknown;
          try {
            const payload = await response.json() as { content?: string; encoding?: string } | null;
            if (payload?.encoding !== "base64" || typeof payload.content !== "string") {
              throw new InvalidPackageEvidence(`${label} is missing base64 file contents`);
            }
            const encoded = payload.content.replace(/\s+/g, "");
            const decoded = Buffer.from(encoded, "base64");
            if (decoded.toString("base64") !== encoded) throw new InvalidPackageEvidence(`${label} has invalid base64`);
            parsed = JSON.parse(decoded.toString("utf8")) as unknown;
          } catch (error) {
            if (error instanceof SyntaxError) throw new InvalidPackageEvidence(`${label} has invalid JSON`);
            throw error;
          }
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new InvalidPackageEvidence(`${label} is not a JSON object`);
          }
          return parsed as Record<string, unknown>;
        },
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (!(error instanceof TransientEvidenceReadError)) return await refuseReadError(error);
      result = withUnavailableEvidence(undefined, `GitHub evidence could not be read: ${reason}`);
    }

    let latestPull: Pull | undefined;
    try {
      latestPull = await readJson<Pull>(await request(`pulls/${pr}`), `pull #${pr} (pre-publish)`);
      if (!/^[0-9a-f]{40}$/.test(latestPull?.head?.sha ?? "")) throw new Error("live pull request head is invalid");
    } catch (error) {
      latestPull = undefined;
      const reason = error instanceof Error ? error.message : String(error);
      if (!(error instanceof TransientEvidenceReadError)) return await refuseReadError(error);
      result = withUnavailableEvidence(result, `GitHub pull request could not be read before publishing: ${reason}`);
    }
    if (latestPull && latestPull.head.sha !== head) {
      console.log(`merge-evidence: PR #${pr} head moved from ${head} to ${latestPull.head.sha}; skipping status publish`);
      continue;
    }
    if (pull.updated_at && latestPull?.updated_at && latestPull.updated_at !== pull.updated_at) {
      console.log(`merge-evidence: PR #${pr} updated_at advanced from ${pull.updated_at} to ${latestPull.updated_at}; skipping stale status publish`);
      continue;
    }
    if (result.ok && result.historySync?.historyOnly) {
      const recheck = await recheckHistorySyncAtPublish({
        baseRef: pull.base.ref,
        baseTip: result.historySync.baseTip,
        declaration: result.historySync.declaration,
        request,
        readJson,
      });
      result = historySyncRecheckOutcome(result, recheck);
    }

    const behindText = result.behindBy === null ? "unavailable" : `${result.behindBy} commit(s)`;
    if (result.ok) {
      console.log(`merge-evidence: pass PR #${pr} head ${head} lane ${result.lane} signatures ${result.reviewerLabs.join(", ")}${result.fullCi.length ? ` full-ci ${result.fullCi.join(", ")}` : ""} (behind base ${behindText}, information only)`);
    } else if (result.pending) {
      console.log(`merge-evidence: pending PR #${pr} head ${head}`);
      for (const gap of result.missing) console.log(`- ${gap}`);
    } else {
      console.log(`merge-evidence: fail PR #${pr} head ${head}`);
      for (const gap of result.gaps) console.log(`- ${gap}`);
    }

    if (env.GITHUB_STEP_SUMMARY) {
      const outcome = result.ok ? "pass" : (result.pending ? "pending" : "fail");
      const lines = [
        "## Merge evidence",
        "",
        `- **Result:** ${outcome}`,
        `- **PR:** #${pr}`,
        `- **Head:** ${head}`,
        `- **Lane:** ${result.lane ?? "unknown"}`,
        `- **Author lab(s):** ${result.authorLabs.join(", ") || "unknown"}`,
        `- **Reviewer labs:** ${result.reviewerLabs.join(", ") || "none"}`,
        `- **Named full CI:** ${result.fullCi.join(", ") || "none"}`,
        `- **Behind base:** ${result.behindBy === null ? "unavailable" : `${result.behindBy} commit(s) (information only)`}`,
        "",
        result.ok
          ? "Every merge evidence check passed."
          : result.pending
            ? "### Waiting for\n"
            : "### Gaps\n",
        ...(result.ok ? [] : (result.pending ? result.missing : result.gaps).map(gap => `- ${gap}`)),
        "",
      ];
      await Bun.write(env.GITHUB_STEP_SUMMARY, lines.join("\n"));
    }

    const status = mergeEvidenceStatus(result);
    const statusResponse = await request(`statuses/${head}`, "POST", {
      state: status.state,
      context: "merge-evidence",
      description: status.description,
      ...(runUrl ? { target_url: runUrl } : {}),
    });
    if (!statusResponse.ok) {
      const body = await statusResponse.text();
      throw new Error(`POST statuses/${head} returned ${statusResponse.status}: ${body.slice(0, 200)}${result.pending ? `; ${result.missing.join("; ")}` : ""}`);
    }
  }
  return 0;
}

if (import.meta.main) {
  main().then(code => process.exit(code)).catch(error => {
    console.error(`merge-evidence: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  });
}
