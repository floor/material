// scripts/main-ci-proof.ts
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserShards, GROUPS } from "./ci-checks";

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
  created_at?: string;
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
}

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
 * Verify that the tagged commit has a full green CI run before publishing:
 * either a green push-to-main run that actually ran build, package, browser,
 * and comparator, or a green covered push-to-main run whose verified covering
 * run (merge_group or pull_request at the proven tree) actually ran all four.
 */
export async function verifyPublishCi(target: PublishTarget, evidence: PublishEvidence) {
  if (!target.repository || !sha.test(target.sha)) {
    return { ok: false as const, message: "GITHUB_REPOSITORY and a 40-hex GITHUB_SHA are required" };
  }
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
      const tag = await command(["git", "describe", "--tags", "--match", "v*", "--exclude", "v*-next.*", "--abbrev=0", before]);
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

const previewPath = ".github/workflows/ci.yml";
const proofMaxAge = 60 * 60 * 1000;

type PreviewTarget = PublishTarget & { repositoryId: number; run?: number };
type PreviewEvidence = Pick<PublishEvidence, "api" | "jobs">;
type PreviewWorkflow = "publish.yml" | "ci.yml";

function samePreviewRun(run: Run, target: Omit<PreviewTarget, "sha">, path = previewPath): boolean {
  return positiveId(run.id) && run.event === "workflow_dispatch" && run.path === path &&
    run.repository.id === target.repositoryId && run.head_repository?.id === target.repositoryId && run.head_branch === "next";
}

export async function dispatchPreviewRun(
  workflow: PreviewWorkflow, target: PreviewTarget, candidateInputs: { dryRun: boolean; force: boolean } | undefined,
  invoke = command, pause: (ms: number) => Promise<void> = Bun.sleep,
): Promise<number> {
  const started = Date.now();
  const endpoint = `repos/${target.repository}/actions/workflows/${workflow}`;
  const inputs = [
    "-f", `inputs[expected_sha]=${target.sha}`,
    ...(candidateInputs ? [
      "-f", `inputs[started]=${started}`,
      "-F", `inputs[dry_run]=${candidateInputs.dryRun}`,
      "-F", `inputs[force]=${candidateInputs.force}`,
    ] : []),
  ];
  const headers = ["-H", "X-GitHub-Api-Version: 2022-11-28"];
  const body = await invoke([
    "gh", "api", ...headers, "--method", "POST", `${endpoint}/dispatches`,
    "-f", "ref=next", "-F", "return_run_details=true", ...inputs,
  ]);
  if (body.trim()) {
    const response = JSON.parse(body) as { workflow_run_id: number } | null;
    assert(response && positiveId(response.workflow_run_id), `Invalid run ID in ${workflow} dispatch response`);
    return response.workflow_run_id;
  }

  // GitHub timestamps have second precision. Include the dispatch second
  // and treat all matching runs in it as candidates.
  const earliest = Math.floor(started / 1000) * 1000;
  const query = new URLSearchParams({
    head_sha: target.sha, branch: "next", event: "workflow_dispatch",
    created: `>=${new Date(earliest).toISOString()}`, per_page: "100",
  });
  const matches = new Set<number>();
  const path = `.github/workflows/${workflow}`;
  // Allow the runs index to catch up, including a competing dispatch that
  // may become visible after the first result.
  for (let attempt = 0; attempt < 4; attempt++) {
    await pause(3_000);
    const list = JSON.parse(await invoke(["gh", "api", ...headers, `${endpoint}/runs?${query}`])) as {
      total_count: number;
      workflow_runs: Run[];
    };
    assert(list.total_count === list.workflow_runs.length,
      `Ambiguous ${workflow} dispatch for ${target.sha}: run search returned incomplete results`);
    for (const run of list.workflow_runs) {
      if (samePreviewRun(run, target, path) && run.head_sha === target.sha && Date.parse(run.created_at ?? "") >= earliest) {
        matches.add(run.id);
      }
    }
    assert(matches.size < 2, `Ambiguous ${workflow} dispatch for ${target.sha}: matching runs ${[...matches].join(", ")}`);
  }
  const [id] = matches;
  assert(id, `${workflow} dispatch returned an empty body and no new matching run for ${target.sha}`);
  return id;
}

async function dispatchPreview() {
  const workflow = process.argv[3];
  const { GITHUB_REPOSITORY: repository, GITHUB_REPOSITORY_ID: repoId, GITHUB_SHA, GITHUB_REF, GITHUB_OUTPUT } = process.env;
  const repositoryId = Number(repoId);
  assert(repository && positiveId(repositoryId) && (workflow === "publish.yml" || workflow === "ci.yml"), "Missing dispatch workflow or repository identity");
  const candidate = workflow === "publish.yml";
  const revision = candidate ? process.env.PREVIEW_SHA : GITHUB_SHA;
  assert(revision && sha.test(revision) && GITHUB_REF === (candidate ? "refs/heads/main" : "refs/heads/next"),
    "Dispatch requires a full candidate SHA and the expected source branch");
  if (!candidate) {
    const started = Number(process.env.PREVIEW_STARTED);
    const now = Date.now();
    assert(Number.isSafeInteger(started) && started > 0 && started <= now && now < started + 55 * 60 * 1000 && GITHUB_OUTPUT,
      "Missing output file or expired preview pass");
  }
  const candidateInputs = candidate ? { dryRun: process.env.DRY_RUN === "true", force: process.env.FORCE === "true" } : undefined;
  const id = await dispatchPreviewRun(workflow, { repository, repositoryId, sha: revision }, candidateInputs);
  console.log(`Dispatched ${workflow} run ${id} for ${revision}`);
  if (!candidate && GITHUB_OUTPUT) await appendFile(GITHUB_OUTPUT, `run=${id}\n`);
}

async function latestPreviewRun(target: PreviewTarget, evidence: PreviewEvidence): Promise<Run | undefined> {
  const params = new URLSearchParams({ event: "workflow_dispatch", branch: "next", head_sha: target.sha, per_page: "100" });
  const result = await evidence.api<{ workflow_runs: Run[] }>(
    `repos/${target.repository}/actions/workflows/ci.yml/runs?${params}`);
  return result.workflow_runs.filter(run => samePreviewRun(run, target) && run.head_sha === target.sha)
    .sort((a, b) => Date.parse(b.created_at ?? "") - Date.parse(a.created_at ?? "") || b.id - a.id)[0];
}

export async function verifyPreviewCi(target: PreviewTarget, evidence: PreviewEvidence, now = Date.now()) {
  const fail = (message: string) => ({ ok: false as const, message });
  if (!sha.test(target.sha) || !positiveId(target.repositoryId) || (target.run !== undefined && !positiveId(target.run))) {
    return fail("A full preview SHA and exact repository/run identity are required");
  }
  const run = await latestPreviewRun(target, evidence);
  if (!run || (target.run !== undefined && run.id !== target.run)) return fail("The recorded preview CI is absent or superseded");
  if (run.status !== "completed" || run.conclusion !== "success") return fail(`Newest preview CI ${run.id} is ${run.conclusion ?? run.status}`);
  const age = now - Date.parse(run.updated_at);
  if (!Number.isFinite(age) || age < 0 || age > proofMaxAge) return fail(`Preview CI ${run.id} is not fresh`);
  const jobs = await evidence.jobs(run.id);
  const required = [
    "changes", "static", "tests", "build", "package", "identity", "ssr-worker", "ci-ok", "check",
    ...browserShards(GROUPS).map(({ group }) => `browser (${group})`),
    ...["material-factories", "material-elements", "material-web", "m3e", "beercss", "micl"].map(adapter => `comparator (${adapter})`),
  ];
  const bad = required.filter(name => jobs.filter(job => job.name === name && job.conclusion === "success").length !== 1);
  if (bad.length) return fail(`Preview CI ${run.id} missing green jobs: ${bad.join(", ")}`);
  return { ok: true as const, run: run.id, message: `Verified full green preview CI ${run.id} for ${target.sha}` };
}

function previewContext() {
  const { GITHUB_REPOSITORY: repository, GITHUB_REPOSITORY_ID: repoId, GITHUB_SHA: revision, GITHUB_REF } = process.env;
  const repositoryId = Number(repoId);
  assert(repository && revision && sha.test(revision) && positiveId(repositoryId) && GITHUB_REF === "refs/heads/next",
    "Preview proof requires the next dispatch and repository identity");
  return { target: { repository, repositoryId, sha: revision }, evidence: ghEvidence(repository) };
}

async function selectPreviewRun() {
  const { target, evidence } = previewContext();
  const started = Number(process.env.PREVIEW_STARTED);
  assert(Number.isSafeInteger(started) && started > 0 && Date.now() >= started && Date.now() < started + 55 * 60 * 1000,
    "Preview pass expired before CI dispatch");
  const params = new URLSearchParams({ event: "workflow_dispatch", branch: "next", per_page: "100" });
  const active = await evidence.api<{ workflow_runs: Run[] }>(
    `repos/${target.repository}/actions/workflows/ci.yml/runs?${params}`);
  const running = active.workflow_runs.find(run => samePreviewRun(run, target) && run.status !== "completed");
  if (running) {
    console.log(`Preview CI ${running.id} is active; a later pass will retry.`);
    await appendFile(process.env.GITHUB_OUTPUT!, "defer=true\n");
    return;
  }
  const result = await verifyPreviewCi(target, evidence);
  if (result.ok) {
    await appendFile(process.env.GITHUB_OUTPUT!, `run=${result.run}\n`);
    return;
  }
}

export async function verifyPreviewEnvironment() {
  const { target, evidence } = previewContext();
  const result = await verifyPreviewCi({ ...target, run: Number(process.env.PREVIEW_CI_RUN) }, evidence);
  assert(result.ok, result.message);
  console.log(result.message);
}

async function waitForPreview() {
  const { target, evidence } = previewContext();
  const runId = Number(process.env.PREVIEW_CI_RUN);
  const deadline = Number(process.env.PREVIEW_STARTED) + 55 * 60 * 1000;
  assert(positiveId(runId) && Number.isSafeInteger(deadline), "Missing preview CI run or deadline");
  while (Date.now() < deadline) {
    const run = await evidence.api<Run>(`repos/${target.repository}/actions/runs/${runId}`);
    assert(samePreviewRun(run, target) && run.head_sha === target.sha, "Dispatched CI does not match the candidate");
    if (run.status === "completed") {
      await verifyPreviewEnvironment();
      return;
    }
    await Bun.sleep(Math.max(0, Math.min(20_000, deadline - Date.now())));
  }
  throw new Error("Preview pass expired while waiting for CI");
}

async function checkPublish(): Promise<void> {
  const { GITHUB_REPOSITORY, GITHUB_SHA } = process.env;
  assert(GITHUB_REPOSITORY && GITHUB_SHA && sha.test(GITHUB_SHA), "GITHUB_REPOSITORY and GITHUB_SHA are required");
  if (process.env.GITHUB_EVENT_NAME === "workflow_dispatch") return verifyPreviewEnvironment();
  const result = await verifyPublishCi({ repository: GITHUB_REPOSITORY, sha: GITHUB_SHA }, ghEvidence(GITHUB_REPOSITORY));
  if (!result.ok) {
    console.error(`::error::${result.message}`);
    process.exitCode = 1;
    return;
  }
  console.log(result.message);
}

if (import.meta.main) {
  const mode = process.argv[2];
  if (mode === "publish" || mode === "select-preview" || mode === "wait-preview" || mode === "dispatch-preview") {
    try {
      if (mode === "select-preview") await selectPreviewRun();
      else if (mode === "wait-preview") await waitForPreview();
      else if (mode === "dispatch-preview") await dispatchPreview();
      else await checkPublish();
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
