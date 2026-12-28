// Read the merge evidence for one pull request from GitHub and post the
// `merge-evidence` commit status on its head. It never checks out or runs the
// pull request's code: every input comes from the GitHub API.
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import {
  isIgnoredCiLabelRun,
  isOutsideContributor,
  isTeamCommit,
  listOpenPulls,
  matchesPullRequestRun,
  readCommitAgentTrailer,
  type JobSummary,
  type OpenPullHead,
} from "./main-ci-proof";
import { CLAIM_LABEL, CLOSING_ISSUES_QUERY, carriedPullNumbers, checkOutsideClaims, fixedIssueResult, isClaimExemptPull, parseClosingIssuesReferencesResponse } from "./outside-claims";
import { prPolicyRequest, resolvePrPolicyTargets, type PrSignalRequest, type SignalPull } from "./pr-policy-signal";
import {
  APPROVAL_SNAPSHOT_FORMAT,
  GATE_CORE_PATHS,
  FORWARD_MERGE_BRANCH,
  PR_COMMITS_CAP,
  PR_FILES_CAP,
  agentLineOf,
  authorLabs,
  cherryPickSources,
  decide,
  isDirectCheckFile,
  isGatedBase,
  isReleaseBotPr,
  isVerifiedReleaseBotCommit,
  labOf,
  laneOfChangedFiles,
  packageScripts,
  signatureEvents,
  parseGateLog,
  trustedAuthor,
  type CarriedPullEvidence,
  type Comment,
  type Commit,
  type CompareInfo,
  type GateLogRow,
  type GuardComparisonRef,
  type GuardJob,
  type MergeEvidenceRules,
  type PackageScripts,
  type GatePlanSnapshot,
  type MergeEvidenceSnapshot,
  type PackageReadOutcome,
  type ParsedGateLog,
  type Pull,
  type ReadOutcome,
  type ReleaseCommitFile,
  type ReleasePullSource,
  type ReleaseSourceEvidence,
  type Review,
  type RunInfo,
  type SignatureEvent,
} from "./approval-rules";
export type {
  CarriedPullEvidence,
  Comment,
  Commit,
  CompareInfo,
  GateLogRow,
  GuardComparisonRef,
  GuardJob,
  MergeEvidenceRules,
  ParsedGateLog,
  Pull,
  ReleaseCommitFile,
  ReleasePullSource,
  ReleaseSourceEvidence,
  Review,
  RunInfo,
};
export { RELEASE_BOT_BRANCH } from "./approval-rules";
export { readCommitAgentTrailer as commitAgentTrailer };
export {
  FORWARD_MERGE_BRANCH,
  GATE_CORE_PATHS,
  PR_COMMITS_CAP,
  PR_FILES_CAP,
  agentLineOf,
  authorLabs,
  cherryPickSources,
  decide,
  isDirectCheckFile,
  isGatedBase,
  isReleaseBotPr,
  isVerifiedReleaseBotCommit,
  labOf,
  laneOfChangedFiles,
  parseGateLog,
};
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
  lane?: string;
  reviewerLabs: string[];
  authorLabs: string[];
  fullCi: string[];
  behindBy: number | null;
  notes?: string[];
  historySync?: {
    historyOnly: boolean;
    declaration?: { secondParent: string; releaseBranch: string };
    baseTip: string;
  };
}

const CI_WORKFLOW_NAME = "CI";
const CI_WORKFLOW_PATH = ".github/workflows/ci.yml";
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
/**
 * The commits a release PR into main is judged by when GitHub cannot list them all, or null
 * for every other PR. A release carries all of next since the last one, often more than the
 * 250 commits GitHub lists for a pull request. What is in next came in through this gate, so
 * such a release answers for the commits next does not have. An incomplete answer is a gap.
 */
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

