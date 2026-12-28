#!/usr/bin/env bun
// scripts/backport.ts
/**
 * `bun run backport <pr-number> [--dry-run]`: backport one merged pull request
 * from `next` onto the 3.23 patch line.
 *
 * The command cuts release/3.23.N (N = latest v3.23.* tag + 1) from that tag,
 * cherry-picks the pull request's non-merge commits with `-x` and an Agent
 * trailer moved to the last line before the cherry-pick line, copies the pull
 * request's `.changes` fragment, builds the receiving tree (`bun run build`),
 * runs release:prepare with today's UTC date, pushes, and opens the release
 * pull request into main. It refuses a pull request that changes the public
 * API surface or carries no fragment, and --dry-run prints the plan without
 * changing anything.
 *
 * The command runs the size and browser heap measurements, so run it where
 * full builds are allowed.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { apiSurfaceChanges, apiSurfaceFailureMessage } from "./api-surface";
import { parseCommitAuthorLab } from "./release-on-merge";
import { BACKPORT_PLAN_PATH, initializeBackportPlan } from "./release/backport-plan";

const PATCH_TAG = /^v3\.23\.(0|[1-9]\d*)$/;
const FRAGMENT_PATH = /^\.changes\/[^/]+\.md$/;
const CHERRY_PICK_LINE = /^\(cherry picked from commit [0-9a-f]{40}\)$/;
const AGENT_LINE = /^Agent:\s*.+?\s*·\s*[a-z0-9-]+$/i;
const FULL_SHA = /^[0-9a-f]{40}$/;

export interface BackportCliArgs {
  readonly prNumber: number;
  readonly dryRun: boolean;
}

export interface BackportPrFile {
  readonly path: string;
}

export interface BackportPrCommit {
  readonly oid: string;
}

export interface BackportPrInfo {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly mergedAt?: string | null;
  readonly baseRefName: string;
  readonly baseRefOid: string;
  readonly headRefOid: string;
  readonly files: readonly BackportPrFile[];
  readonly commits: readonly BackportPrCommit[];
  readonly basePackageJson: string;
  readonly headPackageJson: string;
}

export interface BackportTarget {
  readonly baseTag: string;
  readonly version: string;
  readonly branch: string;
}

export interface BackportPlanCommit {
  readonly sourceSha: string;
  readonly message: string;
}

export interface BackportPlan {
  readonly prNumber: number;
  readonly prTitle: string;
  readonly baseTag: string;
  readonly baseSha: string;
  readonly version: string;
  readonly branch: string;
  readonly headRefOid: string;
  readonly commits: readonly BackportPlanCommit[];
  readonly skippedMergeCommits: readonly string[];
  readonly fragments: readonly string[];
  readonly prepareDate: string;
  readonly prepareTrailer: string;
  readonly prepareArgs: readonly string[];
}

export interface BackportPrCreateSpec {
  readonly base: string;
  readonly branch: string;
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
}

export interface BackportRunOptions {
  readonly cwd: string;
  readonly remote: string;
  readonly pr: BackportPrInfo;
  readonly dryRun: boolean;
  readonly now?: () => Date;
  readonly build?: (cwd: string) => Promise<void>;
  readonly prepare?: (cwd: string, args: readonly string[]) => Promise<void>;
  readonly push?: (cwd: string, branch: string) => Promise<void>;
  readonly openPr?: (cwd: string, spec: BackportPrCreateSpec) => Promise<string>;
  readonly log?: (line: string) => void;
}

export type BackportRunResult =
  | { readonly status: "dry-run"; readonly plan: BackportPlan }
  | { readonly status: "ok"; readonly plan: BackportPlan; readonly headSha: string; readonly prUrl: string };

export function parseBackportCliArgs(argv: readonly string[]): BackportCliArgs {
  let raw: string | undefined;
  let dryRun = false;
  for (const arg of argv) {
    if (arg === "--dry-run") {
      if (dryRun) throw new Error("Usage: bun run backport <pr-number> [--dry-run]");
      dryRun = true;
    } else if (arg.startsWith("-")) {
      throw new Error(`Usage: bun run backport <pr-number> [--dry-run] (unknown option ${arg})`);
    } else if (raw === undefined) {
      raw = arg;
    } else {
      throw new Error("Usage: bun run backport <pr-number> [--dry-run] (one PR number only)");
    }
  }
  if (raw === undefined || !/^[1-9]\d{0,8}$/.test(raw)) {
    throw new Error("Usage: bun run backport <pr-number> [--dry-run]");
  }
  return { prNumber: Number(raw), dryRun };
}

/** The next patch on the 3.23 line from the numeric latest v3.23.* tag. */
export function nextPatchFromTags(tags: readonly string[]): BackportTarget {
  let latest = -1;
  for (const raw of tags) {
    const match = PATCH_TAG.exec(raw.trim());
    if (!match) continue;
    const patch = Number(match[1]);
    if (patch > latest) latest = patch;
  }
  if (latest < 0) throw new Error("No v3.23.* release tag found to cut the next 3.23 patch from");
  const baseTag = `v3.23.${latest}`;
  const version = `3.23.${latest + 1}`;
  return { baseTag, version, branch: `release/${version}` };
}

