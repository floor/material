#!/usr/bin/env bun
/**
 * Verify and automatically merge a `forward-merge/vX.Y.Z` PR into `next`.
 *
 * Always runs from `next`'s own workflow file (`.github/workflows/forward-merge-auto-merge.yml`)
 * with a full checkout and install. It:
 *   1. Waits for `ci.yml` at the exact PR head (`ci-ok` + required job families green).
 *   2. Verifies PR opener (`github-actions[bot]`), GitHub-signed commit (`verified=true`),
 *      parent 2 == tag `vX.Y.Z` commit AND on `main`, parent 1 == `next` tip (rebuilding
 *      if `next` moved), and exact byte-for-byte tree reproduction via `forward-merge.ts`.
 *   3. Publishes the `merge-evidence` commit status itself (`success` or `failure`).
 *   4. Merges through the pull request (`gh pr merge --merge --match-head-commit <head>`),
 *      never by a direct push.
 *   5. Verifies after the merge that `next`'s new merge commit has `parents[0] == expectedNext`
 *      and `tree == headTree`.
 *   6. Dispatches `ci.yml` on `next` so `next-preview.ts` sees a green run at `next`'s head.
 */
import assert from "node:assert/strict";
import { checkRequiredJobs, type JobSummary } from "../main-ci-proof";
import { dispatchCiForReleaseBranch } from "./dispatch-ci";
import { reproduceForwardMergeTreeInRepo, runForwardMergeInRepo } from "./forward-merge";
import { publishSignedBranchForWorkflow } from "./signed-commits";

const RELEASE_BOT_LOGIN = "github-actions[bot]";
const FORWARD_MERGE_BRANCH = /^forward-merge\/v(\d+\.\d+\.\d+)$/;

export interface ForwardMergePrInfo {
  readonly number: number;
  readonly state: string;
  readonly baseRef: string;
  readonly headRef: string;
  readonly headSha: string;
  readonly treeSha: string;
  readonly userLogin: string;
  readonly authorLogin: string;
  readonly verified: boolean;
  readonly signature: string;
  readonly parents: readonly string[];
}

export interface NextTipCommit {
  readonly sha: string;
  readonly treeSha: string;
  readonly parents: readonly string[];
}

export interface AutoMergeOptions {
  readonly version: string;
  readonly prNumber: number;
  readonly maxRebuilds?: number;
  readonly deadlineMs?: number;
  readonly headSyncTimeoutMs?: number;
  readonly headSyncPollMs?: number;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly redactTokens?: readonly string[];
}

export type CheckWaitResult =
  | { readonly ok: true; readonly runId?: number }
  | { readonly ok: false; readonly staleNext: string }
  | { readonly ok: false; readonly reason: string };

export type RebuildResult =
  | { readonly ok: true; readonly headSha: string; readonly nextParent: string }
  | { readonly ok: false; readonly reason: string };

export interface AutoMergeDeps {
  readonly readPr: (prNumber: number) => Promise<ForwardMergePrInfo>;
  readonly readNextTip: () => Promise<string>;
  readonly readPrMergeCommit: (prNumber: number) => Promise<NextTipCommit | null>;
  readonly readTagCommit: (tag: string) => Promise<string | null>;
  readonly isAncestorOfMain: (sha: string) => Promise<boolean>;
  readonly waitForCi: (pr: ForwardMergePrInfo, deadlineEpoch: number) => Promise<CheckWaitResult>;
  readonly checkChangelog: (pr: ForwardMergePrInfo, baseSha: string) => Promise<ChangelogCheckResult>;
  readonly reproduceTree: (params: {
    version: string;
    baseParent: string;
    mainParent: string;
  }) => Promise<{ ok: true; tree: string } | { ok: false; reason: string }>;
  readonly setMergeEvidenceStatus: (headSha: string, state: "success" | "failure", description: string) => Promise<void>;
  readonly rebuildAndDispatch: (pr: ForwardMergePrInfo, version: string) => Promise<RebuildResult>;
  readonly checkoutSha?: string;
  readonly restartOnFreshCheckout?: (params: {
    version: string;
    prNumber: number;
    nextTip: string;
    rebuilds: number;
  }) => Promise<void>;
  readonly mergePr: (prNumber: number, headSha: string) => Promise<void>;
  readonly dispatchNextCi: () => Promise<void>;
  readonly dispatchNextConformanceExport: () => Promise<void>;
  readonly openIssue: (title: string, body: string) => Promise<void>;
}

