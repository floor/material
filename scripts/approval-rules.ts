// No release will ever publish on green alone: route-a stays an assistant for
// good, answers "complete" or lists what is missing with reason codes, and
// nothing in this module or its callers may merge or publish by itself.
// Pure approval decisions shared by merge-evidence, release-on-merge and the
// external review lane. No network, filesystem, clock or writes belong here.
import { formatCheckCommand, normalizeExpectedCommand } from "./ci-check-plan";
import { GROUPS, selectionRequiresFullGroups } from "./ci-checks";
import { PACKAGE_CHECKS } from "./package-job-checks";
import {
  checkPublishJobs,
  checkRequiredJobs,
  isIgnoredCiLabelRun,
  isOutsideContributor,
  isCopiedTeamCommit,
  isTeamCommit,
  isTeamLogin,
  matchesPullRequestRun,
  otherOpenPullsAtHead,
  readCommitAgentTrailer,
  type JobSummary,
  type OpenPullHead,
} from "./main-ci-proof";
import { noBrowserUnitsResult, type BrowserGatePlan } from "./gate-browser-plan";
import type { BrowserSpec } from "./browser-check-command";
import {
  attributeHistoryOnlySync,
  parseHistorySyncDeclaration,
  type HistorySyncReplay,
  type HistorySyncReleaseProof,
} from "./history-sync";

export const APPROVAL_SNAPSHOT_FORMAT = "material-approval-snapshot-v1";
export const APPROVAL_RESULT_FORMAT = "material-approval-result-v1";
export type PackageScripts = Readonly<Record<string, string>>;
export const packageScripts = (pkg: Record<string, unknown> | null): PackageScripts | undefined => {
  const scripts = pkg?.scripts;
  if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) return undefined;
  if (!Object.values(scripts).every(script => typeof script === "string")) return undefined;
  return scripts as PackageScripts;
};
export const isDirectCheckFile = (file: string): boolean =>
  file.startsWith("browser-checks/") || file.startsWith("scripts/check-");

const SHA_RE = /^[0-9a-f]{40}$/;
const DEFAULT_TEAM_LOGINS: readonly string[] = ["floor", "drjonze"];
const CI_WORKFLOW_NAME = "CI";
const CI_WORKFLOW_PATH = ".github/workflows/ci.yml";
export type { JobSummary };


export type GateKind = "repro" | "static" | "tests" | "build" | "package" | "browser" | "extra";


export interface GuardJob {
  check: string;
  command: string;
  engine: string | null;
  engines?: readonly string[];
  specs?: BrowserSpec[];
}
export interface GuardComparisonRef {
  base: string;
  branch: string;
  head: string;
}
export interface FullCiVerification {
  ok: boolean;
  reason?: string;
}
export type FullCiChecker = (runId: string, head: string) => FullCiVerification;
export interface VerifyGateLogOptions {
  requireFullGroups?: boolean;
  comparison?: GuardComparisonRef;
  fullCiCheck?: FullCiChecker;
  browserPlan?: BrowserGatePlan;
  changedFiles?: readonly string[];
  extraCorePaths?: readonly string[];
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
const FULL_CI_NA_RE = /^n\/a:\s*covered by Full CI (\d{8,})$/;
export const NO_PLAYWRIGHT_UNITS = "n/a: no Playwright units for ";
const FULL_BUN_TEST_NA_RE = /^n\/a:\s*covered by full bun test\b/i;
export const BASE_BOUND_BROWSER_CHECKS: ReadonlySet<string> = new Set([
  "matrix:check",
  "bottom-app-bar-toolbar:check",
]);
const BUN_TEST_SUBSET_RE = /^bun test --isolate(?:\s+(?!-)[A-Za-z0-9_./-]+)+$/;
export function isBunTestSubset(command: string): boolean {
  return BUN_TEST_SUBSET_RE.test(command) && !command.includes("test/benchmarks/");
}
export function gateOfJob(job: Pick<GuardJob, "check" | "engine" | "engines">): GateKind {
  if (job.engine !== null || (job.engines && job.engines.length > 0)) return "browser";
  if (job.check === "build") return "build";
  if (job.check.startsWith("bun test")) return "tests";
  if (PACKAGE_CHECKS.has(job.check)) return "package";
  return "static";
}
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
      for (const engine of targetEngines) out.push({ check, command, engine });
    }
  }
  return out;
}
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


const KNOWN_LAB_MODELS: ReadonlyArray<readonly [string, RegExp]> = [
  ["anthropic", /^(claude|anthropic)(?![a-z0-9_])/i],
  ["google", /^(gemini|google)(?![a-z0-9_])/i],
  ["deepseek", /^deepseek(?![a-z0-9_])/i],
  ["zhipu", /^(glm|zhipu|zhipuai)(?![a-z0-9_])/i],
  ["xai", /^(grok|xai)(?![a-z0-9_])/i],
  ["mistral", /^(mistral|devstral|codestral)(?![a-z0-9_])/i],
  ["moonshot", /^(kimi|moonshot)(?![a-z0-9_])/i],
  ["openai", /^(gpt|codex|openai|o[134]|sol|astra)(?![a-z0-9_])/i],
];

const LAB_MENTION_PATTERNS: ReadonlyArray<readonly [string, RegExp]> = [
  ["anthropic", /claude|anthropic/i],
  ["google", /gemini|google/i],
  ["deepseek", /deepseek/i],
  ["zhipu", /glm|zhipu|zhipuai/i],
  ["xai", /grok|(?<![a-z0-9])xai(?![a-z0-9])/i],
  ["mistral", /mistral|devstral|codestral/i],
  ["moonshot", /kimi|moonshot/i],
  ["openai", /gpt|codex|openai|astra|(?<![a-z0-9])(?:o[134]|sol)(?![a-z0-9])/i],
];

export function mentionedModelLabs(model: string): string[] {
  return LAB_MENTION_PATTERNS.filter(([, pattern]) => pattern.test(model)).map(([lab]) => lab);
}

/**
 * Resolve a model label to its lab only when it starts with a known model
 * family and mentions no second lab (ambiguous labels like "Claude Gemini" are
 * rejected).
 */
export function detectLab(model: string): string | null {
  const trimmed = model.trim();
  if (!trimmed) return null;
  const mentioned = mentionedModelLabs(trimmed);
  if (mentioned.length !== 1) return null;
  const prefixMatch = KNOWN_LAB_MODELS.find(([, re]) => re.test(trimmed));
  if (!prefixMatch || prefixMatch[0] !== mentioned[0]) return null;
  return prefixMatch[0];
}

const CHERRY_PICK_TRAILER = /^\(cherry picked from commit [0-9a-f]{40}\)$/;

/**
 * Parse the commit's terminal `Agent: <model> · <role>` trailer. Trailing git
 * cherry-pick `-x` trailers are ignored, then only the last non-empty line is
 * accepted, so quoted `Agent:` lines in the commit body never count.
 */
export function parseCommitAuthorLab(message: string): { model: string; lab: string } | null {
  const lines = message.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  while (lines.length > 0 && CHERRY_PICK_TRAILER.test(lines[lines.length - 1]!)) lines.pop();
  if (lines.length === 0) return null;
  const lastLine = lines[lines.length - 1]!;
  const m = /^Agent:\s*(.+?)\s*·\s*[a-z0-9-]+$/i.exec(lastLine);
  if (!m) return null;
  const model = m[1]!.trim();
  const lab = detectLab(model);
  return lab ? { model, lab } : null;
}

export interface IssueComment {
  id: number;
  body: string | null;
  user: { login: string } | null;
}

export const RELEASE_BOT_LAB = "github-actions";
export const RELEASE_BOT_LOGIN = "github-actions[bot]";
export const RELEASE_PR_BRANCH_RE = /^release\/\d+\.\d+\.\d+$/;
export const RELEASE_BOT_BRANCH_RE = /^(?:release\/\d+\.\d+\.\d+|forward-merge\/v\d+\.\d+\.\d+)$/;

export interface RepoCommit {
  sha?: string;
  author?: { login?: string; type?: string } | null;
  committer?: { login?: string; type?: string } | null;
  commit?: {
    message?: string;
    verification?: { verified?: boolean; reason?: string; signature?: string | null } | null;
  } | null;
}

/**
 * A commit on a release-bot branch (`release/X.Y.Z` or `forward-merge/vX.Y.Z`)
 * is proven to be GitHub Actions' own commit only when GitHub's REST commit
 * endpoint reports:
 * - `author.login === "github-actions[bot]"` and `author.type === "Bot"`
 * - `committer` is either GitHub's API signing committer (`web-flow`, per
 *   https://docs.github.com/en/authentication/managing-commit-signature-verification/about-commit-signature-verification)
 *   or `github-actions[bot]` (`type === "Bot"`), never a human committer signing
 *   with the bot's author email
 * - `verification.verified === true`, `verification.reason === "valid"`, and a
 *   non-empty `verification.signature`.
 */
export function isVerifiedReleaseBotCommit(
  commit: RepoCommit | null | undefined,
  headRef: string | undefined,
  branchPattern: RegExp = RELEASE_BOT_BRANCH_RE,
): boolean {
  if (!commit || !headRef || !branchPattern.test(headRef)) return false;
  if (commit.author?.login !== RELEASE_BOT_LOGIN || commit.author?.type !== "Bot") return false;
  const committerOk =
    commit.committer?.login === "web-flow" ||
    (commit.committer?.login === RELEASE_BOT_LOGIN && commit.committer?.type === "Bot");
  if (!committerOk) return false;
  const verification = commit.commit?.verification;
  return verification?.verified === true &&
    verification.reason === "valid" &&
    typeof verification.signature === "string" &&
    verification.signature.trim().length > 0;
}

export function isProvenReleaseBotHead(commit: RepoCommit | null | undefined, headRef: string | undefined): boolean {
  return isVerifiedReleaseBotCommit(commit, headRef, RELEASE_PR_BRANCH_RE);
}

/**
 * Verify a cross-lab `Approve at <exactHeadSha>` comment from a hard-coded team
 * login (`floor`, `drjonze`). Comments are scanned in chronological order: a
 * later team `Changes requested at <exactHeadSha>` supersedes any earlier
 * approval at that SHA.
 * Team members share a GitHub account. We accept the signed comment as proof
 * of the reviewer's lab because GitHub authenticates only the shared login.
 * A release-bot-authored head (`github-actions`) requires two distinct reviewer
 * labs; human-authored heads require one distinct reviewer lab.
 */
export function verifyCrossLabSign(
  comments: readonly IssueComment[],
  exactHeadSha: string,
  authorLab: string | readonly string[],
  teamLogins: readonly string[],
): { ok: true; commentId: number; login: string; reviewerLab: string; model: string } | { ok: false; reason: string } {
  if (!SHA_RE.test(exactHeadSha)) return { ok: false, reason: "invalid head SHA" };
  const allowed = new Set(teamLogins.map((l) => l.trim()).filter(Boolean));
  if (allowed.size === 0) return { ok: false, reason: "team login allowlist is empty" };
  const authorLabs = new Set((typeof authorLab === "string" ? [authorLab] : authorLab).map((l) => l.trim()).filter(Boolean));
  if (authorLabs.size === 0) return { ok: false, reason: "no author lab" };
  const authorLabel = [...authorLabs].join(", ");
  const requiredDistinctLabs = authorLabs.has(RELEASE_BOT_LAB) ? 2 : 1;

  const approvePrefix = new RegExp(`^Approve at ${exactHeadSha}(?:[\\s.,;:()\\n]|$)`);
  const changesPrefix = new RegExp(`^Changes requested at ${exactHeadSha}(?:[\\s.,;:()\\n]|$)`);

  let activeApproval: { commentId: number; login: string; reviewerLab: string; model: string } | null = null;
  const approvalsByLab = new Map<string, { commentId: number; login: string; reviewerLab: string; model: string }>();
  let lastReject = `no Approve at ${exactHeadSha} comment from team logins (${[...allowed].join(", ")})`;

  for (const comment of comments) {
    const login = comment.user?.login ?? "";
    const body = (comment.body ?? "").trim();

    if (changesPrefix.test(body)) {
      if (allowed.has(login)) {
        activeApproval = null;
        approvalsByLab.clear();
        lastReject = `approval at ${exactHeadSha} superseded by Changes requested comment ${comment.id} (${login})`;
      }
      continue;
    }

    if (!approvePrefix.test(body)) continue;
    if (!allowed.has(login)) {
      lastReject = `Approve comment ${comment.id} by non-team login "${login}" ignored`;
      continue;
    }
    const lines = body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const lastLine = lines[lines.length - 1] ?? "";
    const agentMatch = /^\*\*Agent:\*\*\s*(.+?)\s*·\s*[a-z0-9-]+$/i.exec(lastLine);
    if (!agentMatch) {
      lastReject = `Approve comment ${comment.id} lacks exact terminal **Agent:** <model> · <role> trailer`;
      continue;
    }
    const model = agentMatch[1]!.trim();
    const reviewerLab = detectLab(model);
    if (!reviewerLab) {
      lastReject = `Approve comment ${comment.id} names unknown or ambiguous lab model "${model}"`;
      continue;
    }
    if (authorLabs.has(reviewerLab)) {
      lastReject = authorLabs.size === 1
        ? `Approve comment ${comment.id} is same-lab (${reviewerLab} === ${authorLabel})`
        : `Approve comment ${comment.id} is same-lab (${reviewerLab} is one of the author labs: ${authorLabel})`;
      continue;
    }
    activeApproval = { commentId: comment.id, login, reviewerLab, model };
    approvalsByLab.set(reviewerLab, activeApproval);
  }

  if (activeApproval && approvalsByLab.size >= requiredDistinctLabs) return { ok: true, ...activeApproval };
  if (approvalsByLab.size > 0 && approvalsByLab.size < requiredDistinctLabs) {
    return {
      ok: false,
      reason: `release-bot head requires ${requiredDistinctLabs} distinct reviewer labs, have ${approvalsByLab.size} (${[...approvalsByLab.keys()].sort().join(", ")})`,
    };
  }
  return { ok: false, reason: lastReject };
}


