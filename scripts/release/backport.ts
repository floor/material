#!/usr/bin/env bun
/**
 * Patch backport from `next` into `release/X.Y.N` (targeting `main`).
 *
 * Local mode (`bun run release:backport <pr>`):
 *   1. Find an open `release/X.Y.N` branch for the active minor line, or create
 *      the next patch branch from `main` (N = latest `vX.Y.*` patch + 1).
 *   2. Cherry-pick the merged PR with `git cherry-pick -x` (`-m 1` for merge commits).
 *   3. Regenerate generated artifacts, run `release:prepare --version X.Y.N` to
 *      assemble version + CHANGELOG from only the cherry-picked `.changes/`
 *      fragments, and verify pins/styles/matrix provenance.
 *   4. Commit with the local git identity, push with `git push`, and open/update
 *      the release PR into `main` labelled `release` and `full-ci`.
 *   5. On conflict or prepare failure: do not push; comment on the merged PR
 *      and open an issue labelled `backport` + `bug`.
 *
 * Check-only mode (`bun scripts/release/backport.ts --check`, run by CI):
 *   Never commits or pushes. Ends quiet with the state: queued for the next
 *   patch, already in the open release branch, shipped, or no package change.
 *   Leaves no comment on the merged PR. Red only for an unreadable merge
 *   commit or branch list.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import {
  FRAGMENT_DIR,
  closedIssueNumbers,
  coveringNotePaths,
  findMatchingNoteInRef,
  fragmentFromPullRequestTitle,
  fragmentReferenceNumbers,
  parseFragment,
  parseNameStatus,
  touchedPaths,
} from "../changelog-fragments";
import { releaseCommitSubject } from "../release-prepare";
import { filesFeedPublishedPackage } from "./backport-label";
import { dispatchCiForReleaseBranch, prNumberFromUrl } from "./dispatch-ci";
import { resolveReleaseFiles } from "./generated-files";
import { regenerateReleaseArtifacts } from "./regenerate-artifacts";
import { latestReleaseTag, refreshReleaseSize } from "./release-size";
import type { PublishSignedBranch } from "./signed-commits";

export { isRegenerableGeneratedFile } from "./generated-files";
export { parseStaleMatrixComponents, regenerateSassSourceDigests, regenerateStylesheetSnapshot } from "./regenerate-artifacts";

const STABLE_TAG_PATTERN = /^v(\d+)\.(\d+)\.(\d+)$/;
const RELEASE_BRANCH_PATTERN = /^release\/(\d+)\.(\d+)\.(\d+)$/;

export interface PatchTarget {
  readonly version: string;
  readonly branch: string;
  readonly reused: boolean;
}

export interface BackportEntry {
  readonly prNumber: number;
  readonly title: string;
  readonly sha: string;
}

export interface ConflictIssuePayload {
  readonly title: string;
  readonly body: string;
  readonly labels: readonly ["backport", "bug"];
}

export interface BackportRepoOptions {
  readonly cwd: string;
  readonly remote: string;
  readonly mainRef: string;
  readonly commitSha: string;
  readonly prNumber: number;
  readonly prTitle: string;
  readonly openReleaseBranches: readonly string[];
  readonly existingPrBody?: string;
  readonly push: boolean;
  readonly detached?: boolean;
  readonly regenerate?: (cwd: string, generatedFiles: readonly string[]) => Promise<void>;
  readonly prepare: (cwd: string, version: string) => Promise<{ sizeLine?: string } | void>;
  readonly verify?: (cwd: string) => Promise<void>;
  /** Publishes the backport commit chain through GitHub's signing API instead of `git push`. */
  readonly publishSignedBranch?: PublishSignedBranch;
}

export type BackportResult =
  | {
      readonly status: "ok";
      readonly ok: true;
      readonly version: string;
      readonly branch: string;
      readonly reused: boolean;
      readonly pushed: boolean;
      readonly headSha: string;
      readonly prTitle: string;
      readonly prBody: string;
      readonly prLabels: readonly ["release", "full-ci"];
    }
  | {
      readonly status: "conflict" | "prepare-failed";
      readonly ok: false;
      readonly kind: "conflict" | "prepare-failed";
      readonly version: string;
      readonly branch: string;
      readonly pushed: false;
      readonly detail: string;
      readonly comment: string;
      readonly issue: ConflictIssuePayload;
    };

function compareSemver(a: [number, number, number], b: [number, number, number]): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

export function nextPatchVersion(
  tags: readonly string[],
  openReleaseBranches: readonly string[],
): PatchTarget {
  let latest: [number, number, number] | undefined;
  for (const tag of tags) {
    const match = STABLE_TAG_PATTERN.exec(tag.trim());
    if (!match) continue;
    const tuple: [number, number, number] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (!latest || compareSemver(tuple, latest) > 0) latest = tuple;
  }
  assert(latest, "No stable vX.Y.Z tag found to compute next patch version");

  const [major, minor, patch] = latest;
  let openMatch: [number, number, number] | undefined;
  for (const branch of openReleaseBranches) {
    const match = RELEASE_BRANCH_PATTERN.exec(branch.trim());
    if (!match) continue;
    const tuple: [number, number, number] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (tuple[0] === major && tuple[1] === minor && tuple[2] > patch) {
      if (!openMatch || compareSemver(tuple, openMatch) > 0) openMatch = tuple;
    }
  }
  if (openMatch) {
    const version = `${openMatch[0]}.${openMatch[1]}.${openMatch[2]}`;
    return { version, branch: `release/${version}`, reused: true };
  }
  const version = `${major}.${minor}.${patch + 1}`;
  return { version, branch: `release/${version}`, reused: false };
}

export function formatReleasePrBody(
  version: string,
  entries: readonly BackportEntry[],
  existingBody?: string,
  sizeLine?: string,
): string {
  const header = `## Release ${version}\n\nAutomated patch backport from \`next\`.\n\n### Included fixes\n`;
  const lines: string[] = [];
  let existingSizeLine: string | undefined;
  if (existingBody) {
    for (const line of existingBody.split("\n")) {
      if (/^- #\d+\b/.test(line.trim())) lines.push(line.trim());
      else if (/^Size:[ \t]*\S/.test(line.trim())) existingSizeLine = line.trim();
    }
  }
  for (const entry of entries) {
    const marker = `- #${entry.prNumber} `;
    if (!lines.some((line) => line.startsWith(marker))) {
      lines.push(`- #${entry.prNumber} ${entry.title} (${entry.sha.slice(0, 9)})`);
    }
  }
  const size = sizeLine ?? existingSizeLine;
  return `${header}${lines.join("\n")}\n${size ? `\n${size}\n` : ""}`;
}

export function formatConflictComment(
  prNumber: number,
  version: string,
  branch: string,
  detail: string,
): string {
  return [
    `Automatic backport of #${prNumber} to \`${branch}\` (release \`${version}\`) failed; nothing was pushed.`,
    "",
    "```text",
    detail.trim(),
    "```",
    "",
    "A follow-up issue has been opened with labels `backport` and `bug`.",
  ].join("\n");
}

export function formatConflictIssue(
  prNumber: number,
  prTitle: string,
  version: string,
  branch: string,
  detail: string,
): ConflictIssuePayload {
  return {
    title: `Backport conflict: #${prNumber} (${prTitle}) -> ${branch}`,
    body: [
      `Automatic backport of #${prNumber} (\`${prTitle}\`) into \`${branch}\` for release \`${version}\` failed. No commits were pushed.`,
      "",
      "### Details",
      "```text",
      detail.trim(),
      "```",
      "",
      "### Next step",
      `Either cherry-pick #${prNumber} onto \`${branch}\` manually, or remove the \`backport\` label if this fix belongs in the next minor release.`,
    ].join("\n"),
    labels: ["backport", "bug"],
  };
}

export function formatPrepareFailureIssue(
  prNumber: number,
  prTitle: string,
  version: string,
  branch: string,
  detail: string,
): ConflictIssuePayload {
  return {
    title: `Backport prepare failed: #${prNumber} (${prTitle}) -> ${branch}`,
    body: [
      `Automatic backport of #${prNumber} (\`${prTitle}\`) cherry-picked onto \`${branch}\` for release \`${version}\`, but regenerating artifacts, \`release:prepare\`, or post-prepare verification failed. No commits were pushed.`,
      "",
      "### Details",
      "```text",
      detail.trim(),
      "```",
      "",
      "### Next step",
      `Inspect the failure above, fix the failing check or run \`release:prepare --version ${version}\` on \`${branch}\` manually.`,
    ].join("\n"),
    labels: ["backport", "bug"],
  };
}

async function execGit(
  cwd: string,
  args: readonly string[],
  env?: Record<string, string>,
): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    ...(env ? { env: { ...process.env, ...env } } : {}),
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout: stdout.trim(), stderr: stderr.trim() };
}