async function releaseSourceLabs(input: EvidenceInput, commits: Commit[], missing: string[], refused: string[], notes: string[] = []): Promise<string[]> {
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
    if (!Array.isArray(files)) {
      missing.push(`release commit ${short} has an unreadable file list`);
      continue;
    }
    if ((commit.parents?.length ?? 0) > 1) continue;
    if (files.length === 0) {
      notes.push(`release commit ${short} has an empty file list without a proven source PR; judged by its own Agent line`);
      continue;
    }
    const names = files.flatMap(file => file.previous_filename ? [file.filename, file.previous_filename] : [file.filename]);
    if (names.some(file => !releaseBookkeepingFile(file))) {
      notes.push(`release commit ${short} changes files outside release bookkeeping without a proven source PR; judged by its own Agent line`);
    } else if (names.includes("package.json")) {
      const parent = commit.parents?.[0]?.sha;
      const { value: previous } = await readAvailable(() => parent ? input.readPackageJson?.(parent) ?? null : null);
      const { value: current } = await readAvailable(() => input.readPackageJson?.(commit.sha) ?? null);
      if (!previous || !current) missing.push(`release commit ${short} has unreadable package.json version evidence`);
      else if (!isPackageJsonVersionOnly(previous, current)) {
        notes.push(`release commit ${short} changes package.json beyond its version without a proven source PR; judged by its own Agent line`);
      }
    }
  }
  return [...labs];
}

