#!/usr/bin/env bun
/**
 * Automatically merge a verified `forward-merge/vX.Y.Z` PR into `next` once
 * every check is green at that exact head and `next` has not moved.
 *
 * Always runs from `next`'s own workflow file (`.github/workflows/forward-merge-auto-merge.yml`),
 * never from the PR's branch. Merges through the pull request with
 * `gh pr merge --merge --match-head-commit <head>` (never a direct push), and
 * dispatches `ci.yml` on `next` after the merge so `next-preview.ts` sees a
 * green CI run at `next`'s new head.
 */
import assert from "node:assert/strict";
import { dispatchCiForReleaseBranch } from "./dispatch-ci";
import { runForwardMergeInRepo } from "./forward-merge";
import { latestReleaseTag, refreshReleaseSize } from "./release-size";
import { publishSignedBranchForWorkflow } from "./signed-commits";

const RELEASE_BOT_LOGIN = "github-actions[bot]";
const FORWARD_MERGE_BRANCH = /^forward-merge\/v(\d+\.\d+\.\d+)$/;

export interface ForwardMergePrInfo {
  readonly number: number;
  readonly state: string;
  readonly baseRef: string;
  readonly headRef: string;
  readonly headSha: string;
  readonly userLogin: string;
  readonly parents: readonly string[];
}

export interface AutoMergeOptions {
  readonly version: string;
  readonly prNumber: number;
  readonly maxRebuilds?: number;
}

export type CheckWaitResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

export type RebuildResult =
  | { readonly ok: true; readonly headSha: string; readonly nextParent: string }
  | { readonly ok: false; readonly reason: string };

export interface AutoMergeDeps {
  readonly readPr: (prNumber: number) => Promise<ForwardMergePrInfo>;
  readonly readNextTip: () => Promise<string>;
  readonly waitForChecks: (pr: ForwardMergePrInfo) => Promise<CheckWaitResult>;
  readonly rebuildAndDispatch: (pr: ForwardMergePrInfo, version: string) => Promise<RebuildResult>;
  readonly mergePr: (prNumber: number, headSha: string) => Promise<void>;
  readonly dispatchNextCi: () => Promise<void>;
  readonly openIssue: (title: string, body: string) => Promise<void>;
}

export type AutoMergeResult =
  | { readonly ok: true; readonly mergedHeadSha: string; readonly rebuilds: number }
  | { readonly ok: false; readonly reason: string };

export async function runForwardMergeAutoMerge(
  options: AutoMergeOptions,
  deps: AutoMergeDeps,
): Promise<AutoMergeResult> {
  const { version, prNumber } = options;
  const maxRebuilds = options.maxRebuilds ?? 2;
  const expectedBranch = `forward-merge/v${version}`;
  let rebuilds = 0;

  const failLoudly = async (reason: string): Promise<AutoMergeResult> => {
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
      return failLoudly(`PR #${prNumber} targets ${pr.baseRef}, expected next`);
    }
    if (pr.headRef !== expectedBranch || !FORWARD_MERGE_BRANCH.test(pr.headRef)) {
      return failLoudly(`PR #${prNumber} head branch ${pr.headRef} does not match ${expectedBranch}`);
    }
    if (pr.userLogin !== RELEASE_BOT_LOGIN) {
      return failLoudly(`PR #${prNumber} was opened by ${pr.userLogin}, not ${RELEASE_BOT_LOGIN}`);
    }
    if (pr.parents.length !== 2) {
      return failLoudly(`PR #${prNumber} head ${pr.headSha} has ${pr.parents.length} parent(s), expected a 2-parent merge commit`);
    }

    const checks = await deps.waitForChecks(pr);
    if (!checks.ok) {
      return failLoudly(`checks failed at ${pr.headSha}: ${checks.reason}`);
    }

    const currentNext = await deps.readNextTip();
    const expectedNextParent = pr.parents[0]!;
    if (currentNext !== expectedNextParent) {
      if (rebuilds >= maxRebuilds) {
        return failLoudly(
          `next moved from ${expectedNextParent} to ${currentNext} after ${rebuilds} rebuild(s); giving up without merging`,
        );
      }
      rebuilds += 1;
      const rebuilt = await deps.rebuildAndDispatch(pr, version);
      if (!rebuilt.ok) {
        return failLoudly(`rebuild after next moved to ${currentNext} failed: ${rebuilt.reason}`);
      }
      continue;
    }

    await deps.mergePr(pr.number, pr.headSha);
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

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const version = process.env.RELEASE_VERSION ?? "";
  const prNumber = Number(process.env.PR_NUMBER ?? "");
  assert(/^\d+\.\d+\.\d+$/.test(version), "RELEASE_VERSION must be X.Y.Z");
  assert(Number.isSafeInteger(prNumber) && prNumber > 0, "PR_NUMBER must be a positive integer");
  const repo = process.env.GITHUB_REPOSITORY ?? "floor/material";

  const deps: AutoMergeDeps = {
    async readPr(num: number): Promise<ForwardMergePrInfo> {
      const pr = JSON.parse(await execCmd(["gh", "api", `repos/${repo}/pulls/${num}`])) as {
        number: number;
        state: string;
        base: { ref: string };
        head: { ref: string; sha: string };
        user: { login: string };
      };
      const commit = JSON.parse(await execCmd(["gh", "api", `repos/${repo}/git/commits/${pr.head.sha}`])) as {
        parents: Array<{ sha: string }>;
      };
      return {
        number: pr.number,
        state: pr.state,
        baseRef: pr.base.ref,
        headRef: pr.head.ref,
        headSha: pr.head.sha,
        userLogin: pr.user?.login ?? "",
        parents: (commit.parents ?? []).map((p) => p.sha),
      };
    },
    async readNextTip(): Promise<string> {
      const ref = JSON.parse(await execCmd(["gh", "api", `repos/${repo}/git/ref/heads/next`])) as {
        object: { sha: string };
      };
      return ref.object.sha;
    },
    async waitForChecks(pr: ForwardMergePrInfo): Promise<CheckWaitResult> {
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

        const statusData = JSON.parse(
          await execCmd(["gh", "api", `repos/${repo}/commits/${pr.headSha}/status`]),
        ) as { statuses?: Array<{ context: string; state: string; description: string }> };
        const me = (statusData.statuses ?? []).find((s) => s.context === "merge-evidence");

        if (ciRun?.status === "completed" && ciRun.conclusion !== "success") {
          return { ok: false, reason: `CI run ${ciRun.id} completed with ${ciRun.conclusion}` };
        }
        if (me && (me.state === "failure" || me.state === "error")) {
          return { ok: false, reason: `merge-evidence ${me.state}: ${me.description}` };
        }
        if (ciRun?.status === "completed" && ciRun.conclusion === "success" && me?.state === "success") {
          return { ok: true };
        }
        await sleep(15_000);
      }
      return { ok: false, reason: `timed out waiting for CI and merge-evidence at ${pr.headSha}` };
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
            mode: "tables-and-line",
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
