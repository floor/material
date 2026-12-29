#!/usr/bin/env bun
/**
 * Weekly minor release cut (`release/X.Y.0` from `next`, PR into `next`).
 *
 * Triggered on a weekly Thursday schedule or manual `workflow_dispatch`:
 *   1. Derive `X.Y.0` from `next`'s `package.json` version.
 *   2. Skip cleanly when `next` has no feature or API-change fragments,
 *      or when an open `release/X.Y.0` PR already exists (idempotent rerun).
 *   3. Cut `release/X.Y.0` from `next`, run `release:prepare --version X.Y.0`,
 *      push, and open the release PR into `next` labelled `release` + `full-ci`
 *      with a release checklist in its body.
 */
import assert from "node:assert/strict";
import { derivedPullRequestFragments, FRAGMENT_DIR, parseFragment } from "../changelog-fragments";
import { dispatchCiForReleaseBranch, prNumberFromUrl } from "./dispatch-ci";
import { latestReleaseTag, refreshReleaseSize } from "./release-size";
import { publishSignedBranchForWorkflow, type PublishSignedBranch } from "./signed-commits";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-.+)?$/;

export interface MinorTarget {
  readonly version: string;
  readonly branch: string;
}

export interface WeeklyMinorRepoOptions {
  readonly cwd: string;
  readonly remote: string;
  readonly nextRef: string;
  readonly openReleaseBranches: readonly string[];
  readonly push: boolean;
  readonly prepare: (cwd: string, version: string, context: { baseTag: string | null }) => Promise<{ sizeLine?: string } | void>;
  /** Publishes the prepared release commit(s) through GitHub's signing API instead of `git push`. */
  readonly publishSignedBranch?: PublishSignedBranch;
}

export type WeeklyMinorResult =
  | {
      readonly status: "skipped";
      readonly ok: true;
      readonly skipped: true;
      readonly reason: string;
      readonly version: string;
      readonly branch: string;
    }
  | {
      readonly status: "cut";
      readonly ok: true;
      readonly skipped: false;
      readonly version: string;
      readonly branch: string;
      readonly pushed: boolean;
      readonly headSha: string;
      readonly prTitle: string;
      readonly prBody: string;
      readonly prLabels: readonly ["release", "full-ci"];
    };

const STABLE_TAG_PATTERN = /^v(\d+)\.(\d+)\.(\d+)$/;

export function deriveMinorVersion(nextPackageVersion: string, existingTags: readonly string[] = []): MinorTarget {
  const match = VERSION_PATTERN.exec(nextPackageVersion.trim());
  assert(match, `Invalid package.json version on next: ${nextPackageVersion}`);
  const major = Number(match[1]);
  let minor = Number(match[2]);
  const taggedMinors = new Set<number>();
  for (const tag of existingTags) {
    const t = STABLE_TAG_PATTERN.exec(tag.trim());
    if (t && Number(t[1]) === major && Number(t[3]) === 0) {
      taggedMinors.add(Number(t[2]));
    }
  }
  while (taggedMinors.has(minor)) {
    minor += 1;
  }
  const version = `${major}.${minor}.0`;
  return { version, branch: `release/${version}` };
}

export function formatWeeklyMinorPrBody(version: string, fragments: readonly string[], sizeLine?: string): string {
  const list = fragments.map((name) => `- \`.changes/${name}\``).join("\n");
  return [
    `## Weekly minor release ${version}`,
    "",
    `Cut from \`next\` (${fragments.length} changelog fragment${fragments.length === 1 ? "" : "s"}).`,
    ...(sizeLine ? ["", sizeLine] : []),
    "",
    "### Release checklist",
    "- [ ] Full CI green at the exact PR head",
    "- [ ] Two cross-lab review approvals from distinct labs at the exact PR head",
    "- [ ] Merge into `next`, then open and merge the promotion PR `next` → `main` (which tags and publishes `latest`)",
    "",
    "### Included fragments",
    list,
    "",
    "**Agent:** GitHub Actions · weekly-minor",
    "",
  ].join("\n");
}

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

