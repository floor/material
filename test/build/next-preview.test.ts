import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nextVersion, planPreviewVersion, previewIsCurrent, latestPreviewEntry, previewHasNoNewMerge, previewPublishedToday, fullNextPushGreen, fullNightlyGreen, verifyNextPrCi, stampPreviewManifest, verifyPreviewTags, pollPreviewTags, readPreviewTags } from "../../scripts/next-preview";
import { browserShards, GROUPS } from "../../scripts/ci-checks";
import { run } from "../../scripts/package-fixture";

const sha = "a".repeat(40);
const other = "b".repeat(40);
const tags = { latest: "3.19.0", next: "3.20.0-next.4" };
const materialRepo = { id: 31100067 };
const push = {
  id: 42, event: "push", path: ".github/workflows/ci.yml", head_branch: "next", head_sha: sha,
  status: "completed", conclusion: "success", run_attempt: 1,
  repository: materialRepo, head_repository: materialRepo,
};
const jobs = ["changes", "ci-ok", ...browserShards(GROUPS).map(({ group }) => `browser (${group})`)]
  .map(name => ({ name, run_id: 42, run_attempt: 1, head_sha: sha, status: "completed", conclusion: "success" }));

test("allocates an unused preview version in the target minor", () => {
  expect(nextVersion("3.20.4", [], undefined)).toBe("3.20.0-next.0");
  expect(nextVersion("3.20.0-next.2", [tags.next], tags.next)).toBe("3.20.0-next.5");
  expect(nextVersion("3.20.0", [tags.next, "3.20.0-next.12", "3.20.0-rc.50"], tags.next)).toBe("3.20.0-next.13");
  expect(nextVersion("3.20.4", [tags.next], "3.20.4")).toBe("3.20.0-next.5");
  expect(nextVersion("3.21.0", [tags.next], tags.next)).toBe("3.21.0-next.0");
  expect(() => nextVersion("3.20.0-rc.0", [], undefined)).toThrow();
  expect(() => nextVersion("3.020.0", [], undefined)).toThrow();
  expect(() => nextVersion("3.20.0", [], "3.20.0-rc.0")).toThrow();
  expect(() => nextVersion("3.20.0", ["3.21.0-next.0"], "3.21.0-next.0")).toThrow();
});

test("skips exactly the source revision already published", () => {
  expect(previewIsCurrent(sha, { gitHead: sha })).toBe(true);
  expect(previewIsCurrent(sha, { gitHead: other })).toBe(false);
  expect(previewIsCurrent(sha, {})).toBe(false);
  expect(previewIsCurrent(sha, undefined)).toBe(false);
  expect(() => previewIsCurrent(sha, { gitHead: "garbled" })).toThrow();
});

test("skips when next has no new merge since the last X.Y.0-next.N even if next dist-tag moved to stable", () => {
  const versions = {
    "3.20.0-next.8": { gitHead: other },
    "3.20.0-next.9": { gitHead: sha },
    "3.20.1": { gitHead: "c".repeat(40) },
  };
  expect(latestPreviewEntry(versions)).toEqual({ version: "3.20.0-next.9", gitHead: sha });
  // When dist-tag next moved to stable 3.20.1, next branch still at last preview sha must skip.
  expect(previewHasNoNewMerge(sha, versions, "3.20.1")).toEqual({ skip: true, lastPreview: "3.20.0-next.9" });
  // When next has a new merge not yet published in latest preview, proceed.
  expect(previewHasNoNewMerge("d".repeat(40), versions, "3.20.1")).toEqual({ skip: false, lastPreview: "3.20.0-next.9" });
});

test("enforces at most one preview per UTC day when todayUtc is supplied", () => {
  const times = { "3.20.0-next.4": "2026-12-17T04:10:00.000Z", "3.20.0": "2026-12-17T03:00:00.000Z" };
  expect(previewPublishedToday("3.20.0-next.4", times, "2026-12-17")).toBe(true);
  expect(previewPublishedToday("3.20.0-next.4", times, "2026-12-18")).toBe(false);
  expect(previewPublishedToday("3.20.0", times, "2026-12-17")).toBe(false);
  expect(previewPublishedToday(undefined, times, "2026-12-17")).toBe(false);
});

test("accepts a green full push run on the exact next revision", () => {
  expect(fullNextPushGreen(sha, push, jobs)).toBe(true);
});