export type AutoMergeResult =
  | { readonly ok: true; readonly mergedHeadSha: string; readonly rebuilds: number }
  | { readonly ok: true; readonly restarted: true; readonly nextTip: string; readonly rebuilds: number }
  | { readonly ok: false; readonly reason: string };

const DEFAULT_DEADLINE_MS = 55 * 60 * 1000;
const DEFAULT_HEAD_SYNC_TIMEOUT_MS = 30_000;
const DEFAULT_HEAD_SYNC_POLL_MS = 2_000;
const DEFAULT_CI_POLL_MS = 15_000;
const DEFAULT_CI_ATTEMPT_MS = 45 * 60 * 1000;

export interface CiRunSummary {
  readonly id: number;
  readonly event: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly head_branch: string;
  readonly head_sha: string;
}

export type ChangelogCheckResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

export interface ChangelogRunResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Environment that makes changelog:check evaluate the PR base and head like its pull_request CI job. */
export function changelogCheckEnvironment(pr: ForwardMergePrInfo, baseSha: string): Record<string, string> {
  return {
    GITHUB_EVENT_NAME: "pull_request",
    GITHUB_HEAD_REF: pr.headRef,
    CHANGELOG_BASE: baseSha,
    CHANGELOG_BASE_REF: "next",
    CHANGELOG_HEAD: pr.headSha,
    // A forward-merge PR cannot carry Merge-resolution: hand-resolution declarations.
    CHANGELOG_PR_BODY: "",
  };
}

/** The child environment for changelog:check, with its own values overriding the parent's. */
export function changelogCheckProcessEnvironment(
  pr: ForwardMergePrInfo,
  baseSha: string,
  inherited: Record<string, string | undefined> = process.env,
): Record<string, string | undefined> {
  return { ...inherited, ...changelogCheckEnvironment(pr, baseSha) };
}

export async function checkForwardMergeChangelog(
  pr: ForwardMergePrInfo,
  baseSha: string,
  run: (env: Record<string, string>) => Promise<ChangelogRunResult>,
): Promise<ChangelogCheckResult> {
  const result = await run(changelogCheckEnvironment(pr, baseSha));
  if (result.code === 0) return { ok: true };
  const output = `${result.stderr}${result.stdout}`.trim();
  return { ok: false, reason: output || `changelog:check exited ${result.code}` };
}

export interface WaitForCiDeps {
  readonly repo: string;
  readonly api: (path: string) => Promise<unknown>;
  readonly expectedNextTip?: string;
  readonly readNextTip?: () => Promise<string>;
  readonly pollMs?: number;
  readonly attemptMs?: number;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}

/** A pull_request run GitHub holds for approval (for example a bot-opened PR's run with no jobs). */
export function isHeldCiRun(run: CiRunSummary): boolean {
  return run.event === "pull_request" && run.status === "completed" && run.conclusion === "action_required";
}

