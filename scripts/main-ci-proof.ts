// scripts/main-ci-proof.ts
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const artifact = "pr-merge-proof";
const receiptFile = `${artifact}.json`;
const sha = /^[0-9a-f]{40}$/;
const positiveId = (id: number): boolean => Number.isSafeInteger(id) && id > 0;
const bodyHash = (body: string | null): string => createHash("sha256").update(body ?? "").digest("hex");

interface Commit {
  sha: string;
  tree: { sha: string };
  parents: { sha: string }[];
}

interface Pull {
  number: number;
  merged_at: string | null;
  merge_commit_sha: string;
  base: { ref: string; repo: { id: number } };
  head: { sha: string; ref: string; repo: { id: number } | null };
  body: string | null;
}

export interface MainPush {
  ref: string;
  before: string;
  after: string;
  created: boolean;
  deleted: boolean;
  forced: boolean;
  repository: { id: number; full_name: string };
}

interface Run {
  id: number;
  event: string;
  path: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  head_branch: string;
  head_repository?: { id: number };
  repository: { id: number };
  updated_at: string;
}

export interface MergeProof {
  run: number;
  pull: number;
  head: string;
  merge: string;
  body: string;
  sizeTag: string;
  sizeBase: string;
}

export interface JobSummary {
  name: string;
  conclusion: string | null;
}

export interface PublishTarget {
  repository: string;
  sha: string;
  /** Optional tag name (e.g. `v3.18.3`); pre-release tags skip the release-PR shortcut. */
  refName?: string;
}

const isStableTag = (refName?: string): boolean =>
  !refName || /^v\d+\.\d+\.\d+$/.test(refName);

interface Evidence {
  api<T>(path: string): Promise<T>;
  receipt(run: number): Promise<MergeProof>;
  sizeBase(before: string): Promise<{ tag: string; commit: string }>;
}

export interface PublishEvidence extends Evidence {
  jobs(run: number): Promise<JobSummary[]>;
}

const REQUIRED_JOB_FAMILIES: ReadonlyArray<readonly [string, (name: string) => boolean]> = [
  ["build", (n) => n === "build"],
  ["package", (n) => n === "package"],
  ["browser", (n) => n === "browser" || n.startsWith("browser (")],
  ["comparator", (n) => n === "comparator" || n === "comparators" || n.startsWith("comparator (") || n.startsWith("comparators (")],
];

export function checkRequiredJobs(jobs: JobSummary[]): string[] {
  const bad: string[] = [];
  for (const [label, match] of REQUIRED_JOB_FAMILIES) {
    const matched = jobs.filter((j) => match(j.name));
    if (matched.length === 0) {
      bad.push(`${label}: missing`);
      continue;
    }
    const failed = matched.filter((j) => j.conclusion !== "success");
    if (failed.length > 0) {
      const states = [...new Set(failed.map((j) => j.conclusion || "unknown"))].join(",");
      bad.push(`${label}: ${states}`);
    }
  }
  return bad;
}

function isCoveredPush(jobs: JobSummary[]): boolean {
  const changes = jobs.find((j) => j.name === "changes");
  if (!changes || changes.conclusion !== "success") return false;
  const build = jobs.find((j) => j.name === "build");
  if (!build || build.conclusion !== "skipped") return false;
  for (const [, match] of REQUIRED_JOB_FAMILIES) {
    for (const job of jobs) {
      if (match(job.name) && job.conclusion !== "skipped") return false;
    }
  }
  return true;
}

const parentsMatch = (commit: Commit, before: string, head: string): boolean =>
  commit.parents.length === 2 && commit.parents[0].sha === before && commit.parents[1].sha === head;

/**
 * Reuse a green full run for a push to main: the merge queue's run on the
 * pushed commit, or the final PR CI when the push and size check have the same
 * inputs. A pull request's fast-tier run records no receipt (the workflow
 * writes one on a full run only), so it never counts.
 */