async function execCommand(
  cwd: string,
  command: readonly string[],
): Promise<void> {
  const proc = Bun.spawn([...command], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) {
    throw new Error(`${command.join(" ")} failed (${code}): ${stderr.trim() || stdout.trim()}`);
  }
}

async function mustGit(cwd: string, args: readonly string[]): Promise<string> {
  const res = await execGit(cwd, args);
  if (res.code !== 0) {
    throw new Error(`git ${args.join(" ")} failed (${res.code}): ${res.stderr || res.stdout}`);
  }
  return res.stdout;
}

export type BackportCliArgs =
  | { readonly mode: "check" }
  | { readonly mode: "queued-issue" }
  | { readonly mode: "local"; readonly prNumber: number; readonly agentTrailer: string };

const AGENT_TRAILER_PATTERN = /^Agent: .+ · .+$/;

export function formatOneLineFailure(reason: string, command: string): string {
  const firstLine = reason
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) ?? "unknown error";
  return `release:backport failed: ${firstLine} (command: ${command})`;
}

export function parseBackportCliArgs(argv: readonly string[]): BackportCliArgs {
  if (argv.includes("--check")) {
    return { mode: "check" };
  }
  if (argv.includes("--queued-issue")) {
    return { mode: "queued-issue" };
  }
  let raw: string | undefined;
  let agentRaw: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--pr") {
      raw = argv[i + 1];
      i++;
    } else if (arg.startsWith("--pr=")) {
      raw = arg.slice("--pr=".length);
    } else if (arg === "--agent") {
      agentRaw = argv[i + 1];
      i++;
    } else if (arg.startsWith("--agent=")) {
      agentRaw = arg.slice("--agent=".length);
    } else if (!arg.startsWith("-")) {
      raw = arg;
    }
  }
  const prNumber = Number(raw);
  if (!raw || !Number.isSafeInteger(prNumber) || prNumber <= 0) {
    throw new Error('Usage: bun run release:backport <pr-number> --agent "<Model · role>" | bun scripts/release/backport.ts --check');
  }
  const trimmedAgent = agentRaw?.trim() ?? "";
  if (!trimmedAgent) {
    throw new Error('--agent is required in local mode (e.g. --agent "Model · role")');
  }
  const agentTrailer = trimmedAgent.startsWith("Agent:") ? trimmedAgent : `Agent: ${trimmedAgent}`;
  if (!AGENT_TRAILER_PATTERN.test(agentTrailer)) {
    throw new Error(`--agent must match "Model · role" or "Agent: Model · role" (got ${JSON.stringify(trimmedAgent)})`);
  }
  return { mode: "local", prNumber, agentTrailer };
}

export interface BackportCheckOptions {
  readonly cwd: string;
  readonly remote: string;
  readonly mainRef: string;
  readonly commitSha: string;
  readonly prNumber: number;
  readonly prTitle: string;
  readonly openReleaseBranches: readonly string[];
}

export type BackportCheckResult =
  | {
      readonly status: "ok";
      readonly ok: true;
      readonly version: string;
      readonly branch: string;
    }
  | {
      readonly status: "fail";
      readonly ok: false;
      readonly reason: "no-release-branch" | "missing-branch-ref" | "missing-commit" | "missing-fragment";
      readonly version: string;
      readonly branch: string;
      readonly detail: string;
      readonly comment: string;
    };

export function formatBackportCheckFailureComment(
  prNumber: number,
  version: string,
  branch: string,
  detail: string,
): string {
  return [
    `Backport check for #${prNumber} failed: \`${branch}\` (release \`${version}\`) does not yet contain this merged fix and its changelog fragment.`,
    "",
    "```text",
    detail.trim(),
    "```",
    "",
    `Run locally to prepare and push \`${branch}\` with your git identity:`,
    "",
    "```sh",
    `bun run release:backport ${prNumber} --agent "<Model · role>"`,
    "```",
  ].join("\n");
}

export interface BackportPollOptions {
  readonly maxWaitMs?: number;
  readonly initialDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly refresh: () => Promise<readonly string[]>;
  readonly check: (openReleaseBranches: readonly string[]) => Promise<BackportCheckResult>;
}

export async function waitForBackportInReleaseBranch(
  options: BackportPollOptions,
): Promise<{ readonly result: BackportCheckResult; readonly attempts: number }> {
  const maxWaitMs = options.maxWaitMs ?? 10 * 60 * 1000;
  const initialDelayMs = options.initialDelayMs ?? 5_000;
  const maxDelayMs = options.maxDelayMs ?? 60_000;
  const now = options.now ?? (() => Date.now());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const deadline = now() + maxWaitMs;
  let attempts = 0;

  for (let delay = initialDelayMs; ; delay = Math.min(delay * 2, maxDelayMs)) {
    attempts++;
    const openReleaseBranches = await options.refresh();
    const result = await options.check(openReleaseBranches);
    if (result.status === "ok") {
      return { result, attempts };
    }
    const remaining = deadline - now();
    if (remaining <= 0) {
      return { result, attempts };
    }
    await sleep(Math.min(delay, remaining));
  }
}

function changelogSectionForVersion(changelog: string, version: string): string {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const startMatch = new RegExp(`^## \\[${escaped}\\].*$`, "m").exec(changelog);
  if (!startMatch) return "";
  const rest = changelog.slice(startMatch.index + startMatch[0].length);
  const nextHeading = /^## \[/m.exec(rest);
  return nextHeading ? rest.slice(0, nextHeading.index) : rest;
}

