// scripts/main-ci-proof.ts
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const artifact = "pr-merge-proof";
const receiptFile = `${artifact}.json`;
const sha = /^[0-9a-f]{40}$/;
const positiveId = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;
const bodyHash = (body: string | null): string => createHash("sha256").update(body ?? "").digest("hex");

interface Commit {
  sha: string;
  tree: { sha: string };
  parents: { sha: string }[];
}

interface Pull {
  number: number;
  merged_at: string | null;
  merge_commit_sha: string;
  base: { ref: string; repo: { id: number } };
  head: { sha: string; ref: string; repo: { id: number } | null };
  body: string | null;
}

export interface MainPush {
  ref: string;
  before: string;
  after: string;
  created: boolean;
  deleted: boolean;
  forced: boolean;
  repository: { id: number; full_name: string };
}

interface Run {
  id: number;
  event: string;
  path: string;
  display_title?: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  head_branch: string;
  head_repository?: { id: number };
  repository: { id: number };
  updated_at: string;
  run_attempt?: number;
}

export type ReleaseProofScope = "minor" | "patch" | "docs";

export interface MergeProof {
  run: number;
  pull: number;
  head: string;
  merge: string;
  body: string;
  sizeTag: string;
  sizeBase: string;
  scope?: ReleaseProofScope;
}

export interface JobSummary {
  name: string;
  conclusion: string | null;
}

const team = new Set(["floor", "drjonze"]);
const teamAssociations = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

export function isTeamLogin(login: string | null | undefined): boolean {
  return typeof login === "string" && team.has(login.toLowerCase());
}

export function isOutsideContributor(pull: {
  user?: { login?: string | null } | null;
  author_association?: string;
}): boolean {
  return !isTeamLogin(pull.user?.login) && !teamAssociations.has(pull.author_association ?? "");
}

export interface OutsidePullRequest {
  user?: { login?: string | null; type?: string | null } | null;
  author_association?: string;
  head?: { repo?: { full_name?: string | null } | null } | null;
}

/** Outside means a present person login, a different or deleted head fork, and isOutsideContributor. */
export function isOutsidePullRequest(pull: OutsidePullRequest, repository = "floor/material"): boolean {
  const login = pull.user?.login;
  if (typeof login !== "string" || !login.trim()) return false;
  if (pull.user?.type === "Bot") return false;
  if (!isOutsideContributor(pull)) return false;
  if (!pull.head || typeof pull.head !== "object") return false;
  if (pull.head.repo === null) return pull.user?.type === "User";
  const headRepo = pull.head.repo?.full_name;
  if (typeof headRepo !== "string" || !headRepo.trim()) return false;
  if (typeof repository !== "string" || !repository.trim()) return false;
  return headRepo.trim().toLowerCase() !== repository.trim().toLowerCase();
}

const teamCommitNames = new Set([...team, "floor team server"]);

const isTeamCommitName = (name: string | null | undefined): boolean =>
  typeof name === "string" && teamCommitNames.has(name.trim().toLowerCase());

export function isTeamCommit(commit: {
  author?: { login?: string } | null;
  committer?: { login?: string } | null;
  commit?: {
    author?: { name?: string | null } | null;
    committer?: { name?: string | null } | null;
  } | null;
}): boolean {
  if (isTeamLogin(commit.author?.login) || isTeamLogin(commit.committer?.login)) return true;
  if (!commit.author?.login && isTeamCommitName(commit.commit?.author?.name)) return true;
  if (!commit.committer?.login && isTeamCommitName(commit.commit?.committer?.name)) return true;
  return false;
}

export function requiresOutsideCommitTrailer(commit: {
  author?: { login?: string } | null;
  committer?: { login?: string } | null;
  commit: {
    message: string;
    author?: { name?: string | null } | null;
    committer?: { name?: string | null } | null;
  };
}): boolean {
  return isTeamCommit(commit) || /^Agent:/im.test(commit.commit.message);
}

/** Read the final trailer paragraph, before an optional cherry-pick note. */
export function readCommitAgentTrailer(message: string | null | undefined): string | null {
  const clean = (message ?? "").trim()
    .replace(/(?:^|\r?\n)[ \t]*\(cherry picked from commit [0-9a-f]{40}\)[ \t]*$/i, "")
    .trimEnd();
  const block = (clean.split(/\r?\n[ \t]*\r?\n/).at(-1) ?? "").split(/\r?\n/);
  const trailers = block.map((line) => /^([a-z0-9][a-z0-9-]*):[ \t]*(\S.*)$/i.exec(line.trim()));
  if (trailers.some((trailer) => !trailer)) return null;
  const agents = trailers.filter((trailer) => trailer?.[1]?.toLowerCase() === "agent");
  if (agents.length !== 1) return null;
  const value = agents[0]?.[2] ?? "";
  return /^(.+?)\s*·\s*[a-z0-9-]+$/i.exec(value)?.[1]?.trim() ?? null;
}