/** Waits for the CI run testing this PR head and checks its required jobs. */
export async function waitForCiAtHead(
  pr: ForwardMergePrInfo,
  deadlineEpoch: number,
  deps: WaitForCiDeps,
): Promise<CheckWaitResult> {
  const now = deps.now ?? Date.now;
  const sleepFn = deps.sleep ?? sleep;
  const pollMs = deps.pollMs ?? DEFAULT_CI_POLL_MS;
  const perAttemptDeadline = now() + (deps.attemptMs ?? DEFAULT_CI_ATTEMPT_MS);
  const effectiveDeadline = Math.min(perAttemptDeadline, deadlineEpoch);
  let heldRuns: CiRunSummary[] = [];
  while (now() < effectiveDeadline) {
    if (deps.readNextTip && deps.expectedNextTip) {
      const liveNext = await deps.readNextTip();
      if (liveNext !== deps.expectedNextTip) {
        return { ok: false, staleNext: liveNext };
      }
    }
    const runsData = await deps.api(
      `repos/${deps.repo}/actions/workflows/ci.yml/runs?head_sha=${pr.headSha}&per_page=10`,
    ) as { workflow_runs?: CiRunSummary[] };
    const matching = (runsData.workflow_runs ?? []).filter(
      (r) => r.head_branch === pr.headRef && r.head_sha === pr.headSha,
    );
    heldRuns = matching.filter(isHeldCiRun);
    const ciRun = matching.find((r) => !isHeldCiRun(r));
    if (ciRun?.status === "completed") {
      if (ciRun.conclusion !== "success") {
        return { ok: false, reason: `CI run ${ciRun.id} completed with ${ciRun.conclusion}` };
      }
      const jobsData = await deps.api(
        `repos/${deps.repo}/actions/runs/${ciRun.id}/jobs?per_page=100`,
      ) as { jobs?: JobSummary[] };
      const jobs = jobsData.jobs ?? [];
      const ciOk = jobs.find((j) => j.name === "ci-ok");
      const bad = checkRequiredJobs(jobs);
      if (ciOk?.conclusion !== "success") {
        return { ok: false, reason: `CI run ${ciRun.id} ci-ok is ${ciOk?.conclusion ?? "missing"}` };
      }
      if (bad.length > 0) {
        return { ok: false, reason: `CI run ${ciRun.id} failed required jobs: ${bad.join("; ")}` };
      }
      return { ok: true, runId: ciRun.id };
    }
    const remaining = effectiveDeadline - now();
    if (remaining <= 0) break;
    await sleepFn(Math.min(pollMs, remaining));
  }
  const heldNote = heldRuns.length > 0
    ? `; only held CI runs (action_required): ${heldRuns.map((run) => run.id).join(", ")}`
    : "";
  return {
    ok: false,
    reason:
      now() >= deadlineEpoch
        ? `overall auto-merge deadline exceeded while waiting for CI at ${pr.headSha}${heldNote}`
        : `timed out waiting for CI at ${pr.headSha}${heldNote}`,
  };
}

export function redactSecrets(text: string, extraSecrets: readonly string[] = []): string {
  const secrets = [
    process.env.GH_TOKEN ?? "",
    process.env.GITHUB_TOKEN ?? "",
    ...extraSecrets,
  ].filter((s) => s.length > 0);
  let out = text;
  for (const secret of secrets) {
    out = out.split(secret).join("[REDACTED]");
  }
  return out;
}

function clipStatus(text: string): string {
  return text.length <= 140 ? text : `${text.slice(0, 137).trimEnd()}...`;
}

