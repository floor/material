#!/usr/bin/env bun
/**
 * Automated patch backport from `next` into `release/X.Y.N` (targeting `main`).
 *
 * When a merged PR into `next` carries the `backport` label:
 *   1. Find an open `release/X.Y.N` branch for the active minor line, or create
 *      the next patch branch from `main` (N = latest `vX.Y.*` patch + 1).
 *   2. Cherry-pick the merged PR with `git cherry-pick -x` (`-m 1` for merge commits).
 *   3. Run `release:prepare --version X.Y.N` to assemble version + CHANGELOG from
 *      only the cherry-picked `.changes/` fragments.
 *   4. Push the release branch and open/update the release PR into `main`
 *      labelled `release` and `full-ci`.
 *   5. On conflict or prepare failure: do not push; comment on the merged PR
 *      and open an issue labelled `backport` + `bug`.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { releaseCommitSubject } from "../release-prepare";
import { dispatchCiForReleaseBranch, prNumberFromUrl } from "./dispatch-ci";
import { latestReleaseTag, refreshReleaseSize } from "./release-size";
import { publishSignedBranchForWorkflow, type PublishSignedBranch } from "./signed-commits";

const STABLE_TAG_PATTERN = /^v(\d+)\.(\d+)\.(\d+)$/;
const RELEASE_BRANCH_PATTERN = /^release\/(\d+)\.(\d+)\.(\d+)$/;
const MATRIX_COMPONENT_PATTERN = /^conformance\/matrix\/(?!index\.json$)([^/]+)\.json$/;
const SASS_BASELINE_PATH = "scripts/fixtures/sass-config-baseline.json";
const STYLESHEET_SNAPSHOT_PATH = "test/styles/full-stylesheet.snapshot.json";
const GENERATED_BACKPORT_FILES = new Set([
  SASS_BASELINE_PATH,
  STYLESHEET_SNAPSHOT_PATH,
]);

/**
 * Generated files that two backported fixes commonly touch together and that
 * can be safely regenerated from the combined source tree after cherry-picking.
 */
export function isRegenerableGeneratedFile(file: string): boolean {
  return GENERATED_BACKPORT_FILES.has(file) || MATRIX_COMPONENT_PATTERN.test(file);
}

/** Extract stale component ids from `checkMatrixProvenance`'s failure reason. */
export function parseStaleMatrixComponents(reason: string): string[] {
  const match = /^measurement inputs changed for: (.+)$/.exec(reason.trim());
  if (!match) return [];
  return match[1]!
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

/** Regenerate `test/styles/full-stylesheet.snapshot.json` from `src/styles/main.scss`. */
export async function regenerateStylesheetSnapshot(cwd: string): Promise<void> {
  const sass = await import("sass");
  const css = sass.compileString('@use "main";', {
    loadPaths: [join(cwd, "src/styles")],
    style: "compressed",
    logger: sass.Logger.silent,
  }).css;
  const without = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const properties = [...new Set([...without.matchAll(/(--[A-Za-z_][\w-]*)\s*:/g)].map((match) => match[1]!))].sort();
  const selectors: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < without.length; i++) {
    const ch = without[i];
    if (ch === "{") {
      if (depth === 0) {
        const prelude = without.slice(start, i).trim();
        if (prelude) selectors.push(prelude);
      }
      depth++;
      start = i + 1;
    } else if (ch === "}") {
      depth--;
      if (depth < 0) depth = 0;
      start = i + 1;
    }
  }
  const snapshot = { selectors: [...new Set(selectors)].sort(), properties };
  await writeFile(join(cwd, STYLESHEET_SNAPSHOT_PATH), `${JSON.stringify(snapshot, null, 2)}\n`);
}

/**
 * Recompute every non-`main` `sources.*` digest in `sass-config-baseline.json`
 * (`elements`, `themes/*`) using the same expanded Sass compile that
 * `test/styles/sass-config.test.ts` checks. `sources.main` is owned by
 * `pins:update --combined`.
 */