const FREEFORM_AGENT_LABS: ReadonlyArray<readonly [string, RegExp]> = [
  ["openai", /\b(?:openai|gpt|chatgpt|codex)(?:\d+(?:[.-]\d+)*)?\b/i],
  ["anthropic", /\b(?:anthropic|claude)(?:\d+(?:[.-]\d+)*)?\b/i],
  ["google", /\b(?:google|gemini)(?:\d+(?:[.-]\d+)*)?\b/i],
  ["xai", /\b(?:xai|grok)(?:\d+(?:[.-]\d+)*)?\b/i],
  ["deepseek", /\bdeepseek(?:\d+(?:[.-]\d+)*)?\b/i],
  ["mistral", /\bmistral(?:\d+(?:[.-]\d+)*)?\b/i],
  ["moonshot", /\b(?:moonshot|kimi)(?:\d+(?:[.-]\d+)*)?\b/i],
  ["zhipu", /\b(?:zhipu|glm)(?:\d+(?:[.-]\d+)*)?\b/i],
];

/** Read any free-form `Agent:` line values from a commit message. */
export function readFreeformAgentLines(message: string | null | undefined): string[] {
  const values: string[] = [];
  for (const line of (message ?? "").split(/\r?\n/)) {
    const match = /^Agent:[ \t]*(\S.*)$/i.exec(line.trim());
    if (match?.[1]) values.push(match[1].trim());
  }
  return values;
}

/** Labs named by known vendor or model words inside a free-form `Agent:` line. */
export function labsNamedInFreeformAgent(text: string): string[] {
  const labs: string[] = [];
  for (const [lab, pattern] of FREEFORM_AGENT_LABS) {
    if (pattern.test(text) && !labs.includes(lab)) labs.push(lab);
  }
  return labs;
}

export interface OpenPullHead {
  number: number;
  state: string;
  title?: string | null;
  head?: { sha?: string; repo?: { full_name?: string | null } | null } | null;
  body?: string | null;
  labels?: readonly { name?: string }[] | null;
  closingIssuesReferences?: readonly number[] | null;
  user?: { login?: string | null; type?: string | null } | null;
  author_association?: string;
  base?: { repo?: { full_name?: string | null } | null } | null;
}

export async function listOpenPulls<T extends OpenPullHead = OpenPullHead>(
  request: (path: string) => Promise<Response>,
): Promise<T[]> {
  const values: T[] = [];
  for (let page = 1; ; page++) {
    const response = await request(`pulls?state=open&per_page=100&page=${page}`);
    if (!response.ok) throw new Error(`Open pulls inventory page ${page} returned ${response.status}`);
    const data: unknown = await response.json();
    if (!Array.isArray(data)) throw new Error(`Open pulls inventory page ${page} did not return an array`);
    for (const entry of data as T[]) {
      if (!positiveId(entry.number) || !sha.test(entry.head?.sha ?? "")) {
        throw new Error("Open pulls inventory returned an entry without a valid number or head SHA");
      }
      values.push(entry);
    }
    if (!/rel="next"/.test(response.headers.get("link") ?? "")) return values;
  }
}

export function otherOpenPullsAtHead(pulls: OpenPullHead[], head: string, pr: number): number[] {
  return [...new Set(pulls.filter((pull) => pull.state === "open" && pull.head?.sha === head && pull.number !== pr)
    .map((pull) => pull.number))].sort((a, b) => a - b);
}

export interface PullHeadIdentity {
  number: number;
  head: { sha: string; ref?: string; repo?: { id?: number } | null };
}

export interface PullRunIdentity {
  event?: string;
  head_sha: string;
  head_branch?: string;
  head_repository?: { id?: number } | null;
  pull_requests?: { number: number }[];
}

export function isIgnoredCiLabelRun(run: { id: string | number; display_title?: string; conclusion: string | null }): boolean {
  const marker = /^CI ignored label on PR #[1-9]\d* · run ([1-9]\d*)$/.exec(run.display_title ?? "");
  return marker?.[1] === String(run.id) && (run.conclusion === "success" || run.conclusion === "skipped");
}

/** True when a workflow run belongs to this pull request's head commit, branch and repo (handling forks' empty pull_requests list). */
export function matchesPullRequestRun(pr: PullHeadIdentity, run: PullRunIdentity): boolean {
  // GitHub leaves pull_requests empty for fork heads.
  const headRepoId = pr.head.repo?.id;
  return (
    pr.head.sha === run.head_sha &&
    typeof pr.head.ref === "string" &&
    pr.head.ref === run.head_branch &&
    typeof headRepoId === "number" &&
    headRepoId === run.head_repository?.id &&
    (!run.pull_requests?.length || run.pull_requests.some(p => p.number === pr.number))
  );
}

export interface PublishTarget {
  repository: string;
  sha: string;
  /** Optional tag name (e.g. `v3.18.3`); pre-release tags skip the release-PR shortcut. */
  refName?: string;
}

