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
import { refreshReleaseSize } from "./release-size";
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
}

export type CheckWaitResult =
  | { readonly ok: true; readonly runId?: number }
  | { readonly ok: false; readonly reason: string };

export type RebuildResult =
  | { readonly ok: true; readonly headSha: string; readonly nextParent: string }
  | { readonly ok: false; readonly reason: string };

export interface AutoMergeDeps {
  readonly readPr: (prNumber: number) => Promise<ForwardMergePrInfo>;
  readonly readNextTip: () => Promise<string>;
  readonly readNextTipCommit: () => Promise<NextTipCommit>;
  readonly readTagCommit: (tag: string) => Promise<string | null>;
  readonly isAncestorOfMain: (sha: string) => Promise<boolean>;
  readonly waitForCi: (pr: ForwardMergePrInfo) => Promise<CheckWaitResult>;
  readonly reproduceTree: (params: {
    version: string;
    baseParent: string;
    mainParent: string;
  }) => Promise<{ ok: true; tree: string } | { ok: false; reason: string }>;
  readonly setMergeEvidenceStatus: (headSha: string, state: "success" | "failure", description: string) => Promise<void>;
  readonly rebuildAndDispatch: (pr: ForwardMergePrInfo, version: string) => Promise<RebuildResult>;
  readonly mergePr: (prNumber: number, headSha: string) => Promise<void>;
  readonly dispatchNextCi: () => Promise<void>;
  readonly openIssue: (title: string, body: string) => Promise<void>;
}

export type AutoMergeResult =
  | { readonly ok: true; readonly mergedHeadSha: string; readonly rebuilds: number }
  | { readonly ok: false; readonly reason: string };

function clipStatus(text: string): string {
  return text.length <= 140 ? text : `${text.slice(0, 137).trimEnd()}...`;
}