/** The complete evidence check; returns every gap split into refused and missing instead of stopping at the first. */
export const verifyEvidence = async (input: EvidenceInput): Promise<EvidenceResult> => {
  const { rules, head, pull, branchTip, changedFiles, comments, reviews } = input;
  const releaseApplies = pull.base.ref === "main" && RELEASE_HEAD_RE.test(pull.head.ref ?? "") &&
    pull.head.repo?.full_name === rules.repository &&
    Math.max(input.commits.length, pull.commits ?? 0) >= PR_COMMITS_CAP;
  let release: { applies: false } | { applies: true; commits: Commit[]; gap?: string } = { applies: false };
  if (releaseApplies) {
    const compared = await retryEvidenceRead(async () => input.compare("next", head));
    const comparedCommits = compared?.commits;
    const total = compared?.total_commits;
    if (!Array.isArray(comparedCommits) || typeof total !== "number" || total !== comparedCommits.length || total >= PR_COMMITS_CAP) {
      const listed = Array.isArray(comparedCommits) ? comparedCommits.length : "none";
      release = { applies: true, commits: [], gap: `release commits not in next cannot be verified (${total ?? "unknown"} in total, ${listed} listed)` };
    } else {
      release = { applies: true, commits: comparedCommits };
    }
  }
  const commits = release.applies ? release.commits : input.commits;
  const releaseBotPr = isReleaseBotPr(pull, rules.repository);
  const outsidePr = !releaseBotPr && isOutsideContributor(pull);

  let claimConflict: string | null = null;
  const claimNotices: string[] = [];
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
    claimConflict = claimCheck.conflict;
    claimNotices.push(...claimCheck.notices);
  }

  const releaseMissing: string[] = [];
  const releaseRefused: string[] = [];
  const releaseNotes: string[] = [];
  const carriedAuthors = await releaseSourceLabs(input, commits, releaseMissing, releaseRefused, releaseNotes);

  const carriedNumbers = !outsidePr ? [...carriedPullNumbers(pull.body)] : [];
  const carriedPulls: Record<string, CarriedPullEvidence | null> = {};
  const carriedPullErrors: Record<string, string> = {};
  const hasCarriedPullReader = Boolean(input.readCarriedPull);
  const hasInvalidTeamCommit = !outsidePr && commits.some(commit => {
    if ((commit.parents?.length ?? 0) > 1) return false;
    if (isVerifiedReleaseBotCommit(commit, pull.head.ref)) return false;
    if (!isTeamCommit(commit)) return false;
    const model = readCommitAgentTrailer(commit.commit?.message ?? "");
    return model === null || labOf(model, rules) === null;
  });
  const mayNeedCarriedPull = !outsidePr && !hasInvalidTeamCommit && commits.some(commit => {
    if ((commit.parents?.length ?? 0) > 1) return false;
    if (isVerifiedReleaseBotCommit(commit, pull.head.ref)) return false;
    return true;
  });
  if (hasCarriedPullReader && carriedNumbers.length > 0 && mayNeedCarriedPull) {
    for (const number of carriedNumbers) {
      try {
        carriedPulls[String(number)] = await input.readCarriedPull!(number);
      } catch (error) {
        if (!(error instanceof TransientEvidenceReadError)) throw error;
        carriedPullErrors[String(number)] = error.message;
      }
    }
  }

  const marker = String(rules.gateLog.marker ?? "");
  const gateLogs = comments
    .filter(comment => !comment.isMinimized && trustedAuthor(comment) && typeof comment.body === "string" && comment.body.includes(marker))
    .map(comment => ({ comment, body: comment.body ?? "", parsed: parseGateLog(comment.body ?? "", rules) }));
  const gatedBase = isGatedBase(pull.base.ref, rules);
  const atHead = gateLogs.filter(entry => entry.parsed.head === head);

  // The signature events are pure; derive the history-sync flag here only so
  // the caller can select the expected coverage jobs before decide() runs.
  let integrationApprovals: string[] = [];
  if (!outsidePr) {
    const events = signatureEvents(comments, reviews, rules, head).events;
    const latest = new Map<string, SignatureEvent>();
    for (const event of events.slice().sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq)) latest.set(event.lab, event);
    integrationApprovals = [...latest.values()].filter(event => event.verdict === "approve").map(event => event.lab).sort();
  }
  const historySyncSameRepo = typeof pull.head.repo?.full_name === "string" && pull.head.repo.full_name === rules.repository;
  let historyOnlyValid = false;
  if (snapshotHistorySync(input) && pull.base.ref === "next" && !outsidePr) {
    const hs = attributeHistoryOnlySync({
      base: branchTip,
      head,
      pullBaseRef: pull.base.ref,
      sameRepo: historySyncSameRepo,
      body: pull.body,
      replay: input.historySync!.replay,
      releaseProof: input.historySync!.releaseProof,
      integrationApprovals,
      integrationChangesRequested: [],
      requiredReviewers: 2,
    });
    historyOnlyValid = hs.historyOnly === true && hs.ok === true;
  }

  const compares: Record<string, ReadOutcome<CompareInfo>> = {};
  const runs: Record<string, ReadOutcome<RunInfo>> = {};
  const runJobs: Record<string, ReadOutcome<JobSummary[]>> = {};
  let gatePlan: GatePlanSnapshot | undefined;

  if (outsidePr) {
    const matchingCi = (input.headRuns ?? [])
      .filter(run => run.event === "pull_request" && run.path === CI_WORKFLOW_PATH && !isIgnoredCiLabelRun(run) && matchesPullRequestRun(pull, run))
      .sort((a, b) => Number(b.id) - Number(a.id));
    const latestCi = matchingCi[0];
    if (latestCi && latestCi.status === "completed" && latestCi.conclusion === "success") {
      const id = String(latestCi.id);
      runJobs[id] = await readAvailable(() => input.runJobs(id));
    }
  } else if (atHead.length === 1 && gatedBase) {
    const { parsed } = atHead[0]!;
    const next = parsed.next;
    const comparison = { base: next ?? branchTip, branch: pull.base.ref, head };
    const needsDirectScripts = input.expectedJobs === undefined && changedFiles.some(isDirectCheckFile);
    const packageRequested = pull.base.ref === "main" || needsDirectScripts;
    const packageReaderPresent = Boolean(input.readPackageJson);
    const pullLabels = (pull.labels ?? []).map(label => label.name ?? "").filter(Boolean);
    const effectiveCoverage: ExpectedCoverageOptions = {
      removedFiles: input.removedFiles,
      labels: pullLabels,
      contextRoot: input.contextRoot,
    };
    let basePackage: PackageReadOutcome = { state: "ok", value: null };
    let headPackage: PackageReadOutcome = { state: "ok", value: null };
    let basePkg: Record<string, unknown> | null = null;
    let headPkg: Record<string, unknown> | null = null;
    let coverageUnavailable = false;
    let packageEvidenceInvalid = false;
    if (packageRequested) {
      const refs = [
        { side: "base", ref: pull.base.sha },
        { side: "head", ref: head },
      ] as const;
      const reads = await Promise.allSettled(refs.map(async ({ ref }) =>
        readAvailable(() => input.readPackageJson?.(ref) ?? null),
      ));
      for (const [index, read] of reads.entries()) {
        const side = refs[index]!.side;
        let outcome: PackageReadOutcome;
        let pkg: Record<string, unknown> | null = null;
        let scripts: PackageScripts | undefined;
        if (read.status === "rejected") {
          if (!(read.reason instanceof InvalidPackageEvidence)) throw read.reason;
          outcome = { state: "invalid", message: read.reason.message };
          packageEvidenceInvalid = true;
        } else if (read.value.transient) {
          outcome = { state: "transient" };
          coverageUnavailable = true;
        } else {
          pkg = read.value.value;
          outcome = { state: "ok", value: pkg };
          scripts = packageScripts(pkg);
          if (needsDirectScripts && scripts === undefined) packageEvidenceInvalid = true;
          else if (input.readPackageJson && pkg === null) packageEvidenceInvalid = true;
        }
        if (side === "base") {
          basePackage = outcome;
          basePkg = pkg;
          effectiveCoverage.baseScripts = outcome.state === "transient" || outcome.state === "invalid" ? {} : scripts;
        } else {
          headPackage = outcome;
          headPkg = pkg;
          effectiveCoverage.headScripts = outcome.state === "transient" || outcome.state === "invalid" ? {} : scripts;
        }
      }
    }
    void coverageUnavailable;
    void packageEvidenceInvalid;
    let releaseType: "minor" | "patch" | "docs" | null = null;
    let requireFullGroups: boolean;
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
    gatePlan = {
      basePackage, headPackage, packageRequested, needsDirectScripts, packageReaderPresent,
      headScripts: effectiveCoverage.headScripts, releaseType, requireFullGroups,
      selectionContextError, expectedJobs: allJobs,
    };
    if (next) {
      compares[`${next}...${head}`] = await readAvailable(() => input.compare(next, head));
      compares[`${next}...${branchTip}`] = await readAvailable(() => input.compare(next, branchTip));
    }
    for (const id of parsed.fullCi) {
      const runOutcome = await readAvailable(() => input.run(id));
      runs[id] = runOutcome;
      const run = runOutcome.value;
      if (run && run.name === CI_WORKFLOW_NAME && run.path === CI_WORKFLOW_PATH &&
          run.head_sha === head && run.status === "completed" && run.conclusion === "success") {
        runJobs[id] = await readAvailable(() => input.runJobs(id));
      }
    }
  }
  compares[`${branchTip}...${head}`] = await readAvailable(() => input.compare(branchTip, head));

  const snapshot: MergeEvidenceSnapshot = {
    format: APPROVAL_SNAPSHOT_FORMAT,
    rulesRevision: rules.source?.commit ?? "",
    head,
    pull,
    branchTip,
    changedFiles,
    removedFiles: input.removedFiles,
    fileCount: input.fileCount,
    extraCorePaths: input.extraCorePaths,
    openPulls: input.openPulls,
    claimedIssues: input.claimedIssues ? [...input.claimedIssues] : undefined,
    confirmedIssues: input.confirmedIssues ? [...input.confirmedIssues] : undefined,
    headRuns: input.headRuns,
    commits: input.commits,
    comments,
    reviews,
    teamLogins: input.teamLogins,
    historySync: input.historySync,
    release,
    carriedAuthors,
    releaseMissing,
    releaseRefused,
    ...(releaseNotes.length > 0 ? { releaseNotes } : {}),
    carriedNumbers,
    carriedPulls,
    ...(Object.keys(carriedPullErrors).length > 0 ? { carriedPullErrors } : {}),
    hasCarriedPullReader,
    claimConflict,
    claimNotices,
    gateLogs,
    gatePlan,
    compares,
    runs,
    runJobs,
  };
  const decision = decide("merge-evidence", snapshot, rules);
  for (const notice of decision.notices ?? []) console.log(`merge-evidence: ${notice}`);
  const allNotes = decision.notes ?? [];
  if (allNotes.length > 0) {
    const noteCommits: string[] = [];
    for (const note of allNotes) {
      const match = /\b(?:release |carried )?commit ([0-9a-f]{7,40})\b/i.exec(note);
      if (match && !noteCommits.includes(match[1]!)) noteCommits.push(match[1]!);
    }
    console.log(`merge-evidence: PR #${pull.number} notes ${allNotes.length}; first commits ${noteCommits.slice(0, 3).join(", ") || "none"}`);
  }
  return {
    ok: decision.ok,
    pending: decision.pending,
    gaps: decision.gaps,
    missing: decision.missing,
    refused: decision.refused,
    lane: decision.lane,
    reviewerLabs: decision.reviewerLabs,
    authorLabs: decision.authorLabs,
    fullCi: decision.fullCi,
    behindBy: decision.behindBy,
    ...(decision.notes && decision.notes.length > 0 ? { notes: decision.notes } : {}),
    ...(decision.historySync
      ? { historySync: decision.historySync as EvidenceResult["historySync"] }
      : {}),
  };
};