test("requires the same exact next revision and full browser matrix for manually dispatched CI", () => {
  const dispatch = { ...push, event: "workflow_dispatch" };
  expect(fullNextPushGreen(sha, dispatch, jobs)).toBe(true);
  expect(fullNextPushGreen(sha, { ...dispatch, head_sha: other }, jobs)).toBe(false);
  expect(fullNextPushGreen(sha, dispatch, jobs.filter(job => job.name !== "browser (host-01)"))).toBe(false);
});

test("requires both run repositories to be material", () => {
  const unrelated = { id: 50 };
  for (const candidate of [
    { ...push, repository: unrelated, head_repository: unrelated },
    { ...push, repository: unrelated },
    { ...push, head_repository: unrelated },
    { ...push, repository: undefined },
    { ...push, head_repository: null },
  ]) expect(fullNextPushGreen(sha, candidate, jobs)).toBe(false);
});

test("rejects unsuccessful or unfinished extra jobs but allows conditionally skipped jobs", () => {
  const extra = { ...jobs[0]!, name: "extra job" };
  expect(fullNextPushGreen(sha, push, [...jobs, { ...extra, conclusion: "skipped" }])).toBe(true);
  for (const patch of [
    { conclusion: "failure" }, { conclusion: "cancelled" }, { conclusion: "timed_out" },
    { status: "in_progress", conclusion: null }, { status: "queued", conclusion: null },
  ]) expect(fullNextPushGreen(sha, push, [...jobs, { ...extra, ...patch }])).toBe(false);
});

test("accepts a fully green second attempt and refuses jobs from a prior attempt", () => {
  const retry = { ...push, run_attempt: 2 };
  const retryJobs = jobs.map(job => ({ ...job, run_attempt: 2 }));
  expect(fullNextPushGreen(sha, retry, retryJobs)).toBe(true);
  expect(fullNextPushGreen(sha, retry, jobs)).toBe(false);
});

test("allows a newer next browser shard alongside every expected shard", () => {
  expect(fullNextPushGreen(sha, push, [...jobs, { ...jobs[0]!, name: "browser (extra-next-group)" }])).toBe(true);
});

test("refuses other revisions, untrusted events or incomplete workflow runs", () => {
  for (const candidate of [
    undefined, { ...push, event: "schedule" }, { ...push, path: ".github/workflows/other.yml" },
    { ...push, head_branch: "main" }, { ...push, head_sha: other },
    { ...push, status: "in_progress", conclusion: null }, { ...push, conclusion: "failure" },
  ]) expect(fullNextPushGreen(sha, candidate, jobs)).toBe(false);
});

test("refuses partial matrices and failed, missing or incomplete jobs", () => {
  expect(fullNextPushGreen(sha, push, jobs.filter(job => !job.name.startsWith("browser (") ||
    job.name.startsWith("browser (host-")))).toBe(false);
  for (const name of ["changes", "ci-ok", "browser (host-01)"]) {
    expect(fullNextPushGreen(sha, push, jobs.filter(job => job.name !== name))).toBe(false);
    for (const patch of [
      { conclusion: "failure" }, { status: "in_progress", conclusion: null },
      { conclusion: "skipped" }, { head_sha: other }, { run_id: 41 },
    ]) expect(fullNextPushGreen(sha, push, jobs.map(job => job.name === name ? { ...job, ...patch } : job))).toBe(false);
  }
  expect(fullNextPushGreen(sha, push, [...jobs, jobs[0]!])).toBe(false);
});

test("accepts a green scheduled run only with a trusted nightly status on the exact next revision", () => {
  const scheduled = { ...push, event: "schedule", head_branch: "main", head_sha: other };
  const receipt = {
    sha, context: "nightly", state: "success", creator: { login: "github-actions[bot]" },
    target_url: "https://github.com/floor/material/actions/runs/42",
  };
  expect(fullNightlyGreen(sha, scheduled, [receipt])).toBe(true);
  expect(fullNightlyGreen(sha, scheduled, [])).toBe(false);
  expect(fullNightlyGreen(sha, push, [receipt])).toBe(false);
  expect(fullNightlyGreen(sha, { ...scheduled, conclusion: "failure" }, [receipt])).toBe(false);
  for (const patch of [
    { sha: other }, { state: "failure" }, { context: "unrelated" }, { creator: { login: "another-user" } },
    { target_url: "https://github.com/floor/material/actions/runs/41" },
  ]) expect(fullNightlyGreen(sha, scheduled, [{ ...receipt, ...patch }])).toBe(false);
  expect(fullNightlyGreen(sha, scheduled, [{ ...receipt, state: "failure" }, receipt])).toBe(false);
});

