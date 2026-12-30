// Events are wake-ups only. Reconcile from the base repository even if a
// delayed signal arrives after a newer review, CI run or push.
import { isIgnoredCiLabelRun, isOutsideContributor, isOutsidePullRequest, isTeamCommit, isTeamLogin, labsNamedInFreeformAgent, matchesPullRequestRun, readCommitAgentTrailer, readFreeformAgentLines } from "./main-ci-proof";
import { CLAIM_LABEL, CLOSING_ISSUES_QUERY, WAITING_ON_AUTHOR_LABEL, carriedPullNumbers, checkOutsideClaims, fixedIssueResult, isClaimExemptPull, linkedIssueResult, overLimitNotice, parseClosingIssuesReferencesResponse } from "./outside-claims";
import { collectReservations, greetPull, moveToNext, shouldMoveToNext } from "./outside-greeting.mjs";
import { isMerged, landedInBranch, outsideCommentsEnabled, remindWaitingAuthor, thankCarriedOutsidePulls, thankLandedPull } from "./outside-thanks";
import { detectLab } from "./release-on-merge";

const repository = "floor/material";
const signal = ".github/workflows/outside-pr-state-pr.yml";
const ci = ".github/workflows/ci.yml";
const hour = 3_600_000;
const expiry = 14 * 24 * hour;
const states = ["needs-review", "maintainer-fixing", "waiting-on-author", "ready-to-merge"] as const;
type State = typeof states[number];
const managed = states.map(name => "outside/" + name);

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
  closingIssuesReferences?: number[];
  merged?: boolean;
  merged_at?: string | null;
  closed_at?: string | null;
  merge_commit_sha?: string | null;
  mergeable?: boolean | null;
  changed_files?: number;
  merge_tree?: string;
  merge_parents?: string[];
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

interface Delivery {
  action?: string;
  ref?: string;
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

function pullNumberFromSignal(run: Run): number {
  const number = Number(/^Outside PR ([1-9]\d*)$/.exec(run.display_title)?.[1]);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error("Invalid pull request number");
  return number;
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
      // Outside contributor's unrecognized Agent trailer: count any named lab, never block.
      for (const named of labsNamedInFreeformAgent(model)) labs.add(named);
      continue;
    } else {
      // Outside contributor's free-form Agent line or no Agent line: never blocks;
      // any named known vendor or model still counts as an author lab.
      for (const value of readFreeformAgentLines(c.commit.message)) {
        for (const named of labsNamedInFreeformAgent(value)) labs.add(named);
      }
    }
  }
  return labs;
}