/** The last Agent trailer line in a commit message when main's parser accepts it. */
export function agentTrailerFromMessage(message: string): string {
  const lines = message.replace(/\r\n/g, "\n").split("\n");
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index]!.trim();
    if (!AGENT_LINE.test(line)) continue;
    if (!parseCommitAuthorLab(`${line}\n`)) {
      throw new Error(`Agent trailer is not recognized by main's parseCommitAuthorLab: ${line}`);
    }
    return line;
  }
  throw new Error("commit message has no Agent trailer");
}

/**
 * Rewrite a commit message for `git cherry-pick -x`: move the Agent trailer
 * to the last line before the `(cherry picked from commit …)` line, as main's
 * parseCommitAuthorLab requires.
 */
export function rewriteCherryPickMessage(message: string, sourceSha: string, sourcePr?: number): string {
  if (!FULL_SHA.test(sourceSha)) throw new Error(`Invalid source commit SHA: ${sourceSha}`);
  const lines = message.replace(/\r\n/g, "\n").split("\n");
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === "") lines.pop();
  while (lines.length > 0 && CHERRY_PICK_LINE.test(lines[lines.length - 1]!.trim())) lines.pop();
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === "") lines.pop();

  let agentIndex = -1;
  for (let index = lines.length - 1; index >= 0; index--) {
    if (AGENT_LINE.test(lines[index]!.trim())) {
      agentIndex = index;
      break;
    }
  }
  if (agentIndex < 0) {
    throw new Error(`commit ${sourceSha} has no Agent trailer to place before the cherry-pick line`);
  }
  const agent = lines[agentIndex]!.trim();
  const rest = [...lines.slice(0, agentIndex), ...lines.slice(agentIndex + 1)];
  if (sourcePr !== undefined) {
    if (!Number.isSafeInteger(sourcePr) || sourcePr <= 0) throw new Error("Invalid source PR number");
    for (let index = rest.length - 1; index > 0; index--) {
      if (/^Release-Carry: #\d+ [0-9a-f]{40}$/.test(rest[index]!)) rest.splice(index, 1);
    }
    rest.splice(1, 0, "", `Release-Carry: #${sourcePr} ${sourceSha}`);
    if (rest[3] !== "") rest.splice(3, 0, "");
  }
  const rewritten = [...rest, agent, `(cherry picked from commit ${sourceSha})`].join("\n") + "\n";
  if (!parseCommitAuthorLab(rewritten)) {
    throw new Error(`commit ${sourceSha}: main's parseCommitAuthorLab does not recognize ${JSON.stringify(agent)}`);
  }
  return rewritten;
}

