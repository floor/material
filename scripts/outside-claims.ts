// scripts/outside-claims.ts
//
// Pull request bodies are data. These parsers extract only bounded numeric
// issue and pull request references from fixed keywords; no body text is ever
// executed, interpolated into a request or used as a command.
import { isOutsideContributor, isTeamLogin } from "./main-ci-proof";

export const CLAIM_LABEL = "outside/claimed";
export const WAITING_ON_AUTHOR_LABEL = "outside/waiting-on-author";
export const MAX_LINKED_ISSUES = 5;
export const CLAIM_EXPIRY_MS = 14 * 24 * 60 * 60 * 1000;

const LINKED_ISSUES = /\b(?:fixes|closes|resolves|refs):?\s+((?:(?:floor\/material)?#|https:\/\/github\.com\/floor\/material\/issues\/)[1-9]\d*\b(?:\s*,\s*(?:(?:floor\/material)?#|https:\/\/github\.com\/floor\/material\/issues\/)[1-9]\d*\b)*)/gi;
const FIXED_ISSUES = /\b(?:fixes|closes|resolves):?\s+((?:(?:floor\/material)?#|https:\/\/github\.com\/floor\/material\/issues\/)[1-9]\d*\b(?:\s*,\s*(?:(?:floor\/material)?#|https:\/\/github\.com\/floor\/material\/issues\/)[1-9]\d*\b)*)/gi;
const CARRIED_PULLS = /\bCarries[ \t]+((?:#[1-9]\d*\b(?:\s*,\s*#[1-9]\d*\b)*))/g;

export interface IssueLinks {
  issues: Set<number>;
  overLimit: boolean;
}

function bodyText(body: string | null | undefined): string {
  // Ignore template instructions, quoted lines and code examples.
  return (body ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*\r?$/gm, " ")
    .replace(/^\s*>.*$/gm, " ")
    .replace(/`[^`\n]*`/g, " ");
}

function numbers(pattern: RegExp, body: string | null | undefined, cap = true): IssueLinks {
  const values = new Set<number>();
  const clean = bodyText(body);
  for (const match of clean.matchAll(new RegExp(pattern.source, pattern.flags))) {
    for (const ref of match[1]!.matchAll(/(?:#|\/)([1-9]\d*)\b/g)) {
      const number = Number(ref[1]);
      if (!Number.isSafeInteger(number)) continue;
      values.add(number);
      if (cap && values.size > MAX_LINKED_ISSUES) return { issues: new Set(), overLimit: true };
    }
  }
  return { issues: values, overLimit: false };
}

/** Issues linked by Fixes, Closes, Refs or Resolves, at most five and otherwise none. */
export function linkedIssueResult(body: string | null | undefined): IssueLinks {
  return numbers(LINKED_ISSUES, body);
}

/** Issues fixed by Fixes, Closes or Resolves, at most five and otherwise none. */
export function fixedIssueResult(body: string | null | undefined): IssueLinks {
  return numbers(FIXED_ISSUES, body);
}

export function linkedIssueNumbers(body: string | null | undefined): Set<number> {
  return linkedIssueResult(body).issues;
}

export function fixedIssueNumbers(body: string | null | undefined): Set<number> {
  return fixedIssueResult(body).issues;
}

/** Outside pull request numbers explicitly carried by `Carries #N` in our body. */
export function carriedPullNumbers(body: string | null | undefined): Set<number> {
  return numbers(CARRIED_PULLS, body, false).issues;
}

export interface ClaimPull {
  number: number;
  state?: string;
  body?: string | null;
  user?: { login?: string; type?: string } | null;
  author_association?: string;
  base?: { ref?: string; repo?: { full_name?: string } | null } | null;
  head?: { sha?: string; ref?: string } | null;
  labels?: { name?: string }[] | null;
  created_at?: string;
  /** Read from GitHub activity by the caller when the claim is waiting on its author. */
  waitingOnAuthor?: boolean;
  waitingSince?: number | null;
  waitingMs?: number | null;
  lastAuthorActivityAt?: number | null;
}

export interface ClaimComment {
  user?: { login?: string; type?: string } | null;
  body?: string | null;
  created_at?: string | null;
  submitted_at?: string | null;
  state?: string | null;
  commit_id?: string | null;
}

export interface ClaimCommit {
  author?: { login?: string } | null;
  committer?: { login?: string } | null;
  commit?: {
    author?: { date?: string | null } | null;
    committer?: { date?: string | null } | null;
  } | null;
}

const timeOf = (value: string | null | undefined): number => {
  const parsed = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Latest timestamp of the pull request author's push, comment or review. */
export function lastAuthorActivityAt(
  pull: Pick<ClaimPull, "user" | "created_at">,
  comments: readonly ClaimComment[],
  reviews: readonly ClaimComment[],
  commits: readonly ClaimCommit[],
): number {
  const login = pull.user?.login?.toLowerCase();
  let latest = timeOf(pull.created_at);
  for (const comment of comments) {
    if (login && comment.user?.login?.toLowerCase() === login) latest = Math.max(latest, timeOf(comment.created_at));
  }
  for (const review of reviews) {
    if (login && review.user?.login?.toLowerCase() === login) latest = Math.max(latest, timeOf(review.submitted_at));
  }
  for (const commit of commits) {
    latest = Math.max(latest, timeOf(commit.commit?.committer?.date ?? commit.commit?.author?.date));
  }
  return latest;
}

const STATES = ["needs-review", "maintainer-fixing", "waiting-on-author", "ready-to-merge"] as const;
type State = typeof STATES[number];

export interface WaitingHistory {
  waiting: boolean;
  periods: [number, number | null][];
}

/** Waiting-on-author state intervals; the last end is null while the state is current. */
export function waitingOnAuthorPeriods(
  pull: Pick<ClaimPull, "head">,
  comments: readonly ClaimComment[],
  reviews: readonly ClaimComment[],
  since = 0,
): WaitingHistory {
  const head = pull.head?.sha;
  const notes = [
    ...comments.map(comment => ({ ...comment, at: timeOf(comment.created_at), review: "" })),
    ...reviews
      .filter(review => (!head || review.commit_id === head) && review.state !== "DISMISSED" && review.state !== "PENDING")
      .map(review => ({ ...review, at: timeOf(review.submitted_at ?? review.created_at), review: review.state ?? "" })),
  ].sort((a, b) => a.at - b.at);
  let state: State = "needs-review";
  let start: number | null = null;
  const periods: [number, number | null][] = [];
  for (const note of notes) {
    if ((note.user?.type ?? "User") !== "User" || !isTeamLogin(note.user?.login) || !(note.at >= since)) continue;
    const before = state;
    const body = (note.body ?? "").trim();
    const line = body.split(/\r?\n/, 1)[0]!.trim();
    const requested = STATES.find(candidate => line === "State: " + candidate);
    if (note.review === "CHANGES_REQUESTED" || (head && line.startsWith("Changes requested at " + head))) {
      state = requested === "waiting-on-author" ? requested : "maintainer-fixing";
    } else if (requested && requested !== "ready-to-merge") {
      state = requested;
    } else if (!note.review && note.user?.login === "floor" && head &&
      /^Approve at ([a-f0-9]{40})(?:[\s.,;:()]|$)/.exec(line)?.[1] === head) {
      state = "maintainer-fixing";
    } else if (requested || note.review || (head && line.startsWith("Reviewed at " + head))) {
      state = "maintainer-fixing";
    } else continue;
    if (before !== "waiting-on-author" && state === "waiting-on-author") start = note.at;
    if (before === "waiting-on-author" && state !== "waiting-on-author") {
      if (start !== null) periods.push([start, note.at]);
      start = null;
    }
  }
  if (state === "waiting-on-author" && start !== null) periods.push([start, null]);
  return { waiting: state === "waiting-on-author", periods };
}

export function waitingOnAuthorSince(
  pull: Pick<ClaimPull, "head">,
  comments: readonly ClaimComment[],
  reviews: readonly ClaimComment[],
  since = 0,
): number | null {
  const history = waitingOnAuthorPeriods(pull, comments, reviews, since);
  return history.waiting ? history.periods.at(-1)?.[0] ?? null : null;
}

/** Accumulated waiting-on-author time after the author's last push or comment. */
export function waitingMsSinceActivity(
  periods: readonly [number, number | null][],
  lastAuthorActivityAt: number,
  now: number,
): number {
  let total = 0;
  for (const [start, end] of periods) {
    const from = Math.max(start, lastAuthorActivityAt);
    const to = Math.min(end ?? now, now);
    if (to > from) total += to - from;
  }
  return total;
}

/** Derive the claim clock inputs from a pull request's activity history. */
export function outsideClaimHistory(
  pull: Pick<ClaimPull, "head" | "user" | "created_at">,
  comments: readonly ClaimComment[],
  reviews: readonly ClaimComment[],
  commits: readonly ClaimCommit[],
  now = Date.now(),
): { waitingOnAuthor: boolean; waitingSince: number | null; waitingMs: number; lastAuthorActivityAt: number } {
  let latestCommit = 0;
  for (const commit of commits) latestCommit = Math.max(latestCommit, timeOf(commit.commit?.committer?.date ?? commit.commit?.author?.date));
  const since = Math.max(timeOf(pull.created_at), latestCommit);
  const history = waitingOnAuthorPeriods(pull, comments, reviews, since);
  const lastActivity = lastAuthorActivityAt(pull, comments, reviews, commits);
  return {
    waitingOnAuthor: history.waiting,
    waitingSince: history.waiting ? history.periods.at(-1)?.[0] ?? null : null,
    waitingMs: history.waiting ? waitingMsSinceActivity(history.periods, lastActivity, now) : 0,
    lastAuthorActivityAt: lastActivity,
  };
}

export interface ClaimTiming {
  waitingOnAuthor?: boolean;
  waitingSince?: number | null;
  waitingMs?: number | null;
  lastAuthorActivityAt?: number | null;
  now?: number;
}

/**
 * Time that waits on the team does not count against the author. Only time
 * carrying outside/waiting-on-author counts; a push or comment restarts it.
 */
export function outsideClaimActive(timing: ClaimTiming): boolean {
  if (!timing.waitingOnAuthor) return true;
  if (timing.waitingMs !== undefined && timing.waitingMs !== null) return timing.waitingMs < CLAIM_EXPIRY_MS;
  if (timing.waitingSince === undefined || timing.waitingSince === null) return true;
  const since = Math.max(timing.waitingSince, timing.lastAuthorActivityAt ?? 0);
  return (timing.now ?? Date.now()) - since < CLAIM_EXPIRY_MS;
}

export interface ClaimDecision {
  issues: Set<number>;
  overLimit: boolean;
  active: boolean;
  waitingOnAuthor: boolean;
}

/** Shared claim decision used by both the issue labeler and our PR policy guard. */
export function outsideClaimDecision(pull: ClaimPull, timing: ClaimTiming = {}): ClaimDecision {
  const links = linkedIssueResult(pull.body);
  const waitingOnAuthor = timing.waitingOnAuthor ?? pull.waitingOnAuthor ??
    (pull.labels ?? []).some(label => label.name === WAITING_ON_AUTHOR_LABEL);
  const active = outsideClaimActive({
    waitingOnAuthor,
    waitingSince: timing.waitingSince ?? pull.waitingSince,
    waitingMs: timing.waitingMs ?? pull.waitingMs,
    lastAuthorActivityAt: timing.lastAuthorActivityAt ?? pull.lastAuthorActivityAt,
    now: timing.now,
  });
  return {
    issues: links.overLimit || !active ? new Set() : links.issues,
    overLimit: links.overLimit,
    active,
    waitingOnAuthor,
  };
}

export function overLimitNotice(number: number): string {
  return `PR #${number} links more than ${MAX_LINKED_ISSUES} issues; claims none`;
}

export interface OutsideClaimCheck {
  conflict: string | null;
  notices: string[];
}

/**
 * Return the one-line policy failure when one of our pull requests fixes an
 * issue linked by an active open outside pull request and does not carry that
 * pull. Returns no conflict when the pull request passes.
 */
export function checkOutsideClaims(
  pull: ClaimPull,
  openPulls: readonly ClaimPull[],
  repository = "floor/material",
  now = Date.now(),
): OutsideClaimCheck {
  const notices: string[] = [];
  const pass = (): OutsideClaimCheck => ({ conflict: null, notices });
  if (isOutsideContributor(pull)) return pass();
  if (pull.base?.repo?.full_name && pull.base.repo.full_name !== repository) return pass();
  // Release promotions into main replay fixes already reviewed and landed on next.
  if (pull.base?.ref === "main" && /^release\/\d+\.\d+\.\d+$/.test(pull.head?.ref ?? "")) return pass();
  const fixed = fixedIssueResult(pull.body);
  if (fixed.overLimit) {
    notices.push(overLimitNotice(pull.number));
    return pass();
  }
  if (!fixed.issues.size) return pass();
  const carried = carriedPullNumbers(pull.body);
  const conflicts: { pull: number; issues: number[] }[] = [];
  const seen = new Set<number>();
  for (const other of openPulls) {
    if (other.number === pull.number || seen.has(other.number)) continue;
    seen.add(other.number);
    if (other.state !== undefined && other.state !== "open") continue;
    if (other.base?.repo?.full_name && other.base.repo.full_name !== repository) continue;
    if (!isOutsideContributor(other)) continue;
    const linked = linkedIssueResult(other.body);
    if (linked.overLimit) {
      notices.push(overLimitNotice(other.number));
      continue;
    }
    const overlap = [...linked.issues].filter(number => fixed.issues.has(number)).sort((a, b) => a - b);
    if (!overlap.length || carried.has(other.number)) continue;
    const decision = outsideClaimDecision(other, { now });
    if (!decision.active) continue;
    conflicts.push({ pull: other.number, issues: overlap });
  }
  if (!conflicts.length) return pass();
  const issues = [...new Set(conflicts.flatMap(conflict => conflict.issues))].sort((a, b) => a - b);
  const pulls = conflicts.map(conflict => `#${conflict.pull}`).join(", ");
  const carries = conflicts.map(conflict => `"Carries #${conflict.pull}"`).join(", ");
  return {
    conflict: `Fixes ${issues.map(number => `#${number}`).join(", ")} with open outside PR ${pulls}; add ${carries} to this PR body or wait for it to close.`,
    notices,
  };
}

export function outsideClaimConflict(
  pull: ClaimPull,
  openPulls: readonly ClaimPull[],
  repository = "floor/material",
  now = Date.now(),
): string | null {
  return checkOutsideClaims(pull, openPulls, repository, now).conflict;
}