async function findLaterNoteOnNext(
  cwd: string,
  remote: string,
  commitSha: string,
  references: readonly number[],
): Promise<{ path: string; content: string; text: string } | null> {
  if (references.length === 0) return null;
  for (const ref of [`${remote}/next`, "refs/heads/next", "next"]) {
    const exists = await execGit(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    if (exists.code !== 0) continue;
    const isAncestor = await execGit(cwd, ["merge-base", "--is-ancestor", commitSha, ref]);
    if (isAncestor.code !== 0) continue;
    const found = await findMatchingNoteInRef(cwd, ref, references);
    if (found) return { path: found.path, content: found.content, text: found.fragment.text };
    return null;
  }
  return null;
}

type ResolvedBackportNote =
  | { kind: "commit-notes"; paths: string[] }
  | { kind: "later-note"; path: string; content: string; text: string }
  | { kind: "derived"; path: string; content: string; text: string }
  | { kind: "none" };

async function resolveBackportNote(options: {
  cwd: string;
  remote: string;
  baseRef: string;
  headRef: string;
  sourceCommitSha: string;
  prNumber: number;
  prTitle: string;
  commitMessage: string;
  readText: (path: string) => Promise<string | undefined>;
}): Promise<{ note: ResolvedBackportNote; references: number[] }> {
  const { cwd, remote, baseRef, headRef, sourceCommitSha, prNumber, prTitle, commitMessage, readText } = options;
  const changes = parseNameStatus(await mustGit(cwd, ["diff", "--name-status", "-z", baseRef, headRef]));
  const references = [prNumber, ...closedIssueNumbers(commitMessage)];
  const ownCovering = await coveringNotePaths(changes, references, readText);
  if (ownCovering.length > 0) {
    return { note: { kind: "commit-notes", paths: ownCovering }, references };
  }
  const srcPaths = touchedPaths(changes).filter((file) => file.startsWith("src/"));
  if (srcPaths.length === 0) {
    return { note: { kind: "none" }, references };
  }
  const later = await findLaterNoteOnNext(cwd, remote, sourceCommitSha, references);
  if (later) {
    const parsed = parseFragment(later.path, later.content);
    return {
      note: { kind: "later-note", path: later.path, content: later.content, text: parsed.text },
      references,
    };
  }
  const derived = fragmentFromPullRequestTitle(prTitle, prNumber, srcPaths);
  const derivedPath = `${FRAGMENT_DIR}/${prNumber}.md`;
  const content = `Section: ${derived.section}\n\n${derived.text}\n`;
  const parsed = parseFragment(derivedPath, content);
  return {
    note: { kind: "derived", path: derivedPath, content, text: parsed.text },
    references,
  };
}

export async function verifyBackportInReleaseBranch(
  options: BackportCheckOptions,
): Promise<BackportCheckResult> {
  const { cwd, remote, mainRef, commitSha, prNumber, openReleaseBranches } = options;
  const tagOutput = await mustGit(cwd, ["tag", "--list", "v*"]);
  const tags = tagOutput ? tagOutput.split("\n") : [];
  const target = nextPatchVersion(tags, openReleaseBranches);

  if (!target.reused) {
    const detail = `No open release branch exists for ${target.branch} (next patch after latest stable tag).`;
    return {
      status: "fail",
      ok: false,
      reason: "no-release-branch",
      version: target.version,
      branch: target.branch,
      detail,
      comment: formatBackportCheckFailureComment(prNumber, target.version, target.branch, detail),
    };
  }

  const branchRef = `${remote}/${target.branch}`;
  const refCheck = await execGit(cwd, ["rev-parse", "--verify", branchRef]);
  if (refCheck.code !== 0) {
    const detail = `Remote ref ${branchRef} could not be resolved in git.`;
    return {
      status: "fail",
      ok: false,
      reason: "missing-branch-ref",
      version: target.version,
      branch: target.branch,
      detail,
      comment: formatBackportCheckFailureComment(prNumber, target.version, target.branch, detail),
    };
  }

  const logOutput = await mustGit(cwd, ["log", `${mainRef}..${branchRef}`, "--format=%H%n%B"]);
  const hasCommit =
    logOutput.includes(commitSha) ||
    logOutput.includes(`(cherry picked from commit ${commitSha})`);
  if (!hasCommit) {
    const detail = `${target.branch} does not contain commit ${commitSha.slice(0, 9)} (${commitSha}) from #${prNumber}.`;
    return {
      status: "fail",
      ok: false,
      reason: "missing-commit",
      version: target.version,
      branch: target.branch,
      detail,
      comment: formatBackportCheckFailureComment(prNumber, target.version, target.branch, detail),
    };
  }

  const parentsLine = await mustGit(cwd, ["rev-list", "--parents", "-n", "1", commitSha]);
  const firstParent = parentsLine.split(" ")[1];
  if (firstParent) {
    const commitMessage = await mustGit(cwd, ["show", "-s", "--format=%B", commitSha]);
    let resolved: ResolvedBackportNote;
    try {
      ({ note: resolved } = await resolveBackportNote({
        cwd,
        remote,
        baseRef: firstParent,
        headRef: commitSha,
        sourceCommitSha: commitSha,
        prNumber,
        prTitle: options.prTitle,
        commitMessage,
        readText: async (path) => {
          const raw = await execGit(cwd, ["show", `${commitSha}:${path}`]);
          return raw.code === 0 ? raw.stdout : undefined;
        },
      }));
    } catch {
      resolved = { kind: "derived", path: `${FRAGMENT_DIR}/${prNumber}.md`, content: "", text: "" };
    }

    if (resolved.kind === "commit-notes") {
      const changelogRes = await execGit(cwd, ["show", `${branchRef}:CHANGELOG.md`]);
      const versionSection = changelogRes.code === 0
        ? changelogSectionForVersion(changelogRes.stdout, target.version)
        : "";
      const missing: string[] = [];
      for (const file of resolved.paths) {
        const stillInChanges = await execGit(cwd, ["cat-file", "-e", `${branchRef}:${file}`]);
        if (stillInChanges.code === 0) continue;
        const rawFragment = await execGit(cwd, ["show", `${commitSha}:${file}`]);
        if (rawFragment.code !== 0) {
          missing.push(file);
          continue;
        }
        const parsed = parseFragment(basename(file), rawFragment.stdout);
        if (!parsed.text || !versionSection.includes(parsed.text)) {
          missing.push(file);
        }
      }
      if (missing.length > 0) {
        const detail = `${target.branch} is missing changelog fragment(s) from #${prNumber}: ${missing.join(", ")} (neither in .changes/ nor assembled under ## [${target.version}] in CHANGELOG.md).`;
        return {
          status: "fail",
          ok: false,
          reason: "missing-fragment",
          version: target.version,
          branch: target.branch,
          detail,
          comment: formatBackportCheckFailureComment(prNumber, target.version, target.branch, detail),
        };
      }
    } else if (resolved.kind === "later-note" || resolved.kind === "derived") {
      const stillInChanges = await execGit(cwd, ["cat-file", "-e", `${branchRef}:${resolved.path}`]);
      if (stillInChanges.code !== 0) {
        const changelogRes = await execGit(cwd, ["show", `${branchRef}:CHANGELOG.md`]);
        const versionSection = changelogRes.code === 0
          ? changelogSectionForVersion(changelogRes.stdout, target.version)
          : "";
        if (!resolved.text || !versionSection.includes(resolved.text)) {
          const detail = `${target.branch} is missing ${resolved.kind === "later-note" ? "changelog" : "derived changelog"} fragment ${resolved.path} for #${prNumber} (neither in .changes/ nor assembled under ## [${target.version}] in CHANGELOG.md).`;
          return {
            status: "fail",
            ok: false,
            reason: "missing-fragment",
            version: target.version,
            branch: target.branch,
            detail,
            comment: formatBackportCheckFailureComment(prNumber, target.version, target.branch, detail),
          };
        }
      }
    }
  }

  return { status: "ok", ok: true, version: target.version, branch: target.branch };
}

const stableVersionParts = (tag: string): [number, number, number] | undefined => {
  const match = STABLE_TAG_PATTERN.exec(tag.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
};

const stableVersionsAscending = (tags: readonly string[]): string[] =>
  tags
    .map((tag) => ({ tag: tag.trim(), version: stableVersionParts(tag) }))
    .filter((entry): entry is { tag: string; version: [number, number, number] } => entry.version !== undefined)
    .sort((left, right) => compareSemver(left.version, right.version))
    .map((entry) => `${entry.version[0]}.${entry.version[1]}.${entry.version[2]}`);

interface MainReleaseIndex {
  readonly commits: Set<string>;
  readonly picked: Map<string, string>;
  readonly changelog: string;
  patchIds?: Map<string, string>;
}

const loadMainPatchIds = async (cwd: string, mainRef: string, index: MainReleaseIndex): Promise<Map<string, string>> => {
  if (index.patchIds) return index.patchIds;
  const log = Bun.spawn(["git", "log", mainRef, "--format=commit %H", "-p"], {
    cwd, stdout: "pipe", stderr: "pipe",
  });
  const patch = Bun.spawn(["git", "patch-id", "--stable"], {
    cwd, stdin: log.stdout, stdout: "pipe", stderr: "pipe",
  });
  const [out, , code] = await Promise.all([
    new Response(patch.stdout).text(),
    new Response(patch.stderr).text(),
    patch.exited,
  ]);
  await log.exited;
  const map = new Map<string, string>();
  if (code === 0) {
    for (const line of out.split("\n")) {
      const [patchId, commit] = line.trim().split(/\s+/);
      if (patchId && commit && !map.has(patchId)) map.set(patchId, commit);
    }
  }
  index.patchIds = map;
  return map;
};

const patchIdOfCommit = async (cwd: string, commitSha: string): Promise<string | undefined> => {
  const show = Bun.spawn(["git", "show", "--format=commit %H", "-p", commitSha], {
    cwd, stdout: "pipe", stderr: "pipe",
  });
  const patch = Bun.spawn(["git", "patch-id", "--stable"], {
    cwd, stdin: show.stdout, stdout: "pipe", stderr: "pipe",
  });
  const [out, , code] = await Promise.all([
    new Response(patch.stdout).text(),
    new Response(patch.stderr).text(),
    patch.exited,
  ]);
  await show.exited;
  if (code !== 0) return undefined;
  const [patchId] = out.trim().split(/\s+/);
  return patchId || undefined;
};

const readMainReleaseIndex = async (cwd: string, mainRef: string): Promise<MainReleaseIndex> => {
  const logRes = await execGit(cwd, ["log", mainRef, "--format=%H%x1f%s%x1f%B%x1e"]);
  if (logRes.code !== 0) throw new Error(logRes.stderr.trim() || `git log ${mainRef} exited ${logRes.code}`);
  const commits = new Set<string>();
  const picked = new Map<string, string>();
  for (const raw of logRes.stdout.split("\x1e")) {
    const record = raw.replace(/^\n+/, "");
    if (!record.trim()) continue;
    const [sha, , ...bodyParts] = record.split("\x1f");
    if (!sha) continue;
    const commit = sha.trim();
    commits.add(commit);
    const body = bodyParts.join("\x1f");
    for (const match of body.matchAll(/cherry picked from commit ([0-9a-f]{40})/g)) {
      if (!picked.has(match[1]!)) picked.set(match[1]!, commit);
    }
  }
  const changelogRes = await execGit(cwd, ["show", `${mainRef}:CHANGELOG.md`]);
  return { commits, picked, changelog: changelogRes.code === 0 ? changelogRes.stdout : "" };
};

const commitInRef = async (cwd: string, ref: string, commitSha: string): Promise<boolean> => {
  const ancestor = await execGit(cwd, ["merge-base", "--is-ancestor", commitSha, ref]);
  if (ancestor.code === 0) return true;
  const picked = await execGit(cwd, [
    "log", ref, "--fixed-strings", `--grep=(cherry picked from commit ${commitSha})`, "--format=%H", "-n", "1",
  ]);
  return picked.code === 0 && picked.stdout.trim().length > 0;
};

const backportFragmentsInRef = async (cwd: string, ref: string, commitSha: string, version: string): Promise<boolean> => {
  const parentsLine = await execGit(cwd, ["rev-list", "--parents", "-n", "1", commitSha]);
  if (parentsLine.code !== 0) return false;
  const firstParent = parentsLine.stdout.trim().split(" ")[1];
  if (!firstParent) return true;
  const diffRes = await execGit(cwd, [
    "diff", "--name-only", "--diff-filter=AM", `${firstParent}..${commitSha}`, "--", ".changes/",
  ]);
  if (diffRes.code !== 0) return false;
  const fragments = diffRes.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((file) => file.endsWith(".md"));
  if (fragments.length === 0) return true;
  const changelogRes = await execGit(cwd, ["show", `${ref}:CHANGELOG.md`]);
  const versionSection = changelogRes.code === 0
    ? changelogSectionForVersion(changelogRes.stdout, version)
    : "";
  for (const file of fragments) {
    const stillInChanges = await execGit(cwd, ["cat-file", "-e", `${ref}:${file}`]);
    if (stillInChanges.code === 0) continue;
    const rawFragment = await execGit(cwd, ["show", `${commitSha}:${file}`]);
    if (rawFragment.code !== 0) return false;
    let parsed: ReturnType<typeof parseFragment>;
    try {
      parsed = parseFragment(basename(file), rawFragment.stdout);
    } catch {
      return false;
    }
    if (!parsed.text || !versionSection.includes(parsed.text)) return false;
  }
  return true;
};

const refContainsBackport = async (cwd: string, ref: string, commitSha: string, version: string): Promise<boolean> => {
  if (!await commitInRef(cwd, ref, commitSha)) return false;
  return backportFragmentsInRef(cwd, ref, commitSha, version);
};

const firstTagContaining = async (cwd: string, commitSha: string): Promise<string | undefined> => {
  const res = await execGit(cwd, ["tag", "--contains", commitSha]);
  if (res.code !== 0) return undefined;
  const tags = stableVersionsAscending(res.stdout ? res.stdout.split("\n") : []);
  return tags[0];
};

const ownNonMergeCommits = async (cwd: string, commitSha: string): Promise<string[]> => {
  const res = await execGit(cwd, ["rev-list", "--no-merges", `${commitSha}^1..${commitSha}`]);
  return res.code === 0 && res.stdout.trim() ? res.stdout.trim().split("\n") : [];
};

const changedFilesOfCommit = async (cwd: string, commitSha: string): Promise<string[]> => {
  const res = await execGit(cwd, ["diff-tree", "--no-commit-id", "--name-only", "-r", "--no-renames", commitSha]);
  return res.code === 0 ? res.stdout.split("\n").map((line) => line.trim()).filter(Boolean) : [];
};

const mergeChangedFiles = async (cwd: string, commitSha: string): Promise<string[]> => {
  const parents = await execGit(cwd, ["rev-list", "--parents", "-n", "1", commitSha]);
  const firstParent = parents.code === 0 ? parents.stdout.trim().split(" ")[1] : undefined;
  const args = firstParent
    ? ["diff", "--name-only", "--no-renames", `${firstParent}..${commitSha}`]
    : ["diff-tree", "--no-commit-id", "--name-only", "-r", "--no-renames", commitSha];
  const res = await execGit(cwd, args);
  return res.code === 0 ? res.stdout.split("\n").map((line) => line.trim()).filter(Boolean) : [];
};

const fragmentNotesOfCommit = async (cwd: string, commitSha: string): Promise<string[]> => {
  const parents = await execGit(cwd, ["rev-list", "--parents", "-n", "1", commitSha]);
  const firstParent = parents.code === 0 ? parents.stdout.trim().split(" ")[1] : undefined;
  if (!firstParent) return [];
  const diffRes = await execGit(cwd, [
    "diff", "--name-only", "--diff-filter=AM", `${firstParent}..${commitSha}`, "--", ".changes/",
  ]);
  if (diffRes.code !== 0) return [];
  const notes: string[] = [];
  for (const file of diffRes.stdout.split("\n").map((line) => line.trim()).filter((name) => name.endsWith(".md"))) {
    const raw = await execGit(cwd, ["show", `${commitSha}:${file}`]);
    if (raw.code !== 0) return [];
    try {
      const parsed = parseFragment(basename(file), raw.stdout);
      notes.push(parsed.text);
    } catch {
      return [];
    }
  }
  return notes;
};

const changelogSectionVersions = (changelog: string, notes: readonly string[]): string[] => {
  const headings = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\] - .*$/gm)];
  const versions: string[] = [];
  for (let i = 0; i < headings.length; i++) {
    const heading = headings[i]!;
    const start = (heading.index ?? 0) + heading[0].length;
    const end = i + 1 < headings.length ? headings[i + 1]!.index ?? changelog.length : changelog.length;
    const block = changelog.slice(start, end);
    if (notes.every((note) => block.includes(note))) versions.push(heading[1]!);
  }
  return versions.sort((left, right) => {
    const l = left.split(".").map(Number) as [number, number, number];
    const r = right.split(".").map(Number) as [number, number, number];
    return compareSemver(l, r);
  });
};

