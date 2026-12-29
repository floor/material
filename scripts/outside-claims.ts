// scripts/outside-claims.ts
//
// Pull request bodies are data. These parsers extract only bounded numeric
// issue and pull request references from fixed keywords; no body text is ever
// executed, interpolated into a request or used as a command.
import { isOutsidePullRequest } from "./main-ci-proof";
import { RELEASE_BOT_LOGIN } from "./release-on-merge";

export const CLAIM_LABEL = "outside/claimed";
export const WAITING_ON_AUTHOR_LABEL = "outside/waiting-on-author";
export const MAX_LINKED_ISSUES = 5;
export const MAX_FIXED_ISSUES = 50;

const CLOSING_WORDS = ["fix", "fixes", "fixed", "close", "closes", "closed", "resolve", "resolves", "resolved"] as const;
const OUR_LINK_WORDS = [...CLOSING_WORDS, "ref", "refs"] as const;
const issueLinkPattern = (words: readonly string[]): RegExp => new RegExp(
  `\\b(?:${words.join("|")}):?\\s+((?:(?:floor\\/material)?#|https:\\/\\/github\\.com\\/floor\\/material\\/issues\\/)[1-9]\\d*\\b(?:\\s*,\\s*(?:(?:floor\\/material)?#|https:\\/\\/github\\.com\\/floor\\/material\\/issues\\/)[1-9]\\d*\\b)*)`,
  "gi",
);
const LINKED_ISSUES = issueLinkPattern(CLOSING_WORDS);
const FIXED_ISSUES = issueLinkPattern(OUR_LINK_WORDS);
const TITLE_ISSUES = /(?<![A-Za-z0-9_])#([1-9]\d*)\b/g;
const CARRIED_PULLS = /\bCarries[ \t]+((?:#[1-9]\d*\b(?:\s*,\s*#[1-9]\d*\b)*))/gi;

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

function numbers(pattern: RegExp, body: string | null | undefined, cap: number | null): IssueLinks {
  const values = new Set<number>();
  const clean = bodyText(body);
  for (const match of clean.matchAll(new RegExp(pattern.source, pattern.flags))) {
    for (const ref of match[1]!.matchAll(/(?:#|\/)([1-9]\d*)\b/g)) {
      const number = Number(ref[1]);
      if (!Number.isSafeInteger(number)) continue;
      values.add(number);
      if (cap !== null && values.size > cap) return { issues: new Set(), overLimit: true };
    }
  }
  return { issues: values, overLimit: false };
}

/** Issues reserved by an outside pull request: closing words in body plus GitHub sidebar links, at most five or none. */
export function linkedIssueResult(
  body: string | null | undefined,
  closingIssuesReferences?: readonly number[] | null,
): IssueLinks {
  const result = numbers(LINKED_ISSUES, body, MAX_LINKED_ISSUES);
  if (result.overLimit) return result;
  for (const number of closingIssuesReferences ?? []) {
    if (!Number.isSafeInteger(number) || number <= 0) continue;
    result.issues.add(number);
    if (result.issues.size > MAX_LINKED_ISSUES) return { issues: new Set(), overLimit: true };
  }
  return result;
}

/** Issues referenced by our pull request: closing words and Ref/Refs in body plus `#N` in title, at most fifty or none. */
export function fixedIssueResult(
  body: string | null | undefined,
  title?: string | null,
): IssueLinks {
  const result = numbers(FIXED_ISSUES, body, MAX_FIXED_ISSUES);
  if (result.overLimit) return result;
  for (const match of (title ?? "").matchAll(TITLE_ISSUES)) {
    const number = Number(match[1]);
    if (!Number.isSafeInteger(number) || number <= 0) continue;
    result.issues.add(number);
    if (result.issues.size > MAX_FIXED_ISSUES) return { issues: new Set(), overLimit: true };
  }
  return result;
}

export function linkedIssueNumbers(
  body: string | null | undefined,
  closingIssuesReferences?: readonly number[] | null,
): Set<number> {
  return linkedIssueResult(body, closingIssuesReferences).issues;
}

export function fixedIssueNumbers(
  body: string | null | undefined,
  title?: string | null,
): Set<number> {
  return fixedIssueResult(body, title).issues;
}

/** Outside pull request numbers explicitly carried by `Carries #N` in our body. */
export function carriedPullNumbers(body: string | null | undefined): Set<number> {
  return numbers(CARRIED_PULLS, body, null).issues;
}

export interface ClaimPull {
  number: number;
  state?: string;
  title?: string | null;
  body?: string | null;
  labels?: readonly { name?: string }[] | null;
  closingIssuesReferences?: readonly number[] | null;
  user?: { login?: string | null; type?: string | null } | null;
  author_association?: string;
  base?: { ref?: string; repo?: { full_name?: string | null } | null } | null;
  head?: { sha?: string; ref?: string; repo?: { full_name?: string | null } | null } | null;
}

export const CLOSING_ISSUES_QUERY = `
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      closingIssuesReferences(first: 10) {
        nodes {
          number
          repository { nameWithOwner }
        }
      }
    }
  }
}`;

export function parseClosingIssuesReferencesResponse(
  data: unknown,
  number: number,
  repository = "floor/material",
): number[] {
  const record = data as {
    repository?: {
      pullRequest?: {
        closingIssuesReferences?: {
          nodes?: { number?: unknown; repository?: { nameWithOwner?: string } }[];
        };
      } | null;
    };
  } | null | undefined;
  const prData = record?.repository?.pullRequest;
  if (prData === null) return [];
  const nodes = prData?.closingIssuesReferences?.nodes;
  if (!Array.isArray(nodes)) {
    throw new Error(`Could not read closingIssuesReferences for PR #${number}`);
  }
  return nodes
    .filter(node => typeof node?.number === "number" && (!node.repository?.nameWithOwner || node.repository.nameWithOwner === repository))
    .map(node => node.number as number);
}

export function overLimitNotice(number: number): string {
  return `PR #${number} links more than ${MAX_LINKED_ISSUES} issues; claims none`;
}

export interface OutsideClaimCheck {
  conflict: string | null;
  notices: string[];
}

/**
 * Release branches into main keep the exemption by name because nothing else
 * is allowed to merge into main. Forward merges into next are exempt only when
 * opened by the release bot from the same repository.
 */
export function isClaimExemptPull(
  pull: Pick<ClaimPull, "base" | "head" | "user">,
  repository = "floor/material",
): boolean {
  if (pull.base?.ref === "main" && /^release\/\d+\.\d+\.\d+$/.test(pull.head?.ref ?? "")) return true;
  if (
    pull.base?.ref === "next"
    && /^forward-merge\/v?\d+\.\d+\.\d+$/.test(pull.head?.ref ?? "")
    && pull.user?.login === RELEASE_BOT_LOGIN
    && (!pull.head?.repo?.full_name || pull.head.repo.full_name === repository)
  ) return true;
  return false;
}

/**
 * Our pull request is checked for every confirmed issue it links. It conflicts
 * when an open outside pull request links the same issue AND (the issue carries
 * outside/claimed OR that outside pull request does not carry
 * outside/waiting-on-author). A missing label therefore frees an issue only
 * when the outside pull request is waiting on its author.
 */
export function checkOutsideClaims(
  pull: ClaimPull,
  openPulls: readonly ClaimPull[],
  claimedIssues: ReadonlySet<number>,
  repository = "floor/material",
  branchCommits: ReadonlySet<string> = new Set(),
  confirmedIssues?: ReadonlySet<number>,
): OutsideClaimCheck {
  const notices: string[] = [];
  const pass = (): OutsideClaimCheck => ({ conflict: null, notices });
  if (isOutsidePullRequest(pull, repository)) return pass();
  if (pull.base?.repo?.full_name && pull.base.repo.full_name !== repository) return pass();
  if (isClaimExemptPull(pull, repository)) return pass();
  const fixed = fixedIssueResult(pull.body, pull.title);
  if (fixed.overLimit) {
    return { conflict: `Fixes more than ${MAX_FIXED_ISSUES} issues; outside claims cannot be checked.`, notices };
  }
  const checkedIssues = confirmedIssues
    ? new Set([...fixed.issues].filter(number => confirmedIssues.has(number)))
    : fixed.issues;
  if (!checkedIssues.size) return pass();
  const carried = carriedPullNumbers(pull.body);
  const conflicts: { pull: number; issues: number[]; carried: boolean; headSha?: string }[] = [];
  const seen = new Set<number>();
  for (const other of openPulls) {
    if (other.number === pull.number || seen.has(other.number)) continue;
    seen.add(other.number);
    if (other.state !== undefined && other.state !== "open") continue;
    if (other.base?.repo?.full_name && other.base.repo.full_name !== repository) continue;
    if (!isOutsidePullRequest(other, repository)) continue;
    const linked = linkedIssueResult(other.body, other.closingIssuesReferences);
    if (linked.overLimit) {
      notices.push(overLimitNotice(other.number));
      continue;
    }
    const waitingOnAuthor = (other.labels ?? []).some(label => label.name === WAITING_ON_AUTHOR_LABEL);
    const overlap = [...linked.issues]
      .filter(number => checkedIssues.has(number) && (claimedIssues.has(number) || !waitingOnAuthor))
      .sort((a, b) => a - b);
    const carries = carried.has(other.number);
    const carriesHead = carries
      && typeof other.head?.sha === "string"
      && branchCommits.has(other.head.sha);
    if (!overlap.length || carriesHead) continue;
    conflicts.push({ pull: other.number, issues: overlap, carried: carries, headSha: other.head?.sha });
  }
  if (!conflicts.length) return pass();
  const issues = [...new Set(conflicts.flatMap(conflict => conflict.issues))].sort((a, b) => a - b);
  const pulls = conflicts.map(conflict => `#${conflict.pull}`).join(", ");
  const allCarriedWithSha = conflicts.every(conflict => conflict.carried && typeof conflict.headSha === "string" && conflict.headSha.length >= 7);
  const action = allCarriedWithSha
    ? `merge their latest head (${conflicts.map(conflict => conflict.headSha!.slice(0, 7)).join(", ")})`
    : `merge their branch into ours with ${conflicts.map(conflict => `"Carries #${conflict.pull}"`).join(", ")}`;
  return {
    conflict: `Fixes ${issues.map(number => `#${number}`).join(", ")} with open outside PR ${pulls}; ${action}, or comment or push to check again.`,
    notices,
  };
}

export function outsideClaimConflict(
  pull: ClaimPull,
  openPulls: readonly ClaimPull[],
  claimedIssues: ReadonlySet<number>,
  repository = "floor/material",
  branchCommits: ReadonlySet<string> = new Set(),
  confirmedIssues?: ReadonlySet<number>,
): string | null {
  return checkOutsideClaims(pull, openPulls, claimedIssues, repository, branchCommits, confirmedIssues).conflict;
}
