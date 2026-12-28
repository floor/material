#!/usr/bin/env bun
// Pick the next outside pull request to run, ahead of our own work except a
// release in progress. It only reads GitHub and marks the queue; it never
// pushes, merges, signs, approves or skips a gate.
//
// Triage records the fixed, short comment form. The model on the last line is
// the one that read, not the one that posts; READY needs two distinct
// non-author labs at the current head:
//
//   READY at <full 40-char head sha>
//   Red explained at <full 40-char head sha>: <exact CI job name> — <short reason>
//   **Agent:** <Model> · reviewer
//
// A comment may contain READY, one or more Red explained lines, both, or either.
// Every red job of the latest own `.github/workflows/ci.yml` pull_request run
// at the current head must have a Red explained line at that head.
//
// The durable `outside/next-run` label is consumed by Hestia's n8n workflow,
// which wakes the seat that builds and runs the carry. No GitHub secret or
// server access is needed: the workflow only writes the label, a commit status
// and the pinned Outside queue order. Release-in-progress PRs hold nomination
// (the label is not set) until the release lands.
import { isIgnoredCiLabelRun, isOutsideContributor, isTeamLogin, matchesPullRequestRun } from "./main-ci-proof";
import { outsideAuthorLabs, outsideStateDetails } from "./outside-pr-state";
import { detectLab } from "./release-on-merge";

const repository = "floor/material";
const ownCi = ".github/workflows/ci.yml";
export const NEXT_RUN_LABEL = "outside/next-run";
export const FIRST_IN_LINE_STATUS = "outside-first-in-line";
export const QUEUE_SECTION_START = "<!-- outside-first-in-line:start -->";
export const QUEUE_SECTION_END = "<!-- outside-first-in-line:end -->";

const READY_LINE = /^READY at ([a-f0-9]{40})(?:[\s.,;:()]|$)/;
const RED_EXPLAINED_LINE = /^Red explained at ([a-f0-9]{40}):\s*(.+?)\s+—\s+(.+)$/;
const SIGNATURE_LINE = /^\*\*Agent:\*\*\s*(.+?)\s*·\s*[a-z0-9-]+$/i;
const RED_JOB_CONCLUSIONS = new Set([
  "failure",
  "cancelled",
  "timed_out",
  "action_required",
  "startup_failure",
  "stale",
]);

export interface Pull {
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
}

export interface Comment {
  id?: number;
  user: { login: string; type: string };
  body: string | null;
  created_at: string;
}

export interface Review extends Comment {
  submitted_at: string;
  state: string;
  commit_id: string;
}

export interface Run {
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
  status?: string | null;
}

export interface Commit {
  sha: string;
  author: { login: string } | null;
  committer: { login: string } | null;
  commit: {
    message: string;
    author?: { name?: string | null; date?: string } | null;
    committer?: { name?: string | null; date?: string } | null;
  };
}

export interface CiJob {
  name: string;
  conclusion: string | null;
  status?: string | null;
}

export interface FirstInLineCandidate {
  pr: Pull;
  reviews: readonly Review[];
  comments: readonly Comment[];
  runs: readonly Run[];
  commits: readonly Commit[];
  /** Jobs of the latest completed own CI run at the current head (null/undefined means not loaded). */
  ciJobs?: readonly CiJob[] | null;
  /** Run id the loaded ciJobs belong to. */
  ciJobsRunId?: number | null;
  /** False when the loader skipped detail reads because fewer than two signed READY labs exist. */
  detailLoaded?: boolean;
  /** Signed READY labs read before detail loading, used only when detailLoaded is false. */
  signedReadyLabs?: readonly string[];
}

export interface Assessment {
  number: number;
  head: string;
  createdAt: string;
  eligible: boolean;
  reasons: string[];
  readyLabs: string[];
  redJobs: string[];
  missingExplanations: string[];
  state: string | null;
}

export interface ReleasePull {
  number: number;
  reason: string;
}

export interface FirstInLineResult {
  assessments: Assessment[];
  /** Eligible pull requests in queue order: oldest created_at first, then smallest number. */
  queue: Assessment[];
  /** Oldest eligible pull request, or null. Caller must not mark it while heldForRelease is true. */
  next: Assessment | null;
  releaseInProgress: ReleasePull[];
  heldForRelease: boolean;
}

function signatureLab(body: string): string | null {
  const last = body.trimEnd().split(/\r?\n/).at(-1)?.trim() ?? "";
  const match = SIGNATURE_LINE.exec(last);
  return match ? detectLab(match[1]!.trim()) : null;
}