function snapshotHistorySync(input: EvidenceInput): boolean {
  return Boolean(input.historySync);
}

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

const readCarriedPullEvidence = async (
  read: Request,
  number: number,
  repository: string,
): Promise<CarriedPullEvidence | null> => {
  const carriedPull = await retryEvidenceRead(async () => {
    const response = await read(`pulls/${number}`);
    if (response.status === 404 || response.status === 410) return null;
    if (!response.ok) throw new TransientEvidenceReadError(`carried PR #${number} (pulls/${number}) returned ${response.status}`);
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new TransientEvidenceReadError(`carried PR #${number} (pulls/${number}) returned invalid JSON`);
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new TransientEvidenceReadError(`carried PR #${number} (pulls/${number}) returned unexpected payload`);
    }
    return data as CarriedPullEvidence["pull"];
  });
  if (!carriedPull) return null;
  if (carriedPull.number !== number) return { pull: carriedPull, commits: [] };
  const baseRepo = carriedPull.base?.repo?.full_name;
  if (typeof baseRepo !== "string" || baseRepo.trim().length === 0) return { pull: carriedPull, commits: [] };
  if (baseRepo !== repository) return { pull: carriedPull, commits: [] };
  if (!isOutsideContributor(carriedPull)) return { pull: carriedPull, commits: [] };
  const commits: { sha: string }[] = [];
  for (let page = 1; ; page++) {
    const { items, hasNext } = await retryEvidenceRead(async () => {
      const response = await read(`pulls/${number}/commits?per_page=100&page=${page}`);
      if (!response.ok) throw new TransientEvidenceReadError(`carried PR #${number} (pulls/${number}/commits) page ${page} returned ${response.status}`);
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        throw new TransientEvidenceReadError(`carried PR #${number} (pulls/${number}/commits) page ${page} returned invalid JSON`);
      }
      if (!Array.isArray(data)) {
        throw new TransientEvidenceReadError(`carried PR #${number} (pulls/${number}/commits) page ${page} did not return a JSON array`);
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
        readCarriedPull: number => readCarriedPullEvidence(readRequest, number, rules.repository),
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