export function outsideStateDetails(pr: Pull, reviews: Review[], comments: Comment[], runs: Run[], commits: Commit[], _now?: number) {
  if (!outside(pr)) return null;
  const current = runs.filter(r => r.event === "pull_request" && matches(pr, r)).sort((a, b) => b.id - a.id);
  const build = current.find(r => r.path === ci && !isIgnoredCiLabelRun(r));
  // Use GitHub's event clock, never a contributor's commit date or the PR's
  // updated_at (even labelling the PR changes it). A later signal at the same
  // head still starts waiting and the other maintainer commands again.
  const wake = current.find(r => r.path === signal && r.display_title === "Outside PR " + pr.number);
  const opened = Date.parse(pr.created_at);
  const firstRun = wake ?? current.at(-1);
  const since = firstRun ? Math.max(opened, Date.parse(firstRun.created_at)) : opened;
  const notes = [
    ...comments.map(c => ({ ...c, at: Date.parse(c.created_at), review: "" })),
    ...reviews.filter(r => reviewAtHead(pr, r))
      .map(r => ({ ...r, at: Date.parse(r.submitted_at), review: r.state })),
  ].sort((a, b) => a.at - b.at);

  const authors = authorLabs(pr, commits);
  const approvals = new Set<string>();
  let state: State = "needs-review";
  let waitingSince: number | null = null;
  let waitingPeriods: [number, number | null][] = [];
  for (const note of notes) {
    if (note.user.type !== "User" || !isTeamLogin(note.user.login)) continue;
    const before = state;
    const body = (note.body ?? "").trim();
    const line = noteLine(note.body);
    const requested = command(line);
    const approvalAtHead = !note.review && note.user.login === "floor" &&
      /^Approve at ([a-f0-9]{40})(?:[\s.,;:()]|$)/.exec(line)?.[1] === pr.head.sha;
    const changeAtHead = requestsChanges(pr, note.body, note.review);
    // An approval or a change request names the full head sha, so it stays
    // valid while that sha is the head. since still governs waiting and the
    // other maintainer commands.
    if (!(note.at >= since) && !approvalAtHead && !changeAtHead) continue;
    if (changeAtHead) {
      approvals.clear();
      state = requested === "waiting-on-author" ? requested : "maintainer-fixing";
    } else if (requested && requested !== "ready-to-merge") {
      approvals.clear();
      state = requested;
    } else if (approvalAtHead) {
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

const OPEN_PAGE = 50;
const CLOSED_PAGE = 30;
const NESTED_PAGE = 100;
const GREETING_AGE_MS = 20 * 60_000;

const SWEEP_PULL_FIELDS = `
  number updatedAt createdAt title body isDraft state merged mergedAt closedAt
  author { login __typename }
  authorAssociation
  baseRefName
  baseRepository { nameWithOwner }
  headRefName headRefOid changedFiles
  headRepository { databaseId fullDatabaseId nameWithOwner }
  labels(first: ${NESTED_PAGE}) { pageInfo { hasNextPage } nodes { name } }
  comments(first: ${NESTED_PAGE}) {
    pageInfo { hasNextPage }
    nodes { databaseId fullDatabaseId body createdAt author { login __typename } }
  }
  reviews(first: ${NESTED_PAGE}) {
    pageInfo { hasNextPage }
    nodes { body createdAt submittedAt state commit { oid } author { login __typename } }
  }
  commits(first: ${NESTED_PAGE}) {
    totalCount
    pageInfo { hasNextPage }
    nodes {
      commit {
        oid message authoredDate committedDate
        author { name date user { login } }
        committer { name date user { login } }
      }
    }
  }
  lastCommit: commits(last: 1) {
    nodes {
      commit {
        oid
        status { contexts { context state description } }
        checkSuites(first: ${NESTED_PAGE}) { pageInfo { hasNextPage } }
      }
    }
  }
  closingIssuesReferences(first: 10) {
    pageInfo { hasNextPage }
    nodes { number repository { nameWithOwner } }
  }
  mergeable
  mergeCommit { oid }
  potentialMergeCommit { oid tree { oid } parents(first: 2) { nodes { oid } } }
`;

interface GraphqlPage<T> {
  pageInfo?: { hasNextPage?: boolean };
  nodes?: T[];
  totalCount?: number;
}

interface GraphqlActor { login?: string; __typename?: string }
interface GraphqlSweepPull {
  number?: number;
  updatedAt?: string;
  createdAt?: string;
  title?: string;
  body?: string;
  isDraft?: boolean;
  state?: string;
  merged?: boolean;
  mergedAt?: string | null;
  closedAt?: string | null;
  author?: GraphqlActor | null;
  authorAssociation?: string;
  baseRefName?: string;
  baseRepository?: { nameWithOwner?: string } | null;
  headRefName?: string;
  headRefOid?: string;
  changedFiles?: number;
  headRepository?: { databaseId?: number; fullDatabaseId?: string | number; nameWithOwner?: string } | null;
  labels?: GraphqlPage<{ name?: string }>;
  comments?: GraphqlPage<{ databaseId?: number; fullDatabaseId?: string | number; body?: string; createdAt?: string; author?: GraphqlActor | null }>;
  reviews?: GraphqlPage<{ body?: string; createdAt?: string; submittedAt?: string | null; state?: string; commit?: { oid?: string } | null; author?: GraphqlActor | null }>;
  commits?: GraphqlPage<{ commit?: {
    oid?: string;
    message?: string;
    authoredDate?: string;
    committedDate?: string;
    author?: { name?: string | null; date?: string; user?: { login?: string } | null } | null;
    committer?: { name?: string | null; date?: string; user?: { login?: string } | null } | null;
  } }>;
  lastCommit?: GraphqlPage<{ commit?: {
    oid?: string;
    status?: { contexts?: { context?: string; state?: string; description?: string | null }[] } | null;
    checkSuites?: GraphqlPage<unknown>;
  } }>;
  closingIssuesReferences?: GraphqlPage<{ number?: number; repository?: { nameWithOwner?: string } }>;
  mergeable?: string;
  mergeCommit?: { oid?: string } | null;
  potentialMergeCommit?: {
    oid?: string;
    tree?: { oid?: string } | null;
    parents?: { nodes?: { oid?: string }[] } | null;
  } | null;
}

interface SweepDetail {
  pr: Pull;
  comments: Comment[];
  reviews: Review[];
  commits: Commit[];
  statuses: StatusRow[];
  overflow: boolean;
}

function actorUser(actor: GraphqlActor | null | undefined): { login: string; type: string } {
  // REST names a deleted account ghost. GraphQL returns a null actor.
  if (!actor) return { login: "ghost", type: "User" };
  const type = actor.__typename === "Bot" ? "Bot" : "User";
  const raw = actor.login ?? "";
  // GraphQL names the Actions bot github-actions; REST names it github-actions[bot].
  const login = type === "Bot" && raw && !raw.endsWith("[bot]") ? raw + "[bot]" : raw;
  return { login, type };
}

function repoId(repo: GraphqlSweepPull["headRepository"]): number | null {
  const raw = repo?.fullDatabaseId ?? repo?.databaseId;
  const id = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
  return Number.isSafeInteger(id) ? id : null;
}

function pageOverflow(page: GraphqlPage<unknown> | undefined): boolean {
  return page?.pageInfo?.hasNextPage === true;
}

function lowerStatus(state: string | undefined): string {
  return (state ?? "").toLowerCase();
}

export function decisionInputsFromGraphql(node: GraphqlSweepPull) {
  const commits = (node.commits?.nodes ?? []).map(entry => {
    const commit = entry.commit ?? {};
    return {
      sha: commit.oid ?? "",
      author: commit.author?.user?.login ? { login: commit.author.user.login } : null,
      committer: commit.committer?.user?.login ? { login: commit.committer.user.login } : null,
      commit: {
        message: commit.message ?? "",
        author: { name: commit.author?.name ?? null, date: commit.author?.date ?? commit.authoredDate },
        committer: { name: commit.committer?.name ?? null, date: commit.committer?.date ?? commit.committedDate },
      },
    } satisfies Commit;
  });
  const comments: Comment[] = (node.comments?.nodes ?? []).map(comment => ({
    id: Number(comment.fullDatabaseId ?? comment.databaseId ?? 0) || undefined,
    user: actorUser(comment.author),
    body: comment.body ?? "",
    created_at: comment.createdAt ?? "",
  }));
  const reviews: Review[] = (node.reviews?.nodes ?? []).map(review => ({
    user: actorUser(review.author),
    body: review.body ?? "",
    created_at: review.createdAt ?? review.submittedAt ?? "",
    submitted_at: review.submittedAt ?? review.createdAt ?? "",
    state: review.state ?? "",
    commit_id: review.commit?.oid ?? "",
  }));
  const mergeable = node.mergeable === "MERGEABLE" ? true : node.mergeable === "CONFLICTING" ? false : null;
  const trial = node.merged ? null : node.potentialMergeCommit;
  const mergeSha = node.merged ? node.mergeCommit?.oid : trial?.oid;
  const mergeTree = typeof trial?.tree?.oid === "string" ? trial.tree.oid : undefined;
  const mergeParents = (trial?.parents?.nodes ?? [])
    .map(parent => parent.oid)
    .filter((oid): oid is string => typeof oid === "string");
  const headId = repoId(node.headRepository);
  const pr: Pull = {
    number: node.number ?? 0,
    user: actorUser(node.author),
    author_association: node.authorAssociation ?? "",
    state: node.state === "OPEN" ? "open" : "closed",
    draft: Boolean(node.isDraft),
    commits: node.commits?.totalCount ?? commits.length,
    created_at: node.createdAt ?? "",
    labels: (node.labels?.nodes ?? []).map(label => ({ name: label.name ?? "" })),
    base: { ref: node.baseRefName, repo: { full_name: node.baseRepository?.nameWithOwner ?? repository } },
    head: {
      sha: node.headRefOid ?? "",
      ref: node.headRefName ?? "",
      repo: node.headRepository
        ? { id: headId ?? 0, full_name: node.headRepository.nameWithOwner }
        : null,
    },
    body: node.body ?? "",
    title: node.title ?? "",
    closingIssuesReferences: (node.closingIssuesReferences?.nodes ?? [])
      .filter(issue => typeof issue.number === "number" && (!issue.repository?.nameWithOwner || issue.repository.nameWithOwner === repository))
      .map(issue => issue.number!),
    merged: Boolean(node.merged),
    merged_at: node.mergedAt ?? null,
    closed_at: node.closedAt ?? null,
    merge_commit_sha: typeof mergeSha === "string" ? mergeSha : null,
    mergeable,
    changed_files: typeof node.changedFiles === "number" ? node.changedFiles : undefined,
    merge_tree: mergeTree,
    merge_parents: mergeParents.length ? mergeParents : undefined,
  };
  const headCommit = node.lastCommit?.nodes?.[0]?.commit;
  const statuses: StatusRow[] = (headCommit?.status?.contexts ?? []).map(row => ({
    context: row.context ?? "",
    state: lowerStatus(row.state),
    description: row.description ?? "",
  }));
  const overflow = pageOverflow(node.comments) || pageOverflow(node.reviews) || pageOverflow(node.commits)
    || !headCommit || headCommit.oid !== pr.head.sha || pageOverflow(headCommit.checkSuites)
    || pageOverflow(node.labels) || pageOverflow(node.closingIssuesReferences);
  return { pr, comments, reviews, commits, statuses, overflow };
}

async function graphqlSweepPage(
  api: Request,
  states: string[],
  first: number,
  after: string | null,
): Promise<{ nodes: GraphqlSweepPull[]; hasNextPage: boolean; endCursor: string | null } | null> {
  const [owner, name] = repository.split("/");
  const data = await graphql(api, `
    query($owner: String!, $name: String!, $states: [PullRequestState!], $first: Int!, $after: String) {
      repository(owner: $owner, name: $name) {
        pullRequests(states: $states, first: $first, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
          pageInfo { hasNextPage endCursor }
          nodes { ${SWEEP_PULL_FIELDS} }
        }
      }
    }
  `, { owner, name, states, first, after });
  const connection = data?.repository?.pullRequests;
  if (!connection || !Array.isArray(connection.nodes)) return null;
  return {
    nodes: connection.nodes,
    hasNextPage: Boolean(connection.pageInfo?.hasNextPage),
    endCursor: connection.pageInfo?.endCursor ?? null,
  };
}

async function loadGraphqlSweep(api: Request): Promise<SweepDetail[] | null> {
  const details: SweepDetail[] = [];
  const readPages = async (states: string[], first: number, limit: number) => {
    let after: string | null = null;
    let taken = 0;
    for (;;) {
      const page = await graphqlSweepPage(api, states, first, after);
      if (!page) return false;
      for (const node of page.nodes) {
        const mapped = decisionInputsFromGraphql(node);
        if (states.includes("CLOSED") && mapped.pr.user.type === "Bot") continue;
        details.push(mapped);
        taken++;
        if (taken >= limit) return true;
      }
      if (!page.hasNextPage || !page.endCursor) return true;
      after = page.endCursor;
    }
  };
  if (!await readPages(["OPEN"], OPEN_PAGE, Number.POSITIVE_INFINITY)) return null;
  if (!await readPages(["CLOSED", "MERGED"], CLOSED_PAGE, CLOSED_PAGE)) return null;
  return details;
}

// Check payloads and workflow runs can have an empty pull_requests array
// for forks. Select by exact head, including any other PR sharing its status.
async function targets(api: Request, event: string, data: Delivery): Promise<Pull[]> {
  const run = data.workflow_run;
  if (run && !((run.path === signal && ["pull_request", "pull_request_review"].includes(run.event)) ||
    (run.path === ci && run.event === "pull_request"))) return [];
  let sha = run?.head_sha ?? data.check_run?.head_sha ?? data.check_suite?.head_sha;
  const number = run?.path === signal ? pullNumberFromSignal(run)
    : data.issue?.pull_request ? data.issue.number : undefined;
  let closed: Pull | undefined;
  if (number !== undefined) {
    if (!Number.isSafeInteger(number) || number < 1) throw new Error("Invalid pull request number");
    const pr: Pull = await (await api("pulls/" + number)).json();
    if (run && !matches(pr, run)) return [];
    sha = pr.head.sha;
    if (pr.state === "closed") closed = pr;
  }
  if (event !== "schedule" && event !== "push" && !sha) return [];
  const pulls = await list<Pull>(api, "pulls?state=open");
  const selected = [...pulls];
  if (closed && !selected.some(existing => existing.number === closed.number)) selected.push(closed);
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
  return selected;
}

const context = "three-lab-review";
const pendingReview = "Awaiting three independent approvals and green CI";
const passedReview = "Review requirements met";
const sha40 = /^[0-9a-f]{40}$/i;

type StatusRow = { context: string; state: string; description?: string | null };

async function status(api: Request, sha: string, passed: boolean, description?: string, known?: StatusRow[]) {
  const state = passed ? "success" : "pending";
  const text = description ?? (passed ? passedReview : pendingReview);
  const prior = known ?? await list<StatusRow>(api, "commits/" + sha + "/statuses");
  const current = prior.find(s => s.context === context);
  if (current?.state === state && (current.description ?? "") === text) return current;
  await api("statuses/" + sha, "POST", {
    state, context, description: text,
  });
  return { context, state, description: text };
}

function usableStatuses(cached?: SweepDetail): StatusRow[] | undefined {
  return cached && !cached.overflow ? cached.statuses : undefined;
}

async function headAddsNothing(api: Request, tip: string, head: string): Promise<boolean> {
  const response = await readOk(api, `compare/${tip}...${head}`);
  if (!response) return false;
  // GitHub lists at most 300 files, and a Link next page means the list is incomplete.
  if (/rel="next"/.test(response.headers.get("link") ?? "")) return false;
  try {
    const files = (await response.json() as { files?: unknown }).files;
    return Array.isArray(files) && files.length === 0;
  } catch {
    return false;
  }
}

interface GitCommit {
  sha?: string;
  parents?: { sha?: string }[];
  tree?: { sha?: string };
  commit?: { tree?: { sha?: string } };
}

const commitTree = (commit: GitCommit): string | null => {
  const tree = commit.tree?.sha ?? commit.commit?.tree?.sha;
  return typeof tree === "string" && sha40.test(tree) ? tree : null;
};

async function readOk(api: Request, path: string): Promise<Response | null> {
  try {
    const response = await api(path);
    if (response.status === 404) return null;
    if (!response.ok) return null;
    return response;
  } catch {
    return null;
  }
}

function teamAccount(user: { login?: string; type?: string } | undefined): boolean {
  return user?.type === "User" && isTeamLogin(user.login);
}

function noteLine(body: string | null | undefined): string {
  return (body ?? "").trim().split(/\r?\n/, 1)[0].trim();
}

function reviewAtHead(pr: Pull, review: Review): boolean {
  return review.commit_id === pr.head.sha && review.state !== "DISMISSED" && review.state !== "PENDING";
}

function requestsChanges(pr: Pull, body: string | null | undefined, reviewState = ""): boolean {
  return reviewState === "CHANGES_REQUESTED" || noteLine(body).startsWith("Changes requested at " + pr.head.sha);
}

function changesRequested(pr: Pull, reviews: Review[], comments: Comment[]): boolean {
  if (reviews.some(review => teamAccount(review.user) && reviewAtHead(pr, review) && requestsChanges(pr, review.body, review.state))) {
    return true;
  }
  return comments.some(comment => teamAccount(comment.user) && requestsChanges(pr, comment.body));
}

function ciGreen(pr: Pull, runs: Run[]): boolean {
  const current = runs.filter(run => run.event === "pull_request" && matches(pr, run)).sort((a, b) => b.id - a.id);
  const build = current.find(run => run.path === ci && !isIgnoredCiLabelRun(run));
  return build?.conclusion === "success";
}

async function commitInNext(api: Request, sha: string, tip: string): Promise<boolean> {
  if (sha === tip) return true;
  const response = await readOk(api, `compare/${sha}...${tip}`);
  if (!response) return false;
  try {
    const status = (await response.json() as { status?: string }).status;
    return status === "ahead" || status === "identical";
  } catch {
    return false;
  }
}

async function reviewedOnNext(api: Request, comments: Comment[], tip: string): Promise<string | null> {
  for (const comment of comments) {
    if (!teamAccount(comment.user)) continue;
    const named = /(?:already reviewed in|Landed in next as)\s+([0-9a-f]{40})/i.exec(comment.body ?? "");
    const sha = named?.[1];
    if (!sha || !sha40.test(sha)) continue;
    if (await commitInNext(api, sha, tip)) return sha;
  }
  return null;
}

function keptNoChangeTip(description: string | null | undefined, tip: string): boolean {
  return typeof description === "string" && description.startsWith("no change to next at " + tip.slice(0, 12) + ":");
}

async function trialMergeAddsNothing(
  api: Request,
  pr: Pull,
  tip: string,
  tipCache: { tip?: string | null; commit?: GitCommit | null },
  bulk: { overflow?: boolean; oid?: string | null; tree?: string; parents?: string[] } = {},
): Promise<boolean> {
  if (tipCache.commit === undefined) {
    const tipCommitResponse = await readOk(api, "git/commits/" + tip);
    tipCache.commit = tipCommitResponse ? await tipCommitResponse.json() as GitCommit : null;
  }
  if (!tipCache.commit) return false;
  const tipTree = commitTree(tipCache.commit);

  // The sweep already carries the trial merge GitHub would put on
  // refs/pull/N/merge: oid, tree and two parents. Use it when mergeable
  // is known and the page did not overflow. Parent 1 is the next tip,
  // parent 2 is the head, and the tree must equal the tip tree.
  const bulkParents = bulk.parents ?? [];
  const useBulk = !bulk.overflow && pr.mergeable === true
    && typeof bulk.oid === "string" && sha40.test(bulk.oid)
    && typeof bulk.tree === "string" && sha40.test(bulk.tree)
    && bulkParents.length >= 2 && sha40.test(bulkParents[0] ?? "") && sha40.test(bulkParents[1] ?? "");
  if (useBulk) {
    if (bulkParents[0] !== tip || bulkParents[1] !== pr.head.sha) return false;
    return Boolean(tipTree && bulk.tree === tipTree);
  }

  // Missing bulk data, an overflowed page, or mergeable unknown still
  // reads the merge ref and the trial-merge commit.
  let mergeSha = typeof pr.merge_commit_sha === "string" ? pr.merge_commit_sha : "";
  if (!sha40.test(mergeSha)) {
    const mergeRef = await readOk(api, `git/ref/pull/${pr.number}/merge`);
    mergeSha = mergeRef ? ((await mergeRef.json() as { object?: { sha?: string } }).object?.sha ?? "") : "";
  }
  if (!sha40.test(mergeSha)) return false;

  const mergeResponse = await readOk(api, "git/commits/" + mergeSha);
  if (!mergeResponse) return false;
  const merge = await mergeResponse.json() as GitCommit;
  const parents = (merge.parents ?? []).map(parent => parent.sha);
  if (parents[0] !== tip || parents[1] !== pr.head.sha) return false;
  const mergeTree = commitTree(merge);
  return Boolean(mergeTree && mergeTree === tipTree);
}

async function noChangeDescription(
  api: Request,
  pr: Pull,
  reviews: Review[],
  comments: Comment[],
  runs: Run[],
  tipCache: { tip?: string | null; commit?: GitCommit | null } = {},
  bulk: {
    changedFiles?: number;
    overflow?: boolean;
    head?: string;
    mark?: StatusRow;
    trialMerge?: { oid?: string | null; tree?: string; parents?: string[] };
  } = {},
): Promise<string | null> {
  if (pr.base.ref !== "next" || pr.draft || pr.state !== "open") return null;
  if (!ciGreen(pr, runs) || changesRequested(pr, reviews, comments)) return null;
  if (pr.mergeable === false) return null;
  if (tipCache.tip === undefined) {
    const tipResponse = await readOk(api, "git/ref/heads/next");
    tipCache.tip = tipResponse ? ((await tipResponse.json() as { object?: { sha?: string } }).object?.sha ?? null) : null;
  }
  const tip = tipCache.tip;
  if (!tip || !sha40.test(tip)) return null;

  // A success mark that already names this next tip stays, with no compare
  // and no trial merge, while this head has no change request.
  if (bulk.mark?.state === "success" && keptNoChangeTip(bulk.mark.description, tip)) {
    return bulk.mark.description ?? null;
  }

  // GraphQL changedFiles at this head equals compare's file count. A count
  // above 0 means the head has files, so compare is skipped and only the
  // trial merge can prove no change. A count of 0 is confirmed once with
  // compare: a bulk 0 alone never proves anything. Missing bulk data or an
  // overflowed page asks compare as before.
  const bulkCount = !bulk.overflow && bulk.head === pr.head.sha
    && typeof bulk.changedFiles === "number" && Number.isFinite(bulk.changedFiles)
    ? bulk.changedFiles
    : undefined;
  let proven = bulkCount !== undefined && bulkCount > 0
    ? false
    : await headAddsNothing(api, tip, pr.head.sha);
  if (!proven) {
    proven = await trialMergeAddsNothing(api, pr, tip, tipCache, {
      overflow: bulk.overflow,
      oid: bulk.trialMerge?.oid,
      tree: bulk.trialMerge?.tree,
      parents: bulk.trialMerge?.parents,
    });
  }
  if (!proven) return null;
  const reviewed = await reviewedOnNext(api, comments, tip);
  const compared = tip.slice(0, 12);
  return reviewed
    ? `no change to next at ${compared}: code already reviewed in ${reviewed}`
    : `no change to next at ${compared}: code already there`;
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

async function loadClaimDetail(api: Request, pr: Pull, now: number, cached?: SweepDetail): Promise<ClaimDetail> {
  const overflow = cached?.overflow === true;
  const [reviews, comments, runs, commits] = await Promise.all([
    overflow || !cached ? list<Review>(api, `pulls/${pr.number}/reviews`) : Promise.resolve(cached.reviews),
    overflow || !cached ? list<Comment>(api, `issues/${pr.number}/comments`) : Promise.resolve(cached.comments),
    // GraphQL CheckRun has no workflow path, event, display title, head
    // repository, head branch or pull requests. WorkflowRun has no conclusion,
    // head SHA, head branch, head repository or pull requests. CheckSuite
    // repository is not the workflow run head repository. Keep REST runs.
    list<Run>(api, `actions/runs?event=pull_request&head_sha=${pr.head.sha}`, true),
    overflow || !cached ? list<Commit>(api, `pulls/${pr.number}/commits`) : Promise.resolve(cached.commits),
  ]);
  const result = outsideStateDetails(pr, reviews, comments, runs, commits, now)!;
  return { pr, result, reviews, comments, commits, runs };
}

const MERGE_EVIDENCE_CONTEXT = "merge-evidence";

async function failMergeEvidence(api: Request, sha: string, conflict: string) {
  const description = conflict.length <= 140 ? conflict : conflict.slice(0, 137) + "...";
  const prior = await list<{ context: string; state: string; description?: string | null }>(api, "commits/" + sha + "/statuses");
  const current = prior.find(s => s.context === MERGE_EVIDENCE_CONTEXT);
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

const trustedQueueAuthor = (login: string) => ["floor", "github-actions[bot]", "github-actions"].includes(login);

async function readPinnedQueue(api: Request): Promise<Queue | null> {
  const result = await graphql(api, `{
    repository(owner:"floor", name:"material") {
      pinnedIssues(first:3) { nodes { issue { id number title body author { login } } } }
    }
  }`);
  return result.repository.pinnedIssues.nodes.find(({ issue }: { issue: Queue & { author: { login: string } } }) =>
    issue.title === title && trustedQueueAuthor(issue.author?.login))?.issue ?? null;
}

async function provision(api: Request): Promise<Queue> {
  const labels = await list<{ name: string }>(api, "labels");
  for (const [i, name] of provisioned.entries()) {
    if (!labels.some(l => l.name === name)) {
      await api("labels", "POST", { name, color: ["1D76DB", "E4A234", "D4C5F9", "0E8A16", "5319E7"][i] });
    }
  }
  const pinned = await readPinnedQueue(api);
  if (pinned) return pinned;

  // Recover from an interrupted first run between creation and pinning.
  const issues = await list<Queue & { user: { login: string }; node_id: string; pull_request?: unknown }>(
    api, "issues?state=open");
  const prior = issues.find(i => !i.pull_request && i.title === title && trustedQueueAuthor(i.user.login) && i.body?.includes(start));
  const issue = prior ?? await (await api("issues", "POST", {
    title, body: `Maintainers follow up on every outside pull request.\n\n${start}\n${empty}\n${end}`,
  })).json();
  await graphql(api, "mutation($id:ID!) { pinIssue(input:{issueId:$id}) { clientMutationId } }", { id: issue.node_id });
  return issue;
}

const queueSection = /(<!-- outside-queue:start -->\n)([\s\S]*?)(\n<!-- outside-queue:end -->)/;

function queueRows(section: string): Map<number, string> {
  const rows = new Map<number, string>();
  for (const line of section.split("\n")) {
    const number = Number(/^- #([1-9]\d*) /.exec(line)?.[1]);
    if (Number.isSafeInteger(number)) rows.set(number, line);
  }
  return rows;
}

async function readPull(api: Request, number: number): Promise<Pull> {
  const response = await api("pulls/" + number);
  if (!response.ok) throw Object.assign(new Error(`GET pulls/${number} returned ${response.status}`), { status: response.status });
  const pr: Pull = await response.json();
  if (pr.number !== number || !["open", "closed"].includes(pr.state)) throw new Error("Unexpected pull request");
  return pr;
}

async function recoverQueuedPulls(
  api: Request,
  rows: Map<number, string>,
  pulls: Pull[],
  changes: Map<number, string>,
  errors: string[],
  scheduled: boolean,
): Promise<Map<number, Pull>> {
  const seen = new Set(pulls.map(pr => pr.number));
  const recovered = new Map<number, Pull>();
  for (const number of rows.keys()) {
    if (seen.has(number)) continue;
    try {
      const pr = await readPull(api, number);
      if (pr.state === "closed") {
        recovered.set(number, pr);
        pulls.push(pr);
      }
    } catch (error) {
      if ((error as { status?: number })?.status === 404) {
        if (scheduled) changes.set(number, "");
      } else {
        errors.push(`PR #${number} queue recovery: ${errorMessage(error)}`);
      }
    }
  }
  return recovered;
}

async function updateQueue(api: Request, queue: Queue, changes: Map<number, string>) {
  const old = queueSection.exec(queue.body ?? "");
  const rows = queueRows(old?.[2] ?? "");
  for (const [number, line] of changes) rows.set(number, line);
  const lines = [...rows].sort(([a], [b]) => a - b).map(([, line]) => line).filter(Boolean);
  const content = lines.join("\n") || empty;
  const body = old
    ? queue.body.replace(queueSection, () => old[1] + content + old[3])
    : `${(queue.body ?? "").trimEnd()}\n\n${start}\n${content}\n${end}`.replace(/^\n+/, "");
  if (body !== queue.body) await api("issues/" + queue.number, "PATCH", { body });
}

interface ReviewDecision {
  passed: boolean;
  description?: string;
  statuses?: StatusRow[];
}

function agedForGreeting(pr: Pull, now: number): boolean {
  const created = Date.parse(pr.created_at);
  return Number.isFinite(created) && now - created > GREETING_AGE_MS;
}

export async function reconcile(api: Request, event: string, data: Delivery, now = Date.now()) {
  const run = data.workflow_run;
  if (run && !((run.path === signal && ["pull_request", "pull_request_review"].includes(run.event)) ||
    (run.path === ci && run.event === "pull_request"))) return;
  const signaledNumber = run?.path === signal ? pullNumberFromSignal(run)
    : data.issue?.pull_request ? data.issue.number : undefined;
  if (signaledNumber !== undefined && (!Number.isSafeInteger(signaledNumber) || signaledNumber < 1)) {
    throw new Error("Invalid pull request number");
  }
  const swept = await loadGraphqlSweep(api);
  const sweepByNumber = new Map((swept ?? []).map(detail => [detail.pr.number, detail]));
  const pulls = swept ? swept.map(detail => detail.pr) : await targets(api, event, data);
  const changes = new Map<number, string>();
  const errors: string[] = [];
  const openPulls = pulls.filter(pr => pr.state === "open");
  const openHeads = new Set(openPulls.map(pr => pr.head.sha));
  const outsideOpenHeads = new Set(openPulls.filter(outside).map(pr => pr.head.sha));
  const memberHeads = new Set<string>();
  for (const pr of openPulls) {
    const sha = pr.head.sha;
    if (isOutsideContributor(pr) || outsideOpenHeads.has(sha) || memberHeads.has(sha)) continue;
    memberHeads.add(sha);
    try {
      await status(api, sha, true, undefined, usableStatuses(sweepByNumber.get(pr.number)));
    } catch (error) {
      errors.push(`status ${sha.slice(0, 12)}: ${errorMessage(error)}`);
    }
  }

  let signaledClosure: Pull | undefined;
  if (swept && signaledNumber !== undefined && !sweepByNumber.has(signaledNumber)) {
    try {
      const pr = await readPull(api, signaledNumber);
      if (pr.state === "closed" && (!run || matches(pr, run))) {
        pulls.push(pr);
        signaledClosure = pr;
      }
    } catch (error) {
      if ((error as { status?: number })?.status !== 404) errors.push(`PR #${signaledNumber} closing signal: ${errorMessage(error)}`);
    }
  }

  let queue: Queue | null = null;
  try {
    queue = pulls.some(outside) || event === "schedule" ? await provision(api) : await readPinnedQueue(api);
  } catch (error) {
    errors.push(`Outside queue: ${errorMessage(error)}`);
  }
  const queued = queueRows(queueSection.exec(queue?.body ?? "")?.[2] ?? "");
  const recovered = await recoverQueuedPulls(api, queued, pulls, changes, errors, event === "schedule");
  if (signaledClosure) recovered.set(signaledClosure.number, signaledClosure);
  const external = pulls.filter(outside);
  const heads = new Map<string, ReviewDecision>();
  const finishedHeads = new Map<string, { numbers: number[]; statuses?: StatusRow[] }>();

  const branchCache = new Map<string, Promise<string | null>>();
  for (const pr of pulls) {
    if (outside(pr)) continue;
    if (queued.has(pr.number)) changes.set(pr.number, "");
    if (pr.state !== "closed" || !isMerged(pr) || carriedPullNumbers(pr.body).size === 0) continue;
    try {
      if (await landedInBranch(api, pr, pr.base?.ref ?? "next", branchCache)) {
        await thankCarriedOutsidePulls(api, pr, branchCache);
      }
    } catch (error) {
      errors.push(`PR #${pr.number} carried thanks: ${errorMessage(error)}`);
    }
  }

  const details = new Map<number, ClaimDetail>();
  const landedIssues = new Set<number>();
  const tipCache: { tip?: string | null; commit?: GitCommit | null } = {};
  for (const candidate of external) {
    const n = candidate.number;
    try {
      const cached = sweepByNumber.get(n);
      const pr: Pull = recovered.get(n) ?? (cached && !cached.overflow
        ? cached.pr
        : await (await api("pulls/" + n)).json());
      if (!outside(pr) || pr.head.sha !== candidate.head.sha) {
        if (candidate.state === "open") heads.set(candidate.head.sha, { passed: false });
        continue;
      }
      if (pr.state !== "open") {
        await label(api, pr, []);
        if (isMerged(pr) && await landedInBranch(api, pr, pr.base?.ref ?? "next", branchCache)) {
          await thankLandedPull(api, pr);
          for (const issueNumber of linkedIssueResult(pr.body, pr.closingIssuesReferences).issues) {
            landedIssues.add(issueNumber);
          }
          const finished = finishedHeads.get(pr.head.sha) ?? { numbers: [], statuses: usableStatuses(cached) };
          finished.numbers.push(n);
          finishedHeads.set(pr.head.sha, finished);
          continue;
        }
        changes.set(n, "");
        continue;
      }
      // A late reopen belongs to the next open sweep.
      if (candidate.state !== "open") continue;
      let movedToNext = false;
      const aged = agedForGreeting(pr, now);
      if (aged && shouldMoveToNext(pr, repository)) {
        movedToNext = await moveToNext(api, pr, repository);
        if (movedToNext) pr.base = { ...pr.base, ref: "next" };
      }
      const detail = await loadClaimDetail(api, pr, now, cached);
      if (aged) {
        const reservations = await collectReservations(api, pr, openPulls, repository);
        await greetPull(api, pr, { ...reservations, movedToNext });
      }
      if (detail.result.state === "waiting-on-author") {
        const lastActivity = lastAuthorActivityAt(pr, detail.comments, detail.reviews, detail.commits, now);
        const waited = waitingMsSinceActivity(detail.result.waitingPeriods, lastActivity, now);
        await remindWaitingAuthor(api, pr, waited);
      }
      details.set(n, detail);
      const result = detail.result;
      const sha = pr.head.sha;
      const known = usableStatuses(cached);
      const ready = result.state === "ready-to-merge";
      const green = ciGreen(pr, detail.runs);
      const desiredIfKnown = ready ? passedReview : pendingReview;
      let noChange: string | null = null;
      if (!ready && green) {
        noChange = await noChangeDescription(api, pr, detail.reviews, detail.comments, detail.runs, tipCache, {
          changedFiles: cached && !cached.overflow ? cached.pr.changed_files : undefined,
          overflow: !cached || cached.overflow,
          head: cached?.pr.head.sha,
          mark: known?.find(row => row.context === context),
          trialMerge: cached && !cached.overflow ? {
            oid: cached.pr.merge_commit_sha,
            tree: cached.pr.merge_tree,
            parents: cached.pr.merge_parents,
          } : undefined,
        });
      }
      const passed = ready || Boolean(noChange);
      const description = ready ? passedReview : (noChange ?? desiredIfKnown);
      const prior = heads.get(sha);
      heads.set(sha, prior
        ? { passed: prior.passed && passed, description: prior.passed && passed ? (prior.description ?? description) : pendingReview, statuses: known ?? prior.statuses }
        : { passed, description, statuses: known });
      const labels = ["outside/" + result.state];
      changes.set(n, `- #${n} — ${labels.join(" ")}`);
      await label(api, pr, labels);
    } catch (error) {
      if (candidate.state === "open") {
        const sha = candidate.head.sha;
        heads.set(sha, { passed: false, statuses: heads.get(sha)?.statuses ?? usableStatuses(sweepByNumber.get(n)) });
      }
      errors.push(`PR #${n}: ${errorMessage(error)}`);
    }
  }
  if (external.length || event === "schedule") await reconcileClaims(api, openPulls, details, now, errors, landedIssues);
  for (const [sha, head] of heads) {
    try {
      await status(api, sha, head.passed, head.passed ? head.description : pendingReview, head.statuses);
    } catch (error) {
      errors.push(`status ${sha.slice(0, 12)}: ${errorMessage(error)}`);
    }
  }
  for (const [sha, finished] of finishedHeads) {
    try {
      // Open pull requests own their shared mark. Otherwise, finish a
      // pending mark before deleting the durable rows that allow retries.
      if (!openHeads.has(sha)) {
        const prior = finished.statuses ?? await list<StatusRow>(api, "commits/" + sha + "/statuses");
        if (prior.find(row => row.context === context)?.state === "pending") {
          await status(api, sha, true, "merged", prior);
        }
      }
      for (const number of finished.numbers) changes.set(number, "");
    } catch (error) {
      errors.push(`status ${sha.slice(0, 12)}: ${errorMessage(error)}`);
    }
  }
  if (queue && (external.length || event === "schedule" || changes.size)) await updateQueue(api, queue, changes);
  if (errors.length) throw new Error(`Reconcile completed with ${errors.length} error(s):\n${errors.join("\n")}`);
}

if (import.meta.main) {
  const apiBase = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
  const graphqlUrl = process.env.GITHUB_GRAPHQL_URL
    || (process.env.GITHUB_API_URL ? `${apiBase}/graphql` : "https://api.github.com/graphql");
  const api: Request = async (path, method = "GET", data) => {
    const response = await fetch(path === "graphql" ? graphqlUrl : `${apiBase}/repos/${repository}/${path}`, {
      method, redirect: "error", signal: AbortSignal.timeout(15_000),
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