test("accepts a merged same-repository PR only when its full CI and size receipt cover the exact next tree", async () => {
  const repository = { id: 7, full_name: "floor/material" };
  const base = "c".repeat(40);
  const tree = "d".repeat(40);
  const tested = "e".repeat(40);
  const mergedAt = "2026-12-16T13:00:00Z";
  const updatedAt = "2026-12-16T12:00:00Z";
  const pull = { number: 44, merged_at: mergedAt, merge_commit_sha: sha, body: "",
    base: { ref: "next", repo: repository }, head: { ref: "train", sha: other, repo: repository } };
  const prRun = { ...push, event: "pull_request", head_sha: other, head_branch: "train", repository,
    head_repository: repository, updated_at: updatedAt, run_attempt: 1 };
  const commit = (id: string, hash = tree) => ({ sha: id, tree: { sha: hash }, parents: [{ sha: base }, { sha: other }] });
  const prJobs = [...jobs, ...["build", "package", "comparator (react)"].map(name => ({ ...jobs[0]!, name }))]
    .map(job => ({ ...job, head_sha: other }));
  const proof = { run: 42, pull: 44, head: other, merge: tested, sizeTag: "v3.19.0", sizeBase: base,
    body: new Bun.CryptoHasher("sha256").update("").digest("hex") };
  const root = "repos/floor/material";
  const fixtures: Record<string, unknown> = {
    [root]: repository, [`${root}/commits/${sha}/pulls`]: [pull], [`${root}/git/commits/${sha}`]: commit(sha),
    [`${root}/git/commits/${other}`]: commit(other), [`${root}/git/commits/${tested}`]: commit(tested),
    [`${root}/actions/workflows/ci.yml/runs`]: { workflow_runs: [prRun] },
    [`${root}/actions/runs/42`]: prRun,
  };
  const evidence = (overrides: Record<string, unknown> = {}, runJobs = prJobs, receipt = proof) => ({
    async api<T>(path: string): Promise<T> {
      const key = path.split("?")[0]!;
      return (key in overrides ? overrides[key] : fixtures[key]) as T;
    },
    async receipt() { return receipt; },
    async sizeBase() { return { tag: "v3.19.0", commit: base }; },
    async attemptJobs() { return runJobs; },
  });
  expect(await verifyNextPrCi(sha, evidence())).toBe(true);
  for (const overrides of [
    { [`${root}/git/commits/${other}`]: commit(other, other) },
    { [`${root}/git/commits/${tested}`]: commit(tested, other) },
    { [`${root}/commits/${sha}/pulls`]: [{ ...pull, head: { ...pull.head, repo: { id: 9 } } }] },
    { [`${root}/actions/workflows/ci.yml/runs`]: { workflow_runs: [{ ...prRun, updated_at: "2026-12-17T00:00:00Z" }] } },
    { [`${root}/actions/runs/42`]: { ...prRun, run_attempt: 2 } },
  ]) expect(await verifyNextPrCi(sha, evidence(overrides))).toBe(false);
  expect(await verifyNextPrCi(sha, evidence({}, prJobs.filter(job => !job.name.startsWith("browser (") ||
    job.name.startsWith("browser (host-"))))).toBe(false);
  expect(await verifyNextPrCi(sha, evidence({}, prJobs.map(job => job.name === "ci-ok" ?
    { ...job, conclusion: "failure" } : job)))).toBe(false);
  expect(await verifyNextPrCi(sha, evidence({}, prJobs, { ...proof, body: other }))).toBe(false);
});