const isStableTag = (refName?: string): boolean =>
  typeof refName === "string" && /^v\d+\.\d+\.\d+$/.test(refName);

interface Evidence {
  api<T>(path: string): Promise<T>;
  receipt(run: number): Promise<MergeProof>;
  sizeBase(before: string): Promise<{ tag: string; commit: string }>;
}

export interface PublishEvidence extends Evidence {
  jobs(run: number): Promise<JobSummary[]>;
}

const REQUIRED_JOB_FAMILIES: ReadonlyArray<readonly [string, (name: string) => boolean]> = [
  ["build", (n) => n === "build"],
  ["package", (n) => n === "package"],
  ["browser", (n) => n === "browser" || n.startsWith("browser (")],
  ["comparator", (n) => n === "comparator" || n === "comparators" || n.startsWith("comparator (") || n.startsWith("comparators (")],
];

export function checkRequiredJobs(jobs: JobSummary[]): string[] {
  const bad: string[] = [];
  for (const [label, match] of REQUIRED_JOB_FAMILIES) {
    const matched = jobs.filter((j) => match(j.name));
    if (matched.length === 0) {
      bad.push(`${label}: missing`);
      continue;
    }
    const failed = matched.filter((j) => j.conclusion !== "success");
    if (failed.length > 0) {
      const states = [...new Set(failed.map((j) => j.conclusion || "unknown"))].join(",");
      bad.push(`${label}: ${states}`);
    }
  }
  return bad;
}

function isCoveredPush(jobs: JobSummary[]): boolean {
  const changes = jobs.find((j) => j.name === "changes");
  if (!changes || changes.conclusion !== "success") return false;
  const build = jobs.find((j) => j.name === "build");
  if (!build || build.conclusion !== "skipped") return false;
  for (const [, match] of REQUIRED_JOB_FAMILIES) {
    for (const job of jobs) {
      if (match(job.name) && job.conclusion !== "skipped") return false;
    }
  }
  return true;
}

const parentsMatch = (commit: Commit, before: string, head: string): boolean =>
  commit.parents.length === 2 && commit.parents[0].sha === before && commit.parents[1].sha === head;

/**
 * Reuse a green full run for a push to main: the merge queue's run on the
 * pushed commit, or the final PR CI when the push and size check have the same
 * inputs. A pull request's fast-tier run records no receipt (the workflow
 * writes one on a full run only), so it never counts.
 */
export function verifyMainCi(push: MainPush, evidence: Evidence) {
  return verifyBranchCi(push, evidence, "main");
}

export function verifyNextMergeCi(push: MainPush, evidence: Evidence) {
  return verifyBranchCi(push, evidence, "next");
}