interface ShippedCheck {
  readonly noPackage: boolean;
  readonly version?: string;
}

const shippedCheck = async (
  cwd: string, mainRef: string, mainIndex: MainReleaseIndex, commitSha: string,
): Promise<ShippedCheck> => {
  const files = await mergeChangedFiles(cwd, commitSha);
  if (files.length > 0 && !filesFeedPublishedPackage(files)) return { noPackage: true };
  const direct = mainIndex.commits.has(commitSha)
    ? commitSha
    : mainIndex.picked.get(commitSha);
  if (direct) {
    const version = await firstTagContaining(cwd, direct);
    if (version) return { noPackage: false, version };
  }
  const own = await ownNonMergeCommits(cwd, commitSha);
  const packageCommits: string[] = [];
  for (const commit of own) {
    if (filesFeedPublishedPackage(await changedFilesOfCommit(cwd, commit))) packageCommits.push(commit);
  }
  if (packageCommits.length > 0) {
    const found: string[] = [];
    let allInMain = true;
    for (const commit of packageCommits) {
      if (mainIndex.commits.has(commit)) {
        found.push(commit);
        continue;
      }
      const picked = mainIndex.picked.get(commit);
      if (picked) {
        found.push(picked);
        continue;
      }
      const patchId = await patchIdOfCommit(cwd, commit);
      const equivalents = patchId ? (await loadMainPatchIds(cwd, mainRef, mainIndex)).get(patchId) : undefined;
      if (equivalents) found.push(equivalents);
      else allInMain = false;
    }
    if (allInMain && found.length > 0) {
      const version = await firstTagContaining(cwd, found[0]!);
      if (version) return { noPackage: false, version };
    }
  }
  const notes = await fragmentNotesOfCommit(cwd, commitSha);
  if (notes.length > 0 && notes.every((note) => mainIndex.changelog.includes(note))) {
    const versions = changelogSectionVersions(mainIndex.changelog, notes);
    if (versions[0]) return { noPackage: false, version: versions[0] };
  }
  return { noPackage: false };
};