export async function runForwardMergeAutoMerge(
  options: AutoMergeOptions,
  deps: AutoMergeDeps,
): Promise<AutoMergeResult> {
  const { version, prNumber } = options;
  const maxRebuilds = options.maxRebuilds ?? 2;
  const expectedBranch = `forward-merge/v${version}`;
  const expectedTag = `v${version}`;
  let rebuilds = 0;

  const failLoudly = async (reason: string, headSha?: string): Promise<AutoMergeResult> => {
    if (headSha) {
      try {
        await deps.setMergeEvidenceStatus(headSha, "failure", clipStatus(reason));
      } catch {
        // Still open the issue and fail the run even if status write fails.
      }
    }
    const title = `Forward-merge auto-merge failed: v${version} -> next (PR #${prNumber})`;
    const body = [
      `Automatic merge of forward-merge PR #${prNumber} (\`${expectedBranch}\`) into \`next\` was refused.`,
      "",
      "```text",
      reason.trim(),
      "```",
      "",
      "Inspect the PR checks and merge or rebuild once resolved.",
    ].join("\n");
    await deps.openIssue(title, body);
    return { ok: false, reason };
  };

  for (;;) {
    const pr = await deps.readPr(prNumber);
    if (pr.state.toLowerCase() !== "open") {
      return failLoudly(`PR #${prNumber} is ${pr.state}, not open`);
    }
    if (pr.baseRef !== "next") {
      return failLoudly(`PR #${prNumber} targets ${pr.baseRef}, expected next`, pr.headSha);
    }
    if (pr.headRef !== expectedBranch || !FORWARD_MERGE_BRANCH.test(pr.headRef)) {
      return failLoudly(`PR #${prNumber} head branch ${pr.headRef} does not match ${expectedBranch}`, pr.headSha);
    }
    if (pr.userLogin !== RELEASE_BOT_LOGIN) {
      return failLoudly(`PR #${prNumber} was opened by ${pr.userLogin}, not ${RELEASE_BOT_LOGIN}`, pr.headSha);
    }
    if (pr.authorLogin !== RELEASE_BOT_LOGIN || !pr.verified || !pr.signature.trim()) {
      return failLoudly(`PR #${prNumber} head ${pr.headSha} is not a GitHub-verified ${RELEASE_BOT_LOGIN} commit`, pr.headSha);
    }
    if (pr.parents.length !== 2) {
      return failLoudly(`PR #${prNumber} head ${pr.headSha} has ${pr.parents.length} parent(s), expected a 2-parent merge commit`, pr.headSha);
    }

    const [baseParent, mainParent] = [pr.parents[0]!, pr.parents[1]!];

    // Security: parent 2 must be the exact commit of tag vX.Y.Z and must be on main.
    const tagCommit = await deps.readTagCommit(expectedTag);
    if (!tagCommit) {
      return failLoudly(`tag ${expectedTag} could not be resolved to a commit`, pr.headSha);
    }
    if (mainParent !== tagCommit) {
      return failLoudly(`parent 2 (${mainParent}) is not tag ${expectedTag} commit (${tagCommit})`, pr.headSha);
    }
    const onMain = await deps.isAncestorOfMain(mainParent);
    if (!onMain) {
      return failLoudly(`parent 2 (${mainParent}, tag ${expectedTag}) is not an ancestor of main`, pr.headSha);
    }

    // Wait for CI at this exact head (never waits on merge-evidence).
    const ci = await deps.waitForCi(pr);
    if (!ci.ok) {
      return failLoudly(`CI failed at ${pr.headSha}: ${ci.reason}`, pr.headSha);
    }

    // Parent 1 must equal next's current tip; if next moved, rebuild and re-check.
    const currentNext = await deps.readNextTip();
    if (currentNext !== baseParent) {
      if (rebuilds >= maxRebuilds) {
        return failLoudly(
          `next moved from ${baseParent} to ${currentNext} after ${rebuilds} rebuild(s); giving up without merging`,
          pr.headSha,
        );
      }
      rebuilds += 1;
      const rebuilt = await deps.rebuildAndDispatch(pr, version);
      if (!rebuilt.ok) {
        return failLoudly(`rebuild after next moved to ${currentNext} failed: ${rebuilt.reason}`, pr.headSha);
      }
      continue;
    }

    // Reproduce the forward-merge tree from the exact two verified parents.
    const reproduced = await deps.reproduceTree({ version, baseParent, mainParent });
    if (!reproduced.ok) {
      return failLoudly(`forward-merge tree could not be reproduced: ${reproduced.reason}`, pr.headSha);
    }
    if (reproduced.tree !== pr.treeSha) {
      return failLoudly(
        `forward-merge tree mismatch: expected ${reproduced.tree}, got ${pr.treeSha}`,
        pr.headSha,
      );
    }

    // Publish merge-evidence: success, then merge through the pull request.
    await deps.setMergeEvidenceStatus(pr.headSha, "success", "Verified forward-merge bot commit and reproduced tree");
    await deps.mergePr(pr.number, pr.headSha);

    // Post-merge verification: check next's new merge commit has expected parent 1 and identical tree.
    const afterMerge = await deps.readNextTipCommit();
    if (afterMerge.parents[0] !== baseParent) {
      return failLoudly(
        `post-merge check failed: next merge commit ${afterMerge.sha} parent 1 is ${afterMerge.parents[0] ?? "none"}, expected ${baseParent}`,
      );
    }
    if (afterMerge.treeSha !== pr.treeSha) {
      return failLoudly(
        `post-merge check failed: next merge commit ${afterMerge.sha} tree ${afterMerge.treeSha} differs from PR head tree ${pr.treeSha}`,
      );
    }

    await deps.dispatchNextCi();
    return { ok: true, mergedHeadSha: pr.headSha, rebuilds };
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

  const deps: AutoMergeDeps = {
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
    async readNextTipCommit(): Promise<NextTipCommit> {
      const sha = await deps.readNextTip();
      const commit = JSON.parse(await execCmd(["gh", "api", `repos/${repo}/git/commits/${sha}`])) as {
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
    async waitForCi(pr: ForwardMergePrInfo): Promise<CheckWaitResult> {
      const deadline = Date.now() + 45 * 60 * 1000;
      while (Date.now() < deadline) {
        const runsData = JSON.parse(
          await execCmd([
            "gh",
            "api",
            `repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${pr.headSha}&per_page=10`,
          ]),
        ) as { workflow_runs?: Array<{ id: number; status: string; conclusion: string | null; head_branch: string }> };
        const ciRun = (runsData.workflow_runs ?? []).find((r) => r.head_branch === pr.headRef);
        if (ciRun?.status === "completed") {
          if (ciRun.conclusion !== "success") {
            return { ok: false, reason: `CI run ${ciRun.id} completed with ${ciRun.conclusion}` };
          }
          const jobsData = JSON.parse(
            await execCmd(["gh", "api", `repos/${repo}/actions/runs/${ciRun.id}/jobs?per_page=100`]),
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
        await sleep(pollMs);
      }
      return { ok: false, reason: `timed out waiting for CI at ${pr.headSha}` };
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
        push: true,
        publishSignedBranch: publishSignedBranchForWorkflow,
        measureSize: async (cwd, context) => {
          const baseRef = context.baseTag ?? "origin/next";
          const sizeLine = await refreshReleaseSize({
            root: cwd,
            mode: "measure-line",
            baseRef,
            baseLabel: context.baseTag ?? "previous release",
          });
          return { sizeLine };
        },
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
    async openIssue(title: string, body: string): Promise<void> {
      await execCmd(["gh", "issue", "create", "--title", title, "--body", body, "--label", "bug"]);
    },
  };

  const result = await runForwardMergeAutoMerge({ version, prNumber }, deps);
  if (!result.ok) {
    console.error(`Forward-merge auto-merge failed: ${result.reason}`);
    process.exit(1);
  }
  console.log(`Merged forward-merge PR #${prNumber} at ${result.mergedHeadSha} (rebuilds: ${result.rebuilds}) and dispatched CI on next.`);
}

if (import.meta.main) await main();