export async function regenerateSassSourceDigests(cwd: string): Promise<boolean> {
  const baselinePath = join(cwd, SASS_BASELINE_PATH);
  const baseline = JSON.parse(await readFile(baselinePath, "utf8")) as {
    sources?: Record<string, string>;
    [key: string]: unknown;
  };
  if (!baseline.sources) return false;
  const sass = await import("sass");
  let changed = false;
  for (const [entry, digest] of Object.entries(baseline.sources)) {
    if (entry === "main") continue;
    const css = sass.compileString(`@use "${entry}";`, {
      loadPaths: [join(cwd, "src/styles")],
      style: "expanded",
      logger: sass.Logger.silent,
    }).css;
    const measured = createHash("sha256").update(css).digest("hex");
    if (measured !== digest) {
      baseline.sources[entry] = measured;
      changed = true;
    }
  }
  if (changed) {
    await writeFile(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
  }
  return changed;
}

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
  readonly regenerate?: (cwd: string, conflictedGenerated: readonly string[]) => Promise<void>;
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
      await mustGit(cwd, ["checkout", "-B", target.branch, expectedRemoteHead]);
    } else {
      await mustGit(cwd, ["checkout", target.branch]);
    }
    const headSubject = await mustGit(cwd, ["log", "-1", "--format=%s"]);
    if (headSubject === releaseCommitSubject(target.version)) {
      await mustGit(cwd, ["reset", "--hard", "HEAD~1"]);
      strippedPriorPrepare = true;
    }
    baseSha = await mustGit(cwd, ["rev-parse", "HEAD"]);
  } else {
    await mustGit(cwd, ["checkout", "-B", target.branch, mainRef]);
    baseSha = await mustGit(cwd, ["rev-parse", mainRef]);
  }

  const parentsLine = await mustGit(cwd, ["rev-list", "--parents", "-n", "1", commitSha]);
  const parents = parentsLine.split(" ").slice(1);
  const cherryArgs = parents.length > 1
    ? ["cherry-pick", "-x", "-m", "1", commitSha]
    : ["cherry-pick", "-x", commitSha];

  let conflictedGenerated: string[] = [];
  const pick = await execGit(cwd, cherryArgs);
  if (pick.code !== 0) {
    const unmergedRes = await execGit(cwd, ["diff", "--name-only", "--diff-filter=U"]);
    const unmerged = unmergedRes.stdout
      ? unmergedRes.stdout.split("\n").map((line) => line.trim()).filter(Boolean)
      : [];
    if (unmerged.length > 0 && unmerged.every(isRegenerableGeneratedFile)) {
      await mustGit(cwd, ["checkout", "--ours", "--", ...unmerged]);
      await mustGit(cwd, ["add", "--", ...unmerged]);
      const continued = await execGit(cwd, ["cherry-pick", "--continue", "--no-edit"], { GIT_EDITOR: "true" });
      if (continued.code !== 0) {
        await execGit(cwd, ["cherry-pick", "--abort"]);
        const detail = continued.stderr || continued.stdout || "cherry-pick --continue failed";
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
      conflictedGenerated = unmerged;
    } else {
      await execGit(cwd, ["cherry-pick", "--abort"]);
      const detail = pick.stderr || pick.stdout || "cherry-pick failed with conflicts";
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

  let sizeLine: string | undefined;
  try {
    if (regenerate) await regenerate(cwd, conflictedGenerated);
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
  conflictedGenerated: readonly string[],
): Promise<void> {
  await execCommand(cwd, ["bun", "run", "build"]);
  await execCommand(cwd, ["bun", "run", "pins:update"]);
  await execCommand(cwd, ["bun", "run", "pins:update", "--combined"]);
  if (await Bun.file(join(cwd, SASS_BASELINE_PATH)).exists()) {
    await regenerateSassSourceDigests(cwd);
  }
  if (await Bun.file(join(cwd, STYLESHEET_SNAPSHOT_PATH)).exists()) {
    await regenerateStylesheetSnapshot(cwd);
  }

  const matrixComponents = new Set<string>();
  for (const file of conflictedGenerated) {
    const match = MATRIX_COMPONENT_PATTERN.exec(file);
    if (match) matrixComponents.add(match[1]!);
  }
  const { checkMatrixProvenance, provenanceFailure } = await import("../check-matrix-provenance");
  const provenance = await checkMatrixProvenance(cwd);
  if (provenance.ok === false) {
    for (const id of parseStaleMatrixComponents(provenance.reason)) {
      matrixComponents.add(id);
    }
  }
  if (matrixComponents.size > 0) {
    const list = [...matrixComponents].sort((a, b) => a.localeCompare(b, "en")).join(",");
    await execCommand(cwd, ["bun", "run", "conformance", "--matrix", `--components=${list}`]);
  }
  const verified = await checkMatrixProvenance(cwd);
  if (verified.ok === false) {
    throw new Error(provenanceFailure(verified.reason));
  }

  const changedRaw = await mustGit(cwd, ["diff", "--name-only"]);
  const changed = changedRaw
    ? changedRaw.split("\n").map((line) => line.trim()).filter((file) => file && isRegenerableGeneratedFile(file))
    : [];
  if (changed.length > 0) {
    await mustGit(cwd, ["add", "--", ...changed]);
    await mustGit(cwd, [
      "commit",
      "-m",
      "chore(conformance): refresh generated files after backport",
      "-m",
      "Agent: GitHub Actions · backport",
    ]);
  }
}

async function verifyBackportRelease(cwd: string): Promise<void> {
  await execCommand(cwd, ["bun", "run", "pins:check"]);
  await execCommand(cwd, ["bun", "run", "combined-stylesheet-pins:check"]);
  await execCommand(cwd, ["bun", "test", "test/styles/sass-config.test.ts"]);
  await execCommand(cwd, ["bun", "test", "test/styles/typography-stylesheet.test.ts"]);
  await execCommand(cwd, ["bun", "run", "matrix:provenance"]);
}

async function main(): Promise<void> {
  const prNumber = Number(process.env.PR_NUMBER);
  const prTitle = process.env.PR_TITLE ?? "";
  const commitSha = process.env.MERGE_COMMIT_SHA ?? "";
  assert(Number.isSafeInteger(prNumber) && prNumber > 0, "PR_NUMBER must be a positive integer");
  assert(/^[0-9a-f]{40}$/.test(commitSha), "MERGE_COMMIT_SHA must be a 40-char SHA");

  const openPrs = JSON.parse(
    await execGh(["pr", "list", "--base", "main", "--state", "open", "--json", "number,headRefName,body"]),
  ) as { number: number; headRefName: string; body: string }[];
  const openReleasePrs = openPrs.filter((pr) => RELEASE_BRANCH_PATTERN.test(pr.headRefName));
  const openReleaseBranches = openReleasePrs.map((pr) => pr.headRefName);
  const tagOutput = await mustGit(process.cwd(), ["tag", "--list", "v*"]);
  const predicted = nextPatchVersion(tagOutput ? tagOutput.split("\n") : [], openReleaseBranches);
  const existingPr = openReleasePrs.find((pr) => pr.headRefName === predicted.branch);

  const result = await runBackportInRepo({
    cwd: process.cwd(),
    remote: "origin",
    mainRef: "origin/main",
    commitSha,
    prNumber,
    prTitle,
    openReleaseBranches,
    existingPrBody: existingPr?.body,
    push: true,
    publishSignedBranch: publishSignedBranchForWorkflow,
    regenerate: regenerateBackportArtifacts,
    prepare: async (cwd, version) => {
      await execCommand(cwd, [
        "bun",
        "run",
        "release:prepare",
        "--version",
        version,
        "--trailer",
        "Agent: GitHub Actions · backport",
      ]);
      const baseTag = await latestReleaseTag(cwd, "origin/main");
      const sizeLine = await refreshReleaseSize({
        root: cwd,
        mode: "line",
        baseRef: baseTag ?? "origin/main",
        baseLabel: baseTag ?? "previous release",
      });
      return { sizeLine };
    },
    verify: verifyBackportRelease,
  });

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
    console.error(`Backport failed (${result.kind}): ${result.detail}`);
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

if (import.meta.main) await main();