export function formatBackportPlan(plan: BackportPlan): string {
  const command = plan.prepareArgs
    .map((arg) => (/[\s"]/.test(arg) ? JSON.stringify(arg) : arg))
    .join(" ");
  return [
    `Backport plan for PR #${plan.prNumber}: ${plan.prTitle}`,
    `Base tag: ${plan.baseTag} (${plan.baseSha})`,
    `Branch: ${plan.branch} (version ${plan.version})`,
    `Commits:`,
    ...plan.commits.map((commit) => `  - ${commit.sourceSha}`),
    ...(plan.skippedMergeCommits.length > 0
      ? [`  skipped merge commits: ${plan.skippedMergeCommits.join(", ")}`]
      : []),
    `Fragments: ${plan.fragments.join(", ")}`,
    `Build: bun run build`,
    `Prepare: bun run release:prepare ${command}`,
    `Push: ${plan.branch} to origin`,
    `PR: base main, labels release, full-ci`,
    `Dry run: nothing changed.`,
  ].join("\n");
}

function formatBackportPrBody(plan: BackportPlan, pr: BackportPrInfo): string {
  const signature = plan.prepareTrailer.replace(/^Agent:\s*/i, "");
  return [
    `## Release ${plan.version}`,
    "",
    `Backports #${pr.number} (${pr.title}) from \`next\` to the 3.23 patch line.`,
    "",
    `- Base tag: \`${plan.baseTag}\` (${plan.baseSha.slice(0, 9)})`,
    `- Commits: ${plan.commits.map((commit) => `\`${commit.sourceSha.slice(0, 9)}\``).join(", ")}`,
    `- Fragments: ${plan.fragments.map((path) => `\`${path}\``).join(", ")}`,
    "",
    `**Agent:** ${signature}`,
    "",
  ].join("\n");
}

interface ExecResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

async function exec(cwd: string, command: readonly string[]): Promise<ExecResult> {
  const proc = Bun.spawn([...command], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr };
}

async function mustExec(cwd: string, command: readonly string[], label = command.join(" ")): Promise<string> {
  const result = await exec(cwd, command);
  if (result.code !== 0) {
    throw new Error(`${label} failed (${result.code}): ${(result.stderr || result.stdout).trim()}`);
  }
  return result.stdout;
}

const mustGitTrim = async (cwd: string, args: readonly string[]): Promise<string> =>
  (await mustExec(cwd, ["git", ...args], `git ${args.join(" ")}`)).trim();

const mustGitRaw = (cwd: string, args: readonly string[]): Promise<string> =>
  mustExec(cwd, ["git", ...args], `git ${args.join(" ")}`);

async function branchExists(cwd: string, branch: string): Promise<boolean> {
  const result = await exec(cwd, ["git", "show-ref", "--verify", "--quiet", `refs/heads/${branch}`]);
  return result.code === 0;
}

async function originalRef(cwd: string): Promise<string> {
  const symbolic = await exec(cwd, ["git", "symbolic-ref", "--short", "-q", "HEAD"]);
  return symbolic.code === 0 ? symbolic.stdout.trim() : mustGitTrim(cwd, ["rev-parse", "HEAD"]);
}

async function buildBackportPlan(
  cwd: string,
  pr: BackportPrInfo,
  now: () => Date,
): Promise<BackportPlan> {
  if (pr.state !== "MERGED" || !pr.mergedAt) {
    throw new Error(`PR #${pr.number} is not merged; refusing to backport.`);
  }
  if (pr.baseRefName !== "next") {
    throw new Error(`PR #${pr.number} targets ${pr.baseRefName}, not next; refusing to backport.`);
  }
  if (!FULL_SHA.test(pr.headRefOid)) throw new Error(`PR #${pr.number} has no valid head commit SHA`);

  const changedSurface = apiSurfaceChanges(
    pr.files.map((file) => file.path),
    pr.basePackageJson,
    pr.headPackageJson,
  );
  if (changedSurface.length > 0) throw new Error(apiSurfaceFailureMessage(changedSurface));

  const fragments = [...new Set(pr.files.map((file) => file.path).filter((path) => FRAGMENT_PATH.test(path)))].sort();
  if (fragments.length === 0) {
    throw new Error(`PR #${pr.number} has no .changes fragment; refusing to backport.`);
  }

  const tagsRaw = await mustGitTrim(cwd, ["tag", "--list", "v3.23.*"]);
  const tags = tagsRaw ? tagsRaw.split("\n").map((tag) => tag.trim()).filter(Boolean) : [];
  const target = nextPatchFromTags(tags);
  const baseSha = await mustGitTrim(cwd, ["rev-parse", `${target.baseTag}^{commit}`]);
  if (await branchExists(cwd, target.branch)) {
    throw new Error(`Branch ${target.branch} already exists locally; refusing to cut it again.`);
  }

  const commits: BackportPlanCommit[] = [];
  const skippedMergeCommits: string[] = [];
  for (const commit of pr.commits) {
    if (!FULL_SHA.test(commit.oid)) throw new Error(`PR #${pr.number} lists an invalid commit SHA ${commit.oid}`);
    const parents = (await mustGitTrim(cwd, ["rev-list", "--parents", "-n", "1", commit.oid])).split(/\s+/).slice(1);
    if (parents.length > 1) {
      skippedMergeCommits.push(commit.oid);
      continue;
    }
    const original = await mustGitRaw(cwd, ["show", "-s", "--format=%B", commit.oid]);
    commits.push({ sourceSha: commit.oid, message: rewriteCherryPickMessage(original, commit.oid, pr.number) });
  }
  if (commits.length === 0) {
    throw new Error(`PR #${pr.number} has no non-merge commits to backport.`);
  }

  const prepareTrailer = agentTrailerFromMessage(commits[commits.length - 1]!.message);
  const prepareDate = now().toISOString().slice(0, 10);
  const prepareArgs = ["--version", target.version, "--date", prepareDate, "--trailer", prepareTrailer];
  return {
    prNumber: pr.number,
    prTitle: pr.title,
    baseTag: target.baseTag,
    baseSha,
    version: target.version,
    branch: target.branch,
    headRefOid: pr.headRefOid,
    commits,
    skippedMergeCommits,
    fragments,
    prepareDate,
    prepareTrailer,
    prepareArgs,
  };
}

async function commitWithMessage(cwd: string, message: string): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "mtrl-backport-msg-"));
  try {
    const file = join(dir, "message.txt");
    await writeFile(file, message);
    await mustExec(cwd, ["git", "commit", "-F", file], "git commit");
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 2 });
  }
}

