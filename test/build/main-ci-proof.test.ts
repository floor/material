// test/build/main-ci-proof.test.ts
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { browserShards, GROUPS } from "../../scripts/ci-checks";
import { dispatchPreviewRun, verifyPreviewCi, verifyMainCi, type MainPush, type MergeProof } from "../../scripts/main-ci-proof";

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
    status: "completed", conclusion: "success", updated_at: "2026-11-27T15:29:00Z",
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
  const state = { push, pull, run, main, tested, sizeBase, proof, receiptAvailable: true, apiAvailable: true, mergedPullAvailable: true, queueRun, queueRuns: [] as typeof queueRun[] };
  const evidence = {
    async api<T>(path: string): Promise<T> {
      if (!state.apiAvailable) throw new Error("GitHub API unavailable");
      const prefix = "repos/owner/library/";
      const [route, query] = path.slice(prefix.length).split("?");
      expect(path).toStartWith(prefix);
      switch (route) {
        case `commits/${push.after}/pulls`: return (state.mergedPullAvailable ? [pull] : []) as T;
        case `git/commits/${push.after}`: return main as T;
        case `git/commits/${proof.merge}`: return tested as T;
        case "actions/workflows/ci.yml/runs":
          if (new URLSearchParams(query).get("event") === "merge_group") {
            expect(Object.fromEntries(new URLSearchParams(query))).toEqual({ event: "merge_group", head_sha: push.after, per_page: "5" });
            return { workflow_runs: state.queueRuns } as T;
          }
          expect(Object.fromEntries(new URLSearchParams(query))).toEqual({
            event: "pull_request", branch: pull.head.ref, head_sha: pull.head.sha,
            created: `<=${pull.merged_at}`, per_page: "1",
          });
          return { workflow_runs: [run] } as T;
        default: throw new Error(`Unexpected request ${path}`);
      }
    },
    async receipt(runId: number) {
      expect(runId).toBe(run.id);
      if (!state.receiptAvailable) throw new Error("expired artifact");
      return proof;
    },
    async sizeBase(before: string) {
      expect(before).toBe(push.before);
      return sizeBase;
    },
  };
  return { state, check: () => verifyMainCi(push, evidence) };
}