export async function verifyMainCi(push: MainPush, evidence: Evidence) {
  try {
    assert(push.ref === "refs/heads/main" && push.created === false && push.deleted === false && push.forced === false,
      "this is not a regular push to main");
    assert(sha.test(push.before) && sha.test(push.after) && positiveId(push.repository.id), "push identity is missing");
    const root = `repos/${push.repository.full_name}`;

    // The merge queue tests the commit it then pushes: a green run of this
    // workflow on that very commit is the proof, with nothing to compare. It
    // is a full run by construction (every job runs on `merge_group`).
    const queued = new URLSearchParams({ event: "merge_group", head_sha: push.after, per_page: "5" });
    const { workflow_runs: queueRuns } = await evidence.api<{ workflow_runs: Run[] }>(`${root}/actions/workflows/ci.yml/runs?${queued}`);
    const queueRun = queueRuns.find(run => positiveId(run.id) && run.event === "merge_group" &&
      run.path === ".github/workflows/ci.yml" && run.repository.id === push.repository.id && run.head_sha === push.after &&
      run.status === "completed" && run.conclusion === "success");
    if (queueRun) {
      const pushed = await evidence.api<Commit>(`${root}/git/commits/${push.after}`);
      assert(pushed.sha === push.after && sha.test(pushed.tree.sha), "the pushed commit could not be read");
      return { covered: true as const, run: queueRun.id, pull: 0, tree: pushed.tree.sha };
    }

    const pulls = await evidence.api<Pull[]>(`${root}/commits/${push.after}/pulls?per_page=100`);
    const candidates = pulls.filter(pull => pull.merge_commit_sha === push.after && pull.merged_at &&
      pull.base.ref === "main" && pull.base.repo.id === push.repository.id);
    assert(candidates.length === 1, "no unique merged pull request for the push");
    const [pull] = candidates;
    assert(positiveId(pull.number) && sha.test(pull.head.sha), "the final PR head is missing");
    assert(pull.head.repo?.id === push.repository.id, "the PR head is from another repository");
    assert(pull.body === null || typeof pull.body === "string", "the PR body is missing");

    const commit = await evidence.api<Commit>(`${root}/git/commits/${push.after}`);
    assert(commit.sha === push.after && sha.test(commit.tree.sha) && parentsMatch(commit, push.before, pull.head.sha),
      "the push is not a single merge of the PR's final head");

    const query = new URLSearchParams({
      event: "pull_request", branch: pull.head.ref, head_sha: pull.head.sha,
      created: `<=${pull.merged_at}`, per_page: "1",
    });
    const { workflow_runs: [run] } = await evidence.api<{ workflow_runs: Run[] }>(`${root}/actions/workflows/ci.yml/runs?${query}`);
    assert(run && positiveId(run.id) && run.event === "pull_request" && run.path === ".github/workflows/ci.yml" &&
      run.repository.id === push.repository.id && run.head_sha === pull.head.sha && run.head_branch === pull.head.ref &&
      run.head_repository?.id === push.repository.id && run.status === "completed" && run.conclusion === "success" &&
      Date.parse(run.updated_at) <= Date.parse(pull.merged_at ?? ""), "the latest CI on the final PR head was not green before merge");

    const proof = await evidence.receipt(run.id);
    assert(proof.run === run.id && proof.pull === pull.number && proof.head === pull.head.sha && sha.test(proof.merge),
      "the size proof is not for this PR and run");
    const tested = await evidence.api<Commit>(`${root}/git/commits/${proof.merge}`);
    assert(tested.sha === proof.merge && parentsMatch(tested, push.before, pull.head.sha) && tested.tree.sha === commit.tree.sha,
      "the tested PR merge tree does not match main");
    const { tag, commit: sizeBase } = await evidence.sizeBase(push.before);
    assert(tag === proof.sizeTag && sha.test(sizeBase) && sizeBase === proof.sizeBase && proof.body === bodyHash(pull.body),
      "the size gate inputs have changed");
    return { covered: true as const, run: run.id, pull: pull.number, tree: tested.tree.sha };
  } catch (error) {
    return { covered: false as const, reason: error instanceof Error ? error.message : "proof unavailable" };
  }
}

/**
 * Try the release-PR tree-identical shortcut for a stable tag: when the tagged
 * commit is a merge commit of a release PR into `main` whose tree hash equals
 * the PR head's tree hash (0 behind main at merge time), a green full CI run
 * (`ci-ok` plus build, package, browser, and comparator) on that exact PR head
 * proves the tagged tree without waiting for main's push CI.
 */
