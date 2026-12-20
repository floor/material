#!/usr/bin/env bun
import { execFileSync } from "node:child_process";
import { internalIdRefs } from "./internal-ids";
import { publicNameRefs } from "./public-names";

// The shared matcher covers the other hyphenated roles, including operator.
const EXTRA_SEAT = /\b(?:auditor|architect)-[0-9a-z]+\b/gi;
const historicalExceptions: Readonly<Record<string, string>> = {
  "8e642fb3ddeda1c3710ad95b9a1b572b1b4060a2": "published merge metadata predates this check",
  "f251804a7d5bd725bde3b02b3f39da593807e0a8": "pushed before the check existed; branch name in the default merge subject",
  "29d1d674a1d31559b18f0af356403e12357772c1": "pushed before the check existed; branch name in the default merge subject",
};

const AGENT_TRAILER = /^Agent:\s*(.+?)\s*·\s*[a-z0-9-]+$/i;

export function commitMessageFindings(message: string) {
  return message.split(/\r?\n/).flatMap((text, index) => {
    const matches = new Set([
      ...publicNameRefs(text),
      ...(text.match(EXTRA_SEAT) ?? []),
      ...internalIdRefs(text),
    ]);
    return [...matches].map(match => ({ line: index + 1, match, text }));
  });
}

/**
 * The commit message's final non-empty line must be the Agent trailer.
 * Co-authored-by trailers come before it; a Co-authored-by line after the
 * Agent line, or no Agent line at all, is a finding.
 */
export function terminalAgentFinding(message: string) {
  const lines = message.split(/\r?\n/);
  let index = lines.length - 1;
  while (index >= 0 && lines[index]!.trim() === "") index--;
  if (index < 0) return null;
  const text = lines[index]!;
  if (AGENT_TRAILER.test(text.trim())) return null;
  return { line: index + 1, match: "terminal Agent line", text };
}

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function gitQuiet(...args: string[]): boolean {
  try {
    execFileSync("git", args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function checkHistory(args: string[]): number {
  const strict = args.includes("--strict");
  const refs = args.filter(arg => arg !== "--strict");
  if (refs.length > 1 || refs.some(ref => ref.startsWith("-"))) {
    console.error("Usage: bun run commit-messages:check [<base>] [--strict]");
    return 2;
  }

  const base = refs[0] === undefined
    ? git("merge-base", git("describe", "--tags", "--abbrev=0", "--match", "v*", "HEAD").trim(), "HEAD").trim()
    : git("rev-parse", "--verify", "--end-of-options", `${refs[0]}^{commit}`).trim();
  const records = git("log", "-z", "--format=%H%x00%B", `${base}..HEAD`, "--").split("\0");
  // Commits already merged into an integration branch predate the terminal
  // Agent rule; the trailer finding is recorded as historical, not blocked.
  const mergedRefs = ["origin/next", "origin/main"].filter(ref => gitQuiet("rev-parse", "--verify", "--quiet", `${ref}^{commit}`));
  let blocked = 0;
  let historical = 0;
  for (let i = 0; i + 1 < records.length; i += 2) {
    const sha = records[i]!;
    const message = records[i + 1]!;
    const reason = historicalExceptions[sha];
    const terminal = terminalAgentFinding(message);
    const findings = [
      ...commitMessageFindings(message).map(finding => ({ ...finding, historicalReason: reason })),
      ...(terminal
        ? [{
          ...terminal,
          historicalReason: reason ?? (mergedRefs.some(ref => gitQuiet("merge-base", "--is-ancestor", sha, ref)) ? "already merged" : undefined),
        }]
        : []),
    ];
    for (const { line, match, text, historicalReason } of findings) {
      if (historicalReason && !strict) {
        console.log(`${sha}:${line}: historical finding allowed (${historicalReason})`);
        historical++;
      } else {
        console.error(`${sha}:${line}: ${JSON.stringify(match)} in ${text}`);
        blocked++;
      }
    }
  }
  console.log(`Commit messages: ${blocked} blocked, ${historical} historical finding(s) allowed.`);
  return blocked > 0 ? 1 : 0;
}

if (import.meta.main) {
  try {
    process.exitCode = checkHistory(process.argv.slice(2));
  } catch (error) {
    console.error(`Commit message check could not read history: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