export type MergedBackportStatusResult =
  | {
      readonly status: "ok";
      readonly ok: true;
      readonly state: "queued" | "no-package" | "already" | "shipped";
      readonly sentence: string;
      readonly version?: string;
      readonly branch?: string;
    }
  | {
      readonly status: "fail";
      readonly ok: false;
      readonly reason: "unreadable-merge-commit" | "unreadable-branch-list";
      readonly detail: string;
    };

export interface MergedBackportStatusOptions extends BackportCheckOptions {
  readonly readOpenReleaseBranches?: () => Promise<readonly string[]>;
}

/** The merged-PR check: green with queued, already-in-release or shipped; red only on unreadable setup. */
export async function mergedBackportStatus(options: MergedBackportStatusOptions): Promise<MergedBackportStatusResult> {
  const { cwd, remote, mainRef, commitSha, openReleaseBranches } = options;
  if (!/^[0-9a-f]{40}$/.test(commitSha)) {
    return {
      status: "fail", ok: false, reason: "unreadable-merge-commit",
      detail: `Merge commit ${JSON.stringify(commitSha)} could not be read.`,
    };
  }
  const readable = await execGit(cwd, ["cat-file", "-e", `${commitSha}^{commit}`]);
  if (readable.code !== 0) {
    return {
      status: "fail", ok: false, reason: "unreadable-merge-commit",
      detail: `Merge commit ${commitSha} could not be read.`,
    };
  }
  let branches: readonly string[];
  if (options.readOpenReleaseBranches) {
    try {
      branches = await options.readOpenReleaseBranches();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        status: "fail", ok: false, reason: "unreadable-branch-list",
        detail: `Could not read the open release branch list: ${message}`,
      };
    }
  } else {
    branches = openReleaseBranches;
  }
  const tagRes = await execGit(cwd, ["tag", "--list", "v*"]);
  if (tagRes.code !== 0) {
    return {
      status: "fail", ok: false, reason: "unreadable-branch-list",
      detail: `Could not read the release branch list: ${tagRes.stderr.trim() || `git exited ${tagRes.code}`}`,
    };
  }
  const tags = tagRes.stdout ? tagRes.stdout.split("\n") : [];
  let mainIndex: MainReleaseIndex;
  try {
    mainIndex = await readMainReleaseIndex(cwd, mainRef);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: "fail", ok: false, reason: "unreadable-branch-list",
      detail: `Could not read the release branch list: ${message}`,
    };
  }
  const shipped = await shippedCheck(cwd, mainRef, mainIndex, commitSha);
  if (shipped.noPackage) {
    return { status: "ok", ok: true, state: "no-package", sentence: "No package change, no backport needed" };
  }
  if (shipped.version) {
    return { status: "ok", ok: true, state: "shipped", version: shipped.version, sentence: `Shipped in v${shipped.version}` };
  }
  const target = nextPatchVersion(tags, branches);
  if (target.reused && await refContainsBackport(cwd, `${remote}/${target.branch}`, commitSha, target.version)) {
    return {
      status: "ok", ok: true, state: "already", version: target.version, branch: target.branch,
      sentence: `Already in release/${target.version}`,
    };
  }
  const latest = stableVersionsAscending(tags).at(-1);
  const line = latest ? latest.split(".").slice(0, 2).join(".") : target.version.split(".").slice(0, 2).join(".");
  return { status: "ok", ok: true, state: "queued", sentence: `Queued for the next ${line} patch` };
}

export interface MergedBackportPull {
  readonly number: number;
  readonly title: string;
  readonly mergedAt?: string | null;
  readonly mergeCommit?: { readonly oid?: string } | null;
}

/** The queued list: merged backports with a package change not yet shipped in a release. */
export async function listBackportQueued(
  cwd: string,
  pulls: readonly MergedBackportPull[],
  mainRef = "origin/main",
): Promise<BackportQueuedEntry[]> {
  const mainIndex = await readMainReleaseIndex(cwd, mainRef);
  const pending: BackportQueuedEntry[] = [];
  for (const pr of pulls) {
    const commitSha = pr.mergeCommit?.oid;
    if (!commitSha || !/^[0-9a-f]{40}$/.test(commitSha)) continue;
    const shipped = await shippedCheck(cwd, mainRef, mainIndex, commitSha);
    if (shipped.noPackage || shipped.version !== undefined) continue;
    pending.push({ number: pr.number, title: pr.title, commitSha, mergedAt: pr.mergedAt ?? null });
  }
  return pending;
}

export const BACKPORT_QUEUED_ISSUE_TITLE = "merged with backport, not yet in a release";

export interface BackportQueuedEntry {
  readonly number: number;
  readonly title: string;
  readonly commitSha: string;
  readonly mergedAt?: string | null;
}

