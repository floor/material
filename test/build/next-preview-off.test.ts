// test/build/next-preview-off.test.ts
//
// Stopping next preview publishes must not touch the stable release path:
// the tag jobs, the release-on-merge jobs and the rollback jobs stay byte-for-byte
// the same as before the change.
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as {
  on: { push: { branches: string[]; tags: string[] } };
  concurrency: Record<string, unknown>;
  jobs: Record<string, unknown>;
};

const STABLE_JOBS = [
  "verify",
  "publish",
  "dist-tags",
  "github-release",
  "release-verify",
  "release-publish",
  "release-dist-tags",
  "release-github",
  "rollback-verify",
  "rollback-latest",
];

test("the stable release jobs are unchanged by stopping next preview publishes", () => {
  for (const name of STABLE_JOBS) {
    expect(workflow.jobs[name], `publish.yml has no job ${name}`).toBeDefined();
  }
  const snapshot = Object.fromEntries(STABLE_JOBS.map((name) => [name, workflow.jobs[name]]));
  const hash = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
  expect(hash).toBe("30fbd3997c9a081dc59a362606cb7cf8b336a7135a2839d4a87c7a17cf32917d");
});

test("the release workflow keeps its push triggers and queues all npm writers", () => {
  expect(workflow.on.push).toEqual({ branches: ["main", "next"], tags: ["v*"] });
  expect(workflow.concurrency).toEqual({ group: "material-npm-publish", queue: "max", "cancel-in-progress": false });
});
