// Events are wake-ups only. Reconcile from the base repository even if a
// delayed signal arrives after a newer review, CI run or push.
import { isIgnoredCiLabelRun, isOutsideContributor, isOutsidePullRequest, isTeamCommit, isTeamLogin, matchesPullRequestRun, readCommitAgentTrailer, requiresOutsideCommitTrailer } from "./main-ci-proof";
import { CLAIM_LABEL, CLOSING_ISSUES_QUERY, WAITING_ON_AUTHOR_LABEL, carriedPullNumbers, checkOutsideClaims, fixedIssueResult, isClaimExemptPull, linkedIssueResult, overLimitNotice, parseClosingIssuesReferencesResponse } from "./outside-claims";
import { collectReservations, greetPull, moveToNext, shouldMoveToNext } from "./outside-greeting.mjs";
import { commitsShareAuthor, isMerged, isOurCarrier, landedInBranch, outsideCommentsEnabled, remindWaitingAuthor, thankCarriedOutsidePulls, thankLandedPull } from "./outside-thanks";
import { detectLab } from "./release-on-merge";

const repository = "floor/material";
const signal = ".github/workflows/outside-pr-state-pr.yml";
const ci = ".github/workflows/ci.yml";
const hour = 3_600_000;
const expiry = 14 * 24 * hour;
const states = ["needs-review", "maintainer-fixing", "waiting-on-author", "ready-to-merge"] as const;
type State = typeof states[number];
const managed = states.map(name => "outside/" + name);
const packageStep = "Public Sass entries compile from the packed package";
const packageStepStart = "##[group]Run bun run styles-package:check";
const summaryJobs = new Set(["ci-ok", "check"]);
const botLogin = "github-actions[bot]";

export const pinRefreshMarker = (number: number): string => `<!-- outside-pin-refresh:${number} -->`;
export const pinRefreshMessage = "The package check is red only because a generated value needs a refresh. That is our job: a maintainer will add it to your branch, there is nothing for you to do.";
export const pinRefreshBringInMessage = "The package check is red only because a generated value needs a refresh. That is our job: we refresh it when we bring your change in, there is nothing for you to do.";

const ansiPattern = new RegExp(String.fromCharCode(27) + "\\[[0-9;?]*[ -/]*[@-~]", "g");
const logTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z ?/;
const pinAssertion = /^AssertionError: Published default JS\/CSS differs from the frozen baseline ([0-9a-f]{40}) \(([^()\s]+), CI ([1-9]\d*)\)\.$/;
const changedDrift = /^[~+] ([A-Za-z0-9._/-]+\.(?:js|css)): ([0-9a-f]{64})$/;
const removedDrift = /^- ([A-Za-z0-9._/-]+\.(?:js|css))$/;

function logLine(line: string): string {
  return line.replace(ansiPattern, "").replace(logTimestamp, "").replace(/\r$/, "");
}

/** True only for the package check's own frozen-payload drift assertion. */
export function payloadPinOnlyFailure(log: string): boolean {
  const lines = log.split("\n").map(logLine);
  const starts = lines.flatMap((line, index) => line === packageStepStart ? [index] : []);
  if (starts.length !== 1) return false;
  const start = starts[0];
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index++) {
    if (lines[index].startsWith("##[group]Run ") || lines[index] === "Post job cleanup.") {
      end = index;
      break;
    }
  }
  const block = lines.slice(start, end);
  const assertions = block.flatMap((line, index) => line.startsWith("AssertionError:") ? [index] : []);
  if (assertions.length !== 1) return false;
  const at = assertions[0];
  if (!pinAssertion.test(block[at])) return false;
  let drifts = 0;
  for (let index = at + 1; index < block.length; index++) {
    if (changedDrift.test(block[index]) || removedDrift.test(block[index])) {
      drifts++;
      continue;
    }
    break;
  }
  return drifts > 0;
}

interface Pull {
  number: number;
  user: { login: string; type: string };
  author_association: string;
  state: string;
  draft: boolean;
  commits: number;
  created_at: string;
  labels: { name: string }[];
  base: { ref?: string; repo: { full_name: string } };
  head: { sha: string; ref: string; repo: { id: number; full_name?: string } | null };
  body?: string | null;
  title?: string | null;
  maintainer_can_modify?: boolean;
  closingIssuesReferences?: number[];
  merged?: boolean;
  merged_at?: string | null;
  closed_at?: string | null;
  merge_commit_sha?: string | null;
}

interface Comment {
  id?: number;
  user: { login: string; type: string };
  body: string | null;
  created_at: string;
}

interface Review extends Comment {
  submitted_at: string;
  state: string;
  commit_id: string;
}

interface Run {
  id: number;
  event: string;
  path: string;
  display_title: string;
  conclusion: string | null;
  created_at: string;
  head_sha: string;
  head_repository: { id: number } | null;
  head_branch: string;
  pull_requests: { number: number }[];
}

interface JobStep {
  name?: string;
  conclusion?: string | null;
}

interface Job {
  id?: number;
  name?: string;
  status?: string;
  conclusion?: string | null;
  steps?: JobStep[];
}