export async function verifyReleasePrTreeCi(target: PublishTarget, evidence: PublishEvidence) {
  if (!isStableTag(target.refName)) {
    return { ok: false as const, reason: `non-stable tag ${target.refName}` };
  }
  const root = `repos/${target.repository}`;
  let tagCommit: Commit;
  try {
    tagCommit = await evidence.api<Commit>(`${root}/git/commits/${target.sha}`);
  } catch {
    return { ok: false as const, reason: `could not read tagged commit ${target.sha}` };
  }
  if (tagCommit.sha !== target.sha || !sha.test(tagCommit.tree?.sha) || tagCommit.parents.length !== 2) {
    return { ok: false as const, reason: "tagged commit is not a merge commit" };
  }
  const secondParent = tagCommit.parents[1]!.sha;

  let pulls: Pull[];
  try {
    pulls = await evidence.api<Pull[]>(`${root}/commits/${target.sha}/pulls?per_page=100`);
  } catch {
    return { ok: false as const, reason: "could not read merged pull requests for tagged commit" };
  }
  const candidates = pulls.filter(
    (pull) => pull.merge_commit_sha === target.sha && !!pull.merged_at && pull.base.ref === "main"
      && pull.head.repo?.id === pull.base.repo.id && pull.head.sha === secondParent,
  );
  if (candidates.length !== 1) {
    return { ok: false as const, reason: "no unique merged release PR into main matching second parent" };
  }
  const [pull] = candidates;
  if (!positiveId(pull!.number) || !sha.test(pull!.head.sha)) {
    return { ok: false as const, reason: "release PR metadata is incomplete" };
  }

  let headCommit: Commit;
  try {
    headCommit = await evidence.api<Commit>(`${root}/git/commits/${pull!.head.sha}`);
  } catch {
    return { ok: false as const, reason: `could not read PR #${pull!.number} head commit ${pull!.head.sha}` };
  }
  if (headCommit.sha !== pull!.head.sha || !sha.test(headCommit.tree?.sha)) {
    return { ok: false as const, reason: `PR #${pull!.number} head commit tree is missing` };
  }
  if (tagCommit.tree.sha !== headCommit.tree.sha) {
    return {
      ok: false as const,
      reason: `tagged tree ${tagCommit.tree.sha} differs from PR #${pull!.number} head tree ${headCommit.tree.sha}`,
    };
  }

  const query = new URLSearchParams({
    event: "pull_request",
    head_sha: pull!.head.sha,
    status: "completed",
    per_page: "20",
  });
  let prRuns: Run[];
  try {
    const res = await evidence.api<{ workflow_runs?: Run[] }>(`${root}/actions/workflows/ci.yml/runs?${query}`);
    prRuns = res.workflow_runs ?? [];
  } catch {
    return { ok: false as const, reason: `could not read CI runs for PR #${pull!.number} head ${pull!.head.sha}` };
  }
  const greenPrRuns = prRuns.filter(
    (r) => positiveId(r.id) && r.event === "pull_request" && (!r.path || r.path === ".github/workflows/ci.yml")
      && r.head_sha === pull!.head.sha && r.conclusion === "success",
  );
  if (greenPrRuns.length === 0) {
    return { ok: false as const, reason: `no green pull_request CI run found for PR #${pull!.number} head ${pull!.head.sha}` };
  }

  let lastReason = "";
  for (const prRun of greenPrRuns) {
    const jobs = await evidence.jobs(prRun.id);
    const problems = checkRequiredJobs(jobs);
    const ciOk = jobs.some((j) => j.name === "ci-ok" && j.conclusion === "success");
    if (problems.length === 0 && ciOk) {
      return {
        ok: true as const,
        run: prRun.id,
        pull: pull!.number,
        head: pull!.head.sha,
        tree: tagCommit.tree.sha,
        message: `tree-identical to release PR #${pull!.number} head ${pull!.head.sha}: CI ${prRun.id} green`,
      };
    }
    const detail = [
      ...problems,
      ...(!ciOk ? ["ci-ok: missing or not success"] : []),
    ].join("; ");
    lastReason = `PR #${pull!.number} CI run ${prRun.id} did not satisfy full ci-ok (${detail})`;
  }
  return { ok: false as const, reason: lastReason };
}

/**
 * Verify that the tagged commit has a full green CI run before publishing:
 * 1. For a stable tag, a green full CI run (`ci-ok` + build, package, browser,
 *    and comparator) on the merged release PR's exact head when the tagged
 *    commit's tree hash equals that head's tree hash.
 * 2. Otherwise, fall back to a green push-to-main run that actually ran build,
 *    package, browser, and comparator (or a green covered push-to-main run
 *    whose verified covering run actually ran all four).
 */