const defaultBuild = async (cwd: string): Promise<void> => {
  await mustExec(cwd, ["bun", "run", "build"], "bun run build");
};

const defaultPrepare = async (cwd: string, args: readonly string[]): Promise<void> => {
  await mustExec(cwd, ["bun", "run", "release:prepare", ...args], "bun run release:prepare");
};

const defaultPush = async (cwd: string, remote: string, branch: string): Promise<void> => {
  await mustExec(cwd, ["git", "push", "-u", remote, branch], `git push ${branch}`);
};

const defaultOpenPr = async (cwd: string, spec: BackportPrCreateSpec): Promise<string> => {
  const output = await mustExec(cwd, [
    "gh",
    "pr",
    "create",
    "--base",
    spec.base,
    "--head",
    spec.branch,
    "--title",
    spec.title,
    "--body",
    spec.body,
    "--label",
    spec.labels.join(","),
  ], "gh pr create");
  return output.trim().split("\n").at(-1) ?? "";
};

export async function runBackportInRepo(options: BackportRunOptions): Promise<BackportRunResult> {
  const { cwd, remote, pr, dryRun } = options;
  const log = options.log ?? ((line: string) => console.log(line));
  const plan = await buildBackportPlan(cwd, pr, options.now ?? (() => new Date()));

  if (dryRun) {
    log(formatBackportPlan(plan));
    return { status: "dry-run", plan };
  }

  const dirty = await mustGitTrim(cwd, ["status", "--porcelain"]);
  if (dirty) throw new Error("Working tree is not clean; commit or stash changes before backporting.");

  const original = await originalRef(cwd);
  let createdBranch = false;
  let succeeded = false;
  try {
    await mustGitTrim(cwd, ["checkout", "-b", plan.branch, plan.baseSha]);
    createdBranch = true;

    for (const commit of plan.commits) {
      const pick = await exec(cwd, ["git", "cherry-pick", "-x", commit.sourceSha]);
      if (pick.code !== 0) {
        await exec(cwd, ["git", "cherry-pick", "--abort"]);
        throw new Error(`Cherry-pick of ${commit.sourceSha} failed: ${(pick.stderr || pick.stdout).trim()}`);
      }
      const amend = await commitWithMessageAmend(cwd, commit.message);
      if (!amend) throw new Error(`Could not rewrite the message of ${commit.sourceSha}`);
    }

    for (const path of plan.fragments) {
      const content = await mustGitRaw(cwd, ["show", `${pr.headRefOid}:${path}`]);
      const target = join(cwd, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    const fragmentStatus = await mustGitTrim(cwd, ["status", "--porcelain", "--", ...plan.fragments]);
    if (fragmentStatus) {
      await mustGitTrim(cwd, ["add", "--", ...plan.fragments]);
      await commitWithMessage(
        cwd,
        `chore(backport): copy .changes fragment from #${pr.number}\n\n${plan.prepareTrailer}\n`,
      );
    }

    if (!options.prepare) {
      const cutoff = await mustGitTrim(cwd, ["rev-parse", `${remote}/next`]);
      if (await initializeBackportPlan(cwd, plan.version, cutoff)) {
        await mustGitTrim(cwd, ["add", "--", BACKPORT_PLAN_PATH]);
        await commitWithMessage(cwd, `chore(release): record the backport cutoff\n\n${plan.prepareTrailer}\n`);
      }
    }

    await (options.build ?? defaultBuild)(cwd);
    await (options.prepare ?? defaultPrepare)(cwd, plan.prepareArgs);
    const headSha = await mustGitTrim(cwd, ["rev-parse", "HEAD"]);
    await (options.push ?? ((repoCwd, branch) => defaultPush(repoCwd, remote, branch)))(cwd, plan.branch);
    const prUrl = await (options.openPr ?? defaultOpenPr)(cwd, {
      base: "main",
      branch: plan.branch,
      title: `chore(release): ${plan.version}`,
      body: formatBackportPrBody(plan, pr),
      labels: ["release", "full-ci"],
    });
    log(`Opened release PR ${prUrl} for ${plan.branch} at ${headSha}`);
    succeeded = true;
    return { status: "ok", plan, headSha, prUrl };
  } finally {
    if (createdBranch) {
      await exec(cwd, ["git", "checkout", original]);
      if (!succeeded) await exec(cwd, ["git", "branch", "-D", plan.branch]);
    }
  }
}

async function commitWithMessageAmend(cwd: string, message: string): Promise<boolean> {
  const dir = await mkdtemp(join(tmpdir(), "mtrl-backport-msg-"));
  try {
    const file = join(dir, "message.txt");
    await writeFile(file, message);
    const result = await exec(cwd, ["git", "commit", "--amend", "-F", file]);
    return result.code === 0;
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 2 });
  }
}