interface Delivery {
  action?: string;
  schedule?: string;
  workflow_run?: Run;
  check_suite?: { head_sha: string; id?: number; pull_requests?: unknown };
  check_run?: { head_sha: string; id?: number; pull_requests?: unknown };
  issue?: { number: number; pull_request?: unknown };
  comment?: unknown;
}

function outside(pr: Pull): boolean {
  return pr.base.repo.full_name === repository && isOutsidePullRequest(pr, repository);
}

function matches(pr: Pull, run: Run): boolean {
  return matchesPullRequestRun(pr, run);
}

function command(line: string): State | undefined {
  return states.find(state => line === "State: " + state);
}

interface Commit {
  sha: string;
  author: { login: string } | null;
  committer: { login: string } | null;
  commit: {
    message: string;
    author?: { name?: string | null; date?: string } | null;
    committer?: { name?: string | null; date?: string } | null;
  };
}

function authorLabs(pr: Pull, commits: Commit[]): Set<string> | null {
  // The PR commits endpoint stops at 250. Never grant a green status from
  // a truncated history or from a head that moved during pagination.
  if (!pr.commits || new Set(commits.map(c => c.sha)).size !== pr.commits ||
      commits.at(-1)?.sha !== pr.head.sha) return null;
  const labs = new Set<string>();
  for (const c of commits) {
    const model = readCommitAgentTrailer(c.commit.message);
    const lab = model && detectLab(model);
    if (lab) labs.add(lab);
    else if (isTeamCommit(c)) return null;
    else if (model) {
      // Outside contributor's unrecognized Agent trailer counts as lab unknown and never blocks.
      continue;
    } else if (requiresOutsideCommitTrailer(c)) return null;
    // Human contributors need no agent trailer.
  }
  return labs;
}

function currentRuns(pr: Pull, runs: Run[]): Run[] {
  return runs.filter(r => r.event === "pull_request" && matches(pr, r)).sort((a, b) => b.id - a.id);
}

function buildRun(pr: Pull, runs: Run[]): Run | undefined {
  return currentRuns(pr, runs).find(r => r.path === ci && !isIgnoredCiLabelRun(r));
}

export function outsideStateDetails(pr: Pull, reviews: Review[], comments: Comment[], runs: Run[], commits: Commit[], _now?: number) {
  if (!outside(pr)) return null;
  const current = currentRuns(pr, runs);
  const build = buildRun(pr, runs);
  // Use GitHub's event clock, never a contributor's commit date or the PR's
  // updated_at (even labelling the PR changes it). Reopening starts a review too.
  const wake = current.find(r => r.path === signal && r.display_title === "Outside PR " + pr.number);
  const opened = Date.parse(pr.created_at);
  const firstRun = wake ?? current.at(-1);
  const since = firstRun ? Math.max(opened, Date.parse(firstRun.created_at)) : opened;
  const notes = [
    ...comments.map(c => ({ ...c, at: Date.parse(c.created_at), review: "" })),
    ...reviews.filter(r => r.commit_id === pr.head.sha && r.state !== "DISMISSED" && r.state !== "PENDING")
      .map(r => ({ ...r, at: Date.parse(r.submitted_at), review: r.state })),
  ].sort((a, b) => a.at - b.at);

  const authors = authorLabs(pr, commits);
  const approvals = new Set<string>();
  let state: State = "needs-review";
  let waitingSince: number | null = null;
  let waitingPeriods: [number, number | null][] = [];
  for (const note of notes) {
    if (note.user.type !== "User" || !isTeamLogin(note.user.login) || !(note.at >= since)) continue;
    const before = state;
    const body = (note.body ?? "").trim();
    const line = body.split(/\r?\n/, 1)[0].trim();
    const requested = command(line);
    if (note.review === "CHANGES_REQUESTED" || line.startsWith("Changes requested at " + pr.head.sha)) {
      approvals.clear();
      state = requested === "waiting-on-author" ? requested : "maintainer-fixing";
    } else if (requested && requested !== "ready-to-merge") {
      approvals.clear();
      state = requested;
    } else if (!note.review && note.user.login === "floor" &&
      /^Approve at ([a-f0-9]{40})(?:[\s.,;:()]|$)/.exec(line)?.[1] === pr.head.sha) {
      const signature = /^\*\*Agent:\*\*\s*(.+?)\s*·\s*[a-z0-9-]+$/i.exec(body.split(/\r?\n/).at(-1)!.trim());
      const lab = signature && detectLab(signature[1]);
      if (lab && authors && !authors.has(lab)) approvals.add(lab);
      state = "maintainer-fixing";
    } else if (requested || note.review || line.startsWith("Reviewed at " + pr.head.sha)) {
      state = "maintainer-fixing";
    } else continue;
    if (before !== "waiting-on-author" && state === "waiting-on-author") waitingSince = note.at;
    if (before === "waiting-on-author" && state !== "waiting-on-author") {
      if (waitingSince !== null) waitingPeriods.push([waitingSince, note.at]);
      waitingSince = null;
    }
  }
  if (approvals.size >= 3 && !pr.draft && build?.conclusion === "success") state = "ready-to-merge";
  if (state === "waiting-on-author") {
    if (waitingSince !== null) waitingPeriods.push([waitingSince, null]);
  } else {
    waitingPeriods = [];
  }
  return {
    state,
    waitingSince: state === "waiting-on-author" ? waitingSince : null,
    waitingPeriods,
  };
}