function formLines(body: string): string[] {
  const lines = body.split(/\r?\n/).map((line) => line.trim());
  const first = lines.find((line) => line !== "");
  if (!first || !(first.startsWith("READY at ") || first.startsWith("Red explained at "))) return [];
  return lines.filter((line) => line.startsWith("READY at ") || line.startsWith("Red explained at "));
}

function teamComment(comment: Comment): boolean {
  return comment.user?.type === "User" && isTeamLogin(comment.user.login);
}

/** Signed READY labs at the current head, before excluding author labs. */
export function signedReadyLabsAtHead(
  pr: Pick<Pull, "head">,
  comments: readonly Comment[],
): Set<string> {
  const labs = new Set<string>();
  const head = pr.head.sha;
  for (const comment of comments) {
    if (!teamComment(comment)) continue;
    const body = comment.body ?? "";
    const lab = signatureLab(body);
    if (!lab) continue;
    const hasReady = formLines(body).some((line) => READY_LINE.exec(line)?.[1] === head);
    if (hasReady) labs.add(lab);
  }
  return labs;
}

/** READY labs at the current head from signed triage comments, excluding author labs. */
export function readyLabsAtHead(
  pr: Pick<Pull, "head">,
  comments: readonly Comment[],
  authors: ReadonlySet<string> | null,
): Set<string> {
  const labs = new Set<string>();
  if (!authors) return labs;
  for (const lab of signedReadyLabsAtHead(pr, comments)) {
    if (!authors.has(lab)) labs.add(lab);
  }
  return labs;
}

/** Red CI jobs explained at the current head by the fixed signed triage form. */
export function explainedRedJobsAtHead(
  pr: Pick<Pull, "head">,
  comments: readonly Comment[],
): Map<string, string> {
  const explained = new Map<string, string>();
  const head = pr.head.sha;
  for (const comment of comments) {
    if (!teamComment(comment)) continue;
    const body = comment.body ?? "";
    if (!signatureLab(body)) continue;
    for (const line of formLines(body)) {
      const match = RED_EXPLAINED_LINE.exec(line);
      if (!match || match[1] !== head) continue;
      const job = match[2]!.trim();
      const reason = match[3]!.trim();
      if (job && reason) explained.set(job, reason);
    }
  }
  return explained;
}

/** Every red job of the latest own CI run; own means the head's ci.yml pull_request run. */
export function latestOwnCiRun(pr: Pull, runs: readonly Run[]): Run | null {
  return runs
    .filter((run) =>
      run.event === "pull_request" &&
      run.path === ownCi &&
      matchesPullRequestRun(pr, run) &&
      !isIgnoredCiLabelRun(run))
    .sort((a, b) => b.id - a.id)[0] ?? null;
}

export function redJobNames(jobs: readonly CiJob[]): string[] {
  return [...new Set(
    jobs
      .filter((job) => typeof job.conclusion === "string" && RED_JOB_CONCLUSIONS.has(job.conclusion))
      .map((job) => job.name.trim())
      .filter(Boolean),
  )].sort();
}

export function assessCandidate(candidate: FirstInLineCandidate, now: number): Assessment {
  const { pr } = candidate;
  const reasons: string[] = [];
  const state = outsideStateDetails(
    pr,
    [...candidate.reviews],
    [...candidate.comments],
    [...candidate.runs],
    [...candidate.commits],
    now,
  )?.state ?? null;
  if (!state) reasons.push("not an outside pull request");
  if (pr.state !== "open") reasons.push("pull request is not open");
  if (pr.draft) reasons.push("draft pull request");
  if (state === "waiting-on-author") reasons.push("waiting on author");
  if (!Number.isFinite(Date.parse(pr.created_at))) reasons.push("created_at is missing or invalid");

  let readyLabs: string[] = [];
  let redJobs: string[] = [];
  let missingExplanations: string[] = [];
  if (candidate.detailLoaded === false) {
    readyLabs = [...(candidate.signedReadyLabs ?? [])].sort();
    reasons.push(`fewer than two signed READY labs at the current head (${readyLabs.length})`);
  } else {
    const authors = outsideAuthorLabs(pr, [...candidate.commits]);
    if (!authors) {
      reasons.push("author labs unavailable (commit history incomplete or invalid)");
    } else {
      readyLabs = [...readyLabsAtHead(pr, candidate.comments, authors)].sort();
      if (readyLabs.length < 2) reasons.push(`READY from ${readyLabs.length}/2 distinct non-author labs`);
    }

    const run = latestOwnCiRun(pr, candidate.runs);
    if (!run) {
      reasons.push("no own CI run at the current head");
    } else if (run.conclusion === null || run.conclusion === undefined) {
      reasons.push(`own CI run #${run.id} is not complete`);
    } else if (
      candidate.ciJobs === undefined ||
      candidate.ciJobs === null ||
      (candidate.ciJobsRunId !== undefined && candidate.ciJobsRunId !== run.id)
    ) {
      reasons.push(`CI jobs not loaded for run #${run.id}`);
    } else {
      redJobs = redJobNames(candidate.ciJobs);
      const explained = explainedRedJobsAtHead(pr, candidate.comments);
      missingExplanations = redJobs.filter((job) => !explained.has(job));
      if (missingExplanations.length > 0) {
        reasons.push(`red CI job not explained: ${missingExplanations.join(", ")}`);
      }
      if (RED_JOB_CONCLUSIONS.has(run.conclusion) && redJobs.length === 0) {
        reasons.push(`own CI run #${run.id} is ${run.conclusion} with no red job listed`);
      }
    }
  }

  return {
    number: pr.number,
    head: pr.head.sha,
    createdAt: pr.created_at,
    eligible: reasons.length === 0,
    reasons,
    readyLabs,
    redJobs,
    missingExplanations,
    state,
  };
}

