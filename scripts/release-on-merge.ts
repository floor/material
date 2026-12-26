// scripts/release-on-merge.ts
//
// Decision logic for OD-20261213-04:
// (a) Publish on merge into `main` when a PR labelled `release` merges (and on
//     stable `v*` tag pushes), verified by:
//       1. Tested merge tree (`pr-merge-proof.json` from `verifyPrTestedTreeRun`)
//          matching the release commit's tree with full green `ci-ok`, either on
//          the release PR or on a merged fix PR into `X.Y.x` (one CI per patch).
//       2. Unambiguous cross-lab `Approve at <head>` sign from a hard-coded
//          team login (`floor`, `drjonze`), not superseded by a later team
//          `Changes requested at <head>`, from a lab different from every
//          author lab. A plain head commit names its author in its terminal
//          `Agent:` trailer; a merge head is the merger's commit, so its labs
//          come from the merged PRs' own commits instead.
//       3. `+1 patch` or `+1 minor` version bump over npm `latest` (major,
//          prerelease, equal, or lower refused).
//       4. Matching `## [X.Y.Z]` section in `CHANGELOG.md`.
// (b) Roll back npm `latest` via workflow_dispatch only to an existing
//     published stable version strictly earlier than current `latest`.
import assert from "node:assert/strict";
import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  verifyPrTestedTreeRun,
  type JobSummary,
  type MergeProof,
  type PrTestedTreePull,
} from "./main-ci-proof";

const SHA_RE = /^[0-9a-f]{40}$/;
const STABLE_SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const RELEASE_BRANCH_RE = /^\d+\.\d+\.x$/;
const ARTIFACT = "pr-merge-proof";
const RECEIPT_FILE = `${ARTIFACT}.json`;

export interface StableVersion {
  major: number;
  minor: number;
  patch: number;
}