export function outsideState(pr: Pull, reviews: Review[], comments: Comment[], runs: Run[], commits: Commit[], now?: number) {
  const result = outsideStateDetails(pr, reviews, comments, runs, commits, now);
  return result ? { state: result.state } : null;
}

type Request = (path: string, method?: string, data?: unknown) => Promise<Response>;

async function list<T>(api: Request, path: string, runs = false): Promise<T[]> {
  const values: T[] = [];
  for (let page = 1; ; page++) {
    const response = await api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    const data = await response.json();
    values.push(...(runs ? data.workflow_runs : data));
    if (!/rel="next"/.test(response.headers.get("link") ?? "")) return values;
  }
}

// Check payloads and workflow runs can have an empty pull_requests array
// for forks. Select by exact head, including any other PR sharing its status.
async function targets(api: Request, event: string, data: Delivery): Promise<Pull[]> {
  const run = data.workflow_run;
  if (run && !((run.path === signal && ["pull_request", "pull_request_review"].includes(run.event)) ||
    (run.path === ci && run.event === "pull_request"))) return [];
  let sha = run?.head_sha ?? data.check_run?.head_sha ?? data.check_suite?.head_sha;
  const number = run?.path === signal ? Number(/^Outside PR ([1-9]\d*)$/.exec(run.display_title)?.[1])
    : data.issue?.pull_request ? data.issue.number : undefined;
  let closed: Pull | undefined;
  if (number !== undefined) {
    if (!Number.isSafeInteger(number) || number < 1) throw new Error("Invalid pull request number");
    const pr: Pull = await (await api("pulls/" + number)).json();
    if (run && !matches(pr, run)) return [];
    sha = pr.head.sha;
    if (pr.state === "closed") closed = pr;
  }
  if (event !== "schedule" && !sha) return [];
  const pulls = await list<Pull>(api, "pulls?state=open");
  const selected = pulls.filter(pr => event === "schedule" || pr.head.sha === sha);
  if (closed) selected.push(closed);
  if (event === "schedule") {
    // Recover a closing signal that waited for approval or arrived before the
    // workflow could run: inspect the most recently updated closed pull requests.
    const response = await api("pulls?state=closed&sort=updated&direction=desc&per_page=30");
    if (!response.ok) throw new Error(`GET pulls?state=closed returned ${response.status}`);
    const recent = await response.json();
    if (!Array.isArray(recent)) throw new Error("GET pulls?state=closed did not return an array");
    for (const pr of recent as Pull[]) {
      if (pr.user?.type === "Bot") continue;
      if (!selected.some(existing => existing.number === pr.number)) selected.push(pr);
    }
  }
  return selected;
}

const context = "three-lab-review";
async function status(api: Request, sha: string, passed: boolean) {
  const state = passed ? "success" : "pending";
  const prior = await list<{ context: string; state: string }>(api, "commits/" + sha + "/statuses");
  if (prior.find(s => s.context === context)?.state === state) return;
  await api("statuses/" + sha, "POST", {
    state, context,
    description: passed ? "Review requirements met" : "Awaiting three independent approvals and green CI",
  });
}

async function deleteLabel(api: Request, path: string) {
  try {
    const response = await api(path, "DELETE");
    if (response?.status === 404) return;
  } catch (error) {
    if ((error as { status?: number })?.status === 404) return;
    throw error;
  }
}

async function label(api: Request, pr: Pull, desired: string[]) {
  // Avoid replacing unrelated labels, including concurrent additions.
  const path = "issues/" + pr.number + "/labels";
  const existing = pr.labels.map(l => l.name);
  const add = desired.filter(name => !existing.includes(name));
  if (add.length) await api(path, "POST", { labels: add });
  for (const name of existing) {
    if (managed.includes(name) && !desired.includes(name)) await deleteLabel(api, path + "/" + encodeURIComponent(name));
  }
}

const provisioned = [...managed, CLAIM_LABEL];

interface IssueInfo {
  number: number;
  state?: string;
  pull_request?: unknown;
  labels?: { name?: string }[];
}

async function readIssue(api: Request, cache: Map<number, IssueInfo | null>, number: number): Promise<IssueInfo | null> {
  if (cache.has(number)) return cache.get(number)!;
  try {
    const response = await api("issues/" + number);
    if (response.status === 404) {
      cache.set(number, null);
      return null;
    }
    if (!response.ok) throw new Error(`GET issues/${number} returned ${response.status}`);
    const issue = await response.json() as IssueInfo;
    const valid = !!issue && typeof issue === "object" && !Array.isArray(issue);
    cache.set(number, valid ? issue : null);
    return valid ? issue : null;
  } catch (error) {
    if ((error as { status?: number })?.status === 404) {
      cache.set(number, null);
      return null;
    }
    throw error;
  }
}

const CLAIM_COMMENT_MARKER = "<!-- outside-claim -->";
const MAX_CLAIM_HOLDERS = 32;

const isOwnBotComment = (comment: Comment): boolean =>
  comment.user?.type === "Bot" && comment.user?.login === "github-actions[bot]";

const claimMarker = (body: string): string => body.trimEnd().split(/\r?\n/).at(-1) ?? "";

