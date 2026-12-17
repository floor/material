#!/usr/bin/env bun
/**
 * Forward-merge `main` into `next` after a stable release publishes.
 *
 * Always produces a true two-parent merge commit (never a cherry-pick copy),
 * pushes `forward-merge/vX.Y.Z`, and opens a PR into `next` labelled `full-ci`.
 */
import assert from "node:assert/strict";
import { dispatchCiForReleaseBranch, prNumberFromUrl } from "./dispatch-ci";

export interface ForwardMergeRepoOptions {
  readonly cwd: string;
  readonly remote: string;
  readonly mainRef: string;
  readonly nextRef: string;
  readonly version: string;
  readonly openForwardMergeBranches?: readonly string[];
  readonly push: boolean;
}

export type ForwardMergeResult =
  | {
      readonly status: "skipped";
      readonly ok: true;
      readonly skipped: true;
      readonly reason: string;
    }
  | {
      readonly status: "merged";
      readonly ok: true;
      readonly skipped: false;
      readonly branch: string;
      readonly pushed: boolean;
      readonly headSha: string;
      readonly parents: readonly string[];
      readonly prTitle: string;
      readonly prBody: string;
      readonly prLabels: readonly ["full-ci"];
    }
  | {
      readonly status: "conflict";
      readonly ok: false;
      readonly kind: "conflict";
      readonly branch: string;
      readonly pushed: false;
      readonly detail: string;
      readonly issue: {
        readonly title: string;
        readonly body: string;
        readonly labels: readonly ["bug"];
      };
    };

async function execGit(cwd: string, args: readonly string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout: stdout.trim(), stderr: stderr.trim() };
}

async function mustGit(cwd: string, args: readonly string[]): Promise<string> {
  const res = await execGit(cwd, args);
  if (res.code !== 0) {
    throw new Error(`git ${args.join(" ")} failed (${res.code}): ${res.stderr || res.stdout}`);
  }
  return res.stdout;
}

export async function runForwardMergeInRepo(options: ForwardMergeRepoOptions): Promise<ForwardMergeResult> {
  const { cwd, remote, mainRef, nextRef, version, openForwardMergeBranches = [], push } = options;
  assert(/^\d+\.\d+\.\d+$/.test(version), `Expected stable semver version, got ${version}`);

  const branch = `forward-merge/v${version}`;
  if (openForwardMergeBranches.includes(branch)) {
    return {
      status: "skipped",
      ok: true,
      skipped: true,
      reason: `Forward-merge PR for ${branch} is already open; skipping without pushing.`,
    };
  }

  const ancestor = await execGit(cwd, ["merge-base", "--is-ancestor", mainRef, nextRef]);
  if (ancestor.code === 0) {
    return { status: "skipped", ok: true, skipped: true, reason: `${mainRef} is already an ancestor of ${nextRef}` };
  }

  await mustGit(cwd, ["checkout", "-B", branch, nextRef]);

  const merge = await execGit(cwd, [
    "merge",
    "--no-ff",
    mainRef,
    "-m",
    `chore(release): forward-merge v${version} from main into next`,
  ]);
  if (merge.code !== 0) {
    await execGit(cwd, ["merge", "--abort"]);
    const detail = merge.stderr || merge.stdout || "merge failed with conflicts";
    return {
      status: "conflict",
      ok: false,
      kind: "conflict",
      branch,
      pushed: false,
      detail,
      issue: {
        title: `Forward-merge conflict: main (v${version}) -> next`,
        body: [
          `Automatic forward-merge of \`main\` (\`v${version}\`) into \`next\` conflicted; nothing was pushed.`,
          "",
          "```text",
          detail.trim(),
          "```",
          "",
          `Resolve locally with \`git checkout -b ${branch} origin/next && git merge --no-ff origin/main\`.`,
        ].join("\n"),
        labels: ["bug"],
      },
    };
  }

  const headSha = await mustGit(cwd, ["rev-parse", "HEAD"]);
  const parentsLine = await mustGit(cwd, ["rev-list", "--parents", "-n", "1", headSha]);
  const parents = parentsLine.split(" ").slice(1);
  assert.equal(parents.length, 2, "Forward-merge must produce a true two-parent merge commit");

  if (push) {
    await mustGit(cwd, ["push", remote, `HEAD:refs/heads/${branch}`]);
  }

  return {
    status: "merged",
    ok: true,
    skipped: false,
    branch,
    pushed: push,
    headSha,
    parents,
    prTitle: `chore(release): forward-merge v${version} into next`,
    prBody: `Merges \`main\` (\`v${version}\`) back into \`next\` as a true merge commit after the stable release published.`,
    prLabels: ["full-ci"],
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

async function main(): Promise<void> {
  const version = process.env.RELEASE_VERSION ?? "";
  assert(/^\d+\.\d+\.\d+$/.test(version), "RELEASE_VERSION must be X.Y.Z");
  const openPrs = JSON.parse(
    await execGh(["pr", "list", "--base", "next", "--state", "open", "--json", "number,headRefName"]),
  ) as { number: number; headRefName: string }[];
  const openForwardMergeBranches = openPrs.map((pr) => pr.headRefName);

  const result = await runForwardMergeInRepo({
    cwd: process.cwd(),
    remote: "origin",
    mainRef: "origin/main",
    nextRef: "origin/next",
    version,
    openForwardMergeBranches,
    push: true,
  });

  if (result.status === "conflict") {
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
    console.error(`Forward-merge conflict: ${result.detail}`);
    process.exit(1);
  }
  if (result.status === "skipped") {
    console.log(result.reason);
    return;
  }

  const url = await execGh([
    "pr",
    "create",
    "--base",
    "next",
    "--head",
    result.branch,
    "--title",
    result.prTitle,
    "--body",
    result.prBody,
    "--label",
    result.prLabels.join(","),
  ]);
  console.log(`Opened forward-merge PR ${url} (${result.branch}) at ${result.headSha}`);
  await dispatchCiForReleaseBranch(result.branch, prNumberFromUrl(url));
  console.log(`Dispatched ci.yml on ${result.branch}`);
}

if (import.meta.main) await main();