/** Open release pull requests in this repository hold outside nomination. */
export function releaseInProgress(openPulls: readonly Pull[]): ReleasePull[] {
  const out: ReleasePull[] = [];
  for (const pr of openPulls) {
    if (pr.state !== "open" || pr.base?.repo?.full_name !== repository) continue;
    // Only same-repository release branches count; a fork cannot claim release priority with a branch name.
    if (pr.head?.repo?.full_name !== repository) continue;
    const labels = (pr.labels ?? []).map((label) => label.name);
    let reason: string | null = null;
    if (labels.includes("release")) reason = "labelled release";
    else if (pr.head.ref.startsWith("release/")) reason = `release branch ${pr.head.ref}`;
    else if (pr.base.ref === "main" && pr.head.ref === "next") reason = "next -> main promotion";
    if (reason) out.push({ number: pr.number, reason });
  }
  return out.sort((a, b) => a.number - b.number);
}

export function firstInLine(
  candidates: readonly FirstInLineCandidate[],
  options: { now: number; openPulls: readonly Pull[] },
): FirstInLineResult {
  const assessments = candidates.map((candidate) => assessCandidate(candidate, options.now));
  const queue = assessments
    .filter((assessment) => assessment.eligible)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.number - b.number);
  const releases = releaseInProgress(options.openPulls);
  return {
    assessments,
    queue,
    next: queue[0] ?? null,
    releaseInProgress: releases,
    heldForRelease: releases.length > 0,
  };
}

async function list<T>(
  api: Api,
  path: string,
  runs = false,
): Promise<T[]> {
  const values: T[] = [];
  for (let page = 1; ; page++) {
    const response = await api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    const data = await response.json();
    if (!response.ok) throw new Error(`GET ${path} returned ${response.status}`);
    values.push(...(runs ? data.workflow_runs : data));
    if (!/rel="next"/.test(response.headers.get("link") ?? "")) return values;
  }
}

async function listRunJobs(api: Api, runId: number): Promise<CiJob[]> {
  const jobs: CiJob[] = [];
  for (let page = 1; ; page++) {
    const response = await api(`actions/runs/${runId}/jobs?per_page=100&page=${page}`);
    if (!response.ok) throw new Error(`GET actions/runs/${runId}/jobs returned ${response.status}`);
    const data = await response.json() as { total_count?: number; jobs?: { name?: unknown; conclusion?: unknown; status?: unknown }[] };
    if (!Array.isArray(data.jobs)) throw new Error(`run ${runId} jobs page ${page} did not return a jobs array`);
    for (const job of data.jobs) {
      jobs.push({
        name: String(job.name ?? ""),
        conclusion: typeof job.conclusion === "string" ? job.conclusion : null,
        status: typeof job.status === "string" ? job.status : null,
      });
    }
    if (data.jobs.length < 100 || jobs.length >= (data.total_count ?? jobs.length)) return jobs;
  }
}

export type Api = (path: string, method?: string, data?: unknown) => Promise<Response>;

export interface ReconcileOptions {
  now?: number;
  write?: boolean;
}

export interface ReconcileResult extends FirstInLineResult {
  write: boolean;
  wrote: boolean;
  errors: string[];
  queueIssue: number | null;
  chosen: number | null;
}