test("stamps the packed manifest without editing the repository manifest", async () => {
  const original = await Bun.file("package.json").text();
  const head = await run(["git", "rev-parse", "HEAD"]);
  const directory = await mkdtemp(join(tmpdir(), "material-preview-test-"));
  try {
    await Bun.write(join(directory, "package.json"), '{"name":"material","version":"3.20.0"}');
    await stampPreviewManifest(directory, "3.20.0-next.6", sha);
    const [pack] = JSON.parse(await run(["npm", "pack", "--json", "--ignore-scripts"], directory));
    const data = JSON.parse(await run(["tar", "-xzOf", join(directory, pack.filename), "package/package.json"]));
    expect(data).toMatchObject({ name: "material", version: "3.20.0-next.6", gitHead: sha });
    expect(await Bun.file("package.json").text()).toBe(original);
    expect(await run(["git", "rev-parse", "HEAD"])).toBe(head);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 20_000);

test("verifies the next tag and rejects any latest change or next <= latest", async () => {
  expect(() => verifyPreviewTags(tags, "3.20.0-next.4", "3.19.0")).not.toThrow();
  expect(() => verifyPreviewTags(tags, "3.20.0-next.5", "3.19.0")).toThrow();
  expect(() => verifyPreviewTags(tags, "3.20.0-next.4", "3.18.6")).toThrow();
  // G3: next preview <= npm latest must fail before publish (planPreviewVersion) AND after publish (verify/poll).
  expect(() => planPreviewVersion("3.20.1", ["3.20.0-next.10"], "3.20.1", "3.20.1")).toThrow(/strictly greater than npm latest/);
  expect(() => planPreviewVersion("3.20.0", ["3.20.0-next.10"], "3.20.0", "3.20.0")).toThrow(/strictly greater than npm latest/);
  expect(planPreviewVersion("3.21.0", ["3.20.0-next.10"], "3.20.1", "3.20.1")).toBe("3.21.0-next.0");
  expect(() => verifyPreviewTags({ latest: "3.20.1", next: "3.20.0-next.10" }, "3.20.0-next.10", "3.20.1")).toThrow(/strictly greater than npm latest/);
  expect(() => verifyPreviewTags({ latest: "3.20.0", next: "3.20.0-next.10" }, "3.20.0-next.10", "3.20.0")).toThrow(/strictly greater than npm latest/);
  await expect(pollPreviewTags({
    version: "3.20.0-next.10",
    latest: "3.20.1",
    fetchTags: async () => ({ latest: "3.20.1", next: "3.20.0-next.10" }),
    sleep: async () => {},
  })).rejects.toThrow(/strictly greater than npm latest/);
});

function fakeClock() {
  let time = 0;
  const sleeps: number[] = [];
  return {
    now: () => time,
    sleep: async (ms: number) => { sleeps.push(ms); time += ms; },
    sleeps,
    get time() { return time; },
  };
}

test("polls npm dist-tags through a transient stale next tag past 50 seconds", async () => {
  const clock = fakeClock();
  const reads = [
    { latest: "3.19.0", next: "3.20.0-next.8" },
    { latest: "3.19.0", next: "3.20.0-next.8" },
    { latest: "3.19.0", next: "3.20.0-next.8" },
    { latest: "3.19.0", next: "3.20.0-next.8" },
    { latest: "3.19.0", next: "3.20.0-next.9" },
  ];
  let index = 0;
  const result = await pollPreviewTags({
    version: "3.20.0-next.9",
    latest: "3.19.0",
    fetchTags: async () => reads[Math.min(index++, reads.length - 1)]!,
    sleep: clock.sleep,
    now: clock.now,
  });
  expect(result).toEqual({ latest: "3.19.0", next: "3.20.0-next.9" });
  expect(clock.time).toBe(60_000);
  expect(clock.sleeps).toEqual([5_000, 10_000, 15_000, 30_000]);
});

test("fails at the ~10 minute bound quoting the last next and latest values", async () => {
  const clock = fakeClock();
  const stale = { latest: "3.19.0", next: "3.20.0-next.8" };
  let calls = 0;
  let error: Error | undefined;
  try {
    await pollPreviewTags({
      version: "3.20.0-next.9",
      latest: "3.19.0",
      fetchTags: async () => { calls += 1; return stale; },
      sleep: clock.sleep,
      now: clock.now,
    });
  } catch (caught) {
    error = caught as Error;
  }
  expect(error).toBeDefined();
  expect(error!.message).toContain("600");
  expect(error!.message).toContain("next=3.20.0-next.8");
  expect(error!.message).toContain("latest=3.19.0");
  expect(clock.time).toBe(600_000);
  expect(calls).toBeGreaterThan(10);
});

test("fails immediately when npm latest drifts from PRIOR_LATEST", async () => {
  const clock = fakeClock();
  let calls = 0;
  let error: Error | undefined;
  try {
    await pollPreviewTags({
      version: "3.20.0-next.9",
      latest: "3.19.0",
      fetchTags: async () => { calls += 1; return { latest: "3.20.0", next: "3.20.0-next.8" }; },
      sleep: clock.sleep,
      now: clock.now,
    });
  } catch (caught) {
    error = caught as Error;
  }
  expect(error).toBeDefined();
  expect(error!.message).toContain("latest");
  expect(error!.message).toContain("3.20.0");
  expect(calls).toBe(1);
  expect(clock.sleeps).toEqual([]);
});

test("retries HTTP errors and quotes the last error at the poll bound", async () => {
  const clock = fakeClock();
  let calls = 0;
  let error: Error | undefined;
  try {
    await pollPreviewTags({
      version: "3.20.0-next.9",
      latest: "3.19.0",
      fetchTags: async () => { calls += 1; throw new Error("npm dist-tags request failed: HTTP 503"); },
      sleep: clock.sleep,
      now: clock.now,
    });
  } catch (caught) {
    error = caught as Error;
  }
  expect(error).toBeDefined();
  expect(error!.message).toContain("HTTP 503");
  expect(clock.time).toBe(600_000);
  expect(calls).toBeGreaterThan(10);
});

test("reads dist-tags with Cache-Control no-cache and reports HTTP failures", async () => {
  let seenUrl = "";
  let seenHeaders: HeadersInit | undefined;
  const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    seenUrl = String(url);
    seenHeaders = init?.headers;
    return new Response(JSON.stringify({ latest: "3.19.0", next: "3.20.0-next.9" }), { status: 200 });
  }) as unknown as typeof fetch;
  const read = await readPreviewTags("https://example.test/dist-tags", fakeFetch);
  expect(read).toEqual({ latest: "3.19.0", next: "3.20.0-next.9" });
  expect(seenUrl).toBe("https://example.test/dist-tags");
  const headers = seenHeaders as Record<string, string> | Headers;
  expect(headers instanceof Headers ? headers.get("Cache-Control") : headers["Cache-Control"]).toBe("no-cache");
  const failing = (async () => new Response("unavailable", { status: 503 })) as unknown as typeof fetch;
  await expect(readPreviewTags("https://example.test/dist-tags", failing)).rejects.toThrow("HTTP 503");
});