function claimHistory(body: string): number[] {
  const marker = claimMarker(body);
  const fields = marker === CLAIM_COMMENT_MARKER
    ? (/^This one is taken: [^\r\n]+ is working on it in #([1-9]\d*)\./.exec(body)?.slice(1) ?? [])
    : /^<!-- outside-claim: ([1-9]\d*(?:,[1-9]\d*)*) -->$/.exec(marker)?.[1]?.split(",");
  if (!fields || fields.length > MAX_CLAIM_HOLDERS) throw new Error("invalid claim holder history");
  const history = fields.map(Number);
  if (!history.every(Number.isSafeInteger)) throw new Error("invalid claim holder number");
  return [...new Set(history)];
}

function claimNotice(text: string, history: readonly number[]): string {
  if (history.length > MAX_CLAIM_HOLDERS) throw new Error("claim holder history limit reached");
  const marker = history.length ? `<!-- outside-claim: ${history.join(",")} -->` : CLAIM_COMMENT_MARKER;
  return `${text}\n\n${marker}`;
}

type ClaimRelease = "free" | "landed" | "carried";

async function claimRelease(
  api: Request,
  issueNumber: number,
  history: readonly number[],
  openPulls: Pull[],
  closedPullsCache: { value?: Promise<Pull[]> },
): Promise<ClaimRelease> {
  const holders = new Set(history);
  const carriesHolder = (pr: Pull) => !outside(pr)
    && [...carriedPullNumbers(pr.body)].some(number => holders.has(number));
  if (openPulls.some(pr => pr.state === "open" && carriesHolder(pr))) return "carried";
  // A carrier can have landed before the most recent page of closed PRs.
  const closedPulls = await (closedPullsCache.value ??= list<Pull>(api, "pulls?state=closed&sort=updated&direction=desc"));
  for (const pr of closedPulls) {
    if (!isMerged(pr)) continue;
    if (holders.has(pr.number) || carriesHolder(pr) || fixedIssueResult(pr.body, pr.title).issues.has(issueNumber)) {
      return "landed";
    }
  }
  const closed = new Set(closedPulls.map(pr => pr.number));
  for (const number of history) {
    if (closed.has(number)) continue;
    const response = await api(`pulls/${number}`);
    if (!response.ok) throw new Error(`GET pulls/${number} returned ${response.status}`);
    const priorPr = await response.json() as Pull | null;
    if (!priorPr?.state) throw new Error(`invalid pull request #${number}`);
    if (isMerged(priorPr)) return "landed";
  }
  return "free";
}

async function syncClaimComment(
  api: Request,
  issueNumber: number,
  holder: { login: string; prNumber: number } | null,
  openPulls: Pull[],
  closedPullsCache: { value?: Promise<Pull[]> },
): Promise<ClaimRelease> {
  if (!outsideCommentsEnabled()) return holder ? "free" : "carried";
  const comments = await list<Comment>(api, `issues/${issueNumber}/comments`);
  const existing = comments.find(comment => isOwnBotComment(comment)
    && /^<!-- outside-claim[ :]/.test(claimMarker(comment.body ?? "")));
  const history = existing ? claimHistory(existing.body ?? "") : [];
  let body: string;
  if (holder) {
    const login = holder.login.replace(/^@+/, "");
    const holders = [...new Set([...history, holder.prNumber])];
    body = claimNotice(`This one is taken: ${login} is working on it in #${holder.prNumber}.`, holders);
  } else {
    if (!existing) return "free";
    // A previous attempt can have updated the comment before label removal failed.
    body = claimNotice("This one is free again.", history);
    if (existing.body === body) return "free";
    const state = await claimRelease(api, issueNumber, history, openPulls, closedPullsCache);
    if (state !== "free") return state;
  }
  if (existing?.body === body) return "free";
  if (existing && existing.id == null) throw new Error("claim comment is missing its id");
  const path = existing ? `issues/comments/${existing.id}` : `issues/${issueNumber}/comments`;
  const method = existing ? "PATCH" : "POST";
  const response = await api(path, method, { body });
  if (!response.ok) throw new Error(`${method} ${path} returned ${response.status}`);
  return "free";
}

async function addClaim(api: Request, cache: Map<number, IssueInfo | null>, number: number): Promise<boolean> {
  const issue = await readIssue(api, cache, number);
  // The issues endpoint also returns pull requests; links to either are data.
  if (!issue || issue.pull_request || issue.state === "closed") return false;
  if ((issue.labels ?? []).some(label => label.name === CLAIM_LABEL)) return false;
  await api(`issues/${number}/labels`, "POST", { labels: [CLAIM_LABEL] });
  return true;
}

async function removeClaim(api: Request, number: number, issue: IssueInfo) {
  if (issue.pull_request) return;
  if (issue.labels !== undefined && !issue.labels.some(label => label.name === CLAIM_LABEL)) return;
  await deleteLabel(api, `issues/${number}/labels/${encodeURIComponent(CLAIM_LABEL)}`);
}

const timeOf = (value: string | null | undefined): number => {
  const parsed = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
};

function lastAuthorActivityAt(pr: Pull, comments: Comment[], reviews: Review[], commits: Commit[], now: number): number {
  const login = pr.user.login.toLowerCase();
  const bounded = (value: string | null | undefined): number => {
    const parsed = timeOf(value);
    return parsed <= now ? parsed : 0;
  };
  let latest = bounded(pr.created_at);
  for (const comment of comments) {
    if (comment.user.login.toLowerCase() === login) latest = Math.max(latest, bounded(comment.created_at));
  }
  for (const review of reviews) {
    if (review.user.login.toLowerCase() === login) latest = Math.max(latest, bounded(review.submitted_at));
  }
  for (const commit of commits) {
    if (isTeamCommit(commit)) continue;
    latest = Math.max(latest, bounded(commit.commit.committer?.date ?? commit.commit.author?.date));
  }
  return latest;
}

function waitingMsSinceActivity(periods: readonly [number, number | null][], lastActivity: number, now: number): number {
  let total = 0;
  for (const [start, end] of periods) {
    const from = Math.max(start, lastActivity);
    const to = Math.min(end ?? now, now);
    if (to > from) total += to - from;
  }
  return total;
}

interface ClaimDetail {
  pr: Pull;
  result: { state: State; waitingSince: number | null; waitingPeriods: [number, number | null][] };
  reviews: Review[];
  comments: Comment[];
  commits: Commit[];
  runs: Run[];
}

async function runJobs(api: Request, runId: number): Promise<Job[]> {
  const jobs: Job[] = [];
  for (let page = 1; page <= 20; page++) {
    const response = await api(`actions/runs/${runId}/jobs?per_page=100&page=${page}`);
    if (response?.ok === false) throw new Error(`GET actions/runs/${runId}/jobs page ${page} returned ${response.status}`);
    const data = await response.json() as { jobs?: Job[] };
    if (!Array.isArray(data?.jobs)) throw new Error(`GET actions/runs/${runId}/jobs page ${page} did not return jobs`);
    jobs.push(...data.jobs);
    if (!/rel="next"/.test(response.headers?.get?.("link") ?? "")) return jobs;
  }
  return jobs;
}

async function payloadPinOnly(api: Request, pr: Pull, runs: Run[]): Promise<boolean> {
  const build = buildRun(pr, runs);
  if (!build || build.conclusion !== "failure") return false;
  try {
    const jobs = await runJobs(api, build.id);
    const packages = jobs.filter(job => job.name === "package");
    if (packages.length !== 1) return false;
    if (jobs.some(job => job.name !== "package" && (
      job.status !== "completed" ||
      !(["success", "skipped", "neutral"].includes(job.conclusion ?? "") ||
        (job.conclusion === "failure" && summaryJobs.has(job.name)))
    ))) return false;
    const job = packages[0];
    if (job.status !== "completed" || job.conclusion !== "failure" || !Array.isArray(job.steps)) return false;
    const failed = job.steps.filter(step => step.conclusion !== "success" && step.conclusion !== "skipped");
    if (failed.length !== 1 || failed[0].conclusion !== "failure" || failed[0].name !== packageStep) return false;
    if (typeof job.id !== "number" || !Number.isSafeInteger(job.id) || job.id < 1) return false;
    const response = await api(`actions/jobs/${job.id}/logs`);
    if (response?.ok === false) return false;
    return payloadPinOnlyFailure(await response.text());
  } catch {
    return false;
  }
}

function hasPinRefreshComment(comments: Comment[], number: number): boolean {
  const marker = pinRefreshMarker(number);
  return comments.some(comment => comment.user?.login === botLogin &&
    typeof comment.body === "string" && comment.body.includes(marker));
}

async function commentPinRefresh(api: Request, pr: Pull, comments: Comment[]): Promise<void> {
  if (hasPinRefreshComment(comments, pr.number)) return;
  const message = pr.maintainer_can_modify === true ? pinRefreshMessage : pinRefreshBringInMessage;
  await api(`issues/${pr.number}/comments`, "POST", {
    body: `${pinRefreshMarker(pr.number)}\n\n${message}`,
  });
}

async function loadClaimDetail(api: Request, pr: Pull, now: number): Promise<ClaimDetail> {
  const [reviews, comments, runs, commits] = await Promise.all([
    list<Review>(api, `pulls/${pr.number}/reviews`),
    list<Comment>(api, `issues/${pr.number}/comments`),
    list<Run>(api, `actions/runs?event=pull_request&head_sha=${pr.head.sha}`, true),
    list<Commit>(api, `pulls/${pr.number}/commits`),
  ]);
  const result = outsideStateDetails(pr, reviews, comments, runs, commits, now)!;
  return { pr, result, reviews, comments, commits, runs };
}

const MERGE_EVIDENCE_CONTEXT = "merge-evidence";
const LANDED_IN_NEXT_PREFIX = "Landed in next as ";
const SHA40_RE = /^[0-9a-f]{40}$/i;

export async function markCarriedMergeEvidenceLanded(api: Request, mergedPull: Pull): Promise<number[]> {
  if (outside(mergedPull) || !isOurCarrier(mergedPull) || !isMerged(mergedPull)) return [];
  if ((mergedPull.base?.ref ?? "next") !== "next") return [];
  const mergeSha = mergedPull.merge_commit_sha;
  if (typeof mergeSha !== "string" || !SHA40_RE.test(mergeSha)) return [];
  const description = `${LANDED_IN_NEXT_PREFIX}${mergeSha.slice(0, 12)}`;
  const authorCache = new Map<number, Promise<Set<string>>>();
  const marked: number[] = [];
  for (const number of [...carriedPullNumbers(mergedPull.body)].sort((a, b) => a - b)) {
    const response = await api(`pulls/${number}`);
    if (response?.ok === false) continue;
    const carried = await response.json() as Pull;
    if (!carried || !outside(carried) || isOurCarrier(carried)) continue;
    if (!(await commitsShareAuthor(api, mergedPull, carried, authorCache))) continue;
    const sha = carried.head?.sha;
    if (typeof sha !== "string" || !SHA40_RE.test(sha)) continue;
    const prior = await list<{ context: string; state: string; description?: string | null }>(api, "commits/" + sha + "/statuses");
    const current = prior.find(s => s.context === MERGE_EVIDENCE_CONTEXT);
    if (current?.state === "success" && typeof current.description === "string" && current.description.startsWith(LANDED_IN_NEXT_PREFIX)) {
      continue;
    }
    await api("statuses/" + sha, "POST", {
      state: "success",
      context: MERGE_EVIDENCE_CONTEXT,
      description,
    });
    marked.push(number);
  }
  return marked;
}

async function failMergeEvidence(api: Request, sha: string, conflict: string) {
  const description = conflict.length <= 140 ? conflict : conflict.slice(0, 137) + "...";
  const prior = await list<{ context: string; state: string; description?: string | null }>(api, "commits/" + sha + "/statuses");
  const current = prior.find(s => s.context === MERGE_EVIDENCE_CONTEXT);
  if (current?.state === "success" && typeof current.description === "string" && current.description.startsWith(LANDED_IN_NEXT_PREFIX)) return;
  if (current?.state === "failure" && current.description === description) return;
  await api("statuses/" + sha, "POST", {
    state: "failure",
    context: MERGE_EVIDENCE_CONTEXT,
    description,
  });
}

const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error);