async function loadCandidate(api: Api, pr: Pull): Promise<FirstInLineCandidate> {
  const comments = await list<Comment>(api, `issues/${pr.number}/comments`);
  const signedReady = signedReadyLabsAtHead(pr, comments);
  if (signedReady.size < 2) {
    // Fewer than two signed READY labs at this head can never be eligible;
    // avoid spending detail reads on a pull request that cannot be chosen.
    return {
      pr,
      reviews: [],
      comments,
      runs: [],
      commits: [],
      detailLoaded: false,
      signedReadyLabs: [...signedReady],
    };
  }
  const [reviews, runs, commits] = await Promise.all([
    list<Review>(api, `pulls/${pr.number}/reviews`),
    list<Run>(api, `actions/runs?event=pull_request&head_sha=${pr.head.sha}`, true),
    list<Commit>(api, `pulls/${pr.number}/commits`),
  ]);
  const ownRun = latestOwnCiRun(pr, runs);
  let ciJobs: CiJob[] | undefined;
  let ciJobsRunId: number | null = null;
  if (ownRun && ownRun.conclusion !== null && ownRun.conclusion !== undefined) {
    ciJobs = await listRunJobs(api, ownRun.id);
    ciJobsRunId = ownRun.id;
  }
  return { pr, reviews, comments, runs, commits, ciJobs, ciJobsRunId, detailLoaded: true };
}

function renderSection(result: FirstInLineResult): string {
  const next = result.next ? `#${result.next.number}` : "none";
  const order = result.queue.length > 0 ? result.queue.map((item) => `#${item.number}`).join(", ") : "none";
  const lines = [
    QUEUE_SECTION_START,
    `Next outside run: ${next}`,
    `Order: ${order}`,
  ];
  if (result.heldForRelease) {
    const releases = result.releaseInProgress.map((item) => `#${item.number} (${item.reason})`).join(", ");
    lines.push(`Held for release in progress: ${releases} — outside/next-run is not set until the release lands`);
  }
  lines.push("Consumer: Hestia's n8n workflow watches the outside/next-run label and wakes the seat that builds and runs the carry.");
  lines.push(QUEUE_SECTION_END);
  return lines.join("\n");
}

export function renderQueueBody(body: string, result: FirstInLineResult): string {
  const section = renderSection(result);
  const existing = new RegExp(`${QUEUE_SECTION_START}[\\s\\S]*?${QUEUE_SECTION_END}`);
  if (existing.test(body)) return body.replace(existing, () => section);
  return `${body.trimEnd()}\n\n${section}`;
}

function isTrustedQueueAuthor(login: string | undefined): boolean {
  return login === "floor" || login === "github-actions[bot]" || login === "github-actions";
}

interface Issue {
  number: number;
  title?: string;
  body?: string | null;
  state?: string;
  pull_request?: unknown;
  labels?: { name?: string }[];
  user?: { login?: string };
}

async function deleteLabel(api: Api, number: number, name: string): Promise<void> {
  const path = `issues/${number}/labels/${encodeURIComponent(name)}`;
  try {
    const response = await api(path, "DELETE");
    if (response?.status === 404) return;
  } catch (error) {
    if ((error as { status?: number })?.status === 404) return;
    throw error;
  }
}

async function ensureLabel(api: Api, name: string): Promise<void> {
  const labels = await list<{ name?: string }>(api, "labels");
  if (!labels.some((label) => label.name === name)) {
    const response = await api("labels", "POST", { name, color: "1D76DB" });
    if (!response.ok) throw new Error(`POST labels returned ${response.status}`);
  }
}

async function setStatus(api: Api, sha: string, state: "success" | "pending", description: string): Promise<void> {
  const prior = await list<{ context?: string; state?: string; description?: string | null }>(
    api,
    `commits/${sha}/statuses`,
  );
  const current = prior.find((status) => status.context === FIRST_IN_LINE_STATUS);
  if (current?.state === state && current.description === description) return;
  const response = await api(`statuses/${sha}`, "POST", {
    state,
    context: FIRST_IN_LINE_STATUS,
    description,
  });
  if (!response.ok) throw new Error(`POST statuses/${sha} returned ${response.status}`);
}