export function formatBackportQueuedIssueBody(entries: readonly BackportQueuedEntry[]): string {
  if (entries.length === 0) return "No merged pull requests labelled `backport` are waiting for a release.\n";
  return [
    "Merged pull requests labelled `backport` that are not yet in a release:",
    "",
    ...entries.map((entry) => `- #${entry.number} ${entry.title.replaceAll("@", "@\u200b")}`),
    "",
  ].join("\n");
}

export function selectBackportQueuedIssue(
  issues: readonly { number: number; title: string; state: string; pull_request?: unknown }[],
): { number: number; state: string } | undefined {
  const matches = issues
    .filter((issue) => issue.pull_request == null && issue.title === BACKPORT_QUEUED_ISSUE_TITLE)
    .sort((left, right) => left.number - right.number);
  return matches[0] ? { number: matches[0].number, state: matches[0].state } : undefined;
}

export interface LocalBackportPrecheckOptions extends BackportCheckOptions {
  readonly labels: readonly string[];
}

export type LocalBackportPrecheckResult =
  | { readonly action: "skip"; readonly reason: "no-backport-label"; readonly message: string }
  | {
      readonly action: "skip";
      readonly reason: "already-backported";
      readonly version: string;
      readonly branch: string;
      readonly message: string;
    }
  | { readonly action: "run" };

export async function evaluateLocalBackportPrecheck(
  options: LocalBackportPrecheckOptions,
): Promise<LocalBackportPrecheckResult> {
  if (!options.labels.includes("backport")) {
    return {
      action: "skip",
      reason: "no-backport-label",
      message: `PR #${options.prNumber} does not carry the backport label; nothing to do.`,
    };
  }
  const existing = await verifyBackportInReleaseBranch(options);
  if (existing.ok) {
    return {
      action: "skip",
      reason: "already-backported",
      version: existing.version,
      branch: existing.branch,
      message: `PR #${options.prNumber} (${options.commitSha.slice(0, 9)}) is already backported on ${existing.branch}; nothing to do.`,
    };
  }
  return { action: "run" };
}

const REVERTS_COMMIT_PATTERN = /^This reverts commit ([0-9a-f]{40})\.$/gm;

/**
 * Find the most recent un-reverted `release:prepare` commit for `version`
 * on the current release branch since `mainRef`, or `null` if none is active.
 */
export async function findActivePriorPrepareCommit(
  cwd: string,
  mainRef: string,
  version: string,
): Promise<string | null> {
  const expectedSubject = releaseCommitSubject(version);
  const raw = await mustGit(cwd, [
    "log",
    "--topo-order",
    "-z",
    "--format=%H%x1f%s%x1f%b",
    `${mainRef}..HEAD`,
  ]);
  if (!raw) return null;
  const reverted = new Set<string>();
  for (const record of raw.split("\0")) {
    if (!record) continue;
    const [sha, subject, body = ""] = record.split("\x1f");
    if (!sha) continue;
    for (const match of body.matchAll(REVERTS_COMMIT_PATTERN)) {
      if (match[1]) reverted.add(match[1]);
    }
    if (subject === expectedSubject && !reverted.has(sha)) {
      return sha;
    }
  }
  return null;
}