async function reconcileClaims(
  api: Request,
  openPulls: Pull[],
  details: Map<number, ClaimDetail>,
  now: number,
  errors: string[],
  landedIssues: ReadonlySet<number> = new Set(),
) {
  const desired = new Map<number, { login: string; prNumber: number }>();
  const outsideLinked = new Set<number>();
  const openPullsWithRefs: Pull[] = [];
  // A failed read anywhere in this run means desired may be incomplete: never remove claims.
  let skipRemovals = errors.length > 0;
  for (const listed of openPulls) {
    if (listed.state !== "open" || !outside(listed)) {
      openPullsWithRefs.push(listed);
      continue;
    }
    try {
      let detail = details.get(listed.number);
      const pr = detail?.pr ?? listed;
      const closingRefs = pr.closingIssuesReferences ?? await readClosingIssuesReferences(api, pr.number);
      openPullsWithRefs.push({ ...pr, closingIssuesReferences: closingRefs });
      const links = linkedIssueResult(pr.body, closingRefs);
      if (links.overLimit) {
        console.log(`outside claims: ${overLimitNotice(pr.number)}`);
        continue;
      }
      for (const number of links.issues) outsideLinked.add(number);
      if (!detail && (pr.labels ?? []).some(label => label.name === WAITING_ON_AUTHOR_LABEL)) {
        detail = await loadClaimDetail(api, pr, now);
        details.set(pr.number, detail);
      }
      if (detail) {
        const waiting = detail.result.state === "waiting-on-author";
        const lastActivity = lastAuthorActivityAt(pr, detail.comments, detail.reviews, detail.commits, now);
        if (waiting && waitingMsSinceActivity(detail.result.waitingPeriods, lastActivity, now) >= expiry) continue;
      }
      for (const number of links.issues) {
        const current = desired.get(number);
        if (!current || pr.number < current.prNumber) {
          desired.set(number, { login: pr.user.login, prNumber: pr.number });
        }
      }
    } catch (error) {
      errors.push(`PR #${listed.number} claims: ${errorMessage(error)}`);
      skipRemovals = true;
    }
  }
  const cache = new Map<number, IssueInfo | null>();
  const closedPullsCache: { value?: Promise<Pull[]> } = {};
  const labeled = await list<IssueInfo>(api, `issues?state=all&labels=${encodeURIComponent(CLAIM_LABEL)}`);
  const labeledNumbers = new Set<number>();
  for (const issue of labeled) {
    if (issue.pull_request || typeof issue.number !== "number") continue;
    cache.set(issue.number, issue);
    labeledNumbers.add(issue.number);
    if (!skipRemovals && !desired.has(issue.number)) {
      try {
        if (issue.state !== "closed" && !landedIssues.has(issue.number)) {
          const outcome = await syncClaimComment(api, issue.number, null, openPulls, closedPullsCache);
          if (outcome === "carried") continue;
        }
        await removeClaim(api, issue.number, issue);
        labeledNumbers.delete(issue.number);
      } catch (error) {
        errors.push(`remove claim #${issue.number}: ${errorMessage(error)}`);
      }
    }
  }
  for (const [number, holder] of desired) {
    if (!labeledNumbers.has(number)) {
      try {
        const added = await addClaim(api, cache, number);
        if (added) await syncClaimComment(api, number, holder, openPulls, closedPullsCache);
      } catch (error) {
        errors.push(`add claim #${number}: ${errorMessage(error)}`);
      }
    } else {
      const issue = cache.get(number);
      if (issue && !issue.pull_request && issue.state !== "closed") {
        try {
          await syncClaimComment(api, number, holder, openPulls, closedPullsCache);
        } catch (error) {
          errors.push(`claim comment #${number}: ${errorMessage(error)}`);
        }
      }
    }
  }
  const activeClaims = new Set([...labeledNumbers, ...desired.keys()]);
  for (const pr of openPullsWithRefs) {
    if (pr.state !== "open" || outside(pr) || isClaimExemptPull(pr, repository)) continue;
    const fixed = fixedIssueResult(pr.body, pr.title);
    if (!fixed.overLimit && !fixed.issues.size) continue;
    try {
      const confirmedIssues = new Set<number>();
      if (!fixed.overLimit) {
        for (const number of fixed.issues) {
          if (!outsideLinked.has(number)) continue;
          const issue = await readIssue(api, cache, number);
          if (issue && !issue.pull_request) confirmedIssues.add(number);
        }
      }
      const branchCommits = carriedPullNumbers(pr.body).size > 0
        ? new Set((await list<Commit>(api, `pulls/${pr.number}/commits`)).map(commit => commit.sha))
        : new Set<string>();
      const check = checkOutsideClaims(
        pr,
        openPullsWithRefs,
        activeClaims,
        repository,
        branchCommits,
        fixed.overLimit ? undefined : confirmedIssues,
      );
      if (check.conflict) await failMergeEvidence(api, pr.head.sha, check.conflict);
    } catch (error) {
      errors.push(`PR #${pr.number} claim check: ${errorMessage(error)}`);
    }
  }
}