export async function verifyPublishCi(target: PublishTarget, evidence: PublishEvidence) {
  if (!target.repository || !sha.test(target.sha)) {
    return { ok: false as const, message: "GITHUB_REPOSITORY and a 40-hex GITHUB_SHA are required" };
  }

  const prShortcut = await verifyReleasePrTreeCi(target, evidence);
  if (prShortcut.ok) return prShortcut;

  const root = `repos/${target.repository}`;
  const query = new URLSearchParams({
    head_sha: target.sha,
    event: "push",
    branch: "main",
    status: "completed",
    per_page: "100",
  });
  const { workflow_runs: runs = [] } = await evidence.api<{ workflow_runs?: Run[] }>(`${root}/actions/workflows/ci.yml/runs?${query}`);
  const greenPushRuns = runs.filter(
    (r) => positiveId(r.id) && r.conclusion === "success" && (!r.path || r.path === ".github/workflows/ci.yml"),
  );
  if (greenPushRuns.length === 0) {
    return { ok: false as const, message: `no green push-to-main CI run found for ${target.sha}` };
  }

  let lastError = "";
  for (const pushRun of greenPushRuns) {
    const jobs = await evidence.jobs(pushRun.id);
    const problems = checkRequiredJobs(jobs);
    if (problems.length === 0) {
      return {
        ok: true as const,
        run: pushRun.id,
        message: `Verified full green push-to-main CI run ${pushRun.id} for ${target.sha}`,
      };
    }

    if (isCoveredPush(jobs)) {
      let proof: Awaited<ReturnType<typeof verifyMainCi>>;
      try {
        const repoId = positiveId(pushRun.repository?.id)
          ? pushRun.repository.id
          : (await evidence.api<{ id: number }>(root)).id;
        const commit = await evidence.api<Commit>(`${root}/git/commits/${target.sha}`);
        const push: MainPush = {
          ref: "refs/heads/main",
          before: commit.parents[0]?.sha ?? "",
          after: target.sha,
          created: false,
          deleted: false,
          forced: false,
          repository: { id: repoId, full_name: target.repository },
        };
        proof = await verifyMainCi(push, evidence);
      } catch (error) {
        proof = { covered: false, reason: error instanceof Error ? error.message : "proof unavailable" };
      }

      if (!proof.covered) {
        lastError = `covered push-to-main CI run ${pushRun.id} for ${target.sha} has no valid covering proof (${proof.reason}; push jobs: ${problems.join("; ")})`;
        continue;
      }

      const coverJobs = await evidence.jobs(proof.run);
      const coverProblems = checkRequiredJobs(coverJobs);
      if (coverProblems.length === 0) {
        const source = proof.pull ? `pull_request #${proof.pull}` : "merge_group";
        return {
          ok: true as const,
          run: proof.run,
          pushRun: pushRun.id,
          message: `Verified full green ${source} CI run ${proof.run} covering push-to-main CI run ${pushRun.id} for ${target.sha}`,
        };
      }
      lastError = `covering CI run ${proof.run} for covered push-to-main CI run ${pushRun.id} on ${target.sha} failed backstop (${coverProblems.join("; ")})`;
      continue;
    }

    lastError = `push-to-main CI run ${pushRun.id} for ${target.sha} failed backstop (${problems.join("; ")})`;
  }

  return { ok: false as const, message: lastError };
}

async function command(args: string[]): Promise<string> {
  const child = Bun.spawn(args, { stdout: "pipe", stderr: "ignore", signal: AbortSignal.timeout(15_000) });
  const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  assert.equal(code, 0, `${args[0]} could not read the evidence`);
  return output.trim();
}