test("reuses green CI on the final PR merge ref with the same tree and size inputs", async () => {
  const { check } = fixture();
  expect(await check()).toEqual({ covered: true, run: 85, pull: 42, tree: sha("f") });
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

test("preview proof requires the newest fresh exact-SHA dispatch and the complete matrix", async () => {
  const target = { repository: "owner/library", repositoryId: 7, sha: sha("a"), run: 85 };
  const time = Date.parse("2026-12-06T15:00:00Z");
  const current = {
    id: 85, repository: { id: 7 }, head_repository: { id: 7 },
    path: ".github/workflows/ci.yml", event: "workflow_dispatch",
    status: "completed", conclusion: "success",
    updated_at: "2026-12-06T14:45:00Z", created_at: "2026-12-06T14:05:00Z",
    head_sha: target.sha, head_branch: "next",
  };
  const full = [
    "changes", "static", "tests", "build", "package", "identity", "ssr-worker", "ci-ok", "check",
    ...browserShards(GROUPS).map(({ group }) => `browser (${group})`),
    ...["material-factories", "material-elements", "material-web", "m3e", "beercss", "micl"].map(name => `comparator (${name})`),
  ].map(name => ({ name, conclusion: "success" }));
  let runs = [current];
  let jobs = full;
  const evidence = {
    async api<T>() { return { workflow_runs: runs } as T; },
    async jobs() { return jobs; },
  };
  const check = () => verifyPreviewCi(target, evidence, time);
  expect(await check()).toMatchObject({ ok: true, run: 85 });
  for (const bad of [
    { head_sha: sha("b") }, { head_branch: "main" }, { path: ".github/workflows/another.yml" },
    { repository: { id: 9 } }, { head_repository: { id: 9 } }, { event: "push" },
    { updated_at: "2026-12-06T13:59:59Z" },
  ]) {
    runs = [{ ...current, ...bad }];
    expect((await check()).ok).toBe(false);
  }
  for (const [status, conclusion] of [["in_progress", ""], ["completed", "failure"]]) {
    runs = [current, { ...current, id: 86, created_at: "2026-12-06T14:10:00Z", status, conclusion }];
    expect((await check()).ok).toBe(false);
    expect((await verifyPreviewCi({ ...target, run: undefined }, evidence, time)).ok).toBe(false);
  }
  runs = [current];
  jobs = full.filter(job => !job.name.startsWith("browser")).concat(full.filter(job => job.name.startsWith("browser")).slice(1));
  expect((await check()).message).toContain("missing green jobs: browser (");
});


const dispatchTarget = { repository: "owner/library", repositoryId: 7, sha: sha("a") };

test("dispatch takes the documented 200 response ID without a lookup", async () => {
  for (const workflow of ["publish.yml", "ci.yml"] as const) {
    const args: string[][] = [];
    const candidate = workflow === "publish.yml" ? { dryRun: true, force: false } : undefined;
    const run = await dispatchPreviewRun(workflow, dispatchTarget, candidate, async command => {
      args.push(command);
      return JSON.stringify({ workflow_run_id: 85, run_url: "api-url", html_url: "web-url" });
    });
    expect(run).toBe(85);
    expect(args).toHaveLength(1);
    expect(args[0]).toContain("X-GitHub-Api-Version: 2022-11-28");
    expect(args[0]).toContain(`repos/owner/library/actions/workflows/${workflow}/dispatches`);
    expect(args[0]).toContain("ref=next");
    expect(args[0]).toContain(`inputs[expected_sha]=${dispatchTarget.sha}`);
    const details = args[0].indexOf("return_run_details=true");
    expect(details).toBeGreaterThan(0);
    expect(args[0][details - 1]).toBe("-F");
    expect(args[0].includes("inputs[dry_run]=true")).toBe(Boolean(candidate));
  }
  await expect(dispatchPreviewRun("ci.yml", dispatchTarget, undefined, async () => "{}"))
    .rejects.toThrow("Invalid run ID");
});

function emptyDispatch(mode: "unique" | "none" | "ambiguous" | "incomplete", workflow: "ci.yml" | "publish.yml" = "ci.yml") {
  let queries = 0;
  const invoke = async (args: string[]) => {
    if (args.includes("POST")) {
      expect(args).toContain("X-GitHub-Api-Version: 2022-11-28");
      expect(args).toContain("return_run_details=true");
      return "";
    }
    queries++;
    const [path, search] = args[args.length - 1].split("?");
    const query = new URLSearchParams(search);
    expect(path).toBe(`repos/owner/library/actions/workflows/${workflow}/runs`);
    expect(query.get("head_sha")).toBe(dispatchTarget.sha);
    expect(query.get("branch")).toBe("next");
    expect(query.get("event")).toBe("workflow_dispatch");
    const timestamp = Date.parse(query.get("created")!.slice(2));
    expect(Number.isFinite(timestamp)).toBe(true);
    const run = {
      id: 8, repository: { id: 7 }, head_repository: { id: 7 },
      path: `.github/workflows/${workflow}`, event: "workflow_dispatch", head_branch: "next",
      head_sha: dispatchTarget.sha, created_at: new Date(timestamp + 1000).toISOString(),
    };
    const workflow_runs = [
      { ...run, id: 11, created_at: new Date(timestamp - 1000).toISOString() },
      { ...run, id: 12, path: ".github/workflows/other.yml" },
      { ...run, id: 13, head_sha: sha("b") },
      { ...run, id: 14, head_repository: { id: 10 } },
      { ...run, id: 15, head_branch: "main" },
      { ...run, id: 16, event: "push" },
    ];
    if (mode === "ambiguous" || (mode === "unique" && queries > 1)) workflow_runs.push(run);
    if (mode === "ambiguous" && queries > 1) workflow_runs.push({ ...run, id: 9 });
    return JSON.stringify({ workflow_runs, total_count: workflow_runs.length + Number(mode === "incomplete") });
  };
  return dispatchPreviewRun(workflow, dispatchTarget, undefined, invoke, async () => {});
}

test("an empty dispatch response finds a unique new exact match after indexing", async () => {
  expect(await emptyDispatch("unique")).toBe(8);
  expect(await emptyDispatch("unique", "publish.yml")).toBe(8);
});

test("an empty dispatch fails clearly on competing, missing or incomplete matches", async () => {
  await expect(emptyDispatch("ambiguous")).rejects.toThrow("matching runs 8, 9");
  await expect(emptyDispatch("none")).rejects.toThrow("empty body and no new matching run");
  await expect(emptyDispatch("incomplete")).rejects.toThrow("run search returned incomplete results");
});
