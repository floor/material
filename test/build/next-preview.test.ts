import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nextVersion, previewIsCurrent, fullNextPushGreen, fullNightlyGreen, verifyNextPrCi, stampPreviewManifest, verifyPreviewTags } from "../../scripts/next-preview";
import { browserShards, GROUPS } from "../../scripts/ci-checks";
import { run } from "../../scripts/package-fixture";

const sha = "a".repeat(40);
const other = "b".repeat(40);
const tags = { latest: "3.19.0", next: "3.20.0-next.4" };
const push = {
  id: 42, event: "push", path: ".github/workflows/ci.yml", head_branch: "next", head_sha: sha,
  status: "completed", conclusion: "success",
};
const jobs = ["changes", "ci-ok", ...browserShards(GROUPS).map(({ group }) => `browser (${group})`)]
  .map(name => ({ name, run_id: 42, head_sha: sha, status: "completed", conclusion: "success" }));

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

test("accepts a green full push run on the exact next revision", () => {
  expect(fullNextPushGreen(sha, push, jobs)).toBe(true);
});

test("allows a newer next browser shard alongside every expected shard", () => {
  expect(fullNextPushGreen(sha, push, [...jobs, { ...jobs[0]!, name: "browser (extra-next-group)" }])).toBe(true);
});

test("refuses other revisions and non-push or incomplete workflow runs", () => {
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
});

test("verifies the next tag and rejects any latest change", () => {
  expect(() => verifyPreviewTags(tags, "3.20.0-next.4", "3.19.0")).not.toThrow();
  expect(() => verifyPreviewTags(tags, "3.20.0-next.5", "3.19.0")).toThrow();
  expect(() => verifyPreviewTags(tags, "3.20.0-next.4", "3.18.6")).toThrow();
});

test("the scheduled verifier is separate from the trusted publisher", async () => {
  const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
  const workflow = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as {
    on: { schedule: { cron: string }[]; workflow_dispatch: { inputs: Record<string, unknown> } };
    jobs: Record<string, { if?: string; needs?: string; permissions: Record<string, string>; steps: { run?: string; uses?: string }[] }>;
  };
  expect(workflow.on.schedule).toContainEqual({ cron: "0 18 * * *" });
  expect(workflow.on.workflow_dispatch.inputs.preview).toMatchObject({ type: "boolean", default: false });
  expect(workflow.on.workflow_dispatch.inputs.dry_run).toMatchObject({ type: "boolean", default: true });
  const verify = workflow.jobs["preview-verify"]!;
  const publish = workflow.jobs["preview-publish"]!;
  expect(verify.permissions).toEqual({ contents: "read", actions: "read", statuses: "read" });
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
  expect(workflow.jobs["preview-dist-tags"]!.steps.map(step => step.run).join("\n")).toContain("next-preview.ts tags");
  expect(verify.steps.map(step => step.run).join("\n")).not.toMatch(/git push|npm publish/);
});
