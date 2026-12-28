// test/build/main-ci-proof.test.ts
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { checkRequiredJobs, jobCoverageProblem, verifyMainCi, verifyNextMergeCi, type MainPush, type MergeProof } from "../../scripts/main-ci-proof";

type FixtureJob = { name: string; status: string; conclusion: string };
const CI_RUN_JOBS = JSON.parse(
  readFileSync(resolve(import.meta.dir, "../scripts/fixtures/ci-run-jobs.json"), "utf8"),
) as Record<string, FixtureJob[]>;
const FULL_CI_JOBS = CI_RUN_JOBS["52285261398"]!;
const SMALL_CI_JOBS = CI_RUN_JOBS["52332584396"]!;

test("jobCoverageProblem proves exact CI shard jobs from the real full and small run lists", () => {
  for (const name of ["browser (host-01)", "browser (host-02)", "browser (host-03)"]) {
    expect(jobCoverageProblem(FULL_CI_JOBS, name)).toBeNull();
    expect(jobCoverageProblem(SMALL_CI_JOBS, name)).toBeNull();
  }
  for (const name of [
    "browser (conformance-matrix)",
    "browser (bottom-app-bar-toolbar)",
    "browser (components-a)",
    "browser (container-01)",
    "browser (container-11)",
  ]) {
    expect(jobCoverageProblem(FULL_CI_JOBS, name), name).toBeNull();
    expect(jobCoverageProblem(SMALL_CI_JOBS, name), name).toMatch(new RegExp(`${name.replace(/[()]/g, "\\$&")}.*missing`, "i"));
  }
  const withJob = (patch: Partial<FixtureJob>) =>
    FULL_CI_JOBS.map(job => job.name === "browser (host-01)" ? { ...job, ...patch } : job);
  expect(jobCoverageProblem(withJob({ conclusion: "skipped" }), "browser (host-01)")).toMatch(/skipped/);
  expect(jobCoverageProblem(withJob({ conclusion: "failure" }), "browser (host-01)")).toMatch(/failure/);
  expect(jobCoverageProblem(withJob({ status: "in_progress", conclusion: "success" }), "browser (host-01)"))
    .toMatch(/in_progress|completed/);
  expect(checkRequiredJobs(FULL_CI_JOBS)).toEqual([]);
  expect(checkRequiredJobs(SMALL_CI_JOBS)).toEqual(["comparator: skipped"]);
  expect(checkRequiredJobs(withJob({ status: "in_progress", conclusion: "success" }))).toEqual(["browser: in_progress"]);
});

const sha = (digit: string) => digit.repeat(40);

function fixture() {
  const push: MainPush = {
    ref: "refs/heads/main", before: sha("a"), after: sha("b"),
    created: false, deleted: false, forced: false, repository: { id: 7, full_name: "owner/library" },
  };
  const pull = {
    number: 42, merged_at: "2026-11-27T15:30:00Z", merge_commit_sha: push.after,
    base: { ref: "main", repo: { id: 7 } },
    head: { ref: "fix/example", sha: sha("c"), repo: { id: 7 } },
    body: "Size: generated wording explains the delta",
  };
  const run = {
    id: 85, repository: { id: 7 }, head_repository: { id: 7 },
    path: ".github/workflows/ci.yml", event: "pull_request",
    status: "completed", conclusion: "success", updated_at: "2026-11-27T15:29:00Z", run_attempt: 1,
    head_sha: pull.head.sha, head_branch: pull.head.ref,
  };
  const sizeBase = { tag: "v3.16.10", commit: sha("d") };
  const proof: MergeProof = {
    run: run.id, pull: pull.number, head: pull.head.sha, merge: sha("e"),
    body: createHash("sha256").update(pull.body).digest("hex"), sizeTag: sizeBase.tag, sizeBase: sizeBase.commit,
  };
  const main = { sha: push.after, tree: { sha: sha("f") }, parents: [{ sha: push.before }, { sha: pull.head.sha }] };
  const tested = { ...main, sha: proof.merge, tree: { ...main.tree } };
  // What the merge queue left: its runs of this workflow on the pushed commit. None, unless a test adds one.
  const queueRun = { ...run, id: 91, event: "merge_group", head_sha: push.after, head_branch: "gh-readonly-queue/main/pr-42-" + sha("c") };
  const reusedRun = { ...run, id: 87, display_title: "CI PR #42 against " + push.before + " (full-ci)" };
  const state = { push, pull, run, main, tested, sizeBase, proof, receiptAvailable: true, apiAvailable: true, mergedPullAvailable: true,
    queueRun, queueRuns: [] as typeof queueRun[], reusedRun, reuseSource: null as number | null };
  const evidence = {
    async api<T>(path: string): Promise<T> {
      if (!state.apiAvailable) throw new Error("GitHub API unavailable");
      const prefix = "repos/owner/library/";
      const [route, query] = path.slice(prefix.length).split("?");
      expect(path).toStartWith(prefix);
      switch (route) {
        case `commits/${push.after}/pulls`: return (state.mergedPullAvailable ? [pull] : []) as T;
        case `git/commits/${push.after}`: return main as T;
        case `git/commits/${pull.head.sha}`: return { sha: pull.head.sha, tree: main.tree } as T;
        case `git/commits/${proof.merge}`: return tested as T;
        case "actions/workflows/ci.yml/runs":
          if (new URLSearchParams(query).get("event") === "merge_group") {
            expect(Object.fromEntries(new URLSearchParams(query))).toEqual({ event: "merge_group", head_sha: push.after, per_page: "5" });
            return { workflow_runs: state.queueRuns } as T;
          }
          expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
            event: "pull_request", branch: pull.head.ref, head_sha: pull.head.sha,
            created: `<=${pull.merged_at}`, per_page: "100",
          });
          const ignored = run.id + 1;
          const labelOnly = { ...run, id: ignored, display_title: `CI ignored label on PR #42 · run ${ignored}` };
          return { workflow_runs: [...(state.reuseSource ? [reusedRun] : []), labelOnly, run] } as T;
        case `actions/runs/${reusedRun.id}/attempts/1/jobs`:
          return { jobs: [{ name: "ci-ok", conclusion: "success",
            steps: [{ name: "Reuse full CI run " + state.reuseSource, conclusion: "success" }],
          }] } as T;
        default: throw new Error(`Unexpected request ${path}`);
      }
    },
    async receipt(runId: number) {
      if (runId === reusedRun.id) throw new Error("this run reused an earlier receipt");
      expect(runId).toBe(run.id);
      if (!state.receiptAvailable) throw new Error("expired artifact");
      return proof;
    },
    async sizeBase(before: string) {
      expect(before).toBe(push.before);
      return sizeBase;
    },
  };
  return { state, check: () => verifyMainCi(push, evidence), checkNext: () => verifyNextMergeCi(push, evidence) };
}