const title = "Outside queue";
const start = "<!-- outside-queue:start -->";
const end = "<!-- outside-queue:end -->";
const empty = "No open outside pull requests.";
interface Queue { number: number; body: string; title: string }

async function readClosingIssuesReferences(api: Request, number: number): Promise<number[]> {
  const [owner, name] = repository.split("/");
  const data = await graphql(api, CLOSING_ISSUES_QUERY, { owner, name, number });
  return parseClosingIssuesReferencesResponse(data, number, repository);
}

async function graphql(api: Request, query: string, variables = {}) {
  const result = await (await api("graphql", "POST", { query, variables })).json();
  if (result.errors) throw new Error("Could not read or pin the outside queue");
  return result.data;
}

async function provision(api: Request): Promise<Queue> {
  const labels = await list<{ name: string }>(api, "labels");
  for (const [i, name] of provisioned.entries()) {
    if (!labels.some(l => l.name === name)) {
      await api("labels", "POST", { name, color: ["1D76DB", "E4A234", "D4C5F9", "0E8A16", "5319E7"][i] });
    }
  }
  const result = await graphql(api, `{
    repository(owner:"floor", name:"material") {
      pinnedIssues(first:3) { nodes { issue { id number title body author { login } } } }
    }
  }`);
  const trusted = (login: string) => ["floor", "github-actions[bot]", "github-actions"].includes(login);
  const pinned = result.repository.pinnedIssues.nodes.find(({ issue }: { issue: Queue & { author: { login: string } } }) =>
    issue.title === title && trusted(issue.author?.login));
  if (pinned) return pinned.issue;

  // Recover from an interrupted first run between creation and pinning.
  const issues = await list<Queue & { user: { login: string }; node_id: string; pull_request?: unknown }>(
    api, "issues?state=open");
  const prior = issues.find(i => !i.pull_request && i.title === title && trusted(i.user.login) && i.body?.includes(start));
  const issue = prior ?? await (await api("issues", "POST", {
    title, body: `Maintainers follow up on every outside pull request.\n\n${start}\n${empty}\n${end}`,
  })).json();
  await graphql(api, "mutation($id:ID!) { pinIssue(input:{issueId:$id}) { clientMutationId } }", { id: issue.node_id });
  return issue;
}