export async function runBackportInRepo(options: BackportRepoOptions): Promise<BackportResult> {
  const { cwd, remote, mainRef, commitSha, prNumber, prTitle, openReleaseBranches, existingPrBody, push, regenerate, prepare, verify } = options;
  const tagOutput = await mustGit(cwd, ["tag", "--list", "v*"]);
  const tags = tagOutput ? tagOutput.split("\n") : [];
  const target = nextPatchVersion(tags, openReleaseBranches);

  let strippedPriorPrepare = false;
  let expectedRemoteHead: string | null = null;
  let baseSha: string;
  if (target.reused) {
    const remoteBranch = await execGit(cwd, ["rev-parse", "--verify", `${remote}/${target.branch}`]);
    if (remoteBranch.code === 0) {
      expectedRemoteHead = await mustGit(cwd, ["rev-parse", `${remote}/${target.branch}`]);
      await mustGit(cwd, ["checkout", ...(options.detached ? ["--detach"] : ["-B", target.branch]), expectedRemoteHead]);
    } else {
      await mustGit(cwd, ["checkout", ...(options.detached ? ["--detach"] : []), target.branch]);
    }
    const currentHead = await mustGit(cwd, ["rev-parse", "HEAD"]);
    const priorPrepareSha = await findActivePriorPrepareCommit(cwd, mainRef, target.version);
    if (priorPrepareSha === currentHead) {
      await mustGit(cwd, ["reset", "--hard", "HEAD~1"]);
      strippedPriorPrepare = true;
      baseSha = await mustGit(cwd, ["rev-parse", "HEAD"]);
    } else {
      baseSha = currentHead;
      if (priorPrepareSha) {
        const reverted = await execGit(cwd, ["revert", "--no-edit", priorPrepareSha], { GIT_EDITOR: "true" });
        if (reverted.code !== 0) {
          await execGit(cwd, ["revert", "--abort"]);
          const detail = reverted.stderr || reverted.stdout || `git revert ${priorPrepareSha} failed`;
          return {
            status: "conflict",
            ok: false,
            kind: "conflict",
            version: target.version,
            branch: target.branch,
            pushed: false,
            detail,
            comment: formatConflictComment(prNumber, target.version, target.branch, detail),
            issue: formatConflictIssue(prNumber, prTitle, target.version, target.branch, detail),
          };
        }
      }
    }
  } else {
    await mustGit(cwd, ["checkout", ...(options.detached ? ["--detach"] : ["-B", target.branch]), mainRef]);
    baseSha = await mustGit(cwd, ["rev-parse", mainRef]);
  }

  const [source, ancestor, secondParent] = (await mustGit(cwd, ["rev-list", "--parents", "-n", "1", commitSha])).split(" ");
  assert(source && ancestor, "A backport requires a source commit with a parent");
  const receivingHead = await mustGit(cwd, ["rev-parse", "HEAD"]);
  assert(!(await mustGit(cwd, ["status", "--porcelain"])), "The backport worktree must be clean");
  let generatedFiles: string[];
  try {
    const pick = await execGit(cwd, ["cherry-pick", "--no-commit", ...(secondParent ? ["-m", "1"] : []), source]);
    if (pick.code !== 0 && !(await mustGit(cwd, ["diff", "--name-only", "--diff-filter=U"]))) {
      throw new Error(pick.stderr || pick.stdout || "cherry-pick failed");
    }
    generatedFiles = await resolveReleaseFiles({ cwd, ancestor, target: receivingHead, source });
    if (generatedFiles.length > 0 && !regenerate) throw new Error("The backport requires artifact regeneration");
    const [name, email, date, message] = (await mustGit(cwd, ["show", "-s", "--format=%an%x00%ae%x00%aI%x00%B", source])).split("\0");
    assert(name && email && date && message, "Source commit metadata is incomplete");
    const origin = `(cherry picked from commit ${source})`;
    const trailers = /\n\n((?:[\w-]+: [^\n]+(?:\n|$))+)$/;
    const body = trailers.test(message)
      ? message.replace(trailers, (_match, terminal: string) => `\n\n${origin}\n\n${terminal}`)
      : `${message}\n\n${origin}`;
    await mustGit(cwd, ["commit", "--author", `${name} <${email}>`, "--date", date, "-m", body]);
  } catch (error) {
    await mustGit(cwd, ["reset", "--merge", receivingHead]);
    const detail = error instanceof Error ? error.message : String(error);
    return {
      status: "conflict",
      ok: false,
      kind: "conflict",
      version: target.version,
      branch: target.branch,
      pushed: false,
      detail,
      comment: formatConflictComment(prNumber, target.version, target.branch, detail),
      issue: formatConflictIssue(prNumber, prTitle, target.version, target.branch, detail),
    };
  }

  const pickedMessage = await mustGit(cwd, ["show", "-s", "--format=%B", "HEAD"]);
  let resolvedNote: ResolvedBackportNote;
  let noteReferences: number[];
  try {
    ({ note: resolvedNote, references: noteReferences } = await resolveBackportNote({
      cwd,
      remote,
      baseRef: "HEAD~1",
      headRef: "HEAD",
      sourceCommitSha: source,
      prNumber,
      prTitle,
      commitMessage: pickedMessage,
      readText: async (path) => readFile(join(cwd, path), "utf8").catch(() => undefined),
    }));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const detail = `Cannot derive a changelog note from #${prNumber} (${reason}); write .changes/${prNumber}.md with a Section: line and **Component**: summary (#${prNumber}), or update the pull request title.`;
    return {
      status: "prepare-failed",
      ok: false,
      kind: "prepare-failed",
      version: target.version,
      branch: target.branch,
      pushed: false,
      detail,
      comment: formatConflictComment(prNumber, target.version, target.branch, detail),
      issue: formatPrepareFailureIssue(prNumber, prTitle, target.version, target.branch, detail),
    };
  }
  if (resolvedNote.kind === "later-note" || resolvedNote.kind === "derived") {
    const targetPath = resolvedNote.path;
    const existingOnBranch = await readFile(join(cwd, targetPath), "utf8").catch(() => undefined);
    if (existingOnBranch !== undefined) {
      const refSet = new Set(noteReferences);
      let matches = false;
      try {
        matches = fragmentReferenceNumbers(parseFragment(targetPath, existingOnBranch).text).some((r) => refSet.has(r));
      } catch {
        matches = false;
      }
      if (!matches) {
        const detail = `Cannot write ${targetPath} for #${prNumber} because ${targetPath} already exists on ${target.branch} for another change; resolve the filename collision before backporting.`;
        return {
          status: "prepare-failed",
          ok: false,
          kind: "prepare-failed",
          version: target.version,
          branch: target.branch,
          pushed: false,
          detail,
          comment: formatConflictComment(prNumber, target.version, target.branch, detail),
          issue: formatPrepareFailureIssue(prNumber, prTitle, target.version, target.branch, detail),
        };
      }
    }
    await mkdir(join(cwd, FRAGMENT_DIR), { recursive: true });
    await writeFile(join(cwd, targetPath), resolvedNote.content, "utf8");
    await mustGit(cwd, ["add", "--", targetPath]);
    await mustGit(cwd, ["commit", "--amend", "--no-edit"]);
  }

  let sizeLine: string | undefined;
  try {
    if (regenerate) await regenerate(cwd, generatedFiles);
    const prepared = await prepare(cwd, target.version);
    sizeLine = prepared && typeof prepared === "object" ? prepared.sizeLine : undefined;
    if (verify) await verify(cwd);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      status: "prepare-failed",
      ok: false,
      kind: "prepare-failed",
      version: target.version,
      branch: target.branch,
      pushed: false,
      detail,
      comment: formatConflictComment(prNumber, target.version, target.branch, detail),
      issue: formatPrepareFailureIssue(prNumber, prTitle, target.version, target.branch, detail),
    };
  }

  const localHeadSha = await mustGit(cwd, ["rev-parse", "HEAD"]);
  let headSha = localHeadSha;
  if (push) {
    if (options.publishSignedBranch) {
      const commits = (await mustGit(cwd, ["rev-list", "--reverse", `${baseSha}..HEAD`])).split("\n").filter(Boolean);
      assert(commits.length > 0, "backport produced no commit to publish");
      const published = await options.publishSignedBranch({
        cwd,
        branch: target.branch,
        commits,
        knownParentCommits: { [baseSha]: baseSha },
        expectedRemoteHead,
        force: strippedPriorPrepare,
      });
      headSha = published.headSha;
    } else {
      // Reusing an open release branch strips the previous release:prepare commit
      // (its subject comes from releaseCommitSubject in release-prepare.ts) and
      // amends that commit; the lease-guarded force keeps a rewritten branch from
      // overwriting unseen remote work.
      const pushArgs = strippedPriorPrepare
        ? ["push", "--force-with-lease", remote, `HEAD:refs/heads/${target.branch}`]
        : ["push", remote, `HEAD:refs/heads/${target.branch}`];
      await mustGit(cwd, pushArgs);
    }
  }
  const prBody = formatReleasePrBody(
    target.version,
    [{ prNumber, title: prTitle, sha: commitSha }],
    existingPrBody,
    sizeLine,
  );
  return {
    status: "ok",
    ok: true,
    version: target.version,
    branch: target.branch,
    reused: target.reused,
    pushed: push,
    headSha,
    prTitle: `chore(release): ${target.version}`,
    prBody,
    prLabels: ["release", "full-ci"],
  };
}

async function execGh(args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["gh", ...args], { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`gh ${args.join(" ")} failed (${code}): ${stderr || stdout}`);
  return stdout.trim();
}

async function regenerateBackportArtifacts(
  cwd: string,
  generatedFiles: readonly string[],
  agentTrailer: string,
): Promise<void> {
  const refreshed = await regenerateReleaseArtifacts(cwd, generatedFiles);
  if (refreshed.measuredChanges.length) {
    console.log(`Matrix measurement changes:\n${JSON.stringify(refreshed.measuredChanges, null, 2)}`);
  }
  if (refreshed.paths.length > 0) {
    await mustGit(cwd, ["add", "--", ...refreshed.paths]);
    await mustGit(cwd, ["commit", "-m", "chore(conformance): refresh generated files after backport", "-m", agentTrailer]);
  }
}

async function verifyBackportRelease(cwd: string): Promise<void> {
  await execCommand(cwd, ["bun", "run", "pins:check"]);
  await execCommand(cwd, ["bun", "run", "combined-stylesheet-pins:check"]);
  await execCommand(cwd, ["bun", "test", "--isolate", "test/styles/sass-config.test.ts"]);
  await execCommand(cwd, ["bun", "test", "--isolate", "test/styles/typography-stylesheet.test.ts"]);
  await execCommand(cwd, ["bun", "run", "matrix:provenance"]);
}

/** Keep the invoking checkout and its imported generator files available throughout the backport. */
export async function inBackportWorktree<T>(toolRoot: string, start: string, run: (cwd: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), "mtrl-backport-"));
  const checkout = join(root, "receiving");
  let created = false;
  try {
    await mustGit(toolRoot, ["worktree", "add", "--detach", checkout, start]);
    created = true;
    return await run(checkout);
  } finally {
    if (created) await mustGit(toolRoot, ["worktree", "remove", "--force", checkout]);
    await rm(root, { recursive: true, force: true });
  }
}

async function runCheckMode(): Promise<void> {
  const cwd = process.cwd();
  const prNumber = Number(process.env.PR_NUMBER);
  const prTitle = process.env.PR_TITLE ?? "";
  const commitSha = process.env.MERGE_COMMIT_SHA ?? "";
  assert(Number.isSafeInteger(prNumber) && prNumber > 0, "PR_NUMBER must be a positive integer");
  assert(/^[0-9a-f]{40}$/.test(commitSha), "MERGE_COMMIT_SHA must be a 40-char SHA");
  const result = await mergedBackportStatus({
    cwd,
    remote: "origin",
    mainRef: "origin/main",
    commitSha,
    prNumber,
    prTitle,
    openReleaseBranches: [],
    readOpenReleaseBranches: async () => {
      await mustGit(cwd, ["fetch", "origin", "main", "next", "--tags"]);
      await execGit(cwd, ["fetch", "origin", "refs/heads/release/*:refs/remotes/origin/release/*"]);
      const openPrs = JSON.parse(
        await execGh(["pr", "list", "--base", "main", "--state", "open", "--json", "number,headRefName,body"]),
      ) as { number: number; headRefName: string; body: string }[];
      return openPrs
        .map((pr) => pr.headRefName)
        .filter((name) => RELEASE_BRANCH_PATTERN.test(name));
    },
  });
  if (result.status !== "ok") {
    console.error(result.detail);
    process.exit(1);
  }
  console.log(result.sentence);
}