export interface GateLogRules {
  marker?: string;
  header?: string;
  head?: string;
  next?: string;
  lane?: string;
  engines?: string;
  size?: string;
  result?: string;
  total?: string;
  row?: string;
  signature?: string;
  fullCi?: string;
}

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
    author?: { name?: string | null } | null;
    committer?: { name?: string | null } | null;
    tree?: { sha?: string } | null;
    verification?: { verified?: boolean; reason?: string; signature?: string | null } | null;
  };
}

export interface CarriedPullEvidence {
  pull: Pick<Pull, "number" | "user" | "author_association" | "commits"> & { base?: { repo?: { full_name?: string } | null } | null };
  commits: readonly { sha: string }[];
}

export interface ReleasePullSource {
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

export interface ReleaseCommitFile {
  filename: string;
  previous_filename?: string;
  status?: string;
  sha?: string;
  additions?: number;
  deletions?: number;
  patch?: string;
}

export interface ReleaseSourceEvidence {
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

export function reviewerAgent(body: string): string | undefined {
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

export function reviewerLabOf(agentText: string, rules: MergeEvidenceRules): string | null {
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

function mentionedRuleLabs(text: string, rules: MergeEvidenceRules): string[] {
  const found = new Set<string>();
  const escape = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const [lab, entry] of Object.entries(rules.labs)) {
    const terms = [lab, ...(entry.models ?? [])].filter(term => typeof term === "string" && term.length > 0);
    if (terms.some(term => new RegExp(`(?<![a-z0-9_])${escape(term)}(?![a-z0-9_])`, "i").test(text))) found.add(lab);
  }
  for (const lab of mentionedModelLabs(text)) {
    if (Object.prototype.hasOwnProperty.call(rules.labs, lab)) found.add(lab);
  }
  return [...found];
}

/** Labs a contributor names on their Agent or Co-authored-by lines, even when the Agent line is not a valid trailer. */
export function contributorLineLabs(message: string | null | undefined, rules: MergeEvidenceRules): string[] {
  const found = new Set<string>();
  for (const line of (message ?? "").split(/\r?\n/)) {
    const match = /^\s*(Agent|Co-authored-by)\s*:\s*(.+)$/i.exec(line);
    if (!match) continue;
    const value = match[2]!.trim();
    const candidate = match[1]!.toLowerCase() === "agent" ? value.split("·", 1)[0]!.trim() : value;
    if (!candidate) continue;
    const lab = labOf(candidate, rules);
    if (lab) found.add(lab);
    for (const mentioned of mentionedRuleLabs(candidate, rules)) found.add(mentioned);
  }
  return [...found];
}

function hasVerifiedOutsideAuthor(commit: Commit): boolean {
  const login = commit.author?.login;
  if (typeof login !== "string" || !login.trim()) return false;
  if (commit.author?.type !== undefined && commit.author.type !== "User") return false;
  if (isTeamLogin(login)) return false;
  return !isTeamCommit(commit);
}

/** Branches the release workflow opens: forward-merge and release PRs. */
export const RELEASE_BOT_BRANCH = RELEASE_BOT_BRANCH_RE;
export const FORWARD_MERGE_BRANCH = /^forward-merge\/v(\d+\.\d+\.\d+)$/;

export const isReleaseBotPr = (pull: Pull, repository: string): boolean =>
  pull.user?.login === RELEASE_BOT_LOGIN &&
  Boolean(pull.head.ref && RELEASE_BOT_BRANCH.test(pull.head.ref)) &&
  pull.head.repo?.full_name === repository;

/** Labs named by terminal Agent trailers, in commit order. */
export const authorLabs = (commits: Commit[], rules: MergeEvidenceRules, headRef?: string, includeMerges = true): string[] => {
  const labs: string[] = [];
  for (const commit of commits) {
    if (!includeMerges && (commit.parents?.length ?? 0) > 1) continue;
    if (isVerifiedReleaseBotCommit(commit, headRef)) continue;
    if (isCopiedTeamCommit(commit)) continue;
    const model = readCommitAgentTrailer(commit.commit?.message);
    if (!model) continue;
    const lab = labOf(model, rules);
    if (lab && !labs.includes(lab)) labs.push(lab);
  }
  return labs;
};

type CommitTrailerRefusalCode = "commit.agent-unknown" | "commit.agent-missing" | "commit.team-copy";
type CommitTrailerMissingCode =
  | "carried.number"
  | "carried.base-repo"
  | "carried.reader-missing"
  | "carried.read"
  | "carried.incomplete";

export interface CommitTrailerAnalysis {
  labs: string[];
  unattributedCommits: number;
  hasCarriedOutsideCommit: boolean;
  /** At least one commit is by an outside contributor (any Agent line or none). */
  hasOutsideCommit: boolean;
  /** An outside contributor's unknown or missing trailer means lab unknown. */
  outsideUnknownLab: boolean;
  notes: string[];
  missing: { code: CommitTrailerMissingCode; message: string }[];
  refusals: { code: CommitTrailerRefusalCode; message: string }[];
}

export interface CommitTrailerAnalysisOptions {
  rules: MergeEvidenceRules;
  headRef?: string;
  outsidePr: boolean;
  carriedNumbers: ReadonlySet<number>;
  carriedPulls: Readonly<Record<string, CarriedPullEvidence | null>>;
  carriedPullErrors?: Readonly<Record<string, string>>;
  hasCarriedPullReader: boolean;
}

/** Commits named by git cherry-pick -x lines in a commit message. */
export function cherryPickSources(message: string | null | undefined): string[] {
  const sources: string[] = [];
  for (const match of (message ?? "").matchAll(/^\(cherry picked from commit ([0-9a-f]{40})\)\s*$/gm)) {
    sources.push(match[1]!);
  }
  return sources;
}

/**
 * Shared author-trailer rule for merge-evidence, lane and three-lab-review. An
 * outside contributor's unrecognized or non-terminal Agent trailer, or none,
 * is lab unknown and never refuses in an outside PR, or in our PR only when
 * the exact sha (or a cherry-pick line naming it) is in an outside Carries #N
 * pull request and its author is verified as outside; otherwise it refuses.
 * Labs named on a non-team commit's Agent or Co-authored-by lines are added to
 * labs so they cannot approve. Our own commits, including merge commits (apart
 * from verified release-bot commits), keep the strict refusal for unknown or
 * missing terminals and do not raise the outside floor unless carried.
 */
export function analyzeCommitTrailers(
  commits: readonly Commit[],
  options: CommitTrailerAnalysisOptions,
): CommitTrailerAnalysis {
  const labs: string[] = [];
  const notes: string[] = [];
  const missing: CommitTrailerAnalysis["missing"] = [];
  const seenMissing = new Set<string>();
  const pushMissing = (code: CommitTrailerMissingCode, message: string) => {
    const key = `${code}\0${message}`;
    if (seenMissing.has(key)) return;
    seenMissing.add(key);
    missing.push({ code, message });
  };
  const refusals: CommitTrailerAnalysis["refusals"] = [];
  let unattributedCommits = 0;
  let hasCarriedOutsideCommit = false;
  let hasOutsideCommit = options.outsidePr;
  let outsideUnknownLab = false;
  const pushLab = (lab: string) => { if (!labs.includes(lab)) labs.push(lab); };
  const inspectCarriedSha = (sha: string): { matched: boolean; unreadable: CommitTrailerAnalysis["missing"] } => {
    const unreadable: CommitTrailerAnalysis["missing"] = [];
    if (options.carriedNumbers.size === 0) return { matched: false, unreadable };
    if (!options.hasCarriedPullReader) {
      for (const number of options.carriedNumbers) {
        unreadable.push({
          code: "carried.reader-missing",
          message: `carried PR #${number} (pulls/${number}) could not be read: carried PR reader missing`,
        });
      }
      return { matched: false, unreadable };
    }
    const carriedPullErrors = options.carriedPullErrors ?? {};
    let matched = false;
    for (const number of options.carriedNumbers) {
      const readError = carriedPullErrors[String(number)];
      if (readError) {
        unreadable.push({
          code: "carried.read",
          message: readError.includes(`pulls/${number}`)
            ? readError
            : `carried PR #${number} (pulls/${number}) could not be read: ${readError}`,
        });
        continue;
      }
      const carried = options.carriedPulls[String(number)] ?? null;
      if (!carried) continue;
      if (carried.pull.number !== number) {
        unreadable.push({
          code: "carried.number",
          message: `carried PR #${number} (pulls/${number}) returned pull request #${String(carried.pull.number ?? "unknown")}`,
        });
        continue;
      }
      const baseRepo = carried.pull.base?.repo?.full_name;
      if (typeof baseRepo !== "string" || baseRepo.trim().length === 0) {
        unreadable.push({
          code: "carried.base-repo",
          message: `carried PR #${number} (pulls/${number}) is missing base repository metadata`,
        });
        continue;
      }
      if (baseRepo !== options.rules.repository) continue;
      if (!isOutsideContributor(carried.pull)) continue;
      const expectedCommits = carried.pull.commits;
      const truncatedWithoutCount = carried.commits.length >= PR_COMMITS_CAP && typeof expectedCommits !== "number";
      const shorterThanExpected = typeof expectedCommits === "number" && expectedCommits > carried.commits.length;
      if (truncatedWithoutCount || shorterThanExpected) {
        unreadable.push({
          code: "carried.incomplete",
          message: `carried PR #${number} (pulls/${number}/commits) commit list is incomplete (${carried.commits.length} of ${expectedCommits ?? carried.commits.length})`,
        });
        continue;
      }
      if (carried.commits.some(entry => entry.sha === sha)) matched = true;
    }
    return { matched, unreadable };
  };
  for (const commit of commits) {
    if (isVerifiedReleaseBotCommit(commit, options.headRef)) continue;
    const copiedTeamCommit = isCopiedTeamCommit(commit);
    const teamCommit = isTeamCommit(commit);
    const message = commit.commit?.message ?? "";
    const model = readCommitAgentTrailer(message);
    const recognizedLab = !copiedTeamCommit && model !== null ? labOf(model, options.rules) : null;
    const verifiedOutsideAuthor = hasVerifiedOutsideAuthor(commit);
    const contributorLabs = !teamCommit ? contributorLineLabs(message, options.rules) : [];
    // Team commits without a recognized Agent trailer always refuse and can never rely on carried
    // outside provenance. A copied team commit never counts as outside or as our valid signature.
    // Every other commit — including team commits with a recognized trailer — still checks carried
    // PRs so carrying a team-authored commit by SHA from an outside PR keeps the two-lab floor and
    // waits on unreadable carried evidence.
    const invalidTeamCommit = teamCommit && (copiedTeamCommit || recognizedLab === null);
    const directCarry = !options.outsidePr && !invalidTeamCommit
      ? inspectCarriedSha(commit.sha)
      : { matched: false, unreadable: [] as CommitTrailerAnalysis["missing"] };
    let cherryCarryMatched = false;
    const cherryUnreadable: CommitTrailerAnalysis["missing"] = [];
    if (!options.outsidePr && !invalidTeamCommit && !directCarry.matched) {
      for (const source of cherryPickSources(message)) {
        const check = inspectCarriedSha(source);
        if (check.matched) {
          cherryCarryMatched = true;
          break;
        }
        cherryUnreadable.push(...check.unreadable);
      }
    }
    if (directCarry.matched || cherryCarryMatched) {
      hasOutsideCommit = true;
    }
    for (const item of [...directCarry.unreadable, ...cherryUnreadable]) {
      pushMissing(item.code, item.message);
    }
    if (copiedTeamCommit) {
      unattributedCommits++;
      refusals.push({
        code: "commit.team-copy",
        message: `commit ${commit.sha.slice(0, 12)} copies a team commit with an outside GitHub login`,
      });
      continue;
    }
    if (model !== null) {
      if (recognizedLab) {
        pushLab(recognizedLab);
        for (const lab of contributorLabs) pushLab(lab);
        continue;
      }
      if (options.outsidePr && !teamCommit) {
        const note = `commit ${commit.sha.slice(0, 12)} has unrecognized Agent trailer ${JSON.stringify(model)} (lab unknown)`;
        notes.push(note);
        for (const lab of contributorLabs) pushLab(lab);
        outsideUnknownLab = true;
        continue;
      }
      if (!options.outsidePr && !teamCommit && directCarry.matched && verifiedOutsideAuthor) {
        const note = `carried commit ${commit.sha.slice(0, 12)} has unrecognized Agent trailer ${JSON.stringify(model)} (lab unknown; requires 2 distinct lab approvals)`;
        notes.push(note);
        for (const lab of contributorLabs) pushLab(lab);
        hasCarriedOutsideCommit = true;
        continue;
      }
      if (!options.outsidePr && !teamCommit && directCarry.unreadable.length > 0) {
        unattributedCommits++;
        continue;
      }
      unattributedCommits++;
      refusals.push({
        code: "commit.agent-unknown",
        message: `commit ${commit.sha.slice(0, 12)} has unrecognized Agent trailer ${JSON.stringify(model)}`,
      });
      continue;
    }
    const hasAgentLine = /^Agent:/im.test(commit.commit?.message ?? "");
    if (options.outsidePr && !teamCommit) {
      if (hasAgentLine) {
        notes.push(`commit ${commit.sha.slice(0, 12)} has an Agent line that is not a valid terminal trailer (lab unknown)`);
      }
      for (const lab of contributorLabs) pushLab(lab);
      outsideUnknownLab = true;
      continue;
    }
    if (!options.outsidePr && !teamCommit && directCarry.matched && verifiedOutsideAuthor) {
      if (hasAgentLine) {
        notes.push(`carried commit ${commit.sha.slice(0, 12)} has an Agent line that is not a valid terminal trailer (lab unknown; requires 2 distinct lab approvals)`);
      }
      for (const lab of contributorLabs) pushLab(lab);
      hasCarriedOutsideCommit = true;
      continue;
    }
    if (!options.outsidePr && !teamCommit && directCarry.unreadable.length > 0) {
      unattributedCommits++;
      continue;
    }
    unattributedCommits++;
    refusals.push({
      code: "commit.agent-missing",
      message: `commit ${commit.sha.slice(0, 12)} has no terminal Agent trailer`,
    });
  }
  return { labs, unattributedCommits, hasCarriedOutsideCommit, hasOutsideCommit, outsideUnknownLab, notes, missing, refusals };
}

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
export const commentVerdict = (body: string, head: string): "approve" | "changes" | "wrong-head" | null => {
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

export const PR_COMMITS_CAP = 250;
export const PR_FILES_CAP = 3000;

/** The gate's own files are always core, even if edited out of the vendored rules. */
export const GATE_CORE_PATHS: readonly string[] = [
  "scripts/approval-rules.ts",
  "scripts/lane-decision.ts",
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
export const trustedAuthor = (item: { author_association?: string }): boolean =>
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

const LANE_RANK: Record<string, number> = { fast: 1, core: 2 };
export const stricterLane = (derived: "fast" | "core", logged: "fast" | "core"): "fast" | "core" =>
  LANE_RANK[derived]! >= LANE_RANK[logged]! ? derived : logged;

export interface SignatureEvent {
  lab: string;
  verdict: "approve" | "changes" | "wrong-head";
  at: string;
  seq: number;
  id?: number;
}

export interface SignatureScan {
  events: SignatureEvent[];
  unknownLabSigners: string[];
}

export const signatureEvents = (comments: Comment[], reviews: Review[], rules: MergeEvidenceRules, head: string): SignatureScan => {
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
    events.push({ lab, verdict, at: comment.created_at ?? "", seq: seq++, id: comment.id });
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
    events.push({ lab, verdict, at: review.submitted_at ?? "", seq: seq++, id: review.id });
  }
  return { events, unknownLabSigners };
};

const RELEASE_HEAD_RE = /^release\/\d+\.\d+\.\d+$/;

/** Gated bases: the vendored rules plus any patch release branch `release/X.Y.Z`. */
export const isGatedBase = (base: string, rules: Pick<MergeEvidenceRules, "bases">): boolean =>
  rules.bases.includes(base) || RELEASE_HEAD_RE.test(base);

export function verifyGateLogCoverage(
  body: string,
  expectedJobs: readonly GuardJob[],
  rules: MergeEvidenceRules,
  options: VerifyGateLogOptions = {},
): GateLogCoverageResult {
  return verifyParsedGateLogCoverage(parseGateLog(body, rules), body, expectedJobs, rules, options);
}

export function verifyParsedGateLogCoverage(
  parsed: ParsedGateLog,
  body: string,
  expectedJobs: readonly GuardJob[],
  rules: MergeEvidenceRules,
  options: VerifyGateLogOptions = {},
): GateLogCoverageResult {
  const laneGaps: string[] = [];
  if (options.changedFiles !== undefined) {
    const derived = laneOfChangedFiles([...options.changedFiles], rules, options.extraCorePaths);
    if (parsed.lane !== derived) {
      laneGaps.push(`gate log declares Lane: ${parsed.lane ?? "missing"} but changed files require ${derived}`);
    }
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
  const referencedFullCiIds = new Set<string>(parsed.fullCi);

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

  const gaps = [
    ...parsed.gaps,
    ...laneGaps,
    ...comparisonGaps,
    ...missing.map((command) => `missing guard-checks pick: ${command}`),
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

export type ApprovalProfile = "merge-evidence" | "publish" | "lane";
export type DecisionKind = "missing" | "refused";
export interface DecisionReason {
  code: string;
  kind: DecisionKind;
  message: string;
}

export interface ReadOutcome<T> {
  value: T | null;
  transient: boolean;
}

export interface PackageReadOutcome {
  state: "ok" | "transient" | "invalid";
  value?: Record<string, unknown> | null;
  message?: string;
}

export interface GatePlanSnapshot {
  basePackage: PackageReadOutcome;
  headPackage: PackageReadOutcome;
  packageRequested: boolean;
  needsDirectScripts: boolean;
  packageReaderPresent: boolean;
  headScripts?: PackageScripts;
  releaseType: "minor" | "patch" | "docs" | null;
  requireFullGroups: boolean;
  selectionContextError: string | null;
  expectedJobs: readonly GuardJob[] | null;
}

export interface ParsedGateLogEntry {
  comment: Comment;
  body: string;
  parsed: ParsedGateLog;
}

export interface MergeEvidenceSnapshot {
  format: typeof APPROVAL_SNAPSHOT_FORMAT;
  rulesRevision: string;
  head: string;
  pull: Pull;
  branchTip: string;
  changedFiles: string[];
  removedFiles?: string[];
  fileCount?: number;
  extraCorePaths?: string[];
  openPulls?: OpenPullHead[];
  claimedIssues?: readonly number[];
  confirmedIssues?: readonly number[];
  headRuns?: RunInfo[];
  commits: Commit[];
  comments: Comment[];
  reviews: Review[];
  teamLogins?: readonly string[];
  historySync?: {
    replay: HistorySyncReplay;
    releaseProof?: HistorySyncReleaseProof;
  };
  release?: { applies: false } | { applies: true; commits: Commit[]; gap?: string };
  carriedAuthors: string[];
  releaseMissing: readonly string[];
  releaseRefused: readonly string[];
  releaseNotes?: readonly string[];
  carriedNumbers: readonly number[];
  carriedPulls: Readonly<Record<string, CarriedPullEvidence | null>>;
  carriedPullErrors?: Readonly<Record<string, string>>;
  hasCarriedPullReader: boolean;
  claimConflict: string | null;
  claimNotices: readonly string[];
  gateLogs: readonly ParsedGateLogEntry[];
  gatePlan?: GatePlanSnapshot;
  compares: Readonly<Record<string, ReadOutcome<CompareInfo>>>;
  runs: Readonly<Record<string, ReadOutcome<RunInfo>>>;
  runJobs: Readonly<Record<string, ReadOutcome<JobSummary[]>>>;
}

export interface PublishSnapshot {
  format: typeof APPROVAL_SNAPSHOT_FORMAT;
  rulesRevision: string;
  head: string;
  comments: readonly IssueComment[];
  authorLabs: string | readonly string[];
  teamLogins: readonly string[];
}

export interface LaneSnapshot {
  format: typeof APPROVAL_SNAPSHOT_FORMAT;
  rulesRevision: string;
  head: string;
  comments: readonly Comment[];
  reviews: readonly Review[];
  authorLabs?: readonly string[];
  /** Optional author-commit evidence, so the outside-contributor trailer rule matches merge-evidence. */
  pull?: Pull;
  commits?: readonly Commit[];
  carriedNumbers?: readonly number[];
  carriedPulls?: Readonly<Record<string, CarriedPullEvidence | null>>;
  carriedPullErrors?: Readonly<Record<string, string>>;
  hasCarriedPullReader?: boolean;
}

export type ApprovalSnapshot = MergeEvidenceSnapshot | PublishSnapshot | LaneSnapshot;

export interface ApprovalDecision {
  format: typeof APPROVAL_RESULT_FORMAT;
  profile: ApprovalProfile;
  rulesRevision: string;
  ok: boolean;
  pending: boolean;
  outcome: "pass" | "waiting" | "refused";
  reasons: DecisionReason[];
  gaps: string[];
  missing: string[];
  refused: string[];
  lane?: string;
  directLabs: string[];
  carriedLabs: string[];
  authorLabs: string[];
  reviewerLabs: string[];
  countedSigns: Record<string, number[]>;
  gateCommentId?: number;
  gateRunIds: string[];
  fullCi: string[];
  behindBy: number | null;
  historySync?: {
    historyOnly: boolean;
    declaration?: unknown;
    baseTip: string;
  };
  notices?: string[];
  notes?: string[];
  publishSign?: { ok: boolean; commentId?: number; login?: string; reviewerLab?: string; model?: string; reason?: string };
}

const emptyRead = <T>(): ReadOutcome<T> => ({ value: null, transient: false });

function readOutcome<T>(map: Readonly<Record<string, ReadOutcome<T>>>, key: string): ReadOutcome<T> {
  return map[key] ?? emptyRead<T>();
}

export function decisionCollector() {
  const refused: string[] = [];
  const missing: string[] = [];
  const refusedReasons: DecisionReason[] = [];
  const missingReasons: DecisionReason[] = [];
  const push = (kind: DecisionKind, code: string, message: string) => {
    const reason = { code, kind, message };
    if (kind === "refused") {
      refused.push(message);
      refusedReasons.push(reason);
    } else {
      missing.push(message);
      missingReasons.push(reason);
    }
  };
  return {
    refused, missing, refusedReasons, missingReasons,
    refusedPush: (code: string, message: string) => push("refused", code, message),
    missingPush: (code: string, message: string) => push("missing", code, message),
    decision(
      profile: ApprovalProfile,
      rulesRevision: string,
      fields: Partial<Omit<ApprovalDecision, "outcome" | "reasons" | "gaps" | "missing" | "refused">> & { ok: boolean; pending: boolean },
    ): ApprovalDecision {
      const gaps = [...refused, ...missing];
      const outcome = fields.ok ? "pass" : fields.pending ? "waiting" : "refused";
      return {
        format: APPROVAL_RESULT_FORMAT,
        profile,
        rulesRevision,
        ok: fields.ok,
        pending: fields.pending,
        directLabs: [],
        carriedLabs: [],
        authorLabs: [],
        reviewerLabs: [],
        countedSigns: {},
        gateRunIds: [],
        fullCi: [],
        behindBy: null,
        ...fields,
        outcome,
        reasons: [...refusedReasons, ...missingReasons],
        gaps,
        missing,
        refused,
      };
    },
  };
}

function countedSignsByLab(signatures: ReadonlyMap<string, SignatureEvent>, excluded: readonly string[]): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const event of signatures.values()) {
    if (event.verdict !== "approve" || excluded.includes(event.lab)) continue;
    if (event.id === undefined) continue;
    (out[event.lab] ??= []).push(event.id);
  }
  return out;
}

export function decideMergeEvidence(snapshot: MergeEvidenceSnapshot, rules: MergeEvidenceRules): ApprovalDecision {
  if (snapshot.format !== APPROVAL_SNAPSHOT_FORMAT) {
    throw new Error("unsupported approval snapshot format");
  }
  const c = decisionCollector();
  const pull = snapshot.pull;
  const head = snapshot.head;
  const branchTip = snapshot.branchTip;
  const changedFiles = snapshot.changedFiles;
  const comments = snapshot.comments;
  const reviews = snapshot.reviews;
  const release = snapshot.release ?? { applies: false as const };
  const commits = release.applies ? release.commits : snapshot.commits;
  if (release.applies && release.gap) c.refusedPush("release.commits", release.gap);

  if (pull.state !== "open") c.refusedPush("pr.state", `PR is ${pull.state}, not open`);
  if (pull.draft) c.missingPush("pr.draft", "PR is a draft");
  const releaseBase = RELEASE_HEAD_RE.test(pull.base.ref);
  const gatedBase = isGatedBase(pull.base.ref, rules);
  if (!gatedBase) c.missingPush("pr.base", `base ${pull.base.ref} is not a gated base`);
  if (pull.head.sha !== head) c.refusedPush("pr.head", `PR head ${pull.head.sha.slice(0, 12)} is not the checked head ${head.slice(0, 12)}`);

  const commitCount = release.applies ? commits.length : Math.max(commits.length, typeof pull.commits === "number" ? pull.commits : 0);
  if (commitCount >= PR_COMMITS_CAP) {
    c.refusedPush("pr.commit-cap", `PR commits reached GitHub API cap (${commitCount} >= ${PR_COMMITS_CAP}); full commit list cannot be verified`);
  }
  const fileCount = Math.max(snapshot.fileCount ?? changedFiles.length, typeof pull.changed_files === "number" ? pull.changed_files : 0);
  if (fileCount >= PR_FILES_CAP) {
    c.refusedPush("pr.file-cap", `PR files reached GitHub API cap (${fileCount} >= ${PR_FILES_CAP}); full file list cannot be verified`);
  }

  if (Array.isArray(snapshot.openPulls)) {
    const otherOpenPrs = otherOpenPullsAtHead(snapshot.openPulls, head, pull.number);
    if (otherOpenPrs.length > 0) {
      c.refusedPush("pr.multiple-heads", `head ${head.slice(0, 12)} is carried by multiple open PRs (also #${otherOpenPrs.join(", #")}); status is per commit`);
    }
  }

  const releaseBotPr = isReleaseBotPr(pull, rules.repository);
  const outsidePr = !releaseBotPr && isOutsideContributor(pull);
  if (!outsidePr && snapshot.claimConflict) c.refusedPush("claims.conflict", snapshot.claimConflict);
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
  for (const gap of snapshot.releaseRefused) c.refusedPush("release.source", gap);
  for (const gap of snapshot.releaseMissing) c.missingPush("release.source", gap);
  const carriedAuthors = snapshot.carriedAuthors;
  const hasVerifiedBotCommit = commits.some(commit => isVerifiedReleaseBotCommit(commit, pull.head.ref));
  const carriedNumbers = new Set(!outsidePr ? snapshot.carriedNumbers : []);
  const commitAnalysis = analyzeCommitTrailers(commits, {
    rules,
    headRef: pull.head.ref,
    outsidePr,
    carriedNumbers,
    carriedPulls: snapshot.carriedPulls,
    carriedPullErrors: snapshot.carriedPullErrors,
    hasCarriedPullReader: snapshot.hasCarriedPullReader,
  });
  const authors = [...new Set([...ownAuthors, ...carriedAuthors, ...commitAnalysis.labs])];
  const unattributedCommits = commitAnalysis.unattributedCommits;
  const hasOutsideCommit = commitAnalysis.hasOutsideCommit;
  const notes = [...(snapshot.releaseNotes ?? []), ...commitAnalysis.notes];
  for (const item of commitAnalysis.missing) c.missingPush(item.code, item.message);
  for (const refusal of commitAnalysis.refusals) c.refusedPush(refusal.code, refusal.message);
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

  if (isDelegatedBotForwardMerge && c.refused.length === 0 && c.missing.length === 0) {
    c.missingPush("lane.delegated", LANE_DELEGATED_REASON);
    const derivedLane = laneOfChangedFiles(changedFiles, rules, snapshot.extraCorePaths);
    return c.decision("merge-evidence", snapshot.rulesRevision, {
      ok: false, pending: true, lane: derivedLane, reviewerLabs: [], authorLabs: authors,
      directLabs: ownAuthors, carriedLabs: carriedAuthors, countedSigns: {},
      fullCi: [], behindBy: null, notices: [...snapshot.claimNotices],
    });
  }

  const historySyncSameRepo = typeof pull.head.repo?.full_name === "string" && pull.head.repo.full_name === rules.repository;
  const historySyncCandidate = Boolean(snapshot.historySync) && pull.base.ref === "next" && !outsidePr;
  let historySyncDecision: ReturnType<typeof attributeHistoryOnlySync> | undefined;
  if (historySyncCandidate && snapshot.historySync) {
    historySyncDecision = attributeHistoryOnlySync({
      base: branchTip,
      head,
      pullBaseRef: pull.base.ref,
      sameRepo: historySyncSameRepo,
      body: pull.body,
      replay: snapshot.historySync.replay,
      releaseProof: snapshot.historySync.releaseProof,
      integrationApprovals,
      integrationChangesRequested: [],
      requiredReviewers: 2,
    });
  }
  const historyOnlyValid = historySyncDecision?.historyOnly === true && historySyncDecision.ok === true;
  const historySyncReplayFacts = snapshot.historySync?.replay;
  const looksLikeStandaloneSync = Boolean(historySyncReplayFacts
    && historySyncReplayFacts.ok
    && !historySyncReplayFacts.truncated
    && historySyncReplayFacts.parents.length === 2
    && historySyncReplayFacts.parents[0] === branchTip
    && historySyncReplayFacts.treeEqualsFirstParent);
  const hasSyncDeclaration = parseHistorySyncDeclaration(pull.body).ok;
  if (historySyncCandidate && historySyncDecision && !historyOnlyValid && (hasSyncDeclaration || looksLikeStandaloneSync)) {
    for (const gap of historySyncDecision.gaps) c.refusedPush("history-sync", `history-only sync: ${gap}`);
  }
  const effectiveAuthors = historyOnlyValid ? [] : authors;

  if (!outsidePr && !historyOnlyValid && authors.length === 0 && unattributedCommits === 0 && !hasVerifiedBotCommit) {
    c.refusedPush("author.unknown", "author lab unknown: no commit has a recognized Agent trailer");
  }
  const hasCorePaths = Array.isArray(rules.corePaths) && rules.corePaths.length > 0;
  if (!hasCorePaths) c.refusedPush("rules.core-paths", "rules have no corePaths to derive the lane");
  const derivedLane = laneOfChangedFiles(changedFiles, rules, snapshot.extraCorePaths);

  let loggedLane: string | undefined;
  let next: string | undefined;
  let fullCi: string[] = [];
  let gateCommentId: number | undefined;

  if (outsidePr) {
    const matchingCi = (snapshot.headRuns ?? [])
      .filter(run => run.event === "pull_request" && run.path === CI_WORKFLOW_PATH && !isIgnoredCiLabelRun(run) && matchesPullRequestRun(pull, run))
      .sort((a, b) => Number(b.id) - Number(a.id));
    const latestCi = matchingCi[0];
    if (!latestCi || latestCi.status !== "completed") {
      c.missingPush("outside.ci", `outside PR requires a green pull_request CI run at head ${head.slice(0, 12)}`);
    } else if (latestCi.conclusion !== "success") {
      c.refusedPush("outside.ci", `outside PR requires a green pull_request CI run at head ${head.slice(0, 12)}`);
    } else {
      const id = String(latestCi.id);
      const outcome = readOutcome(snapshot.runJobs, id);
      if (!outcome.value) {
        if (outcome.transient) c.missingPush("outside.ci-jobs", `outside PR CI run ${id} jobs could not be read`);
        else c.refusedPush("outside.ci-jobs", `outside PR CI run ${id} jobs could not be read (not found)`);
      } else {
        const jobs = outcome.value;
        const changes = jobs.find((job) => job.name === "changes");
        const aggregate = jobs.find((job) => job.name === "ci-ok");
        if (changes?.conclusion !== "success") {
          c.refusedPush("outside.ci-changes", `outside PR CI run ${id} changes classification: ${changes?.conclusion ?? "missing"}`);
        } else if (aggregate?.conclusion !== "success") {
          c.refusedPush("outside.ci-aggregate", `outside PR CI run ${id} aggregate ci-ok: ${aggregate?.conclusion ?? "missing"}`);
        } else {
          fullCi = [id];
        }
      }
    }
  } else {
    const marker = String(rules.gateLog.marker ?? "");
    const parsedComments = snapshot.gateLogs.filter(entry => typeof entry.comment.body === "string" && entry.comment.body.includes(marker));
    const atHead = parsedComments.filter(entry => entry.parsed.head === head);
    if (atHead.length === 0) {
      const malformed = parsedComments.filter(({ parsed }) => !parsed.head);
      for (const { parsed } of malformed) for (const gap of parsed.gaps) c.refusedPush("gate.malformed", `gate log: ${gap}`);
      c.missingPush("gate.missing", "no gate log v1 comment on the PR at this head");
    } else if (atHead.length > 1) {
      c.refusedPush("gate.multiple", `${atHead.length} gate log v1 comments at head ${head}; one per head`);
    } else if (!gatedBase) {
      for (const gap of atHead[0]!.parsed.gaps) c.refusedPush("gate.malformed", `gate log: ${gap}`);
    } else {
      const { comment: gateComment, parsed } = atHead[0]!;
      gateCommentId = gateComment.id;
      for (const gap of parsed.gaps) c.refusedPush("gate.malformed", `gate log: ${gap}`);
      loggedLane = parsed.lane;
      next = parsed.next;
      fullCi = parsed.fullCi;
      const comparison = { base: next ?? branchTip, branch: pull.base.ref, head };
      const plan = snapshot.gatePlan;
      let coverageUnavailable = false;
      let packageEvidenceInvalid = false;
      let requireFullGroups = false;
      let releaseType: "minor" | "patch" | "docs" | null = null;
      if (!plan) {
        c.refusedPush("gate.plan", "gate log: could not verify coverage: gate plan missing");
      } else {
        requireFullGroups = plan.requireFullGroups;
        releaseType = plan.releaseType;
        if (plan.packageRequested) {
          const sides: Array<["base" | "head", PackageReadOutcome]> = [["base", plan.basePackage], ["head", plan.headPackage]];
          for (const [side, outcome] of sides) {
            const pkg = outcome.state === "ok" ? (outcome.value ?? null) : null;
            const scripts = outcome.state === "ok" ? packageScripts(pkg) : undefined;
            const unavailable = outcome.state === "transient";
            if (unavailable) {
              c.missingPush("gate.package", `${side} package.json could not be read`);
              coverageUnavailable = true;
            } else if (outcome.state === "invalid") {
              c.refusedPush("gate.package-invalid", `${side} package.json is invalid: ${outcome.message ?? ""}`);
              packageEvidenceInvalid = true;
            } else if (plan.needsDirectScripts && scripts === undefined) {
              c.refusedPush("gate.package-scripts", `cannot read ${side} package.json scripts: missing or invalid scripts map`);
              packageEvidenceInvalid = true;
            } else if (plan.packageReaderPresent && pkg === null) {
              c.refusedPush("gate.package-missing", `${side} package.json was not found`);
              packageEvidenceInvalid = true;
            }
          }
        }
        if (plan.selectionContextError !== null) {
          c.refusedPush("gate.coverage", `gate log: cannot verify coverage: ${plan.selectionContextError}`);
        } else if (plan.expectedJobs) {
          const allJobs = plan.expectedJobs;
          const requiredJobs = releaseType === "docs"
            ? allJobs.filter(job => gateOfJob(job) === "static")
            : allJobs;
          const coverage = verifyParsedGateLogCoverage(parsed, gateComment.body ?? "", requiredJobs, rules, {
            requireFullGroups,
            comparison,
            headScripts: plan.headScripts,
            changedFiles: historyOnlyValid ? undefined : changedFiles,
            extraCorePaths: historyOnlyValid ? undefined : snapshot.extraCorePaths,
          });
          for (const gap of coverage.gaps) {
            if (!parsed.gaps.includes(gap)) c.refusedPush("gate.coverage", `gate log: ${gap}`);
          }
        }
      }
      if (!historyOnlyValid && parsed.signatureLab && !(ownAuthors.length === 0 && hasVerifiedBotCommit) && !ownAuthors.includes(parsed.signatureLab)) {
        c.refusedPush("gate.signature", `gate log signature lab ${parsed.signatureLab} is not the author's lab (${ownAuthors.join(", ") || "unknown"})`);
      }
      if (historyOnlyValid && next !== branchTip) {
        c.refusedPush("history-sync.base", `history-only sync gate base ${next ? next.slice(0, 12) : "missing"} does not equal the live next tip ${branchTip.slice(0, 12)}`);
      }
      if (next) {
        const checkedNext = next;
        const headContains = readOutcome(snapshot.compares, `${checkedNext}...${head}`);
        if (!headContains.value) {
          if (headContains.transient) c.missingPush("gate.next-head", `comparison with gate log Next ${next.slice(0, 12)} could not be read`);
          else c.refusedPush("gate.next-head", `comparison with gate log Next ${next.slice(0, 12)} could not be read (not found)`);
        } else if (!["ahead", "identical"].includes(headContains.value.status)) {
          c.refusedPush("gate.next-head", `head ${head.slice(0, 12)} does not contain gate log Next ${next.slice(0, 12)}`);
        }
        const baseContains = readOutcome(snapshot.compares, `${checkedNext}...${branchTip}`);
        if (!baseContains.value) {
          if (baseContains.transient) c.missingPush("gate.next-base", `comparison of the live base with gate log Next ${next.slice(0, 12)} could not be read`);
          else c.refusedPush("gate.next-base", `comparison of the live base with gate log Next ${next.slice(0, 12)} could not be read (not found)`);
        } else if (!["ahead", "identical"].includes(baseContains.value.status)) {
          c.refusedPush("gate.next-base", `gate log Next ${next.slice(0, 12)} is not an ancestor of ${pull.base.ref} tip ${branchTip.slice(0, 12)}`);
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
        const runOutcome = readOutcome(snapshot.runs, id);
        const run = runOutcome.value;
        if (!run) {
          if (runOutcome.transient) c.missingPush("gate.full-ci", `named full CI run ${id} could not be read`);
          else c.refusedPush("gate.full-ci", `named full CI run ${id} could not be read (not found)`);
          pendingHeaderFullCi ||= runOutcome.transient && headerFullCiIds.has(id);
        } else if (run.name !== CI_WORKFLOW_NAME || run.path !== CI_WORKFLOW_PATH) {
          c.refusedPush("gate.full-ci", `named full CI run ${id} is workflow ${JSON.stringify(run.name ?? "unknown")}, not the CI workflow`);
        } else if (run.head_sha !== head) {
          c.refusedPush("gate.full-ci", `named full CI run ${id} is for ${run.head_sha.slice(0, 12)}, not head ${head.slice(0, 12)}`);
        } else if (run.status !== "completed") {
          c.missingPush("gate.full-ci", `named full CI run ${id} is ${run.status}; waiting for completion`);
          pendingHeaderFullCi ||= headerFullCiIds.has(id);
        } else if (run.conclusion !== "success") {
          c.refusedPush("gate.full-ci", `named full CI run ${id} conclusion is ${run.conclusion ?? "none"}, not success`);
        } else {
          const jobsOutcome = readOutcome(snapshot.runJobs, id);
          const jobs = jobsOutcome.value;
          if (!jobs) {
            if (jobsOutcome.transient) c.missingPush("gate.full-ci", `named full CI run ${id} jobs could not be read`);
            else c.refusedPush("gate.full-ci", `named full CI run ${id} jobs could not be read (not found)`);
            pendingHeaderFullCi ||= jobsOutcome.transient && headerFullCiIds.has(id);
          } else {
            const badFamilies = pull.base.ref === "main"
              ? (coverageUnavailable && !packageEvidenceInvalid ? [] : checkPublishJobs(jobs, releaseType ?? "minor"))
              : checkRequiredJobs(jobs);
            if (badFamilies.length > 0) {
              c.refusedPush("gate.full-ci", `named full CI run ${id} full job families: ${badFamilies.join("; ")}`);
            } else if (headerFullCiIds.has(id)) {
              greenHeaderFullCi++;
            }
          }
        }
      }
      if (pull.base.ref === "main" && releaseType !== "docs" && greenHeaderFullCi === 0 && !pendingHeaderFullCi) {
        if (fullCi.length === 0) c.missingPush("gate.full-ci-missing", "release PR into main names no green Full CI run at this head");
        else c.refusedPush("gate.full-ci-missing", "release PR into main names no green Full CI run at this head");
      }
    }
  }

  const computedLane = outsidePr
    ? derivedLane
    : (loggedLane === "fast" || loggedLane === "core" ? stricterLane(derivedLane, loggedLane) : undefined);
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
    for (const lab of authorApprovals) c.refusedPush("signature.author", `signature at head from author lab ${lab}`);
    const wrongHeadSigners = [...latestSignatures.values()]
      .filter(event => event.verdict === "wrong-head")
      .map(event => event.lab)
      .sort();
    for (const lab of wrongHeadSigners) c.missingPush("signature.wrong-head", `signature at an older head from ${lab}; needs a sign at this head`);
    for (const signer of unknownLabSigners) c.refusedPush("signature.unknown-lab", `signature from unrecognized Agent lab ${JSON.stringify(signer)}`);
    const changesRequested = integrationChanges;
    if (changesRequested.length > 0) c.refusedPush("signature.changes", `changes needed at head from ${changesRequested.join(", ")}`);

    const effectiveLane = lane ?? (releaseBase ? "core" : derivedLane);
    const laneRule = rules.lanes[effectiveLane];
    const requiredReviewers = laneRule
      ? (hasOutsideCommit ? Math.max(laneRule.reviewers, 2) : laneRule.reviewers)
      : 0;
    if (!laneRule) {
      c.refusedPush("lane.missing", `rules have no lane ${effectiveLane}`);
    } else if (reviewerLabs.length < requiredReviewers) {
      c.missingPush("signature.count", `cross-lab signatures at head (${effectiveLane} lane): need ${requiredReviewers} distinct lab(s), have ${reviewerLabs.length} (${reviewerLabs.join(", ") || "none"})`);
    }

    if (pull.base.ref === "main") {
      const teamLogins = snapshot.teamLogins ?? DEFAULT_TEAM_LOGINS;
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
        if (isMissingSign) c.missingPush("release.sign", `release sign (main): ${reason}`);
        else c.refusedPush("release.sign", `release sign (main): ${reason}`);
      }
    }
  }

  const behindOutcome = readOutcome(snapshot.compares, `${branchTip}...${head}`);
  let behindBy: number | null = null;
  if (!behindOutcome.value) {
    if (behindOutcome.transient) c.missingPush("base.compare", `base comparison ${branchTip.slice(0, 12)}...${head.slice(0, 12)} could not be read; behind count unknown`);
    else c.refusedPush("base.compare", `base comparison ${branchTip.slice(0, 12)}...${head.slice(0, 12)} could not be read; behind count unknown`);
  } else if (typeof behindOutcome.value.behind_by !== "number") {
    c.refusedPush("base.compare", `base comparison ${branchTip.slice(0, 12)}...${head.slice(0, 12)} returned no behind count`);
  } else {
    behindBy = Math.max(0, behindOutcome.value.behind_by);
  }

  const gaps = [...c.refused, ...c.missing];
  const ok = gaps.length === 0;
  const pending = c.refused.length === 0 && c.missing.length > 0;
  return c.decision("merge-evidence", snapshot.rulesRevision, {
    ok,
    pending,
    lane,
    reviewerLabs,
    authorLabs: effectiveAuthors,
    directLabs: ownAuthors,
    carriedLabs: carriedAuthors,
    countedSigns: countedSignsByLab(latestSignatures, authors),
    ...(gateCommentId !== undefined ? { gateCommentId } : {}),
    gateRunIds: fullCi,
    fullCi,
    behindBy,
    notices: [...snapshot.claimNotices],
    ...(notes.length > 0 ? { notes } : {}),
    ...(historySyncDecision
      ? {
          historySync: {
            historyOnly: historyOnlyValid,
            ...(historySyncDecision.declaration ? { declaration: historySyncDecision.declaration } : {}),
            baseTip: branchTip,
          },
        }
      : {}),
  });
}

export function decidePublish(snapshot: PublishSnapshot, rules: MergeEvidenceRules): ApprovalDecision {
  if (snapshot.format !== APPROVAL_SNAPSHOT_FORMAT) throw new Error("unsupported approval snapshot format");
  const c = decisionCollector();
  const sign = verifyCrossLabSign(snapshot.comments, snapshot.head, snapshot.authorLabs, snapshot.teamLogins);
  if (sign.ok === false) c.refusedPush("publish.sign", sign.reason);
  void rules;
  return c.decision("publish", snapshot.rulesRevision, {
    ok: sign.ok,
    pending: false,
    publishSign: sign.ok
      ? { ok: true, commentId: sign.commentId, login: sign.login, reviewerLab: sign.reviewerLab, model: sign.model }
      : { ok: false, reason: "reason" in sign ? sign.reason : "missing sign" },
    countedSigns: sign.ok ? { [sign.reviewerLab]: [sign.commentId] } : {},
    authorLabs: typeof snapshot.authorLabs === "string" ? [snapshot.authorLabs] : [...snapshot.authorLabs],
  });
}

const LANE_TRUSTED = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const laneTrustedAuthor = (item: { author_association?: string }): boolean =>
  LANE_TRUSTED.has(item.author_association ?? "");

export const LANE_REQUEST_FORMAT = "material-lane-request-v1";
export const LANE_RESULT_FORMAT = "material-lane-result-v1";
export const LANE_DELEGATED_REASON = "checked by the auto-merge workflow";

export interface LaneApprovalRules {
  source?: { readonly commit?: string };
  lanes: Readonly<Record<string, { readonly reviewers: number }>>;
  labs: Readonly<Record<string, { readonly models: readonly string[] }>>;
  gateLog?: { readonly marker?: unknown };
}

export interface LanePullMetadata {
  number?: number;
  login: string;
  type: string;
  baseRepo?: string;
  headRepo: string;
  headRef: string;
  baseRef: string;
  headOid?: string;
  outside: boolean;
}

export interface LaneCommitIdentity {
  login: string;
  type: string;
}

export interface LaneCommitVerification {
  verified: boolean;
  reason: string;
  signature: string | null;
}

export type LaneEvidence = {
  id: string;
  body: string;
  authorAssociation: string;
  isMinimized: boolean;
} & (
  | { kind: "comment" }
  | { kind: "review"; state: string; commitOid: string }
);

export interface LaneCommit {
  oid: string;
  messageBody: string;
  // Trusted reader evidence for this exact commit, including verified carries.
  // Never infer this from a PR-wide flag, commit text or a claimed role.
  origin: "team" | "verified-outside" | "unverified";
  parentCount?: number;
  author?: LaneCommitIdentity | null;
  committer?: LaneCommitIdentity | null;
  verification?: LaneCommitVerification | null;
}

export interface LaneApprovalSnapshot {
  repository: string;
  head: string;
  lane: "fast" | "core";
  complete: boolean;
  body: string;
  commits: readonly LaneCommit[];
  // The trusted reader interleaves comments and formal reviews oldest first.
  // Each review appears once in its current state, including dismissals.
  // An incomplete read or ambiguous chronology must set complete to false.
  events: readonly LaneEvidence[];
  pull?: LanePullMetadata;
  // Trusted reader assertion that our PR carries a verified outside source even
  // when every commit looks like ours; keeps the two-lab floor on fast.
  carriesOutside?: boolean;
}

export interface LaneApprovalDecision {
  outcome: "waiting" | "refused" | "pass";
  reason: string;
  authorLabs: string[];
  unknownCommits: string[];
  required: number;
  approvals: { lab: string; id: string }[];
  notices?: string[];
  delegated?: boolean;
}

export interface MaterialLaneRequest {
  format: typeof LANE_REQUEST_FORMAT;
  rulesRevision: string;
  pr: number;
  baseTip: string;
  snapshot: LaneApprovalSnapshot;
}

export interface MaterialLaneResult {
  format: typeof LANE_RESULT_FORMAT;
  rulesRevision: string;
  pr: number;
  baseTip: string;
  head: string;
  lane: string;
  outcome: "pass" | "waiting" | "refused";
  reason: string;
  required: number;
  authorLabs: string[];
  unknownCommits: string[];
  approvals: { lab: string; id: string }[];
  notices?: string[];
  delegated?: boolean;
}

const LANE_AGENT_RE = /^[ \t]*(?:Agent:|\*\*Agent:\*\*|\*\*Agent\*\*:)/im;
const LANE_APPROVAL_RE = /^Approve at (`?)([a-f\d]{40})\1\.?[ \t]*$/i;
const LANE_SHA_RE = /^[a-f\d]{40}$/i;
const LANE_ALLOWED_EFFORTS: ReadonlySet<string> = new Set(["medium", "high", "xhigh", "standard"]);
const LANE_SIG_TWO_PART_RE = /^([^·\r\n]+?) · ([a-z\d][a-z\d-]*)$/i;
const LANE_SIG_THREE_PART_RE = /^([^·\r\n]+?) · ([^·\r\n]+) · ([a-z\d][a-z\d-]*)$/i;

interface ParsedLaneSignature {
  model: string;
  effort?: "medium" | "high" | "xhigh" | "standard";
  role: string;
}

function laneLabOf(model: string, rules: LaneApprovalRules): string | undefined {
  const trimmed = model.trim();
  if (!trimmed) return undefined;
  const name = trimmed.toLowerCase();
  const prefixMatches = Object.entries(rules.labs).filter(([, lab]) =>
    lab.models.some(prefix =>
      prefix.length > 0 &&
      name.startsWith(prefix.toLowerCase()) &&
      !/[a-z\d_]/.test(name.charAt(prefix.length)),
    ),
  );
  if (prefixMatches.length !== 1) return undefined;
  const matchedLab = prefixMatches[0]![0];
  // Reject ambiguous model claims that also mention any other lab.
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const [otherLab, lab] of Object.entries(rules.labs)) {
    if (otherLab === matchedLab) continue;
    if (lab.models.some(prefix => prefix.length > 0 && new RegExp(escape(prefix), "i").test(trimmed))) {
      return undefined;
    }
  }
  for (const mentioned of mentionedModelLabs(trimmed)) {
    if (mentioned !== matchedLab) return undefined;
  }
  return matchedLab;
}

function laneCommitSignature(body: string): string | undefined {
  const lines = body.trimEnd().split(/\r?\n/);
  while (lines.length && /^\(cherry picked from commit [a-f\d]{40}\)$/i.test(lines[lines.length - 1]!)) {
    lines.pop();
    while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop();
  }
  if (lines.filter(line => LANE_AGENT_RE.test(line)).length !== 1) return undefined;
  let lastBlank = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i]!.trim()) {
      lastBlank = i;
      break;
    }
  }
  const trailers = lines.slice(lastBlank + 1);
  if (!trailers.every(line => /^[\w-]+:[ \t]+\S/.test(line))) return undefined;
  return trailers.find(line => /^Agent:/i.test(line))?.slice("Agent:".length).trim();
}

function parseLaneSignatureValue(value?: string): ParsedLaneSignature | undefined {
  if (!value) return undefined;
  const two = LANE_SIG_TWO_PART_RE.exec(value);
  if (two) {
    const model = two[1]!.trim();
    if (!model) return undefined;
    return { model, role: two[2]! };
  }
  const three = LANE_SIG_THREE_PART_RE.exec(value);
  if (three) {
    const model = three[1]!.trim();
    const effort = three[2]!;
    if (!model || !LANE_ALLOWED_EFFORTS.has(effort)) return undefined;
    return {
      model,
      effort: effort as ParsedLaneSignature["effort"],
      role: three[3]!,
    };
  }
  return undefined;
}

function laneSignature(body: string, pr = false): string | undefined {
  const lines = body.trimEnd().split(/\r?\n/);
  if (lines.filter(line => LANE_AGENT_RE.test(line)).length !== 1) return undefined;
  const last = lines[lines.length - 1]!;
  if (pr) return /^\*\*Agent:\*\* (.+)$/.exec(last)?.[1];
  if (/^(?: {4}|\t)/.test(last) || !LANE_AGENT_RE.test(last)) return undefined;
  return last.replace(LANE_AGENT_RE, "").trim();
}

// Keep the original line boundaries so quoted examples cannot turn a sentence into a vote.
function laneApproves(body: string, head: string): boolean {
  const lines = body.trimEnd().split(/\r?\n/);
  // Compatibility for compact two-line approvals (`Approve at <head>\n**Agent:** ... · reviewer`):
  // only a single valid terminal reviewer signature immediately after the approval may also end
  // its paragraph. Any continuation prose, trailing line, non-reviewer role or second signature fails.
  const terminalSig = laneSignature(body);
  const terminalParsed = parseLaneSignatureValue(terminalSig);
  const terminalReviewerSig = terminalParsed !== undefined && terminalParsed.role === "reviewer";
  let fence: string | undefined;
  let quoted = false;
  let found = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (close && close.startsWith(fence)) fence = undefined;
      continue;
    }
    if (!line.trim()) {
      quoted = false;
      continue;
    }
    if (/^ {0,3}>/.test(line)) quoted = true;
    if (quoted) continue;
    fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) continue;
    if (/^\s*(?:<!--|<(?:pre|code)\b|do not merge\b|not approved\b|changes (?:needed|requested)\b)/i.test(line)) return false;
    if (!/^Approve at\b/i.test(line)) continue;
    const nextEndsParagraph =
      !lines[i + 1]?.trim() || (terminalReviewerSig && i + 1 === lines.length - 1);
    if (found || lines[i - 1]?.trim() || !nextEndsParagraph) return false;
    if (LANE_APPROVAL_RE.exec(line)?.[2]?.toLowerCase() !== head) return false;
    found = true;
  }
  // The terminal reviewer signature must also be outside quoted or fenced text.
  return found && !fence && !quoted;
}

function isVerifiedLaneReleaseBotCommit(
  commit: LaneCommit,
  pull: LanePullMetadata | undefined,
  repository: string,
): boolean {
  if (!pull || pull.headRepo !== repository) return false;
  return isVerifiedReleaseBotCommit(
    {
      sha: commit.oid,
      author: commit.author ?? null,
      committer: commit.committer ?? null,
      commit: { message: commit.messageBody, verification: commit.verification ?? null },
    },
    pull.headRef,
    RELEASE_BOT_BRANCH_RE,
  );
}

export function decideLaneApprovals(snapshot: LaneApprovalSnapshot, rules: LaneApprovalRules): LaneApprovalDecision {
  const authors = new Set<string>();
  const unknownCommits: string[] = [];
  const counted = new Map<string, string>();
  const notices: string[] = [];
  let required = 0;
  const result = (
    outcome: "waiting" | "refused" | "pass",
    reason: string,
    extra: { delegated?: boolean } = {},
  ): LaneApprovalDecision => ({
    outcome,
    reason,
    authorLabs: [...authors],
    unknownCommits,
    required,
    approvals: [...counted].map(([lab, id]) => ({ lab, id })),
    ...(notices.length > 0 ? { notices } : {}),
    ...(extra.delegated ? { delegated: true } : {}),
  });
  if (snapshot.repository !== "floor/material") return result("refused", "wrong repository for Material lane");
  if (snapshot.lane !== "fast" && snapshot.lane !== "core") return result("refused", "unknown lane");
  const laneRule = rules.lanes[snapshot.lane];
  if (!laneRule || !Number.isSafeInteger(laneRule.reviewers) || laneRule.reviewers < 1) {
    return result("refused", "unknown lane");
  }
  required = laneRule.reviewers;
  if (snapshot.carriesOutside !== undefined && typeof snapshot.carriesOutside !== "boolean") {
    return result("waiting", "incomplete or inconsistent lane evidence");
  }
  const head = snapshot.head.toLowerCase();
  const oids = new Set(snapshot.commits.map(commit => commit.oid.toLowerCase()));
  if (
    snapshot.complete !== true ||
    !LANE_SHA_RE.test(head) ||
    !oids.has(head) ||
    oids.size !== snapshot.commits.length ||
    snapshot.commits.some(commit => !LANE_SHA_RE.test(commit.oid))
  ) {
    return result("waiting", "incomplete or inconsistent lane evidence");
  }
  const pull = snapshot.pull;
  if (pull) {
    const identityFields = [pull.number, pull.baseRepo, pull.headOid];
    if (identityFields.some(value => value !== undefined) && identityFields.some(value => value === undefined)) {
      return result("waiting", "incomplete or inconsistent lane evidence");
    }
    if (pull.number !== undefined && (typeof pull.number !== "number" || !Number.isSafeInteger(pull.number) || pull.number < 1)) {
      return result("waiting", "incomplete or inconsistent lane evidence");
    }
    if (pull.baseRepo !== undefined && (typeof pull.baseRepo !== "string" || pull.baseRepo.trim().length === 0)) {
      return result("waiting", "incomplete or inconsistent lane evidence");
    }
    if (pull.headOid !== undefined && (typeof pull.headOid !== "string" || !LANE_SHA_RE.test(pull.headOid))) {
      return result("waiting", "incomplete or inconsistent lane evidence");
    }
    if (pull.baseRepo !== undefined && pull.baseRepo !== snapshot.repository) {
      return result("refused", "wrong repository for Material lane");
    }
    if (pull.headOid !== undefined && pull.headOid.toLowerCase() !== head) {
      return result("waiting", "incomplete or inconsistent lane evidence");
    }
  }

  // Validate every commit origin up front before granting any merge, bot, or trailer exemption.
  // Explicit "unverified" refuses even with a known-lab trailer; invalid enum refuses with a
  // constant reason without echoing raw input; missing/null origin waits.
  let missingOrigin = false;
  for (const commit of snapshot.commits) {
    const origin = (commit as { origin?: unknown }).origin;
    if (origin === "unverified") return result("refused", "unverified commit origin");
    if (origin === undefined || origin === null) {
      missingOrigin = true;
      continue;
    }
    if (origin !== "team" && origin !== "verified-outside") {
      return result("refused", "invalid commit origin");
    }
  }
  if (missingOrigin) return result("waiting", "missing commit origin");

  // PR body signature never contributes author labs and never holds/refuses a PR;
  // an unsigned or invalid PR body is recorded as a notice only.
  const prParsed = parseLaneSignatureValue(laneSignature(snapshot.body, true));
  const prLab = prParsed ? laneLabOf(prParsed.model, rules) : undefined;
  if (!prLab) notices.push("PR body has no valid terminal Agent signature");

  const pullMetadata = pull;
  const isOutsidePull = pullMetadata?.outside === true;
  const strictOutsideIdentity = Boolean(
    isOutsidePull &&
    pullMetadata &&
    pullMetadata.number !== undefined &&
    pullMetadata.baseRepo !== undefined &&
    pullMetadata.headOid !== undefined
  );
  if (isOutsidePull || snapshot.carriesOutside === true) required = Math.max(required, 2);

  const isBotBranchPull = Boolean(
    pull &&
    pull.headRepo === snapshot.repository &&
    RELEASE_BOT_BRANCH_RE.test(pull.headRef),
  );
  const isBotForwardMergePull = Boolean(
    pull &&
    pull.outside === false &&
    pull.login === RELEASE_BOT_LOGIN &&
    pull.type === "Bot" &&
    pull.headRepo === snapshot.repository &&
    FORWARD_MERGE_BRANCH.test(pull.headRef) &&
    pull.baseRef === "next",
  );

  const problem = "a PR or commit signature has no recognized author lab";
  let hasVerifiedBotCommit = false;
  let hasOutsideCommit = false;
  let headCommit: LaneCommit | undefined;

  for (const commit of snapshot.commits) {
    if (commit.oid.toLowerCase() === head) headCommit = commit;
    const verifiedBot = isVerifiedLaneReleaseBotCommit(commit, pull, snapshot.repository);
    if (verifiedBot) hasVerifiedBotCommit = true;

    if (commit.origin === "verified-outside") {
      hasOutsideCommit = true;
      required = Math.max(required, 2);
    }

    if (verifiedBot) continue;

    // On a same-repo release/forward-merge branch, a commit claiming github-actions[bot]
    // without complete verification metadata from the reader waits rather than refusing or trusting login alone.
    if (
      isBotBranchPull &&
      commit.author?.login === RELEASE_BOT_LOGIN &&
      commit.author?.type === "Bot" &&
      (commit.committer === undefined || commit.verification === undefined)
    ) {
      return result("waiting", "incomplete bot commit verification metadata");
    }

    // Positive team author/committer identity prevents outside exemption even if origin is verified-outside.
    const teamIdentity = isTeamCommit({
      author: commit.author ?? null,
      committer: commit.committer ?? null,
    });
    if (commit.origin === "team" && !teamIdentity) {
      const hasOutsideGithubIdentity = [commit.author?.login, commit.committer?.login].some(
        login => typeof login === "string" && login.trim().length > 0,
      );
      if (hasOutsideGithubIdentity) return result("refused", "team commit has no team GitHub identity");
    }

    if (commit.origin === "verified-outside" && strictOutsideIdentity && pullMetadata) {
      const authorLogin = commit.author?.login;
      if (
        pullMetadata.login.trim().length === 0 ||
        typeof authorLogin !== "string" ||
        authorLogin.trim().length === 0
      ) {
        return result("waiting", "incomplete or inconsistent lane evidence");
      }
      if (authorLogin.toLowerCase() !== pullMetadata.login.toLowerCase()) {
        return result("refused", "verified-outside commit author does not match pull author login");
      }
    }

    if (commit.origin === "verified-outside" && !teamIdentity) {
      const line = laneCommitSignature(commit.messageBody);
      const parsed = parseLaneSignatureValue(line);
      const lab = parsed
        ? laneLabOf(parsed.model, rules)
        : (line ? laneLabOf(line.split("·")[0]!.trim(), rules) : undefined);
      if (lab) authors.add(lab);
      else {
        // Material reviewed outside policy: an outside contributor's missing, unrecognized,
        // or non-terminal Agent line is lab unknown (never refuses) and requires 2 distinct labs.
        unknownCommits.push(commit.oid);
      }
      for (const mentioned of contributorLineLabs(commit.messageBody, rules)) authors.add(mentioned);
      continue;
    }

    const line = laneCommitSignature(commit.messageBody);
    if (!line) return result("refused", problem);
    const parsed = parseLaneSignatureValue(line);
    const lab = parsed ? laneLabOf(parsed.model, rules) : undefined;
    if (!lab) return result("refused", problem);
    authors.add(lab);
  }

  // Validate trusted visible event IDs before delegation so incomplete evidence waits cleanly.
  const marker = typeof rules.gateLog?.marker === "string" ? rules.gateLog.marker : "";
  let hasHumanGateLog = false;
  for (const item of snapshot.events) {
    if (!LANE_TRUSTED.has(item.authorAssociation) || item.isMinimized !== false) continue;
    if (!item.id) return result("waiting", "missing evidence ID");
    if (item.kind === "comment" && marker && item.body.includes(marker)) {
      hasHumanGateLog = true;
    }
  }

  // Forward-merge delegation: only for bot-opened same-repo forward-merge/vX.Y.Z -> next
  // with a verified two-parent bot head and no visible trusted human gate log.
  if (isBotForwardMergePull && !hasHumanGateLog) {
    if (
      !marker ||
      !headCommit ||
      headCommit.parentCount === undefined ||
      headCommit.author === undefined ||
      headCommit.committer === undefined ||
      headCommit.verification === undefined
    ) {
      return result("waiting", "incomplete forward-merge delegation proof");
    }
    if (headCommit.parentCount === 2 && isVerifiedLaneReleaseBotCommit(headCommit, pull, snapshot.repository)) {
      return result("waiting", LANE_DELEGATED_REASON, { delegated: true });
    }
  }

  if (authors.size === 0 && unknownCommits.length === 0 && !hasVerifiedBotCommit && !hasOutsideCommit) {
    return result("refused", problem);
  }

  // An active change request blocks until the lab formally reapproves at this head.
  const changes = new Set<string>();
  for (const item of snapshot.events) {
    if (!LANE_TRUSTED.has(item.authorAssociation) || item.isMinimized !== false) continue;
    if (!item.id) return result("waiting", "missing evidence ID");
    const line = laneSignature(item.body);
    const parsed = parseLaneSignatureValue(line);
    const lab = parsed ? laneLabOf(parsed.model, rules) : undefined;
    if (item.kind === "review") {
      if (!LANE_SHA_RE.test(item.commitOid)) return result("waiting", "missing review commit");
      if (item.commitOid.toLowerCase() !== head) continue;
      if (item.state === "CHANGES_REQUESTED" || item.state === "DISMISSED") {
        if (!lab) return result("waiting", "cannot attribute review withdrawal");
        counted.delete(lab);
        // A dismissed review cannot withdraw a separate request from the same lab.
        if (item.state === "CHANGES_REQUESTED") changes.add(lab);
        continue;
      }
      if (item.state !== "APPROVED") continue;
    } else if (item.kind !== "comment") {
      return result("waiting", "unknown evidence type");
    }
    if (!lab || parsed?.role !== "reviewer" || authors.has(lab) || !laneApproves(item.body, head)) continue;
    if (item.kind === "review") changes.delete(lab);
    if (!changes.has(lab)) counted.set(lab, item.id);
  }
  if (changes.size) return result("waiting", "changes requested at the exact head");
  if (counted.size < required) {
    return result(
      "waiting",
      `the ${snapshot.lane} lane has ${counted.size} of ${required} required cross-lab approvals at the exact head`,
    );
  }
  return result("pass", "required cross-lab approvals at the exact head");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseOptionalIdentity(value: unknown): { ok: true; value: LaneCommitIdentity | null | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null) return { ok: true, value: null };
  if (!isPlainObject(value) || typeof value.login !== "string" || typeof value.type !== "string") {
    return { ok: false };
  }
  return { ok: true, value: { login: value.login, type: value.type } };
}

function parseOptionalVerification(value: unknown): { ok: true; value: LaneCommitVerification | null | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null) return { ok: true, value: null };
  if (!isPlainObject(value) || typeof value.verified !== "boolean" || typeof value.reason !== "string") {
    return { ok: false };
  }
  const rawSignature = value.signature;
  let signature: string | null;
  if (typeof rawSignature === "string") signature = rawSignature;
  else if (rawSignature === null) signature = null;
  else return { ok: false };
  return {
    ok: true,
    value: {
      verified: value.verified,
      reason: value.reason,
      signature,
    },
  };
}

export function decideLaneRequest(rawRequest: unknown, rules: LaneApprovalRules): MaterialLaneResult {
  const trustedRevision = typeof rules.source?.commit === "string" ? rules.source.commit : "";
  const makeResult = (fields: {
    rulesRevision: string;
    pr: number;
    baseTip: string;
    head: string;
    lane: string;
    outcome: "pass" | "waiting" | "refused";
    reason: string;
    required?: number;
    authorLabs?: string[];
    unknownCommits?: string[];
    approvals?: { lab: string; id: string }[];
    notices?: string[];
    delegated?: boolean;
  }): MaterialLaneResult => ({
    format: LANE_RESULT_FORMAT,
    rulesRevision: fields.rulesRevision,
    pr: fields.pr,
    baseTip: fields.baseTip,
    head: fields.head,
    lane: fields.lane,
    outcome: fields.outcome,
    reason: fields.reason,
    required: fields.required ?? 0,
    authorLabs: fields.authorLabs ?? [],
    unknownCommits: fields.unknownCommits ?? [],
    approvals: fields.approvals ?? [],
    ...(fields.notices && fields.notices.length > 0 ? { notices: fields.notices } : {}),
    ...(fields.delegated ? { delegated: true } : {}),
  });

  if (!LANE_SHA_RE.test(trustedRevision)) {
    return makeResult({
      rulesRevision: "",
      pr: 0,
      baseTip: "",
      head: "",
      lane: "",
      outcome: "refused",
      reason: "trusted rules missing valid source commit",
    });
  }

  if (!isPlainObject(rawRequest)) {
    return makeResult({
      rulesRevision: trustedRevision,
      pr: 0,
      baseTip: "",
      head: "",
      lane: "",
      outcome: "waiting",
      reason: "lane request must be a JSON object",
    });
  }

  // Always derive output rulesRevision from the trusted rules file; never echo
  // caller-supplied revision values as proof.
  const rulesRevision = trustedRevision;
  const rawRulesRevision = rawRequest.rulesRevision;
  const rawPr = rawRequest.pr;
  const validPr = typeof rawPr === "number" && Number.isSafeInteger(rawPr) && rawPr >= 1;
  const pr = validPr ? rawPr : 0;
  const rawBaseTip = rawRequest.baseTip;
  const validBaseTip = typeof rawBaseTip === "string" && LANE_SHA_RE.test(rawBaseTip);
  const baseTip = typeof rawBaseTip === "string" ? rawBaseTip : "";
  const rawSnapshot = rawRequest.snapshot;
  const head = isPlainObject(rawSnapshot) && typeof rawSnapshot.head === "string" ? rawSnapshot.head : "";
  const lane = isPlainObject(rawSnapshot) && typeof rawSnapshot.lane === "string" ? rawSnapshot.lane : "";

  if (rawRequest.format !== LANE_REQUEST_FORMAT) {
    return makeResult({
      rulesRevision,
      pr,
      baseTip,
      head,
      lane,
      outcome: "refused",
      reason: typeof rawRequest.format === "string"
        ? `unsupported lane request format: ${rawRequest.format}`
        : "missing or invalid lane request format",
    });
  }
  if (typeof rawRulesRevision !== "string" || rawRulesRevision.trim().length === 0) {
    return makeResult({
      rulesRevision,
      pr,
      baseTip,
      head,
      lane,
      outcome: "waiting",
      reason: "missing or invalid rulesRevision",
    });
  }
  if (rawRulesRevision !== trustedRevision) {
    return makeResult({
      rulesRevision,
      pr,
      baseTip,
      head,
      lane,
      outcome: "refused",
      reason: "rulesRevision does not match pinned rules",
    });
  }
  if (!validPr) {
    return makeResult({
      rulesRevision,
      pr,
      baseTip,
      head,
      lane,
      outcome: "waiting",
      reason: "missing or invalid pull request number",
    });
  }
  if (!validBaseTip) {
    return makeResult({
      rulesRevision,
      pr,
      baseTip,
      head,
      lane,
      outcome: "waiting",
      reason: "missing or invalid baseTip SHA",
    });
  }
  if (!isPlainObject(rawSnapshot)) {
    return makeResult({
      rulesRevision,
      pr,
      baseTip,
      head,
      lane,
      outcome: "waiting",
      reason: "missing or invalid lane snapshot",
    });
  }
  if (typeof rawSnapshot.repository !== "string") {
    return makeResult({
      rulesRevision,
      pr,
      baseTip,
      head,
      lane,
      outcome: "waiting",
      reason: "incomplete or inconsistent lane evidence",
    });
  }
  if (rawSnapshot.repository !== "floor/material") {
    return makeResult({
      rulesRevision,
      pr,
      baseTip,
      head,
      lane,
      outcome: "refused",
      reason: "wrong repository for Material lane",
    });
  }
  if (typeof rawSnapshot.lane !== "string") {
    return makeResult({
      rulesRevision,
      pr,
      baseTip,
      head,
      lane,
      outcome: "waiting",
      reason: "incomplete or inconsistent lane evidence",
    });
  }
  if (rawSnapshot.lane !== "fast" && rawSnapshot.lane !== "core") {
    return makeResult({
      rulesRevision,
      pr,
      baseTip,
      head,
      lane,
      outcome: "refused",
      reason: "unknown lane",
    });
  }
  const laneRule = rules.lanes[rawSnapshot.lane];
  if (!laneRule || !Number.isSafeInteger(laneRule.reviewers) || laneRule.reviewers < 1) {
    return makeResult({
      rulesRevision,
      pr,
      baseTip,
      head,
      lane,
      outcome: "refused",
      reason: "unknown lane",
    });
  }
  const required = laneRule.reviewers;
  if (
    typeof rawSnapshot.head !== "string" ||
    typeof rawSnapshot.complete !== "boolean" ||
    typeof rawSnapshot.body !== "string" ||
    !Array.isArray(rawSnapshot.commits) ||
    !Array.isArray(rawSnapshot.events) ||
    (rawSnapshot.carriesOutside !== undefined && typeof rawSnapshot.carriesOutside !== "boolean")
  ) {
    return makeResult({
      rulesRevision,
      pr,
      baseTip,
      head,
      lane,
      outcome: "waiting",
      reason: "incomplete or inconsistent lane evidence",
      required,
    });
  }

  let pullMeta: LanePullMetadata | undefined;
  if (rawSnapshot.pull !== undefined) {
    const identityPresent = isPlainObject(rawSnapshot.pull)
      ? [rawSnapshot.pull.number, rawSnapshot.pull.baseRepo, rawSnapshot.pull.headOid]
      : [];
    if (
      !isPlainObject(rawSnapshot.pull) ||
      typeof rawSnapshot.pull.login !== "string" ||
      typeof rawSnapshot.pull.type !== "string" ||
      typeof rawSnapshot.pull.headRepo !== "string" ||
      typeof rawSnapshot.pull.headRef !== "string" ||
      typeof rawSnapshot.pull.baseRef !== "string" ||
      typeof rawSnapshot.pull.outside !== "boolean" ||
      (identityPresent.some(value => value !== undefined) && identityPresent.some(value => value === undefined)) ||
      (rawSnapshot.pull.number !== undefined &&
        (typeof rawSnapshot.pull.number !== "number" ||
          !Number.isSafeInteger(rawSnapshot.pull.number) ||
          rawSnapshot.pull.number < 1)) ||
      (rawSnapshot.pull.baseRepo !== undefined &&
        (typeof rawSnapshot.pull.baseRepo !== "string" || rawSnapshot.pull.baseRepo.trim().length === 0)) ||
      (rawSnapshot.pull.headOid !== undefined &&
        (typeof rawSnapshot.pull.headOid !== "string" || !LANE_SHA_RE.test(rawSnapshot.pull.headOid)))
    ) {
      return makeResult({
        rulesRevision,
        pr,
        baseTip,
        head,
        lane,
        outcome: "waiting",
        reason: "incomplete or inconsistent lane evidence",
        required,
      });
    }
    pullMeta = {
      ...(rawSnapshot.pull.number !== undefined ? { number: rawSnapshot.pull.number } : {}),
      login: rawSnapshot.pull.login,
      type: rawSnapshot.pull.type,
      ...(rawSnapshot.pull.baseRepo !== undefined ? { baseRepo: rawSnapshot.pull.baseRepo } : {}),
      headRepo: rawSnapshot.pull.headRepo,
      headRef: rawSnapshot.pull.headRef,
      baseRef: rawSnapshot.pull.baseRef,
      ...(rawSnapshot.pull.headOid !== undefined ? { headOid: rawSnapshot.pull.headOid } : {}),
      outside: rawSnapshot.pull.outside,
    };
    if (pullMeta.number !== undefined && pullMeta.number !== pr) {
      return makeResult({
        rulesRevision,
        pr,
        baseTip,
        head,
        lane,
        outcome: "refused",
        reason: "pull number does not match request",
        required,
      });
    }
  }

  const commits: LaneCommit[] = [];
  for (const entry of rawSnapshot.commits) {
    if (
      !isPlainObject(entry) ||
      typeof entry.oid !== "string" ||
      typeof entry.messageBody !== "string"
    ) {
      return makeResult({
        rulesRevision,
        pr,
        baseTip,
        head,
        lane,
        outcome: "waiting",
        reason: "incomplete or inconsistent lane evidence",
        required,
      });
    }
    const rawParentCount = entry.parentCount;
    let parentCount: number | undefined;
    if (rawParentCount !== undefined) {
      if (typeof rawParentCount !== "number" || !Number.isSafeInteger(rawParentCount) || rawParentCount < 0) {
        return makeResult({
          rulesRevision,
          pr,
          baseTip,
          head,
          lane,
          outcome: "waiting",
          reason: "incomplete or inconsistent lane evidence",
          required,
        });
      }
      parentCount = rawParentCount;
    }
    const author = parseOptionalIdentity(entry.author);
    const committer = parseOptionalIdentity(entry.committer);
    const verification = parseOptionalVerification(entry.verification);
    if (!author.ok || !committer.ok || !verification.ok) {
      return makeResult({
        rulesRevision,
        pr,
        baseTip,
        head,
        lane,
        outcome: "waiting",
        reason: "incomplete or inconsistent lane evidence",
        required,
      });
    }
    commits.push({
      oid: entry.oid,
      messageBody: entry.messageBody,
      origin: entry.origin as LaneCommit["origin"],
      ...(parentCount !== undefined ? { parentCount } : {}),
      ...(author.value !== undefined ? { author: author.value } : {}),
      ...(committer.value !== undefined ? { committer: committer.value } : {}),
      ...(verification.value !== undefined ? { verification: verification.value } : {}),
    });
  }

  const events: LaneEvidence[] = [];
  for (const entry of rawSnapshot.events) {
    if (
      !isPlainObject(entry) ||
      typeof entry.body !== "string" ||
      typeof entry.authorAssociation !== "string" ||
      typeof entry.isMinimized !== "boolean" ||
      (entry.id !== undefined && typeof entry.id !== "string")
    ) {
      return makeResult({
        rulesRevision,
        pr,
        baseTip,
        head,
        lane,
        outcome: "waiting",
        reason: "incomplete or inconsistent lane evidence",
        required,
      });
    }
    const id = typeof entry.id === "string" ? entry.id : "";
    if (entry.kind === "comment") {
      events.push({
        id,
        kind: "comment",
        body: entry.body,
        authorAssociation: entry.authorAssociation,
        isMinimized: entry.isMinimized,
      });
    } else if (entry.kind === "review") {
      if (
        (entry.state !== undefined && typeof entry.state !== "string") ||
        (entry.commitOid !== undefined && typeof entry.commitOid !== "string")
      ) {
        return makeResult({
          rulesRevision,
          pr,
          baseTip,
          head,
          lane,
          outcome: "waiting",
          reason: "incomplete or inconsistent lane evidence",
          required,
        });
      }
      events.push({
        id,
        kind: "review",
        state: typeof entry.state === "string" ? entry.state : "",
        commitOid: typeof entry.commitOid === "string" ? entry.commitOid : "",
        body: entry.body,
        authorAssociation: entry.authorAssociation,
        isMinimized: entry.isMinimized,
      });
    } else {
      events.push({
        id,
        kind: typeof entry.kind === "string" ? entry.kind : "",
        body: entry.body,
        authorAssociation: entry.authorAssociation,
        isMinimized: entry.isMinimized,
      } as unknown as LaneEvidence);
    }
  }

  const decision = decideLaneApprovals(
    {
      repository: rawSnapshot.repository,
      head: rawSnapshot.head,
      lane: rawSnapshot.lane,
      complete: rawSnapshot.complete,
      body: rawSnapshot.body,
      commits,
      events,
      ...(pullMeta ? { pull: pullMeta } : {}),
      ...(rawSnapshot.carriesOutside !== undefined ? { carriesOutside: rawSnapshot.carriesOutside } : {}),
    },
    rules,
  );
  return makeResult({
    rulesRevision,
    pr,
    baseTip,
    head: rawSnapshot.head,
    lane: rawSnapshot.lane,
    outcome: decision.outcome,
    reason: decision.reason,
    required: decision.required,
    authorLabs: decision.authorLabs,
    unknownCommits: decision.unknownCommits,
    approvals: decision.approvals,
    notices: decision.notices,
    delegated: decision.delegated,
  });
}

export function decideLane(snapshot: LaneSnapshot, rules: MergeEvidenceRules): ApprovalDecision {
  if (snapshot.format !== APPROVAL_SNAPSHOT_FORMAT) throw new Error("unsupported approval snapshot format");
  const c = decisionCollector();
  const scan = signatureEvents([...snapshot.comments], [...snapshot.reviews], rules, snapshot.head);
  void laneTrustedAuthor;
  // Re-scan with the lane trust set (collaborators included, as TeamCLI does).
  const events: SignatureEvent[] = [];
  const unknown: string[] = [];
  let seq = 0;
  const marker = String(rules.gateLog.marker ?? "");
  const laneVerdict = (body: string): "approve" | "changes" | "wrong-head" | null => commentVerdict(body, snapshot.head);
  for (const comment of snapshot.comments) {
    if (comment.isMinimized || !laneTrustedAuthor(comment)) continue;
    const body = comment.body ?? "";
    if (marker && body.includes(marker)) continue;
    const verdict = laneVerdict(body);
    if (!verdict) continue;
    const line = verdict === "changes" ? agentLineOf(body) : reviewerAgent(body);
    const lab = line ? reviewerLabOf(line, rules) : null;
    if (!lab) {
      if (line && (verdict === "approve" || verdict === "wrong-head") && !unknown.includes(line)) unknown.push(line);
      continue;
    }
    events.push({ lab, verdict, at: comment.created_at ?? "", seq: seq++, id: comment.id });
  }
  for (const review of snapshot.reviews) {
    if (review.isMinimized || !laneTrustedAuthor(review)) continue;
    const body = review.body ?? "";
    let verdict: "approve" | "changes" | "wrong-head" | null = null;
    if (review.state === "APPROVED") {
      const declared = laneVerdict(body);
      if (declared === "approve") verdict = review.commit_id === snapshot.head ? "approve" : "wrong-head";
      else if (declared === "wrong-head" || declared === "changes") verdict = declared;
    } else if (review.state === "CHANGES_REQUESTED") {
      verdict = review.commit_id === snapshot.head ? "changes" : null;
    } else if (review.state === "COMMENTED" && laneVerdict(body) === "changes") {
      verdict = "changes";
    }
    if (!verdict) continue;
    const line = verdict === "changes" ? agentLineOf(body) : reviewerAgent(body);
    const lab = line ? reviewerLabOf(line, rules) : null;
    if (!lab) {
      if (line && (verdict === "approve" || verdict === "wrong-head") && !unknown.includes(line)) unknown.push(line);
      continue;
    }
    events.push({ lab, verdict, at: review.submitted_at ?? "", seq: seq++, id: review.id });
  }
  void scan;
  const latest = new Map<string, SignatureEvent>();
  for (const event of events.slice().sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq)) latest.set(event.lab, event);
  const notes: string[] = [];
  let analysisLabs: string[] = [];
  let requiresTwoLabs = false;
  if (snapshot.commits) {
    const pull = snapshot.pull;
    const outsidePr = pull ? !isReleaseBotPr(pull, rules.repository) && isOutsideContributor(pull) : false;
    const analysis = analyzeCommitTrailers(snapshot.commits, {
      rules,
      headRef: pull?.head.ref,
      outsidePr,
      carriedNumbers: new Set(snapshot.carriedNumbers ?? []),
      carriedPulls: snapshot.carriedPulls ?? {},
      carriedPullErrors: snapshot.carriedPullErrors,
      hasCarriedPullReader: Boolean(snapshot.hasCarriedPullReader),
    });
    analysisLabs = analysis.labs;
    notes.push(...analysis.notes);
    for (const item of analysis.missing) c.missingPush(item.code, item.message);
    for (const refusal of analysis.refusals) c.refusedPush(refusal.code, refusal.message);
    requiresTwoLabs = analysis.hasOutsideCommit;
  }
  const authors = new Set([...(snapshot.authorLabs ?? []), ...analysisLabs]);
  const approvals = [...latest.values()].filter(event => event.verdict === "approve" && !authors.has(event.lab));
  for (const lab of [...latest.values()].filter(event => event.verdict === "wrong-head").map(event => event.lab).sort()) {
    c.missingPush("signature.wrong-head", `signature at an older head from ${lab}; needs a sign at this head`);
  }
  for (const signer of unknown) c.refusedPush("signature.unknown-lab", `signature from unrecognized Agent lab ${JSON.stringify(signer)}`);
  for (const lab of [...latest.values()].filter(event => event.verdict === "changes").map(event => event.lab).sort()) {
    c.refusedPush("signature.changes", `changes needed at head from ${lab}`);
  }
  const reviewerLabs = approvals.map(event => event.lab).sort();
  const requiredReviewers = requiresTwoLabs ? 2 : 1;
  if (reviewerLabs.length === 0) {
    if (requiredReviewers === 1) c.missingPush("signature.count", "no eligible cross-lab approval at head");
    else c.missingPush("signature.count", `cross-lab signatures at head: need ${requiredReviewers} distinct lab(s), have 0 (none)`);
  } else if (reviewerLabs.length < requiredReviewers) {
    c.missingPush(
      "signature.count",
      `cross-lab signatures at head: need ${requiredReviewers} distinct lab(s), have ${reviewerLabs.length} (${reviewerLabs.join(", ")})`,
    );
  }
  return c.decision("lane", snapshot.rulesRevision, {
    ok: c.refused.length === 0 && c.missing.length === 0,
    pending: c.refused.length === 0 && c.missing.length > 0,
    reviewerLabs,
    authorLabs: [...authors],
    countedSigns: countedSignsByLab(latest, [...authors]),
    ...(notes.length > 0 ? { notes } : {}),
  });
}

export function decide(profile: "merge-evidence", snapshot: MergeEvidenceSnapshot, rules: MergeEvidenceRules): ApprovalDecision;
export function decide(profile: "publish", snapshot: PublishSnapshot, rules: MergeEvidenceRules): ApprovalDecision;
export function decide(profile: "lane", snapshot: LaneSnapshot, rules: MergeEvidenceRules): ApprovalDecision;
export function decide(profile: ApprovalProfile, snapshot: ApprovalSnapshot, rules: MergeEvidenceRules): ApprovalDecision;
export function decide(profile: ApprovalProfile, snapshot: ApprovalSnapshot, rules: MergeEvidenceRules): ApprovalDecision {
  if (snapshot.format !== APPROVAL_SNAPSHOT_FORMAT) throw new Error("unsupported approval snapshot format");
  if (profile === "merge-evidence") return decideMergeEvidence(snapshot as MergeEvidenceSnapshot, rules);
  if (profile === "publish") return decidePublish(snapshot as PublishSnapshot, rules);
  if (profile === "lane") return decideLane(snapshot as LaneSnapshot, rules);
  throw new Error(`unknown approval profile: ${String(profile)}`);
}
