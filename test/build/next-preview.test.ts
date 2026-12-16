import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nextVersion, previewIsCurrent, fullNightlyGreen, stampPreviewManifest, verifyPreviewTags } from "../../scripts/next-preview";
import { run } from "../../scripts/package-fixture";

const sha = "a".repeat(40);
const other = "b".repeat(40);
const tags = { latest: "3.19.0", next: "3.20.0-next.4" };
const scheduled = { id: 42, event: "schedule", path: ".github/workflows/ci.yml", status: "completed", conclusion: "success" };
const nightly = {
  sha, context: "nightly", state: "success", creator: { login: "github-actions[bot]" },
  target_url: "https://github.com/floor/material/actions/runs/42",
};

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

test("requires the latest full nightly to succeed on the pinned next revision", () => {
  expect(fullNightlyGreen(sha, scheduled, [nightly])).toBe(true);
  expect(fullNightlyGreen(sha, undefined, [nightly])).toBe(false);
  expect(fullNightlyGreen(sha, scheduled, [])).toBe(false);
  for (const candidate of [
    { ...scheduled, event: "push" }, { ...scheduled, path: ".github/workflows/other.yml" },
    { ...scheduled, status: "in_progress", conclusion: null }, { ...scheduled, conclusion: "failure" },
    { ...scheduled, id: 43 },
  ]) expect(fullNightlyGreen(sha, candidate, [nightly])).toBe(false);
  for (const receipt of [
    { ...nightly, sha: other }, { ...nightly, state: "failure" },
    { ...nightly, creator: { login: "another-user" } },
    { ...nightly, target_url: "https://github.com/elsewhere/material/actions/runs/42" },
  ]) expect(fullNightlyGreen(sha, scheduled, [receipt])).toBe(false);
  expect(fullNightlyGreen(sha, scheduled, [{ ...nightly, state: "failure" }, nightly])).toBe(false);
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
    on: { schedule: { cron: string }[] };
    jobs: Record<string, { if?: string; needs?: string; permissions: Record<string, string>; steps: { run?: string; uses?: string }[] }>;
  };
  expect(workflow.on.schedule).toContainEqual({ cron: "0 18 * * *" });
  const verify = workflow.jobs["preview-verify"]!;
  const publish = workflow.jobs["preview-publish"]!;
  expect(verify.permissions).toEqual({ contents: "read", actions: "read", statuses: "read" });
  expect(publish.permissions).toEqual({ "id-token": "write" });
  expect(publish.needs).toBe("preview-verify");
  expect(publish.if).toContain("dry_run");
  expect(publish.steps.some(step => step.uses?.startsWith("actions/checkout@"))).toBe(false);
  const commands = publish.steps.map(step => step.run).join("\n");
  expect(commands).toMatch(/npm publish .*--provenance.*--tag next/);
  expect(commands).not.toContain("--tag latest");
  expect(commands).toContain("tags.latest !== process.env.PRIOR_LATEST");
  expect(workflow.jobs["preview-dist-tags"]!.steps.map(step => step.run).join("\n")).toContain("next-preview.ts tags");
  expect(verify.steps.map(step => step.run).join("\n")).not.toMatch(/git push|npm publish/);
});