async function execGh(cwd: string, args: readonly string[]): Promise<string> {
  const result = await exec(cwd, ["gh", ...args]);
  if (result.code !== 0) throw new Error(`gh ${args.join(" ")} failed (${result.code}): ${(result.stderr || result.stdout).trim()}`);
  return result.stdout.trim();
}

export async function readPrInfo(
  cwd: string,
  prNumber: number,
  gh: (args: readonly string[]) => Promise<string> = (args) => execGh(cwd, args),
): Promise<BackportPrInfo> {
  const repo = await gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]);
  const raw = await gh([
    "pr",
    "view",
    String(prNumber),
    "--json",
    "number,title,state,mergedAt,baseRefName,baseRefOid,headRefOid,mergeCommit,commits",
  ]);
  const data = JSON.parse(raw) as {
    number: number;
    title: string;
    state: string;
    mergedAt: string | null;
    baseRefName: string;
    baseRefOid: string;
    headRefOid: string;
    mergeCommit?: { oid?: string | null } | null;
    commits: { oid: string }[];
  };
  const files: BackportPrFile[] = [];
  for (let page = 1; page <= 10; page++) {
    const batchRaw = await gh([
      "api",
      `repos/${repo}/pulls/${prNumber}/files?per_page=100&page=${page}`,
    ]);
    const batch = JSON.parse(batchRaw) as { filename?: string }[];
    for (const file of batch) if (typeof file.filename === "string") files.push({ path: file.filename });
    if (batch.length < 100) break;
  }
  let packageBaseRef = data.baseRefOid;
  const mergeSha = data.mergeCommit?.oid;
  if (typeof mergeSha === "string" && FULL_SHA.test(mergeSha)) {
    const commitRaw = await gh(["api", `repos/${repo}/git/commits/${mergeSha}`]);
    const mergeCommit = JSON.parse(commitRaw) as { parents?: { sha?: unknown }[] };
    const firstParent = mergeCommit.parents?.[0]?.sha;
    if (typeof firstParent === "string" && FULL_SHA.test(firstParent)) packageBaseRef = firstParent;
  }
  const packageJsonAt = (ref: string) => gh([
    "api",
    `repos/${repo}/contents/package.json?ref=${ref}`,
    "-H",
    "Accept: application/vnd.github.raw+json",
  ]);
  const [basePackageJson, headPackageJson] = await Promise.all([
    packageJsonAt(packageBaseRef),
    packageJsonAt(data.headRefOid),
  ]);
  return {
    number: data.number,
    title: data.title,
    state: data.state,
    mergedAt: data.mergedAt,
    baseRefName: data.baseRefName,
    baseRefOid: packageBaseRef,
    headRefOid: data.headRefOid,
    files,
    commits: data.commits.map((commit) => ({ oid: commit.oid })),
    basePackageJson,
    headPackageJson,
  };
}