async function verifyBranchCi(push: MainPush, evidence: Evidence, branch: "main" | "next") {
  try {
    assert(push.ref === `refs/heads/${branch}` && push.created === false && push.deleted === false && push.forced === false,
      `this is not a regular push to ${branch}`);
    assert(sha.test(push.before) && sha.test(push.after) && positiveId(push.repository.id), "push identity is missing");
    const root = `repos/${push.repository.full_name}`;

    // The merge queue tests the commit it then pushes: a green run of this
    // workflow on that very commit is the proof, with nothing to compare. It
    // is a full run by construction (every job runs on `merge_group`).
    if (branch === "main") {
      const queued = new URLSearchParams({ event: "merge_group", head_sha: push.after, per_page: "5" });
      const { workflow_runs: queueRuns } = await evidence.api<{ workflow_runs: Run[] }>(`${root}/actions/workflows/ci.yml/runs?${queued}`);
      const queueRun = queueRuns.find(run => positiveId(run.id) && run.event === "merge_group" &&
        run.path === ".github/workflows/ci.yml" && run.repository.id === push.repository.id && run.head_sha === push.after &&
        run.status === "completed" && run.conclusion === "success");
      if (queueRun) {
        const pushed = await evidence.api<Commit>(`${root}/git/commits/${push.after}`);
        assert(pushed.sha === push.after && sha.test(pushed.tree.sha), "the pushed commit could not be read");
        return { covered: true as const, run: queueRun.id, pull: 0, tree: pushed.tree.sha };
      }
    }

    const pulls = await evidence.api<Pull[]>(`${root}/commits/${push.after}/pulls?per_page=100`);
    const candidates = pulls.filter(pull => pull.merge_commit_sha === push.after && pull.merged_at &&
      pull.base.ref === branch && pull.base.repo.id === push.repository.id);
    assert(candidates.length === 1, "no unique merged pull request for the push");
    const [pull] = candidates;
    assert(positiveId(pull.number) && sha.test(pull.head.sha), "the final PR head is missing");
    assert(pull.head.repo?.id === push.repository.id, "the PR head is from another repository");
    assert(pull.body === null || typeof pull.body === "string", "the PR body is missing");

    const commit = await evidence.api<Commit>(`${root}/git/commits/${push.after}`);
    assert(commit.sha === push.after && sha.test(commit.tree.sha) && parentsMatch(commit, push.before, pull.head.sha),
      "the push is not a single merge of the PR's final head");

    if (branch === "next") {
      const head = await evidence.api<Commit>(`${root}/git/commits/${pull.head.sha}`);
      assert(head.sha === pull.head.sha && head.tree.sha === commit.tree.sha,
        "the PR head tree does not match next");
    }

    const query = new URLSearchParams({
      event: "pull_request", branch: pull.head.ref, head_sha: pull.head.sha,
      created: `<=${pull.merged_at}`, per_page: "100",
    });
    const { workflow_runs } = await evidence.api<{ workflow_runs: Run[] }>(`${root}/actions/workflows/ci.yml/runs?${query}`);
    const greenAtHead = (candidate: Run) => positiveId(candidate.id) && candidate.event === "pull_request" &&
      candidate.path === ".github/workflows/ci.yml" && candidate.repository.id === push.repository.id &&
      candidate.head_sha === pull.head.sha && candidate.head_branch === pull.head.ref &&
      candidate.head_repository?.id === push.repository.id && candidate.status === "completed" && candidate.conclusion === "success" &&
      Date.parse(candidate.updated_at) <= Date.parse(pull.merged_at ?? "");
    let run = workflow_runs.find(candidate => !isIgnoredCiLabelRun(candidate));
    assert(run && greenAtHead(run), "the latest CI on the final PR head was not green before merge");

    let proof: MergeProof;
    try {
      proof = await evidence.receipt(run.id);
    } catch (error) {
      // A label run can mirror the verdict without producing a new receipt.
      if (!run.display_title?.endsWith(" (full-ci)") || !positiveId(run.run_attempt)) throw error;
      const { jobs } = await evidence.api<{ jobs: (JobSummary & { steps?: JobSummary[] })[] }>(
        `${root}/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
      );
      const gate = jobs.find(job => job.name === "ci-ok" && job.conclusion === "success");
      const source = gate?.steps?.find(step => step.conclusion === "success" && /^Reuse full CI run [1-9]\d*$/.test(step.name));
      const sourceId = Number(source?.name.slice("Reuse full CI run ".length));
      const original = workflow_runs.find(candidate => candidate.id === sourceId);
      assert(original && original.id !== run.id && greenAtHead(original) &&
        Date.parse(original.updated_at) <= Date.parse(run.updated_at), "the full CI run reused by the label has no matching green run");
      run = original;
      proof = await evidence.receipt(run.id);
    }
    assert(proof.run === run.id && proof.pull === pull.number && proof.head === pull.head.sha && sha.test(proof.merge),
      "the size proof is not for this PR and run");
    const tested = await evidence.api<Commit>(`${root}/git/commits/${proof.merge}`);
    assert(tested.sha === proof.merge && parentsMatch(tested, push.before, pull.head.sha) && tested.tree.sha === commit.tree.sha,
      `the tested PR merge tree does not match ${branch}`);
    const { tag, commit: sizeBase } = await evidence.sizeBase(push.before);
    assert(tag === proof.sizeTag && sha.test(sizeBase) && sizeBase === proof.sizeBase && proof.body === bodyHash(pull.body),
      "the size gate inputs have changed");
    const result = { covered: true as const, run: run.id, pull: pull.number, tree: tested.tree.sha };
    return branch === "next" ? { ...result, prHead: pull.head.sha, prAttempt: run.run_attempt } : result;
  } catch (error) {
    return { covered: false as const, reason: error instanceof Error ? error.message : "proof unavailable" };
  }
}

export function checkPublishJobs(
  jobs: JobSummary[],
  scope?: ReleaseProofScope,
  options: { requireCiOk?: boolean } = {},
): string[] {
  const bad: string[] = [];
  if (scope === "docs") {
    const staticJob = jobs.find((j) => j.name === "static");
    if (!staticJob) bad.push("static: missing");
    else if (staticJob.conclusion !== "success") bad.push(`static: ${staticJob.conclusion || "unknown"}`);
  } else if (scope === "patch") {
    for (const req of ["static", "build", "package"]) {
      const match = jobs.find((j) => j.name === req);
      if (!match) bad.push(`${req}: missing`);
      else if (match.conclusion !== "success") bad.push(`${req}: ${match.conclusion || "unknown"}`);
    }
    for (const [label, match] of REQUIRED_JOB_FAMILIES) {
      if (label === "build" || label === "package") continue;
      const nonSkipped = jobs.filter((j) => match(j.name) && j.conclusion !== "skipped");
      const failed = nonSkipped.filter((j) => j.conclusion !== "success");
      if (failed.length > 0) {
        const states = [...new Set(failed.map((j) => j.conclusion || "unknown"))].join(",");
        bad.push(`${label}: ${states}`);
      }
    }
  } else {
    bad.push(...checkRequiredJobs(jobs));
  }
  if (options.requireCiOk !== false) {
    const ciOk = jobs.find((j) => j.name === "ci-ok");
    if (!ciOk) bad.push("ci-ok: missing");
    else if (ciOk.conclusion !== "success") bad.push(`ci-ok: ${ciOk.conclusion || "unknown"}`);
  }
  return bad;
}

export interface PrTestedTreePull {
  number: number;
  merged_at: string | null;
  base: { ref: string; repo: { id: number } };
  head: { sha: string; ref: string; repo: { id: number } | null };
}

export interface PrTestedTreeEvidence {
  api<T>(path: string): Promise<T>;
  jobs(run: number): Promise<JobSummary[]>;
  receipt(run: number): Promise<MergeProof>;
}

/**
 * Verify that a merged PR has a green full CI run whose tested merge commit
 * (`refs/pull/N/merge` recorded in `pr-merge-proof.json`) has the exact
 * expected parents `[expectedBase, pull.head.sha]`, the exact `expectedTree`,
 * all required job families (`build`, `package`, `browser`, `comparator`), and
 * `ci-ok: success`. A scoped receipt (patch or docs) satisfies the run only
 * when the release is a patch: `expectedTag` (a stable tag) or `versionKind`
 * (the publisher's bump kind) marks a minor/major release as full-set only.
 */
const isPatchTag = (refName?: string): boolean => {
  if (typeof refName !== "string") return false;
  const match = /^v(\d+)\.(\d+)\.(\d+)$/.exec(refName);
  return match !== null && Number(match[3]) > 0;
};

/**
 * Verify a `pr-merge-proof` receipt and its CI run jobs for a release PR
 * (both before merge in release-rehearsal and after merge in publish).
 */
export function verifyReceiptForRelease(
  proof: MergeProof,
  jobs: JobSummary[],
  pull: { number: number; head: { sha: string } },
  runId: number,
  versionKind?: "patch" | "minor",
  expectedTag?: string,
  options: { requireCiOk?: boolean; testedCommit?: Commit; expectedBase?: string; expectedTree?: string } = {},
): { ok: true } | { ok: false; reason: string } {
  if (proof.run !== runId || proof.pull !== pull.number || proof.head !== pull.head.sha || !sha.test(proof.merge)) {
    return { ok: false, reason: `PR #${pull.number} CI run ${runId} pr-merge-proof does not match PR/head/run` };
  }
  if (options.testedCommit !== undefined && options.expectedBase !== undefined) {
    if (options.testedCommit.sha !== proof.merge || !parentsMatch(options.testedCommit, options.expectedBase, pull.head.sha)) {
      return { ok: false, reason: `PR #${pull.number} CI run ${runId} tested merge parents do not match [${options.expectedBase}, ${pull.head.sha}]` };
    }
    if (options.expectedTree !== undefined && options.testedCommit.tree.sha !== options.expectedTree) {
      return { ok: false, reason: `PR #${pull.number} CI run ${runId} tested merge tree ${options.testedCommit.tree.sha} differs from expected tree ${options.expectedTree}` };
    }
  }
  const needsFullSet = versionKind === "minor" ||
    (versionKind === undefined && expectedTag !== undefined && !isPatchTag(expectedTag));
  if (proof.scope && proof.scope !== "minor" && needsFullSet) {
    const release = expectedTag ?? "minor/major release";
    return {
      ok: false,
      reason: `PR #${pull.number} CI run ${runId} receipt scope '${proof.scope}' does not satisfy ${expectedTag ? `minor/major release ${expectedTag}` : release}`,
    };
  }
  const problems = checkPublishJobs(jobs, proof.scope, { requireCiOk: options.requireCiOk });
  if (problems.length > 0) {
    return { ok: false, reason: `PR #${pull.number} CI run ${runId} failed ${proof.scope ?? "full"} ci-ok (${problems.join("; ")})` };
  }
  return { ok: true };
}

export async function verifyPrTestedTreeRun(
  root: string,
  pull: PrTestedTreePull,
  expectedBase: string,
  expectedTree: string,
  evidence: PrTestedTreeEvidence,
  expectedTag?: string,
  versionKind?: "patch" | "minor",
): Promise<{ ok: true; run: number; tree: string } | { ok: false; reason: string }> {
  if (!positiveId(pull.number) || !sha.test(pull.head.sha) || !pull.merged_at) {
    return { ok: false, reason: "PR metadata is incomplete" };
  }
  if (!positiveId(pull.base.repo.id) || pull.head.repo?.id !== pull.base.repo.id) {
    return { ok: false, reason: `PR #${pull.number} head repository does not match base repository` };
  }
  const query = new URLSearchParams({
    event: "pull_request",
    head_sha: pull.head.sha,
    status: "completed",
    per_page: "20",
  });
  let prRuns: Run[];
  try {
    const res = await evidence.api<{ workflow_runs?: Run[] }>(`${root}/actions/workflows/ci.yml/runs?${query}`);
    prRuns = res.workflow_runs ?? [];
  } catch {
    return { ok: false, reason: `could not read CI runs for PR #${pull.number} head ${pull.head.sha}` };
  }
  const greenPrRuns = prRuns.filter(
    (r) => positiveId(r.id) && r.event === "pull_request"
      && (!r.path || r.path === ".github/workflows/ci.yml")
      && r.repository?.id === pull.base.repo.id
      && r.head_repository?.id === pull.base.repo.id
      && r.head_sha === pull.head.sha
      && r.head_branch === pull.head.ref
      && r.status === "completed"
      && r.conclusion === "success"
      && Date.parse(r.updated_at) <= Date.parse(pull.merged_at!),
  );
  if (greenPrRuns.length === 0) {
    return { ok: false, reason: `no green pull_request CI run before merge for PR #${pull.number} head ${pull.head.sha}` };
  }

  let lastReason = "";
  for (const prRun of greenPrRuns) {
    let proof: MergeProof;
    try {
      proof = await evidence.receipt(prRun.id);
    } catch {
      lastReason = `PR #${pull.number} CI run ${prRun.id} is missing pr-merge-proof receipt`;
      continue;
    }
    if (proof.run !== prRun.id || proof.pull !== pull.number || proof.head !== pull.head.sha || !sha.test(proof.merge)) {
      lastReason = `PR #${pull.number} CI run ${prRun.id} pr-merge-proof does not match PR/head/run`;
      continue;
    }
    let tested: Commit;
    try {
      tested = await evidence.api<Commit>(`${root}/git/commits/${proof.merge}`);
    } catch {
      lastReason = `PR #${pull.number} CI run ${prRun.id} tested merge commit ${proof.merge} could not be read`;
      continue;
    }
    if (tested.sha !== proof.merge || !parentsMatch(tested, expectedBase, pull.head.sha)) {
      lastReason = `PR #${pull.number} CI run ${prRun.id} tested merge parents do not match [${expectedBase}, ${pull.head.sha}]`;
      continue;
    }
    if (tested.tree.sha !== expectedTree) {
      lastReason = `PR #${pull.number} CI run ${prRun.id} tested merge tree ${tested.tree.sha} differs from expected tree ${expectedTree}`;
      continue;
    }
    const jobs = await evidence.jobs(prRun.id);
    const receiptCheck = verifyReceiptForRelease(proof, jobs, pull, prRun.id, versionKind, expectedTag);
    if (receiptCheck.ok) {
      return { ok: true, run: prRun.id, tree: tested.tree.sha };
    }
    lastReason = "reason" in receiptCheck ? receiptCheck.reason : "receipt verification failed";
  }
  return { ok: false, reason: lastReason };
}

/**
 * Try the release-PR tree-identical shortcut for a stable tag: when the tagged
 * commit is a merge commit of a release PR into `main`, verify that the PR's
 * full CI run tested a merge commit (`pr-merge-proof.json`) whose parents match
 * `[tagCommit.parents[0], pull.head.sha]` and whose tree hash equals the tagged
 * commit's tree hash, with `ci-ok` and all required job families green.
 */
export async function verifyReleasePrTreeCi(target: PublishTarget, evidence: PublishEvidence) {
  if (!isStableTag(target.refName)) {
    return { ok: false as const, reason: `non-stable tag ${target.refName}` };
  }
  const root = `repos/${target.repository}`;
  let tagCommit: Commit;
  try {
    tagCommit = await evidence.api<Commit>(`${root}/git/commits/${target.sha}`);
  } catch {
    return { ok: false as const, reason: `could not read tagged commit ${target.sha}` };
  }
  if (tagCommit.sha !== target.sha || !sha.test(tagCommit.tree?.sha) || tagCommit.parents.length !== 2) {
    return { ok: false as const, reason: "tagged commit is not a merge commit" };
  }
  const firstParent = tagCommit.parents[0]!.sha;
  const secondParent = tagCommit.parents[1]!.sha;

  let pulls: Pull[];
  try {
    pulls = await evidence.api<Pull[]>(`${root}/commits/${target.sha}/pulls?per_page=100`);
  } catch {
    return { ok: false as const, reason: "could not read merged pull requests for tagged commit" };
  }
  const candidates = pulls.filter(
    (pull) => pull.merge_commit_sha === target.sha && !!pull.merged_at && pull.base.ref === "main"
      && pull.head.repo?.id === pull.base.repo.id && pull.head.sha === secondParent,
  );
  if (candidates.length !== 1) {
    return { ok: false as const, reason: "no unique merged release PR into main matching second parent" };
  }
  const [pull] = candidates;
  const verified = await verifyPrTestedTreeRun(root, pull!, firstParent, tagCommit.tree.sha, evidence, target.refName);
  if (verified.ok === false) return verified;
  return {
    ok: true as const,
    run: verified.run,
    pull: pull!.number,
    head: pull!.head.sha,
    tree: verified.tree,
    message: `Tagged tree matches the tested merge tree of release PR #${pull!.number} (head ${pull!.head.sha}, CI ${verified.run} green).`,
  };
}

/**
 * Verify that the tagged commit has a full green CI run before publishing:
 * 1. For a stable tag, a green full CI run (`ci-ok` + build, package, browser,
 *    and comparator) on the release PR when the tagged tree matches the
 *    tested merge tree for that exact head.
 * 2. Otherwise, fall back to a green push-to-main run that actually ran build,
 *    package, browser, and comparator (or a green covered push-to-main run
 *    whose verified covering run actually ran all four).
 */
export async function verifyPublishCi(target: PublishTarget, evidence: PublishEvidence) {
  if (!target.repository || !sha.test(target.sha)) {
    return { ok: false as const, message: "GITHUB_REPOSITORY and a 40-hex GITHUB_SHA are required" };
  }

  const prShortcut = await verifyReleasePrTreeCi(target, evidence);
  if (prShortcut.ok) return prShortcut;

  const root = `repos/${target.repository}`;
  const query = new URLSearchParams({
    head_sha: target.sha,
    event: "push",
    branch: "main",
    status: "completed",
    per_page: "100",
  });
  const { workflow_runs: runs = [] } = await evidence.api<{ workflow_runs?: Run[] }>(`${root}/actions/workflows/ci.yml/runs?${query}`);
  const greenPushRuns = runs.filter(
    (r) => positiveId(r.id) && r.conclusion === "success" && (!r.path || r.path === ".github/workflows/ci.yml"),
  );
  if (greenPushRuns.length === 0) {
    return { ok: false as const, message: `no green push-to-main CI run found for ${target.sha}` };
  }

  let lastError = "";
  for (const pushRun of greenPushRuns) {
    const jobs = await evidence.jobs(pushRun.id);
    const problems = checkPublishJobs(jobs);
    if (problems.length === 0) {
      return {
        ok: true as const,
        run: pushRun.id,
        message: `Verified full green push-to-main CI run ${pushRun.id} for ${target.sha}`,
      };
    }

    if (isCoveredPush(jobs)) {
      let proof: Awaited<ReturnType<typeof verifyMainCi>>;
      try {
        const repoId = positiveId(pushRun.repository?.id)
          ? pushRun.repository.id
          : (await evidence.api<{ id: number }>(root)).id;
        const commit = await evidence.api<Commit>(`${root}/git/commits/${target.sha}`);
        const push: MainPush = {
          ref: "refs/heads/main",
          before: commit.parents[0]?.sha ?? "",
          after: target.sha,
          created: false,
          deleted: false,
          forced: false,
          repository: { id: repoId, full_name: target.repository },
        };
        proof = await verifyMainCi(push, evidence);
      } catch (error) {
        proof = { covered: false, reason: error instanceof Error ? error.message : "proof unavailable" };
      }

      if (!proof.covered) {
        lastError = `covered push-to-main CI run ${pushRun.id} for ${target.sha} has no valid covering proof (${proof.reason}; push jobs: ${problems.join("; ")})`;
        continue;
      }

      const coverJobs = await evidence.jobs(proof.run);
      const coverProblems = checkPublishJobs(coverJobs);
      if (coverProblems.length === 0) {
        const source = proof.pull ? `pull_request #${proof.pull}` : "merge_group";
        return {
          ok: true as const,
          run: proof.run,
          pushRun: pushRun.id,
          message: `Verified full green ${source} CI run ${proof.run} covering push-to-main CI run ${pushRun.id} for ${target.sha}`,
        };
      }
      lastError = `covering CI run ${proof.run} for covered push-to-main CI run ${pushRun.id} on ${target.sha} failed backstop (${coverProblems.join("; ")})`;
      continue;
    }

    lastError = `push-to-main CI run ${pushRun.id} for ${target.sha} failed backstop (${problems.join("; ")})`;
  }

  return { ok: false as const, message: lastError };
}

async function command(args: string[]): Promise<string> {
  const child = Bun.spawn(args, { stdout: "pipe", stderr: "ignore", signal: AbortSignal.timeout(15_000) });
  const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  assert.equal(code, 0, `${args[0]} could not read the evidence`);
  return output.trim();
}

export function ghEvidence(repository: string): PublishEvidence {
  return {
    async api<T>(path: string): Promise<T> {
      return JSON.parse(await command(["gh", "api", path])) as T;
    },
    async jobs(run): Promise<JobSummary[]> {
      const out = await command([
        "gh", "api", "--paginate",
        `repos/${repository}/actions/runs/${run}/jobs?per_page=100`,
        "--jq", ".jobs[] | {name, conclusion}",
      ]);
      return out.split("\n").filter(Boolean).map((line) => JSON.parse(line) as JobSummary);
    },
    async receipt(run): Promise<MergeProof> {
      const dir = await mkdtemp(join(tmpdir(), "material-main-ci-"));
      try {
        await command(["gh", "run", "download", String(run), "--repo", repository, "--name", artifact, "--dir", dir]);
        return await Bun.file(join(dir, receiptFile)).json() as MergeProof;
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    async sizeBase(before) {
      if (await command(["git", "rev-parse", "--is-shallow-repository"]) === "true") {
        await command(["git", "fetch", "--quiet", "--unshallow", "--tags", "origin"]);
      }
      const tag = await command(["git", "describe", "--tags", "--match", "v*", "--abbrev=0", before]);
      const commit = await command(["git", "rev-parse", `${tag}^{commit}`]);
      return { tag, commit };
    },
  };
}

async function recordProof(): Promise<void> {
  const { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_RUN_ID, GITHUB_SHA, MTRL_SIZE_TAG, MTRL_SIZE_BASE_SHA } = process.env;
  assert(GITHUB_EVENT_NAME === "pull_request" && GITHUB_EVENT_PATH);
  assert(MTRL_SIZE_TAG && MTRL_SIZE_BASE_SHA && sha.test(MTRL_SIZE_BASE_SHA));
  const event = await Bun.file(GITHUB_EVENT_PATH).json() as { number: number; pull_request: Pull };
  const merge = await command(["git", "rev-parse", "HEAD"]);
  const run = Number(GITHUB_RUN_ID);
  assert(positiveId(run) && positiveId(event.number) && merge === GITHUB_SHA && sha.test(event.pull_request.head.sha));
  const rawScope = process.env.MTRL_RELEASE_SCOPE;
  const scope: ReleaseProofScope | undefined =
    rawScope === "minor" || rawScope === "patch" || rawScope === "docs" ? rawScope : undefined;
  const proof: MergeProof = {
    run, pull: event.number, head: event.pull_request.head.sha, merge, body: bodyHash(event.pull_request.body),
    sizeTag: MTRL_SIZE_TAG, sizeBase: MTRL_SIZE_BASE_SHA,
    ...(scope ? { scope } : {}),
  };
  await Bun.write(`analysis/${receiptFile}`, JSON.stringify(proof));
}

async function checkPush(): Promise<void> {
  const { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_OUTPUT, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_STEP_SUMMARY } = process.env;
  assert(GITHUB_EVENT_NAME === "push" && GITHUB_EVENT_PATH && GITHUB_OUTPUT && GITHUB_REPOSITORY);
  const event = await Bun.file(GITHUB_EVENT_PATH).json() as MainPush;
  assert(event.after === GITHUB_SHA && event.repository.full_name === GITHUB_REPOSITORY, "push does not match the workflow");
  const result = await verifyMainCi(event, ghEvidence(GITHUB_REPOSITORY));
  if (!result.covered) {
    console.log(`Full CI: ${result.reason}`);
    return;
  }
  const link = `[${result.run}](https://github.com/${GITHUB_REPOSITORY}/actions/runs/${result.run})`;
  const note = result.pull
    ? `Reusing green CI ${link} for PR #${result.pull}. Tree \`${result.tree}\` and size gate inputs match.`
    : `Reusing the merge queue's green CI ${link}: it ran on this commit (tree \`${result.tree}\`).`;
  console.log(note);
  if (GITHUB_STEP_SUMMARY) await appendFile(GITHUB_STEP_SUMMARY, `${note}\n`);
  await appendFile(GITHUB_OUTPUT, "covered=true\n");
}

async function checkPublish(): Promise<void> {
  const { GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_REF_NAME, GITHUB_STEP_SUMMARY } = process.env;
  assert(GITHUB_REPOSITORY && GITHUB_SHA && sha.test(GITHUB_SHA), "GITHUB_REPOSITORY and GITHUB_SHA are required");
  const result = await verifyPublishCi(
    { repository: GITHUB_REPOSITORY, sha: GITHUB_SHA, refName: GITHUB_REF_NAME || undefined },
    ghEvidence(GITHUB_REPOSITORY),
  );
  if (!result.ok) {
    console.error(`::error::${result.message}`);
    process.exitCode = 1;
    return;
  }
  console.log(result.message);
  if (GITHUB_STEP_SUMMARY) await appendFile(GITHUB_STEP_SUMMARY, `${result.message}\n`);
}

if (import.meta.main) {
  if (process.argv[2] === "publish") {
    try {
      await checkPublish();
    } catch (error) {
      console.error(`::error::${error instanceof Error ? error.message : "publish CI verification failed"}`);
      process.exitCode = 1;
    }
  } else {
    try {
      await (process.argv[2] === "record" ? recordProof() : checkPush());
    } catch (error) {
      console.log(`CI proof unavailable: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }
}