test("reuses green CI on the final PR merge ref with the same tree and size inputs", async () => {
  const { check } = fixture();
  expect(await check()).toEqual({ covered: true, run: 85, pull: 42, tree: sha("f") });
});

test("the next preview checks the original receipt when a label event reused CI", async () => {
  const { state, checkNext } = fixture();
  state.push.ref = "refs/heads/next";
  state.pull.base.ref = "next";
  state.reuseSource = state.run.id;
  expect(await checkNext()).toEqual({ covered: true, run: 85, pull: 42, tree: sha("f"), prHead: sha("c"), prAttempt: 1 });
  state.reuseSource = state.reusedRun.id;
  expect(await checkNext()).toMatchObject({ covered: false });
  state.reuseSource = state.run.id;
  state.run.conclusion = "failure";
  expect(await checkNext()).toMatchObject({ covered: false });
});

test.each<[string, (state: ReturnType<typeof fixture>["state"]) => void]>([
  ["the tested tree differs", state => { state.tested.tree.sha = sha("0"); }],
  ["the receipt is missing", state => { state.receiptAvailable = false; }],
  ["an API call fails", state => { state.apiAvailable = false; }],
  ["the push has no merged PR", state => { state.mergedPullAvailable = false; }],
  ["the push spans more than one merge", state => { state.push.before = sha("0"); }],
  ["the latest exact-head run was cancelled", state => { state.run.conclusion = "cancelled"; }],
  ["the latest run is still in progress", state => { state.run.status = "in_progress"; }],
  ["CI finished after the merge", state => { state.run.updated_at = "2026-11-27T15:30:01Z"; }],
  ["the run tested an older PR head", state => { state.run.head_sha = sha("0"); }],
  ["the PR and its successful run are from a fork", state => {
    state.pull.head.repo.id = 8;
    state.run.head_repository.id = 8;
  }],
  ["the workflow run head is from another repository", state => { state.run.head_repository.id = 8; }],
  ["the receipt is for a different PR", state => { state.proof.pull = 43; }],
  ["the size tag changed", state => { state.sizeBase.tag = "v3.16.11"; }],
  ["the size tag points to a different commit", state => { state.sizeBase.commit = sha("0"); }],
  ["the PR size explanation was removed", state => { state.pull.body = ""; }],
  ["the push was forced", state => { state.push.forced = true; }],
])("runs full CI when %s", async (_reason, invalidate) => {
  const { state, check } = fixture();
  invalidate(state);
  expect(await check()).toMatchObject({ covered: false });
});

test("reuses the merge queue's green run on the pushed commit, with no pull request evidence", async () => {
  const { state, check } = fixture();
  state.queueRuns = [state.queueRun];
  // Nothing of the pull request path is needed: the queue tested this very commit.
  state.mergedPullAvailable = false;
  state.receiptAvailable = false;
  expect(await check()).toEqual({ covered: true, run: 91, pull: 0, tree: sha("f") });
});

test.each<[string, (run: ReturnType<typeof fixture>["state"]["queueRun"]) => void]>([
  ["failed", run => { run.conclusion = "failure"; }],
  ["is still running", run => { run.status = "in_progress"; }],
  ["ran on another commit", run => { run.head_sha = sha("0"); }],
  ["was a pull request run", run => { run.event = "pull_request"; }],
  ["is from another repository", run => { run.repository = { id: 8 }; }],
  ["is from another workflow", run => { run.path = ".github/workflows/other.yml"; }],
])("does not count a merge queue run that %s", async (_reason, invalidate) => {
  const { state, check } = fixture();
  invalidate(state.queueRun);
  state.queueRuns = [state.queueRun];
  state.mergedPullAvailable = false;
  expect(await check()).toMatchObject({ covered: false });
});

test("falls back to the pull request proof when the merge queue left no run", async () => {
  const { check } = fixture();
  expect(await check()).toEqual({ covered: true, run: 85, pull: 42, tree: sha("f") });
});