export function parseStableVersion(text: string): StableVersion | null {
  const m = STABLE_SEMVER_RE.exec(text.trim());
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

export function compareStableVersion(a: StableVersion, b: StableVersion): number {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  return 0;
}

const KNOWN_LAB_MODELS: ReadonlyArray<readonly [string, RegExp]> = [
  ["anthropic", /^(claude|anthropic)\b/i],
  ["google", /^(gemini|google)\b/i],
  ["deepseek", /^deepseek\b/i],
  ["zhipu", /^(glm|zhipu|zhipuai)\b/i],
  ["xai", /^(grok|xai)\b/i],
  ["mistral", /^mistral\b/i],
  ["openai", /^(gpt|codex|openai|o[134]|sol|astra)\b/i],
];

const LAB_MENTION_PATTERNS: ReadonlyArray<readonly [string, RegExp]> = [
  ["anthropic", /\b(claude|anthropic)\b/i],
  ["google", /\b(gemini|google)\b/i],
  ["deepseek", /\bdeepseek\b/i],
  ["zhipu", /\b(glm|zhipu|zhipuai)\b/i],
  ["xai", /\b(grok|xai)\b/i],
  ["mistral", /\bmistral\b/i],
  ["openai", /\b(gpt|codex|openai|o[134]|sol|astra)\b/i],
];

/**
 * Resolve a model label to its lab only when it starts with a known model
 * family and mentions no second lab (ambiguous labels like "Claude Gemini" are
 * rejected).
 */
export function detectLab(model: string): string | null {
  const trimmed = model.trim();
  if (!trimmed) return null;
  const mentioned = LAB_MENTION_PATTERNS.filter(([, re]) => re.test(trimmed)).map(([lab]) => lab);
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

export function verifyVersionBump(
  candidate: string,
  currentLatest: string,
  packageName = "material",
  publishedVersions: readonly string[] = [],
): { ok: true; kind: "patch" | "minor" } | { ok: false; reason: string } {
  const next = parseStableVersion(candidate);
  if (!next) {
    return { ok: false, reason: `version "${candidate}" is not a stable X.Y.Z release (prereleases are refused)` };
  }
  if (packageName === "material" && next.major < 3) {
    return { ok: false, reason: `material ${candidate} is below 3.0.0` };
  }
  const latest = parseStableVersion(currentLatest);
  if (!latest) {
    return { ok: false, reason: `npm latest "${currentLatest}" is not a stable X.Y.Z version` };
  }
  if (next.major > latest.major) {
    return { ok: false, reason: `major bump ${currentLatest} -> ${candidate} is refused for automatic publish` };
  }
  if (compareStableVersion(next, latest) <= 0) {
    return { ok: false, reason: `version ${candidate} is equal to or lower than npm latest ${currentLatest}` };
  }
  const publishedSet = new Set(publishedVersions);
  if (publishedSet.has(candidate)) {
    return { ok: false, reason: `version ${candidate} is already published on npm` };
  }
  let highestPublishedPatch = latest.patch;
  for (const raw of publishedVersions) {
    const parsed = parseStableVersion(raw);
    if (parsed && parsed.major === latest.major && parsed.minor === latest.minor && parsed.patch > highestPublishedPatch) {
      highestPublishedPatch = parsed.patch;
    }
  }
  const expectedPatch = `${latest.major}.${latest.minor}.${highestPublishedPatch + 1}`;
  if (next.major === latest.major && next.minor === latest.minor && next.patch === highestPublishedPatch + 1) {
    return { ok: true, kind: "patch" };
  }
  if (next.major === latest.major && next.minor === latest.minor + 1 && next.patch === 0) {
    return { ok: true, kind: "minor" };
  }
  return {
    ok: false,
    reason: `version ${candidate} must be exactly one patch (${expectedPatch}) or one minor (${latest.major}.${latest.minor + 1}.0) above npm latest ${currentLatest}`,
  };
}

export function verifyChangelogSection(changelog: string, version: string): boolean {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^## \\[${escaped}\\](?:\\s|$)`, "m").test(changelog);
}

export function verifyRollbackVersion(
  target: string,
  currentLatest: string,
  publishedVersions: readonly string[],
): { ok: true; target: string; from: string } | { ok: false; reason: string } {
  const parsedTarget = parseStableVersion(target);
  if (!parsedTarget) {
    return { ok: false, reason: `rollback target "${target}" is not a stable X.Y.Z version` };
  }
  const parsedLatest = parseStableVersion(currentLatest);
  if (!parsedLatest) {
    return { ok: false, reason: `current npm latest "${currentLatest}" is not a stable X.Y.Z version` };
  }
  if (!publishedVersions.includes(target.trim())) {
    return { ok: false, reason: `version ${target} does not exist in npm published versions` };
  }
  if (compareStableVersion(parsedTarget, parsedLatest) >= 0) {
    return { ok: false, reason: `rollback target ${target} must be strictly earlier than current npm latest ${currentLatest}` };
  }
  return { ok: true, target: target.trim(), from: currentLatest.trim() };
}

export interface GitCommit {
  sha: string;
  message: string;
  tree: { sha: string };
  parents: { sha: string }[];
}

interface PullRequest extends PrTestedTreePull {
  merge_commit_sha: string;
  labels: { name: string }[];
}

interface PullRequestCommit extends RepoCommit {
  sha: string;
}

/**
 * Author labs of the code being released. A plain head commit names its author
 * in its own terminal `Agent:` trailer (or is a proven release-bot commit on
 * `release/X.Y.Z`). A merge head (a merged PR's merge commit, such as the merge
 * of a PR into next later promoted to main) is the merger's commit, so its own
 * trailer names the merger, not the author: take the labs from the merged PRs'
 * own commits instead.
 */
export async function resolveAuthorLabs(
  sha: string,
  commit: GitCommit,
  root: string,
  evidence: Pick<ReleaseMergeEvidence, "api">,
  headRef?: string,
): Promise<{ ok: true; labs: string[] } | { ok: false; reason: string }> {
  if (commit.parents.length === 2) {
    const pulls = await evidence.api<PullRequest[]>(`${root}/commits/${sha}/pulls?per_page=100`);
    const merged = pulls.filter((p) => p.merge_commit_sha === sha && !!p.merged_at);
    if (merged.length === 0) {
      return { ok: false, reason: `merge head ${sha} merges no PR to read the author lab from` };
    }
    const labs = new Set<string>();
    for (const mergedPull of merged) {
      const detail = await evidence.api<{ commits?: number | null; head?: { ref?: string } }>(`${root}/pulls/${mergedPull.number}`);
      const reported = typeof detail.commits === "number" && Number.isSafeInteger(detail.commits) && detail.commits > 0
        ? detail.commits
        : null;
      if (reported === null) {
        return { ok: false, reason: `merged PR #${mergedPull.number} reports no commit total` };
      }
      const mergedHeadRef = mergedPull.head?.ref ?? detail.head?.ref;
      const bySha = new Map<string, PullRequestCommit>();
      for (let page = 1; page <= 10; page++) {
        const batch = await evidence.api<PullRequestCommit[]>(`${root}/pulls/${mergedPull.number}/commits?per_page=100&page=${page}`);
        for (const prCommit of batch) bySha.set(prCommit.sha, prCommit);
        if (batch.length < 100) break;
      }
      if (bySha.size !== reported) {
        return { ok: false, reason: `merged PR #${mergedPull.number} commit evidence is incomplete (${bySha.size} distinct of ${reported} reported)` };
      }
      for (const prCommit of bySha.values()) {
        const author = parseCommitAuthorLab(prCommit.commit?.message ?? "");
        if (author) {
          labs.add(author.lab);
          continue;
        }
        if (isVerifiedReleaseBotCommit(prCommit, mergedHeadRef)) {
          labs.add(RELEASE_BOT_LAB);
          continue;
        }
        return { ok: false, reason: `merged PR #${mergedPull.number} commit ${prCommit.sha} lacks an unambiguous terminal Agent: trailer` };
      }
    }
    return { ok: true, labs: [...labs].sort() };
  }
  const author = parseCommitAuthorLab(commit.message);
  if (author) return { ok: true, labs: [author.lab] };
  if (headRef && RELEASE_PR_BRANCH_RE.test(headRef)) {
    try {
      const repoCommit = await evidence.api<RepoCommit>(`${root}/commits/${sha}`);
      if (isProvenReleaseBotHead(repoCommit, headRef)) {
        return { ok: true, labs: [RELEASE_BOT_LAB] };
      }
    } catch {
      // Fall through to standard rejection when REST commit cannot be proven.
    }
  }
  return { ok: false, reason: `head commit ${sha} lacks an unambiguous terminal Agent: trailer` };
}

export interface ReleaseMergeInput {
  repository: string;
  sha: string;
  packageName: string;
  packageVersion: string;
  changelog: string;
  teamLogins: readonly string[];
  /** When true (stable tag push), a missing `release` PR/label refuses instead of skipping. */
  requireRelease?: boolean;
}

export interface ReleaseMergeEvidence {
  api<T>(path: string): Promise<T>;
  jobs(run: number): Promise<JobSummary[]>;
  receipt(run: number): Promise<MergeProof>;
  comments(pull: number): Promise<IssueComment[]>;
  npmLatest(packageName: string): Promise<string>;
  npmPublishedVersions?(packageName: string): Promise<readonly string[]>;
}

export type ReleaseMergeResult =
  | { release: false; reason: string }
  | { release: true; ok: false; message: string }
  | {
    release: true;
    ok: true;
    version: string;
    priorLatest: string;
    pull: number;
    head: string;
    ciHead: string;
    ciPull: number;
    run: number;
    tree: string;
    reviewer: string;
    message: string;
  };

export async function verifyReleaseOnMerge(
  input: ReleaseMergeInput,
  evidence: ReleaseMergeEvidence,
): Promise<ReleaseMergeResult> {
  const skipOrRefuse = (reason: string): ReleaseMergeResult =>
    input.requireRelease ? { release: true, ok: false, message: reason } : { release: false, reason };

  if (!input.repository || !SHA_RE.test(input.sha)) {
    return skipOrRefuse("invalid repository or SHA");
  }
  const root = `repos/${input.repository}`;

  const mergeCommit = await evidence.api<GitCommit>(`${root}/git/commits/${input.sha}`);
  if (mergeCommit.sha !== input.sha || !SHA_RE.test(mergeCommit.tree?.sha) || mergeCommit.parents.length !== 2) {
    return skipOrRefuse("pushed commit is not a merge commit");
  }
  const firstParent = mergeCommit.parents[0]!.sha;
  const secondParent = mergeCommit.parents[1]!.sha;

  const pulls = await evidence.api<PullRequest[]>(`${root}/commits/${input.sha}/pulls?per_page=100`);
  const mergedIntoMain = pulls.filter(
    (p) => p.merge_commit_sha === input.sha && !!p.merged_at && p.base.ref === "main"
      && p.head.repo?.id === p.base.repo.id && p.head.sha === secondParent,
  );
  if (mergedIntoMain.length !== 1) {
    return skipOrRefuse("no unique merged PR into main for pushed commit");
  }
  const [pull] = mergedIntoMain;
  const hasReleaseLabel = (pull!.labels ?? []).some((l) => l.name === "release");
  if (!hasReleaseLabel) {
    return skipOrRefuse(`PR #${pull!.number} is not labelled release`);
  }

  // From here on, this IS a release-labelled PR merge into main: every check MUST pass or we refuse loudly.
  const headCommit = await evidence.api<GitCommit>(`${root}/git/commits/${pull!.head.sha}`);
  if (headCommit.sha !== pull!.head.sha || !SHA_RE.test(headCommit.tree?.sha)) {
    return { release: true, ok: false, message: `PR #${pull!.number}: could not read head commit ${pull!.head.sha}` };
  }

  // 0. Version bump: +1 patch or +1 minor over npm latest (major/prerelease/lower/equal refused).
  //    The kind decides whether a scoped receipt can satisfy the tested-tree proof.
  const currentLatest = await evidence.npmLatest(input.packageName);
  const publishedVersions = evidence.npmPublishedVersions
    ? await evidence.npmPublishedVersions(input.packageName)
    : [];
  const bump = verifyVersionBump(input.packageVersion, currentLatest, input.packageName, publishedVersions);
  if (bump.ok === false) {
    return { release: true, ok: false, message: `PR #${pull!.number}: ${bump.reason}` };
  }

  // 1. Tested merge tree proof (`pr-merge-proof.json` + full green `ci-ok`) on the release PR,
  //    or (one CI per patch) on a unique merged fix PR into `X.Y.x` whose tested merge tree equals the release tree.
  let ciHead = pull!.head.sha;
  let ciPull = pull!.number;
  let ciResult = await verifyPrTestedTreeRun(root, pull!, firstParent, mergeCommit.tree.sha, evidence, undefined, bump.kind);

  if (!ciResult.ok && headCommit.parents.length === 2) {
    const fixBase = headCommit.parents[0]!.sha;
    const fixHeadSha = headCommit.parents[1]!.sha;
    try {
      const fixPulls = await evidence.api<PullRequest[]>(`${root}/commits/${pull!.head.sha}/pulls?per_page=100`);
      const mergedFix = fixPulls.filter(
        (p) => p.merge_commit_sha === pull!.head.sha && !!p.merged_at
          && RELEASE_BRANCH_RE.test(p.base.ref)
          && p.base.repo.id === pull!.base.repo.id
          && p.head.repo?.id === p.base.repo.id
          && p.head.sha === fixHeadSha,
      );
      if (mergedFix.length === 1) {
        const [fixPr] = mergedFix;
        const fixCi = await verifyPrTestedTreeRun(root, fixPr!, fixBase, mergeCommit.tree.sha, evidence, undefined, bump.kind);
        if (fixCi.ok) {
          ciHead = fixPr!.head.sha;
          ciPull = fixPr!.number;
          ciResult = fixCi;
        }
      }
    } catch {
      // Keep primary ciResult reason.
    }
  }
  if (ciResult.ok === false) {
    return { release: true, ok: false, message: `PR #${pull!.number}: ${ciResult.reason}` };
  }

  // 2. Cross-lab sign from a hard-coded team login at exact release PR head SHA,
  //    not superseded by a later team `Changes requested at <sha>`. Author
  //    evidence that is missing, incomplete or ambiguous is refused; reusing a
  //    patch CI never replaces it with the CI head's own trailer.
  const authorLabs = await resolveAuthorLabs(pull!.head.sha, headCommit, root, evidence, pull!.head.ref);
  if (authorLabs.ok === false) {
    return { release: true, ok: false, message: `PR #${pull!.number}: ${authorLabs.reason}` };
  }
  const comments = await evidence.comments(pull!.number);
  const sign = verifyCrossLabSign(comments, pull!.head.sha, authorLabs.labs, input.teamLogins);
  if (sign.ok === false) {
    return { release: true, ok: false, message: `PR #${pull!.number}: cross-lab sign failed (${sign.reason})` };
  }

  // 3. Changelog section ## [X.Y.Z].
  if (!verifyChangelogSection(input.changelog, input.packageVersion)) {
    return { release: true, ok: false, message: `PR #${pull!.number}: CHANGELOG.md has no ## [${input.packageVersion}] section` };
  }

  return {
    release: true,
    ok: true,
    version: input.packageVersion,
    priorLatest: currentLatest,
    pull: pull!.number,
    head: pull!.head.sha,
    ciHead,
    ciPull,
    run: ciResult.run,
    tree: mergeCommit.tree.sha,
    reviewer: `${sign.login} (${sign.model})`,
    message: `Release PR #${pull!.number} matches the tested merge tree of PR #${ciPull} (head ${ciHead}, CI ${ciResult.run} green). Signed by ${sign.login} (${sign.reviewerLab} != ${authorLabs.labs.join(", ")}). ${bump.kind} ${currentLatest} -> ${input.packageVersion}`,
  };
}

async function command(args: string[]): Promise<string> {
  const child = Bun.spawn(args, { stdout: "pipe", stderr: "ignore", signal: AbortSignal.timeout(15_000) });
  const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  assert.equal(code, 0, `${args[0]} failed`);
  return output.trim();
}

function liveEvidence(repository: string): ReleaseMergeEvidence {
  return {
    async api<T>(path: string): Promise<T> {
      return JSON.parse(await command(["gh", "api", path])) as T;
    },
    async jobs(run: number): Promise<JobSummary[]> {
      const out = await command([
        "gh", "api", "--paginate",
        `repos/${repository}/actions/runs/${run}/jobs?per_page=100`,
        "--jq", ".jobs[] | {name, conclusion}",
      ]);
      return out.split("\n").filter(Boolean).map((line) => JSON.parse(line) as JobSummary);
    },
    async receipt(run: number): Promise<MergeProof> {
      const dir = await mkdtemp(join(tmpdir(), "material-release-ci-"));
      try {
        await command(["gh", "run", "download", String(run), "--repo", repository, "--name", ARTIFACT, "--dir", dir]);
        return await Bun.file(join(dir, RECEIPT_FILE)).json() as MergeProof;
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    async comments(pull: number): Promise<IssueComment[]> {
      const out = await command([
        "gh", "api", "--paginate",
        `repos/${repository}/issues/${pull}/comments?per_page=100`,
        "--jq", ".[] | {id, body, user: {login: .user.login}}",
      ]);
      return out.split("\n").filter(Boolean).map((line) => JSON.parse(line) as IssueComment);
    },
    async npmLatest(packageName: string): Promise<string> {
      const res = await fetch(`https://registry.npmjs.org/-/package/${encodeURIComponent(packageName)}/dist-tags`);
      assert(res.ok, `failed to read npm dist-tags for ${packageName} (HTTP ${res.status})`);
      const data = await res.json() as { latest?: string };
      assert(typeof data.latest === "string" && data.latest.length > 0, `npm latest tag missing for ${packageName}`);
      return data.latest;
    },
    async npmPublishedVersions(packageName: string): Promise<readonly string[]> {
      const res = await fetch(`https://registry.npmjs.org/${encodeURIComponent(packageName)}`, {
        headers: { Accept: "application/vnd.npm.install-v1+json" },
      });
      assert(res.ok, `failed to read npm versions for ${packageName} (HTTP ${res.status})`);
      const data = await res.json() as { versions?: Record<string, unknown> };
      return Object.keys(data.versions ?? {});
    },
  };
}

async function runVerifyCli(requireRelease: boolean): Promise<void> {
  const { GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, TEAM_LOGINS } = process.env;
  assert(GITHUB_REPOSITORY && GITHUB_SHA && SHA_RE.test(GITHUB_SHA), "GITHUB_REPOSITORY and GITHUB_SHA are required");
  assert(TEAM_LOGINS, "TEAM_LOGINS must be set by the workflow");
  const pkg = await Bun.file("package.json").json() as { name: string; version: string };
  const changelog = await Bun.file("CHANGELOG.md").text();
  const teamLogins = TEAM_LOGINS.split(",").map((s) => s.trim()).filter(Boolean);

  const result = await verifyReleaseOnMerge(
    {
      repository: GITHUB_REPOSITORY,
      sha: GITHUB_SHA,
      packageName: pkg.name,
      packageVersion: pkg.version,
      changelog,
      teamLogins,
      requireRelease,
    },
    liveEvidence(GITHUB_REPOSITORY),
  );

  if (result.release === false) {
    console.log(`Skipping automatic release: ${result.reason}`);
    if (GITHUB_OUTPUT) await appendFile(GITHUB_OUTPUT, "release=false\n");
    return;
  }
  if (!result.ok) {
    console.error(`::error::${result.message}`);
    if (GITHUB_STEP_SUMMARY) await appendFile(GITHUB_STEP_SUMMARY, `Release refused: ${result.message}\n`);
    process.exitCode = 1;
    return;
  }

  console.log(result.message);
  if (GITHUB_STEP_SUMMARY) await appendFile(GITHUB_STEP_SUMMARY, `${result.message}\n`);
  if (GITHUB_OUTPUT) {
    await appendFile(
      GITHUB_OUTPUT,
      `release=true\nversion=${result.version}\nname=${pkg.name}\nprior_latest=${result.priorLatest}\nci_run=${result.run}\n`,
    );
  }
}

async function runRollbackCli(target: string): Promise<void> {
  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  const pkg = await Bun.file("package.json").json() as { name: string };
  const res = await fetch(`https://registry.npmjs.org/${encodeURIComponent(pkg.name)}`);
  assert(res.ok, `failed to read npm registry metadata for ${pkg.name} (HTTP ${res.status})`);
  const meta = await res.json() as { "dist-tags"?: { latest?: string }; versions?: Record<string, unknown> };
  const latest = meta["dist-tags"]?.latest ?? "";
  const versions = Object.keys(meta.versions ?? {});
  const check = verifyRollbackVersion(target, latest, versions);
  if (check.ok === false) {
    console.error(`::error::Rollback refused: ${check.reason}`);
    if (GITHUB_STEP_SUMMARY) await appendFile(GITHUB_STEP_SUMMARY, `Rollback refused: ${check.reason}\n`);
    process.exitCode = 1;
    return;
  }
  const note = `Verified npm latest rollback for ${pkg.name}: ${check.from} -> ${check.target}`;
  console.log(note);
  if (GITHUB_STEP_SUMMARY) await appendFile(GITHUB_STEP_SUMMARY, `${note}\n`);
  if (GITHUB_OUTPUT) {
    await appendFile(GITHUB_OUTPUT, `name=${pkg.name}\nversion=${check.target}\nfrom=${check.from}\n`);
  }
}

if (import.meta.main) {
  const mode = process.argv[2];
  try {
    if (mode === "verify") {
      await runVerifyCli(false);
    } else if (mode === "verify-tag") {
      await runVerifyCli(true);
    } else if (mode === "rollback") {
      await runRollbackCli(process.argv[3] ?? "");
    } else {
      throw new Error(`unknown mode "${mode ?? ""}" (expected "verify", "verify-tag", or "rollback")`);
    }
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : "release-on-merge failed"}`);
    process.exitCode = 1;
  }
}