export async function reconcile(api: Api, options: ReconcileOptions = {}): Promise<ReconcileResult> {
  const now = options.now ?? Date.now();
  const write = options.write !== false;
  const pulls = await list<Pull>(api, "pulls?state=open");
  const openPulls = pulls.filter((pr) => pr.state === "open");
  const candidates: FirstInLineCandidate[] = [];
  const errors: string[] = [];
  for (const pr of openPulls) {
    if (pr.base?.repo?.full_name !== repository || !isOutsideContributor(pr)) continue;
    try {
      candidates.push(await loadCandidate(api, pr));
    } catch (error) {
      errors.push(`PR #${pr.number}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const selection = firstInLine(candidates, { now, openPulls });
  if (errors.length > 0 || !write) {
    return {
      ...selection,
      write,
      wrote: false,
      errors,
      queueIssue: null,
      chosen: null,
    };
  }

  // Find the pinned Outside queue issue before changing any PR state.
  const issues = await list<Issue>(api, "issues?state=open");
  const queue = issues.find((issue) =>
    !issue.pull_request &&
    issue.title === "Outside queue" &&
    isTrustedQueueAuthor(issue.user?.login));
  if (!queue) throw new Error("pinned Outside queue issue is missing; no PR state changed");
  const chosen = selection.heldForRelease ? null : selection.next;
  const chosenNumber = chosen?.number ?? null;
  const nextBody = renderQueueBody(queue.body ?? "", selection);

  await ensureLabel(api, NEXT_RUN_LABEL);
  const before = await list<Issue>(api, `issues?state=all&labels=${encodeURIComponent(NEXT_RUN_LABEL)}`);
  const labeledPrs = before.filter((issue) => issue.pull_request);
  for (const issue of labeledPrs) {
    if (chosenNumber !== null && issue.number === chosenNumber) continue;
    await deleteLabel(api, issue.number, NEXT_RUN_LABEL);
  }
  if (chosenNumber !== null && !labeledPrs.some((issue) => issue.number === chosenNumber)) {
    const response = await api(`issues/${chosenNumber}/labels`, "POST", { labels: [NEXT_RUN_LABEL] });
    if (!response.ok) throw new Error(`POST issues/${chosenNumber}/labels returned ${response.status}`);
  }

  // Previous open holders lose the next-run status; the chosen PR gets it.
  const previousOpen = openPulls.filter((pr) =>
    pr.labels?.some((label) => label.name === NEXT_RUN_LABEL) &&
    pr.number !== chosenNumber);
  for (const pr of previousOpen) {
    await setStatus(api, pr.head.sha, "pending", "Not the next outside run");
  }
  if (chosen) {
    await setStatus(api, chosen.head, "success", `Next outside run: #${chosen.number}`);
  }

  if (nextBody !== (queue.body ?? "")) {
    const response = await api(`issues/${queue.number}`, "PATCH", { body: nextBody });
    if (!response.ok) throw new Error(`PATCH issues/${queue.number} returned ${response.status}`);
  }
  return {
    ...selection,
    write,
    wrote: true,
    errors,
    queueIssue: queue.number,
    chosen: chosenNumber,
  };
}

interface CliOptions {
  readOnly: boolean;
  json: boolean;
  now?: string;
}

function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = { readOnly: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--read-only" || arg === "--dry-run") options.readOnly = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--now") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error("--now needs a value");
      options.now = value;
    } else if (arg === "--help" || arg === "-h") {
      throw new Error("Usage: bun scripts/outside-first-in-line.ts [--read-only] [--json] [--now <iso>]");
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return options;
}

function printResult(result: ReconcileResult): void {
  console.log(JSON.stringify(result, null, 2));
}

if (import.meta.main) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const token = process.env.GITHUB_TOKEN;
    if (!options.readOnly && !token) throw new Error("GITHUB_TOKEN is required unless --read-only is passed");
    const apiBase = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
    const api: Api = async (path, method = "GET", data) => {
      const response = await fetch(`${apiBase}/repos/${repository}/${path}`, {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      if (!response.ok) {
        const error = new Error(`${method} ${path} returned ${response.status}`) as Error & { status?: number };
        error.status = response.status;
        throw error;
      }
      return response;
    };
    const now = options.now === undefined ? Date.now() : Date.parse(options.now);
    if (!Number.isFinite(now)) throw new Error("--now must be a valid date");
    const result = await reconcile(api, { now, write: !options.readOnly });
    if (options.json || options.readOnly) printResult(result);
    else {
      const chosen = result.chosen ?? result.next?.number ?? null;
      console.log(`outside first in line: ${chosen === null ? "none" : `#${chosen}`}`
        + `${result.heldForRelease ? ` (held: release ${result.releaseInProgress.map((r) => `#${r.number}`).join(", ")})` : ""}`);
    }
    if (result.errors.length > 0) throw new Error(result.errors.join("\n"));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