async function runQueuedIssueMode(): Promise<void> {
  const cwd = process.cwd();
  await mustGit(cwd, ["fetch", "origin", "next:refs/remotes/origin/next", "main:refs/remotes/origin/main", "--tags"]);
  const openPrs = JSON.parse(
    await execGh(["pr", "list", "--base", "next", "--state", "merged", "--label", "backport", "--limit", "1000", "--json", "number,title,mergedAt,mergeCommit"]),
  ) as MergedBackportPull[];
  const pending = await listBackportQueued(cwd, openPrs, "origin/main");
  const existingRaw = await execGh(["issue", "list", "--state", "all", "--limit", "1000", "--json", "number,title,state"]);
  const existing = selectBackportQueuedIssue(
    (JSON.parse(existingRaw) as { number: number; title: string; state: string }[])
      .map((issue) => ({ ...issue, state: issue.state.toLowerCase() })),
  );
  if (pending.length === 0) {
    if (existing?.state === "open") await execGh(["issue", "close", String(existing.number)]);
    console.log(existing ? `Nothing queued; issue #${existing.number} is closed.` : "Nothing queued; no issue exists.");
    return;
  }
  const body = formatBackportQueuedIssueBody(pending);
  if (existing) {
    await execGh(["issue", "edit", String(existing.number), "--body", body]);
    if (existing.state === "closed") await execGh(["issue", "reopen", String(existing.number)]);
    console.log(`Updated queued backport issue #${existing.number} (${pending.length} waiting).`);
  } else {
    const created = await execGh(["issue", "create", "--title", BACKPORT_QUEUED_ISSUE_TITLE, "--body", body]);
    console.log(`Opened queued backport issue: ${created}`);
  }
}

async function runLocalMode(prNumber: number, agentTrailer: string): Promise<void> {
  const cwd = process.cwd();
  const invocation = `bun run release:backport ${prNumber} --agent "${agentTrailer}"`;
  const pr = JSON.parse(
    await execGh(["pr", "view", String(prNumber), "--json", "number,title,mergeCommit,mergedAt,labels"]),
  ) as {
    number: number;
    title: string;
    mergeCommit: { oid?: string } | null;
    mergedAt: string | null;
    labels: { name: string }[];
  };
  const labelNames = pr.labels.map((label) => label.name);
  if (!labelNames.includes("backport")) {
    console.log(`PR #${prNumber} does not carry the backport label; nothing to do.`);
    return;
  }
  assert(pr.mergedAt && pr.mergeCommit?.oid && /^[0-9a-f]{40}$/.test(pr.mergeCommit.oid), `PR #${prNumber} is not merged or has no merge commit SHA`);
  const commitSha = pr.mergeCommit.oid;
  const prTitle = pr.title;

  const dirty = await mustGit(cwd, ["status", "--porcelain"]);
  if (dirty) {
    throw new Error("Working tree is not clean; commit or stash changes before running release:backport.");
  }

  await mustGit(cwd, ["fetch", "origin", "main", "next", "--tags"]);
  await execGit(cwd, ["fetch", "origin", "refs/heads/release/*:refs/remotes/origin/release/*"]);

  const openPrs = JSON.parse(
    await execGh(["pr", "list", "--base", "main", "--state", "open", "--json", "number,headRefName,body"]),
  ) as { number: number; headRefName: string; body: string }[];
  const openReleasePrs = openPrs.filter((item) => RELEASE_BRANCH_PATTERN.test(item.headRefName));
  const openReleaseBranches = openReleasePrs.map((item) => item.headRefName);

  const precheck = await evaluateLocalBackportPrecheck({
    cwd,
    remote: "origin",
    mainRef: "origin/main",
    commitSha,
    prNumber,
    prTitle,
    labels: labelNames,
    openReleaseBranches,
  });
  if (precheck.action === "skip") {
    console.log(precheck.message);
    return;
  }

  const tagOutput = await mustGit(cwd, ["tag", "--list", "v*"]);
  const predicted = nextPatchVersion(tagOutput ? tagOutput.split("\n") : [], openReleaseBranches);
  const existingPr = openReleasePrs.find((item) => item.headRefName === predicted.branch);

  const result = await inBackportWorktree(cwd, "origin/main", receiving => runBackportInRepo({
    cwd: receiving,
    remote: "origin",
    mainRef: "origin/main",
    commitSha,
    prNumber,
    prTitle,
    openReleaseBranches,
    existingPrBody: existingPr?.body,
    push: true,
    detached: true,
    regenerate: async (repoCwd, generated) => {
      await execCommand(repoCwd, ["bun", "install", "--frozen-lockfile"]);
      await regenerateBackportArtifacts(repoCwd, generated, agentTrailer);
    },
    prepare: async (repoCwd, version) => {
      await execCommand(repoCwd, [
        "bun",
        "run",
        "release:prepare",
        "--version",
        version,
        "--trailer",
        agentTrailer,
      ]);
      const baseTag = await latestReleaseTag(repoCwd, "origin/main");
      const sizeLine = await refreshReleaseSize({
        root: repoCwd,
        mode: "line",
        baseRef: baseTag ?? "origin/main",
        baseLabel: baseTag ?? "previous release",
      });
      return { sizeLine };
    },
    verify: verifyBackportRelease,
  }));

  if (result.status !== "ok") {
    await execGh(["pr", "comment", String(prNumber), "--body", result.comment]);
    await execGh([
      "issue",
      "create",
      "--title",
      result.issue.title,
      "--body",
      result.issue.body,
      "--label",
      result.issue.labels.join(","),
    ]);
    console.error(formatOneLineFailure(result.detail, invocation));
    process.exit(1);
  }

  let releasePrNumber: number | null;
  if (existingPr) {
    await execGh(["pr", "edit", String(existingPr.number), "--body", result.prBody]);
    console.log(`Updated release PR #${existingPr.number} (${result.branch}) at ${result.headSha}`);
    releasePrNumber = existingPr.number;
  } else {
    const url = await execGh([
      "pr",
      "create",
      "--base",
      "main",
      "--head",
      result.branch,
      "--title",
      result.prTitle,
      "--body",
      result.prBody,
      "--label",
      result.prLabels.join(","),
    ]);
    console.log(`Opened release PR ${url} (${result.branch}) at ${result.headSha}`);
    releasePrNumber = prNumberFromUrl(url);
  }
  await dispatchCiForReleaseBranch(result.branch, releasePrNumber);
  console.log(`Dispatched ci.yml on ${result.branch}`);
}

async function main(): Promise<void> {
  const cli = parseBackportCliArgs(process.argv.slice(2));
  if (cli.mode === "check") {
    await runCheckMode();
  } else if (cli.mode === "queued-issue") {
    await runQueuedIssueMode();
  } else {
    await runLocalMode(cli.prNumber, cli.agentTrailer);
  }
}

if (import.meta.main) {
  main().catch((error) => {
    const raw = error instanceof Error ? error.message : String(error);
    const command = `bun scripts/release/backport.ts ${process.argv.slice(2).join(" ")}`.trim();
    console.error(formatOneLineFailure(raw, command));
    process.exit(1);
  });
}