export async function runWeeklyMinorInRepo(options: WeeklyMinorRepoOptions): Promise<WeeklyMinorResult> {
  const { cwd, remote, nextRef, openReleaseBranches, push, prepare } = options;

  await mustGit(cwd, ["checkout", "--detach", nextRef]);
  const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8")) as { version: string };
  const tagOutput = await mustGit(cwd, ["tag", "--list", "v*"]);
  const tags = tagOutput ? tagOutput.split("\n") : [];
  const target = deriveMinorVersion(pkg.version, tags);

  if (openReleaseBranches.includes(target.branch)) {
    return {
      status: "skipped",
      ok: true,
      skipped: true,
      reason: `Release PR for ${target.branch} is already open; skipping duplicate weekly minor cut.`,
      version: target.version,
      branch: target.branch,
    };
  }

  const entries = await readdir(join(cwd, FRAGMENT_DIR)).catch(() => [] as string[]);
  const fragments = entries.filter((name) => name.endsWith(".md")).sort();
  const parsedFragments = await Promise.all(fragments.map(async (name) => {
    const path = join(FRAGMENT_DIR, name);
    return parseFragment(path, await readFile(join(cwd, path), "utf8"));
  }));
  const changelog = await readFile(join(cwd, "CHANGELOG.md"), "utf8").catch(() => "");
  const derivedFragments = changelog ? await derivedPullRequestFragments(cwd, changelog) : [];
  const allFragments = [...parsedFragments, ...derivedFragments];
  if (allFragments.length === 0) {
    return {
      status: "skipped",
      ok: true,
      skipped: true,
      reason: `No .changes/*.md fragments or derivable src/ changes on ${nextRef} since the last minor; skipping weekly minor cut for ${target.version}.`,
      version: target.version,
      branch: target.branch,
    };
  }
  if (allFragments.every(({ section }) => section === "Fixed" || section === "Security")) {
    return {
      status: "skipped",
      ok: true,
      skipped: true,
      reason: `Only fix or security notes on ${nextRef}; skipping weekly minor cut for ${target.version}.`,
      version: target.version,
      branch: target.branch,
    };
  }
  const reportedFragments = [
    ...fragments,
    ...derivedFragments.map((fragment) => fragment.path.replace(`${FRAGMENT_DIR}/`, "")),
  ];

  await mustGit(cwd, ["checkout", "-B", target.branch, nextRef]);
  const baseSha = await mustGit(cwd, ["rev-parse", nextRef]);
  const baseTag = await latestReleaseTag(cwd, `${remote}/main`);
  const prepared = await prepare(cwd, target.version, { baseTag });
  const sizeLine = prepared && typeof prepared === "object" ? prepared.sizeLine : undefined;
  const localHeadSha = await mustGit(cwd, ["rev-parse", "HEAD"]);
  let headSha = localHeadSha;
  if (push) {
    if (options.publishSignedBranch) {
      const commits = (await mustGit(cwd, ["rev-list", "--reverse", `${baseSha}..HEAD`])).split("\n").filter(Boolean);
      assert(commits.length > 0, "weekly-minor prepare produced no commit");
      const published = await options.publishSignedBranch({
        cwd,
        branch: target.branch,
        commits,
        knownParentCommits: { [baseSha]: baseSha },
        expectedRemoteHead: null,
      });
      headSha = published.headSha;
    } else {
      await mustGit(cwd, ["push", remote, `HEAD:refs/heads/${target.branch}`]);
    }
  }

  return {
    status: "cut",
    ok: true,
    skipped: false,
    version: target.version,
    branch: target.branch,
    pushed: push,
    headSha,
    prTitle: `chore(release): ${target.version}`,
    prBody: formatWeeklyMinorPrBody(target.version, reportedFragments, sizeLine),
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

async function main(): Promise<void> {
  const dryRun = process.env.DRY_RUN === "true";
  const openPrs = JSON.parse(
    await execGh(["pr", "list", "--base", "next", "--state", "open", "--json", "number,headRefName"]),
  ) as { number: number; headRefName: string }[];
  const openReleaseBranches = openPrs.map((pr) => pr.headRefName);

  const result = await runWeeklyMinorInRepo({
    cwd: process.cwd(),
    remote: "origin",
    nextRef: "origin/next",
    openReleaseBranches,
    push: !dryRun,
    publishSignedBranch: publishSignedBranchForWorkflow,
    prepare: async (cwd, version, context) => {
      const build = Bun.spawn(["bun", "run", "build"], { cwd, stdout: "pipe", stderr: "pipe" });
      const [buildOut, buildErr, buildCode] = await Promise.all([
        new Response(build.stdout).text(),
        new Response(build.stderr).text(),
        build.exited,
      ]);
      if (buildCode !== 0) throw new Error(`build failed (${buildCode}): ${buildErr || buildOut}`);
      const proc = Bun.spawn(
        ["bun", "run", "release:prepare", "--version", version, "--trailer", "Agent: GitHub Actions · weekly-minor"],
        { cwd, stdout: "pipe", stderr: "pipe" },
      );
      const [stdout, stderr, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
      if (code !== 0) throw new Error(`release:prepare failed (${code}): ${stderr || stdout}`);
      const sizeLine = await refreshReleaseSize({
        root: cwd,
        mode: "line",
        baseRef: context.baseTag ?? "origin/main",
        baseLabel: context.baseTag ?? "previous release",
      });
      return { sizeLine };
    },
  });

  if (result.status === "skipped") {
    console.log(result.reason);
    return;
  }
  if (dryRun) {
    console.log(`Dry run: would push ${result.branch} (${result.headSha}) and open PR ${result.prTitle}`);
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
  console.log(`Opened weekly minor release PR ${url} (${result.branch}) at ${result.headSha}`);
  await dispatchCiForReleaseBranch(result.branch, prNumberFromUrl(url));
  console.log(`Dispatched ci.yml on ${result.branch}`);
}

if (import.meta.main) await main();