export async function runForwardMergeAutoMerge(
  options: AutoMergeOptions,
  deps: AutoMergeDeps,
): Promise<AutoMergeResult> {
  const { version, prNumber } = options;
  const maxRebuilds = options.maxRebuilds ?? 2;
  const deadlineMs = options.deadlineMs ?? DEFAULT_DEADLINE_MS;
  const headSyncTimeoutMs = options.headSyncTimeoutMs ?? DEFAULT_HEAD_SYNC_TIMEOUT_MS;
  const headSyncPollMs = options.headSyncPollMs ?? DEFAULT_HEAD_SYNC_POLL_MS;
  const now = options.now ?? (() => Date.now());
  const sleepFn = options.sleep ?? sleep;
  const redactTokens = options.redactTokens ?? [];
  const deadlineEpoch = now() + deadlineMs;
  const expectedBranch = `forward-merge/v${version}`;
  const expectedTag = `v${version}`;
  let rebuilds = 0;
  let lastHeadSha: string | undefined;
  let merged = false;
  let dispatchedNextCi = false;
  let dispatchedConformanceExport = false;
  let prefetchedPr: ForwardMergePrInfo | undefined;

  const dispatchPostMergeWorkflows = async (): Promise<string[]> => {
    const errors: string[] = [];
    if (!dispatchedNextCi) {
      dispatchedNextCi = true;
      try {
        await deps.dispatchNextCi();
      } catch (err) {
        errors.push(`ci.yml: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (!dispatchedConformanceExport) {
      dispatchedConformanceExport = true;
      try {
        await deps.dispatchNextConformanceExport();
      } catch (err) {
        errors.push(`conformance-export.yml: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return errors;
  };

  const failLoudly = async (rawReason: string, headSha?: string): Promise<AutoMergeResult> => {
    const reason = redactSecrets(rawReason, redactTokens);
    if (headSha) {
      try {
        await deps.setMergeEvidenceStatus(headSha, "failure", clipStatus(reason));
      } catch {
        // Still open the issue and fail the run even if status write fails.
      }
    }
    const title = `Forward-merge auto-merge failed: v${version} -> next (PR #${prNumber})`;
    const body = redactSecrets(
      [
        `Automatic merge of forward-merge PR #${prNumber} (\`${expectedBranch}\`) into \`next\` was refused.`,
        "",
        "```text",
        reason.trim(),
        "```",
        "",
        "Inspect the PR checks and merge or rebuild once resolved.",
      ].join("\n"),
      redactTokens,
    );
    await deps.openIssue(title, body);
    return { ok: false, reason };
  };

  try {
    for (;;) {
      if (now() >= deadlineEpoch) {
        return await failLoudly(`overall auto-merge deadline (${deadlineMs} ms) exceeded before merge`, lastHeadSha);
      }

      const pr = prefetchedPr ?? (await deps.readPr(prNumber));
      prefetchedPr = undefined;
      lastHeadSha = pr.headSha;

      if (pr.state.toLowerCase() !== "open") {
        return await failLoudly(`PR #${prNumber} is ${pr.state}, not open`);
      }
      if (pr.baseRef !== "next") {
        return await failLoudly(`PR #${prNumber} targets ${pr.baseRef}, expected next`, pr.headSha);
      }
      if (pr.headRef !== expectedBranch || !FORWARD_MERGE_BRANCH.test(pr.headRef)) {
        return await failLoudly(`PR #${prNumber} head branch ${pr.headRef} does not match ${expectedBranch}`, pr.headSha);
      }
      if (pr.userLogin !== RELEASE_BOT_LOGIN) {
        return await failLoudly(`PR #${prNumber} was opened by ${pr.userLogin}, not ${RELEASE_BOT_LOGIN}`, pr.headSha);
      }
      if (pr.authorLogin !== RELEASE_BOT_LOGIN || !pr.verified || !pr.signature.trim()) {
        return await failLoudly(`PR #${prNumber} head ${pr.headSha} is not a GitHub-verified ${RELEASE_BOT_LOGIN} commit`, pr.headSha);
      }
      if (pr.parents.length !== 2) {
        return await failLoudly(`PR #${prNumber} head ${pr.headSha} has ${pr.parents.length} parent(s), expected a 2-parent merge commit`, pr.headSha);
      }

      const [baseParent, mainParent] = [pr.parents[0]!, pr.parents[1]!];

      // Security: parent 2 must be the exact commit of tag vX.Y.Z and must be on main.
      const tagCommit = await deps.readTagCommit(expectedTag);
      if (!tagCommit) {
        return await failLoudly(`tag ${expectedTag} could not be resolved to a commit`, pr.headSha);
      }
      if (mainParent !== tagCommit) {
        return await failLoudly(`parent 2 (${mainParent}) is not tag ${expectedTag} commit (${tagCommit})`, pr.headSha);
      }
      const onMain = await deps.isAncestorOfMain(mainParent);
      if (!onMain) {
        return await failLoudly(`parent 2 (${mainParent}, tag ${expectedTag}) is not an ancestor of main`, pr.headSha);
      }

      const handleNextMoved = async (
        pr: ForwardMergePrInfo,
        baseParent: string,
        currentNext: string,
      ): Promise<AutoMergeResult | null> => {
        if (deps.restartOnFreshCheckout && deps.checkoutSha && deps.checkoutSha !== currentNext) {
          await deps.restartOnFreshCheckout({ version, prNumber, nextTip: currentNext, rebuilds });
          return { ok: true, restarted: true, nextTip: currentNext, rebuilds };
        }
        if (rebuilds >= maxRebuilds) {
          return await failLoudly(
            `next moved from ${baseParent} to ${currentNext} after ${rebuilds} rebuild(s); giving up without merging`,
            pr.headSha,
          );
        }
        rebuilds += 1;
        const rebuilt = await deps.rebuildAndDispatch(pr, version);
        if (rebuilt.ok === false) {
          return await failLoudly(`rebuild after next moved to ${currentNext} failed: ${"reason" in rebuilt ? rebuilt.reason : "unknown"}`, pr.headSha);
        }
        // Wait briefly for the PR object to show the newly pushed head before re-entering the loop.
        const syncDeadline = Math.min(now() + headSyncTimeoutMs, deadlineEpoch);
        let syncedPr: ForwardMergePrInfo | undefined;
        while (now() < syncDeadline) {
          const candidate = await deps.readPr(prNumber);
          if (candidate.headSha === rebuilt.headSha) {
            syncedPr = candidate;
            break;
          }
          const remaining = syncDeadline - now();
          if (remaining <= 0) break;
          await sleepFn(Math.min(headSyncPollMs, remaining));
        }
        if (!syncedPr) {
          const hitOverall = now() >= deadlineEpoch;
          return await failLoudly(
            hitOverall
              ? `overall auto-merge deadline (${deadlineMs} ms) exceeded while waiting for PR #${prNumber} to show rebuilt head ${rebuilt.headSha}`
              : `PR #${prNumber} did not update to rebuilt head ${rebuilt.headSha} within ${headSyncTimeoutMs} ms`,
            pr.headSha,
          );
        }
        prefetchedPr = syncedPr;
        return null;
      };

      // Wait for CI at this exact head (never waits on merge-evidence), bounded by overall deadline.
      // If next moves while polling CI, stop waiting immediately and rebuild/restart.
      const ci = await deps.waitForCi(pr, deadlineEpoch);
      if (ci.ok === false) {
        if ("staleNext" in ci) {
          const outcome = await handleNextMoved(pr, baseParent, ci.staleNext);
          if (outcome) return outcome;
          continue;
        }
        return await failLoudly(`CI failed at ${pr.headSha}: ${"reason" in ci ? ci.reason : "unknown"}`, pr.headSha);
      }
      if (now() >= deadlineEpoch) {
        return await failLoudly(`overall auto-merge deadline (${deadlineMs} ms) exceeded after CI at ${pr.headSha}`, pr.headSha);
      }

      // Parent 1 must equal next's current tip; if next moved, rebuild and re-check.
      const currentNext = await deps.readNextTip();
      if (currentNext !== baseParent) {
        const failed = await handleNextMoved(pr, baseParent, currentNext);
        if (failed) return failed;
        continue;
      }

      // Reproduce the forward-merge tree from the exact two verified parents.
      const reproduced = await deps.reproduceTree({ version, baseParent, mainParent });
      if (reproduced.ok === false) {
        return await failLoudly(`forward-merge tree could not be reproduced: ${"reason" in reproduced ? reproduced.reason : "unknown"}`, pr.headSha);
      }
      if (!("tree" in reproduced) || reproduced.tree !== pr.treeSha) {
        return await failLoudly(
          `forward-merge tree mismatch: expected ${"tree" in reproduced ? reproduced.tree : "none"}, got ${pr.treeSha}`,
          pr.headSha,
        );
      }

      const changelog = await deps.checkChangelog(pr, baseParent);
      if (changelog.ok === false) {
        return await failLoudly(`changelog:check failed at ${pr.headSha}: ${changelog.reason}`, pr.headSha);
      }

      if (now() >= deadlineEpoch) {
        return await failLoudly(`overall auto-merge deadline (${deadlineMs} ms) exceeded before merge`, pr.headSha);
      }

      // Re-check next's tip directly before merging so we do not merge onto a stale base.
      const latestNext = await deps.readNextTip();
      if (latestNext !== baseParent) {
        const failed = await handleNextMoved(pr, baseParent, latestNext);
        if (failed) return failed;
        continue;
      }

      // Publish merge-evidence: success, then merge through the pull request.
      await deps.setMergeEvidenceStatus(pr.headSha, "success", "Verified forward-merge bot commit and reproduced tree");
      await deps.mergePr(pr.number, pr.headSha);

      // Post-merge verification: require merged === true from the PR API first, then read merge_commit_sha.
      const afterMerge = await deps.readPrMergeCommit(pr.number);
      if (!afterMerge) {
        return await failLoudly(
          `post-merge check failed: PR #${prNumber} is not marked merged with a merge_commit_sha after merge`,
          pr.headSha,
        );
      }
      merged = true;

      // Always start CI and conformance-export on next after a merge happened, even if post-merge verification finds a difference.
      const dispatchErrors = await dispatchPostMergeWorkflows();

      if (afterMerge.parents[0] !== baseParent) {
        return await failLoudly(
          `post-merge check failed: merge commit ${afterMerge.sha} parent 1 is ${afterMerge.parents[0] ?? "none"}, expected ${baseParent}`,
        );
      }
      if (afterMerge.treeSha !== pr.treeSha) {
        return await failLoudly(
          `post-merge check failed: merge commit ${afterMerge.sha} tree ${afterMerge.treeSha} differs from PR head tree ${pr.treeSha}`,
        );
      }
      if (dispatchErrors.length > 0) {
        return await failLoudly(`post-merge workflow dispatch on next failed: ${dispatchErrors.join("; ")}`);
      }

      return { ok: true, mergedHeadSha: pr.headSha, rebuilds };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (merged) {
      await dispatchPostMergeWorkflows();
    }
    return await failLoudly(
      merged ? `post-merge error: ${msg}` : `unexpected error: ${msg}`,
      merged ? undefined : lastHeadSha,
    );
  }
}

async function execCmd(cmd: readonly string[], cwd = process.cwd()): Promise<string> {
  const proc = Bun.spawn([...cmd], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`${cmd.join(" ")} failed (${code}): ${stderr || stdout}`);
  return stdout.trim();
}

async function execCode(cmd: readonly string[], cwd = process.cwd()): Promise<number> {
  const proc = Bun.spawn([...cmd], { cwd, stdout: "pipe", stderr: "pipe" });
  return await proc.exited;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const version = process.env.RELEASE_VERSION ?? "";
  const prNumber = Number(process.env.PR_NUMBER ?? "");
  assert(/^\d+\.\d+\.\d+$/.test(version), "RELEASE_VERSION must be X.Y.Z");
  assert(Number.isSafeInteger(prNumber) && prNumber > 0, "PR_NUMBER must be a positive integer");
  const repo = process.env.GITHUB_REPOSITORY ?? "floor/material";
  const pollMs = Number(process.env.AUTO_MERGE_POLL_MS ?? "15000");

  // Fetch main, next, and tags from the public repo (no token in URL).
  await execCmd(["git", "fetch", "origin", "main", "next", "--tags"]);
  const checkoutSha = await execCmd(["git", "rev-parse", "HEAD"]);

  const deps: AutoMergeDeps = {
    ...(process.env.GITHUB_ACTIONS === "true"
      ? {
          checkoutSha,
          async restartOnFreshCheckout({ version: ver, prNumber: num }: { version: string; prNumber: number; nextTip: string; rebuilds: number }): Promise<void> {
            await execCmd([
              "gh",
              "workflow",
              "run",
              "forward-merge-auto-merge.yml",
              "--ref",
              "next",
              "-f",
              `version=${ver}`,
              "-f",
              `pr_number=${String(num)}`,
            ]);
          },
        }
      : {}),
    async readPr(num: number): Promise<ForwardMergePrInfo> {
      const pr = JSON.parse(await execCmd(["gh", "api", `repos/${repo}/pulls/${num}`])) as {
        number: number;
        state: string;
        base: { ref: string };
        head: { ref: string; sha: string };
        user: { login: string };
      };
      const commit = JSON.parse(await execCmd(["gh", "api", `repos/${repo}/commits/${pr.head.sha}`])) as {
        author?: { login?: string } | null;
        parents: Array<{ sha: string }>;
        commit: {
          tree: { sha: string };
          verification?: { verified?: boolean; signature?: string | null } | null;
        };
      };
      return {
        number: pr.number,
        state: pr.state,
        baseRef: pr.base.ref,
        headRef: pr.head.ref,
        headSha: pr.head.sha,
        treeSha: commit.commit.tree.sha,
        userLogin: pr.user?.login ?? "",
        authorLogin: commit.author?.login ?? "",
        verified: commit.commit.verification?.verified === true,
        signature: commit.commit.verification?.signature ?? "",
        parents: (commit.parents ?? []).map((p) => p.sha),
      };
    },
    async readNextTip(): Promise<string> {
      const ref = JSON.parse(await execCmd(["gh", "api", `repos/${repo}/git/ref/heads/next`])) as {
        object: { sha: string };
      };
      return ref.object.sha;
    },
    async readPrMergeCommit(num: number): Promise<NextTipCommit | null> {
      let mergeSha: string | null = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const pr = JSON.parse(await execCmd(["gh", "api", `repos/${repo}/pulls/${num}`])) as {
          merged?: boolean;
          merge_commit_sha?: string | null;
        };
        if (pr.merged === true && typeof pr.merge_commit_sha === "string" && pr.merge_commit_sha.length > 0) {
          mergeSha = pr.merge_commit_sha;
          break;
        }
        await sleep(Math.min(pollMs, 2000));
      }
      if (!mergeSha) return null;
      const commit = JSON.parse(await execCmd(["gh", "api", `repos/${repo}/git/commits/${mergeSha}`])) as {
        sha: string;
        tree: { sha: string };
        parents: Array<{ sha: string }>;
      };
      return {
        sha: commit.sha,
        treeSha: commit.tree.sha,
        parents: (commit.parents ?? []).map((p) => p.sha),
      };
    },
    async readTagCommit(tag: string): Promise<string | null> {
      try {
        return await execCmd(["git", "rev-parse", `${tag}^{commit}`]);
      } catch {
        return null;
      }
    },
    async isAncestorOfMain(sha: string): Promise<boolean> {
      return (await execCode(["git", "merge-base", "--is-ancestor", sha, "origin/main"])) === 0;
    },
    async waitForCi(pr: ForwardMergePrInfo, deadlineEpoch: number): Promise<CheckWaitResult> {
      return await waitForCiAtHead(pr, deadlineEpoch, {
        repo,
        pollMs,
        expectedNextTip: pr.parents[0],
        readNextTip: deps.readNextTip,
        api: async (path) => JSON.parse(await execCmd(["gh", "api", path])),
        sleep,
      });
    },
    async checkChangelog(pr: ForwardMergePrInfo, baseSha: string): Promise<ChangelogCheckResult> {
      await execCmd(["git", "fetch", "origin", pr.headRef]).catch(() => {});
      return await checkForwardMergeChangelog(pr, baseSha, async () => {
        const proc = Bun.spawn(["bun", "run", "changelog:check"], {
          cwd: process.cwd(),
          env: changelogCheckProcessEnvironment(pr, baseSha),
          stdout: "pipe",
          stderr: "pipe",
        });
        const [stdout, stderr, code] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ]);
        return { code, stdout, stderr };
      });
    },
    async reproduceTree({ version: ver, baseParent, mainParent }) {
      await execCmd(["git", "fetch", "origin", "main", "next", "--tags"]);
      return await reproduceForwardMergeTreeInRepo({
        cwd: process.cwd(),
        version: ver,
        baseParent,
        mainParent,
      });
    },
    async setMergeEvidenceStatus(headSha: string, state: "success" | "failure", description: string): Promise<void> {
      await execCmd([
        "gh",
        "api",
        "--method",
        "POST",
        `repos/${repo}/statuses/${headSha}`,
        "-f",
        `state=${state}`,
        "-f",
        "context=merge-evidence",
        "-f",
        `description=${description}`,
      ]);
    },
    async rebuildAndDispatch(pr: ForwardMergePrInfo, ver: string): Promise<RebuildResult> {
      await execCmd(["git", "fetch", "origin", "main", "next", "--tags"]);
      const res = await runForwardMergeInRepo({
        cwd: process.cwd(),
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: ver,
        expectedRemoteHead: pr.headSha,
        push: true,
        publishSignedBranch: publishSignedBranchForWorkflow,
      });
      if (res.status !== "merged") {
        const reason = res.status === "skipped" ? res.reason : res.detail;
        return { ok: false, reason };
      }
      await dispatchCiForReleaseBranch(res.branch, pr.number);
      return { ok: true, headSha: res.headSha, nextParent: res.parents[0]! };
    },
    async mergePr(num: number, headSha: string): Promise<void> {
      await execCmd([
        "gh",
        "pr",
        "merge",
        String(num),
        "--merge",
        "--match-head-commit",
        headSha,
        "--delete-branch",
      ]);
    },
    async dispatchNextCi(): Promise<void> {
      await dispatchCiForReleaseBranch("next", null);
    },
    async dispatchNextConformanceExport(): Promise<void> {
      await execCmd(["gh", "workflow", "run", "conformance-export.yml", "--ref", "next"]);
    },
    async openIssue(title: string, body: string): Promise<void> {
      await execCmd(["gh", "issue", "create", "--title", title, "--body", body, "--label", "bug"]);
    },
  };

  const result = await runForwardMergeAutoMerge({ version, prNumber }, deps);
  if (result.ok === false) {
    console.error(`Forward-merge auto-merge failed: ${"reason" in result ? result.reason : "unknown"}`);
    process.exit(1);
  }
  if ("restarted" in result && result.restarted) {
    console.log(`next moved to ${result.nextTip} (checkout was ${checkoutSha}); dispatched fresh forward-merge-auto-merge.yml run on next for PR #${prNumber}.`);
    return;
  }
  console.log(`Merged forward-merge PR #${prNumber} at ${result.mergedHeadSha} (rebuilds: ${result.rebuilds}) and dispatched CI on next.`);
}

if (import.meta.main) await main();