function ghEvidence(repository: string): PublishEvidence {
  return {
    async api<T>(path: string): Promise<T> {
      return JSON.parse(await command(["gh", "api", path])) as T;
    },
    async jobs(run): Promise<JobSummary[]> {
      const out = await command([
        "gh", "api", "--paginate",
        `repos/${repository}/actions/runs/${run}/jobs?per_page=100`,
        "--jq", ".jobs[] | {name, conclusion}",
      ]);
      return out.split("\n").filter(Boolean).map((line) => JSON.parse(line) as JobSummary);
    },
    async receipt(run): Promise<MergeProof> {
      const dir = await mkdtemp(join(tmpdir(), "material-main-ci-"));
      try {
        await command(["gh", "run", "download", String(run), "--repo", repository, "--name", artifact, "--dir", dir]);
        return await Bun.file(join(dir, receiptFile)).json() as MergeProof;
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    async sizeBase(before) {
      if (await command(["git", "rev-parse", "--is-shallow-repository"]) === "true") {
        await command(["git", "fetch", "--quiet", "--unshallow", "--tags", "origin"]);
      }
      const tag = await command(["git", "describe", "--tags", "--match", "v*", "--abbrev=0", before]);
      const commit = await command(["git", "rev-parse", `${tag}^{commit}`]);
      return { tag, commit };
    },
  };
}

async function recordProof(): Promise<void> {
  const { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_RUN_ID, GITHUB_SHA, MTRL_SIZE_TAG, MTRL_SIZE_BASE_SHA } = process.env;
  assert(GITHUB_EVENT_NAME === "pull_request" && GITHUB_EVENT_PATH);
  assert(MTRL_SIZE_TAG && MTRL_SIZE_BASE_SHA && sha.test(MTRL_SIZE_BASE_SHA));
  const event = await Bun.file(GITHUB_EVENT_PATH).json() as { number: number; pull_request: Pull };
  const merge = await command(["git", "rev-parse", "HEAD"]);
  const run = Number(GITHUB_RUN_ID);
  assert(positiveId(run) && positiveId(event.number) && merge === GITHUB_SHA && sha.test(event.pull_request.head.sha));
  const proof: MergeProof = {
    run, pull: event.number, head: event.pull_request.head.sha, merge, body: bodyHash(event.pull_request.body),
    sizeTag: MTRL_SIZE_TAG, sizeBase: MTRL_SIZE_BASE_SHA,
  };
  await Bun.write(`analysis/${receiptFile}`, JSON.stringify(proof));
}

async function checkPush(): Promise<void> {
  const { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH, GITHUB_OUTPUT, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_STEP_SUMMARY } = process.env;
  assert(GITHUB_EVENT_NAME === "push" && GITHUB_EVENT_PATH && GITHUB_OUTPUT && GITHUB_REPOSITORY);
  const event = await Bun.file(GITHUB_EVENT_PATH).json() as MainPush;
  assert(event.after === GITHUB_SHA && event.repository.full_name === GITHUB_REPOSITORY, "push does not match the workflow");
  const result = await verifyMainCi(event, ghEvidence(GITHUB_REPOSITORY));
  if (!result.covered) {
    console.log(`Full CI: ${result.reason}`);
    return;
  }
  const link = `[${result.run}](https://github.com/${GITHUB_REPOSITORY}/actions/runs/${result.run})`;
  const note = result.pull
    ? `Reusing green CI ${link} for PR #${result.pull}. Tree \`${result.tree}\` and size gate inputs match.`
    : `Reusing the merge queue's green CI ${link}: it ran on this commit (tree \`${result.tree}\`).`;
  console.log(note);
  if (GITHUB_STEP_SUMMARY) await appendFile(GITHUB_STEP_SUMMARY, `${note}\n`);
  await appendFile(GITHUB_OUTPUT, "covered=true\n");
}

async function checkPublish(): Promise<void> {
  const { GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_REF_NAME, GITHUB_STEP_SUMMARY } = process.env;
  assert(GITHUB_REPOSITORY && GITHUB_SHA && sha.test(GITHUB_SHA), "GITHUB_REPOSITORY and GITHUB_SHA are required");
  const result = await verifyPublishCi(
    { repository: GITHUB_REPOSITORY, sha: GITHUB_SHA, refName: GITHUB_REF_NAME || undefined },
    ghEvidence(GITHUB_REPOSITORY),
  );
  if (!result.ok) {
    console.error(`::error::${result.message}`);
    process.exitCode = 1;
    return;
  }
  console.log(result.message);
  if (GITHUB_STEP_SUMMARY) await appendFile(GITHUB_STEP_SUMMARY, `${result.message}\n`);
}

if (import.meta.main) {
  if (process.argv[2] === "publish") {
    try {
      await checkPublish();
    } catch (error) {
      console.error(`::error::${error instanceof Error ? error.message : "publish CI verification failed"}`);
      process.exitCode = 1;
    }
  } else {
    try {
      await (process.argv[2] === "record" ? recordProof() : checkPush());
    } catch (error) {
      console.log(`CI proof unavailable: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }
}