export interface BackportCliOptions {
  readonly cwd?: string;
  readonly now?: () => Date;
  readonly fetchTags?: (cwd: string) => Promise<void>;
  readonly readPr?: (cwd: string, prNumber: number) => Promise<BackportPrInfo>;
  readonly log?: (line: string) => void;
}

const defaultFetchTags = async (cwd: string): Promise<void> => {
  await mustExec(cwd, ["git", "fetch", "origin", "next", "main", "--tags"], "git fetch origin");
};

export async function runBackportCli(argv: readonly string[], options: BackportCliOptions = {}): Promise<BackportRunResult> {
  const cli = parseBackportCliArgs(argv);
  const cwd = options.cwd ?? process.cwd();
  await (options.fetchTags ?? defaultFetchTags)(cwd);
  const pr = await (options.readPr ?? ((repoCwd, number) => readPrInfo(repoCwd, number)))(cwd, cli.prNumber);
  return runBackportInRepo({
    cwd,
    remote: "origin",
    pr,
    dryRun: cli.dryRun,
    ...(options.now ? { now: options.now } : {}),
    ...(options.log ? { log: options.log } : {}),
  });
}

if (import.meta.main) {
  runBackportCli(process.argv.slice(2)).catch((error) => {
    console.error(`backport failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