async function updateQueue(api: Request, queue: Queue, changes: Map<number, string>, sweep: boolean) {
  const section = /(<!-- outside-queue:start -->\n)([\s\S]*?)(\n<!-- outside-queue:end -->)/;
  const old = section.exec(queue.body ?? "");
  if (old && !sweep) {
    for (const line of old[2].split("\n")) {
      const match = /^- #(\d+) /.exec(line);
      if (match && !changes.has(Number(match[1]))) changes.set(Number(match[1]), line);
    }
  }
  const lines = [...changes].sort(([a], [b]) => a - b).map(([, line]) => line).filter(Boolean);
  const content = lines.join("\n") || empty;
  const body = old
    ? queue.body.replace(section, () => old[1] + content + old[3])
    : `${(queue.body ?? "").trimEnd()}\n\n${start}\n${content}\n${end}`.replace(/^\n+/, "");
  if (body !== queue.body) await api("issues/" + queue.number, "PATCH", { body });
}

export async function reconcile(api: Request, event: string, data: Delivery, now = Date.now()) {
  const pulls = await targets(api, event, data);
  const changes = new Map<number, string>();
  const errors: string[] = [];
  const members = new Set(pulls.filter(pr => pr.state === "open" && !isOutsideContributor(pr)).map(pr => pr.head.sha));
  // Status contexts belong to a SHA, not a PR. A second member PR pointing
  // at an outside head must never confer the member exemption on that head.
  const external = pulls.filter(outside);
  for (const pr of external) members.delete(pr.head.sha);
  for (const sha of members) {
    try {
      await status(api, sha, true);
    } catch (error) {
      errors.push(`status ${sha.slice(0, 12)}: ${errorMessage(error)}`);
    }
  }
  const branchCache = new Map<string, Promise<string | null>>();
  for (const pr of pulls) {
    if (pr.state !== "closed" || outside(pr) || !isMerged(pr) || carriedPullNumbers(pr.body).size === 0) continue;
    try {
      if (await landedInBranch(api, pr, pr.base?.ref ?? "next", branchCache)) {
        await markCarriedMergeEvidenceLanded(api, pr);
        await thankCarriedOutsidePulls(api, pr, branchCache);
      }
    } catch (error) {
      errors.push(`PR #${pr.number} carried thanks: ${errorMessage(error)}`);
    }
  }
  if (!external.length && event !== "schedule") {
    if (errors.length) throw new Error(`Reconcile completed with ${errors.length} error(s):\n${errors.join("\n")}`);
    return;
  }
  const queue = await provision(api);
  const openPulls = await list<Pull>(api, "pulls?state=open");
  const details = new Map<number, ClaimDetail>();
  const heads = new Map<string, boolean>();
  const landedIssues = new Set<number>();
  for (const candidate of external) {
    const n = candidate.number;
    try {
      const pr: Pull = await (await api("pulls/" + n)).json();
      if (!outside(pr) || pr.head.sha !== candidate.head.sha) continue;
      if (pr.state !== "open") {
        changes.set(n, "");
        await label(api, pr, []);
        if (isMerged(pr) && await landedInBranch(api, pr, pr.base?.ref ?? "next", branchCache)) {
          await thankLandedPull(api, pr);
          for (const issueNumber of linkedIssueResult(pr.body, pr.closingIssuesReferences).issues) {
            landedIssues.add(issueNumber);
          }
        }
        continue;
      }
      let movedToNext = false;
      if (shouldMoveToNext(pr, repository)) {
        movedToNext = await moveToNext(api, pr, repository);
        if (movedToNext) pr.base = { ...pr.base, ref: "next" };
      }
      if (event === "schedule") {
        await greetPull(api, pr, async () => {
          const context = await collectReservations(api, pr, openPulls, repository);
          return { ...context, movedToNext };
        });
      }
      const detail = await loadClaimDetail(api, pr, now);
      if (detail.result.state !== "waiting-on-author" && await payloadPinOnly(api, pr, detail.runs)) {
        detail.result.state = "maintainer-fixing";
        detail.result.waitingSince = null;
        detail.result.waitingPeriods = [];
        await commentPinRefresh(api, pr, detail.comments);
      }
      if (detail.result.state === "waiting-on-author") {
        const lastActivity = lastAuthorActivityAt(pr, detail.comments, detail.reviews, detail.commits, now);
        const waited = waitingMsSinceActivity(detail.result.waitingPeriods, lastActivity, now);
        await remindWaitingAuthor(api, pr, waited);
      }
      details.set(n, detail);
      const result = detail.result;
      const sha = pr.head.sha;
      heads.set(sha, heads.get(sha) !== false && result.state === "ready-to-merge");
      const labels = ["outside/" + result.state];
      changes.set(n, `- #${n} — ${labels.join(" ")}`);
      await label(api, pr, labels);
    } catch (error) {
      errors.push(`PR #${n}: ${errorMessage(error)}`);
    }
  }
  await reconcileClaims(api, openPulls, details, now, errors, landedIssues);
  for (const [sha, passed] of heads) {
    try {
      await status(api, sha, passed);
    } catch (error) {
      errors.push(`status ${sha.slice(0, 12)}: ${errorMessage(error)}`);
    }
  }
  await updateQueue(api, queue, changes, event === "schedule");
  if (errors.length) throw new Error(`Reconcile completed with ${errors.length} error(s):\n${errors.join("\n")}`);
}

if (import.meta.main) {
  const apiBase = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
  const graphqlUrl = process.env.GITHUB_GRAPHQL_URL
    || (process.env.GITHUB_API_URL ? `${apiBase}/graphql` : "https://api.github.com/graphql");
  const api: Request = async (path, method = "GET", data) => {
    const log = method === "GET" && /^actions\/jobs\/[1-9]\d*\/logs$/.test(path);
    const response = await fetch(path === "graphql" ? graphqlUrl : `${apiBase}/repos/${repository}/${path}`, {
      method, redirect: log ? "follow" : "error", signal: AbortSignal.timeout(log ? 30_000 : 15_000),
      headers: {
        Authorization: "Bearer " + process.env.GITHUB_TOKEN,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify(data),
    });
    if (!response.ok) {
      const error = new Error(`${method} ${path} returned ${response.status}`) as Error & { status?: number };
      error.status = response.status;
      throw error;
    }
    return response;
  };
  await reconcile(api, process.env.GITHUB_EVENT_NAME!, await Bun.file(process.env.GITHUB_EVENT_PATH!).json());
}