test("the scheduled verifier is separate from the trusted publisher", async () => {
  const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
  const workflow = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as {
    on: { schedule: { cron: string }[]; workflow_dispatch: { inputs: Record<string, unknown> } };
    jobs: Record<string, { if?: string; needs?: string; permissions: Record<string, string>; steps: { run?: string; uses?: string }[] }>;
  };
  expect(workflow.on.schedule).toContainEqual({ cron: "17 2 * * *" });
  expect(workflow.on.schedule).toContainEqual({ cron: "17 14 * * *" });
  expect(workflow.on.workflow_dispatch.inputs.preview).toMatchObject({ type: "boolean", default: false });
  expect(workflow.on.workflow_dispatch.inputs.dry_run).toMatchObject({ type: "boolean", default: true });
  const verify = workflow.jobs["preview-verify"]!;
  const publish = workflow.jobs["preview-publish"]!;
  expect(verify.permissions).toEqual({ contents: "read", actions: "read", statuses: "read" });
  const proof = verify.steps.find(step => step.run?.includes("next-preview.ts nightly-proof"))?.run ?? "";
  expect(proof).toContain("for event in push workflow_dispatch");
  expect(proof).toContain('branch=next&event=$event&head_sha=$SOURCE_SHA');
  expect(proof).toContain('actions/runs/$run/attempts/$attempt/jobs');
  expect(publish.permissions).toEqual({ "id-token": "write" });
  expect(publish.needs).toBe("preview-verify");
  for (const job of [verify, publish]) {
    expect(job.if).toContain("github.event_name == 'schedule' && github.ref == 'refs/heads/main'");
    expect(job.if).toContain("github.event_name == 'workflow_dispatch' && inputs.preview");
    expect(job.if).toContain("github.ref == 'refs/heads/next'");
  }
  expect(publish.if).toContain("!inputs.dry_run");
  expect(publish.steps.some(step => step.uses?.startsWith("actions/checkout@"))).toBe(false);
  const commands = publish.steps.map(step => step.run).join("\n");
  expect(commands).toMatch(/npm publish .*--provenance.*--tag next/);
  expect(commands).not.toContain("--tag latest");
  expect(commands).toContain("tags.latest !== process.env.PRIOR_LATEST");
  const distTagsSteps = workflow.jobs["preview-dist-tags"]!.steps.map(step => step.run).join("\n");
  expect(distTagsSteps).toContain("next-preview.ts poll-tags");
  expect(distTagsSteps).toContain('poll-tags "$VERSION" "$PRIOR_LATEST"');
  expect(distTagsSteps).not.toContain("for delay in 1 2 4 8 16");
  expect(distTagsSteps).not.toContain('sleep "$delay"');
  expect(verify.steps.map(step => step.run).join("\n")).not.toMatch(/git push|npm publish/);
});
