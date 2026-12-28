// scripts/outside-claims.ts
//
// Pull request bodies are data. These parsers extract only bounded numeric
// issue and pull request references from fixed keywords; no body text is ever
// executed, interpolated into a request or used as a command.
import { isOutsideContributor } from "./main-ci-proof";

export const CLAIM_LABEL = "outside/claimed";

const LINKED_ISSUES = /\b(?:fixes|closes|resolves|refs):?\s+((?:(?:floor\/material)?#|https:\/\/github\.com\/floor\/material\/issues\/)[1-9]\d*\b(?:\s*,\s*(?:(?:floor\/material)?#|https:\/\/github\.com\/floor\/material\/issues\/)[1-9]\d*\b)*)/gi;
const FIXED_ISSUES = /\b(?:fixes|closes|resolves):?\s+((?:(?:floor\/material)?#|https:\/\/github\.com\/floor\/material\/issues\/)[1-9]\d*\b(?:\s*,\s*(?:(?:floor\/material)?#|https:\/\/github\.com\/floor\/material\/issues\/)[1-9]\d*\b)*)/gi;
const CARRIED_PULLS = /\bCarries[ \t]+((?:#[1-9]\d*\b(?:\s*,\s*#[1-9]\d*\b)*))/g;

function bodyText(body: string | null | undefined): string {
  // Ignore template instructions, quoted lines and code examples.
  return (body ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*\r?$/gm, " ")
    .replace(/^\s*>.*$/gm, " ")
    .replace(/`[^`\n]*`/g, " ");
}

function numbers(pattern: RegExp, body: string | null | undefined): Set<number> {
  const values = new Set<number>();
  const clean = bodyText(body);
  for (const match of clean.matchAll(new RegExp(pattern.source, pattern.flags))) {
    for (const ref of match[1]!.matchAll(/(?:#|\/)([1-9]\d*)\b/g)) {
      const number = Number(ref[1]);
      if (Number.isSafeInteger(number)) values.add(number);
    }
  }
  return values;
}

/** Issues linked by Fixes, Closes, Refs or Resolves in a pull request body. */
export function linkedIssueNumbers(body: string | null | undefined): Set<number> {
  return numbers(LINKED_ISSUES, body);
}

/** Issues fixed by Fixes, Closes or Resolves in our pull request body. */
export function fixedIssueNumbers(body: string | null | undefined): Set<number> {
  return numbers(FIXED_ISSUES, body);
}

/** Outside pull request numbers explicitly carried by `Carries #N` in our body. */
export function carriedPullNumbers(body: string | null | undefined): Set<number> {
  return numbers(CARRIED_PULLS, body);
}

export interface ClaimPull {
  number: number;
  state?: string;
  body?: string | null;
  user?: { login?: string; type?: string } | null;
  author_association?: string;
  base?: { repo?: { full_name?: string } | null } | null;
}

/**
 * Return the one-line policy failure when one of our pull requests fixes an
 * issue linked by an open outside pull request and does not carry that pull.
 * Returns null when the pull request passes.
 */
export function outsideClaimConflict(
  pull: ClaimPull,
  openPulls: readonly ClaimPull[],
  repository = "floor/material",
): string | null {
  if (isOutsideContributor(pull)) return null;
  if (pull.base?.repo?.full_name && pull.base.repo.full_name !== repository) return null;
  const fixed = fixedIssueNumbers(pull.body);
  if (!fixed.size) return null;
  const carried = carriedPullNumbers(pull.body);
  const conflicts: { pull: number; issues: number[] }[] = [];
  const seen = new Set<number>();
  for (const other of openPulls) {
    if (other.number === pull.number || seen.has(other.number)) continue;
    if (other.state !== undefined && other.state !== "open") continue;
    if (other.base?.repo?.full_name && other.base.repo.full_name !== repository) continue;
    if (!isOutsideContributor(other)) continue;
    const overlap = [...linkedIssueNumbers(other.body)].filter(number => fixed.has(number)).sort((a, b) => a - b);
    if (!overlap.length || carried.has(other.number)) continue;
    seen.add(other.number);
    conflicts.push({ pull: other.number, issues: overlap });
  }
  if (!conflicts.length) return null;
  const issues = [...new Set(conflicts.flatMap(conflict => conflict.issues))].sort((a, b) => a - b);
  const pulls = conflicts.map(conflict => `#${conflict.pull}`).join(", ");
  const carries = conflicts.map(conflict => `"Carries #${conflict.pull}"`).join(", ");
  return `Fixes ${issues.map(number => `#${number}`).join(", ")} with open outside PR ${pulls}; add ${carries} to this PR body or wait for it to close.`;
}
