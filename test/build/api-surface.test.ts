// test/build/api-surface.test.ts
import { expect, test } from "bun:test";
import {
  API_SURFACE_FIXTURE_FILES,
  apiSurfaceChanges,
  apiSurfaceFailureMessage,
  apiSurfaceStatusDescription,
  packageExportsChanged,
} from "../../scripts/api-surface";
import { publishApiSurface } from "../../scripts/release/api-surface";
import type { PrSignalRequest } from "../../scripts/pr-policy-signal";

const { YAML } = Bun as unknown as { YAML: { parse(text: string): Record<string, any> } };
const repository = "floor/material";
const headRepo = "alice/material";
const head = "1".repeat(40);
const baseSha = "2".repeat(40);
const branch = "fix/button-shape";

const basePackage = JSON.stringify({
  name: "material",
  version: "3.24.0",
  exports: {
    ".": { types: "./dist/index.d.ts", import: "./dist/index.js" },
    "./core": { types: "./dist/core.d.ts", import: "./dist/core.js" },
  },
  scripts: { build: "bun run build" },
});

const pull = (labels: string[] = ["backport"]) => ({
  number: 42,
  state: "open",
  title: "fix(button): preserve shape",
  labels: labels.map((name) => ({ name })),
  head: { sha: head, ref: branch, repo: { full_name: headRepo } },
  base: { sha: baseSha, ref: "next", repo: { full_name: repository } },
});

const run = {
  event: "pull_request",
  path: ".github/workflows/pr-policy-signal.yml",
  conclusion: "success",
  repository: { full_name: repository },
  head_repository: { full_name: headRepo },
  head_branch: branch,
  head_sha: head,
  pull_requests: [{ number: 42 }],
};

const contents = (text: string) => Response.json({
  type: "file",
  encoding: "base64",
  content: Buffer.from(text, "utf8").toString("base64"),
});

test("the public API surface is the three export fixtures and package.json exports", () => {
  expect(API_SURFACE_FIXTURE_FILES).toEqual([
    "scripts/fixtures/root-exports.json",
    "scripts/fixtures/component-exports.json",
    "scripts/fixtures/type-shapes.json",
  ]);
  expect(apiSurfaceChanges(["README.md", "src/button.ts"], basePackage, basePackage)).toEqual([]);
  for (const file of API_SURFACE_FIXTURE_FILES) {
    expect(apiSurfaceChanges([file], basePackage, basePackage)).toEqual([file]);
  }
  const changedExports = JSON.stringify({
    ...JSON.parse(basePackage),
    exports: {
      ".": { types: "./dist/index.d.ts", import: "./dist/index.js" },
      "./core": { types: "./dist/core.d.ts", import: "./dist/core.js" },
      "./extra": "./dist/extra.js",
    },
  });
  expect(packageExportsChanged(basePackage, basePackage)).toBe(false);
  expect(packageExportsChanged(basePackage, changedExports)).toBe(true);
  expect(apiSurfaceChanges(["package.json"], basePackage, changedExports)).toEqual(["package.json exports"]);
  const scriptsOnly = JSON.stringify({
    ...JSON.parse(basePackage),
    version: "3.24.1",
    scripts: { build: "bun run scripts/build.ts", backport: "bun run scripts/backport.ts" },
  });
  expect(apiSurfaceChanges(["package.json"], basePackage, scriptsOnly)).toEqual([]);
  const all = apiSurfaceChanges(
    ["package.json", ...API_SURFACE_FIXTURE_FILES],
    basePackage,
    changedExports,
  );
  expect(all).toEqual([...API_SURFACE_FIXTURE_FILES, "package.json exports"]);
  expect(apiSurfaceFailureMessage(all)).toContain("package.json exports");
  for (const file of API_SURFACE_FIXTURE_FILES) expect(apiSurfaceFailureMessage(all)).toContain(file);
  expect(apiSurfaceStatusDescription(all).length).toBeLessThanOrEqual(140);
  for (const file of API_SURFACE_FIXTURE_FILES) expect(apiSurfaceStatusDescription(all)).toContain(file);
});

const mergeBaseSha = "3".repeat(40);

const mock = (options: {
  current?: ReturnType<typeof pull>;
  openPulls?: ReturnType<typeof pull>[];
  files?: string[];
  basePkg?: string;
  mergeBasePkg?: string;
  headPkg?: string;
  writes?: { path: string; data: any }[];
} = {}) => {
  const current = options.current ?? pull();
  const openPulls = options.openPulls ?? [current];
  const files = options.files ?? ["scripts/fixtures/root-exports.json"];
  const basePkg = options.basePkg ?? basePackage;
  const mergeBasePkg = options.mergeBasePkg ?? options.basePkg ?? basePackage;
  const headPkg = options.headPkg ?? basePackage;
  const writes = options.writes ?? [];
  const request: PrSignalRequest = async (path, method, data) => {
    if (method === "POST") {
      writes.push({ path, data });
      return new Response(null, { status: 201 });
    }
    if (path === "pulls/42") return Response.json(current);
    if (path.startsWith("pulls?")) return Response.json(openPulls);
    if (path.startsWith("pulls/42/files")) {
      const url = new URL(path, "https://api.example.invalid/");
      const page = Number(url.searchParams.get("page") ?? "1");
      const per = Number(url.searchParams.get("per_page") ?? "100");
      return Response.json(files.slice((page - 1) * per, page * per).map((filename) => ({ filename })));
    }
    if (path.startsWith(`compare/${baseSha}...${head}`)) {
      return Response.json({ status: "ahead", merge_base_commit: { sha: mergeBaseSha } });
    }
    if (path === `contents/package.json?ref=${baseSha}`) return contents(basePkg);
    if (path === `contents/package.json?ref=${mergeBaseSha}`) return contents(mergeBasePkg);
    if (path === `contents/package.json?ref=${head}`) return contents(headPkg);
    throw new Error(`unexpected request ${path}`);
  };
  return { request, writes };
};

test("unlabelled and no-backport pull requests pass even when the API surface changes", async () => {
  for (const labels of [[], ["no-backport"]]) {
    const { request, writes } = mock({ current: pull(labels) });
    expect(await publishApiSurface(request, { workflow_run: run }, repository)).toBe(0);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      path: `statuses/${head}`,
      data: { context: "api-surface", state: "success" },
    });
  }
});

test("a backport pull request fails when a public API fixture or package.json exports changes", async () => {
  const fixtures = mock({
    files: ["src/button.ts", ...API_SURFACE_FIXTURE_FILES],
  });
  expect(await publishApiSurface(fixtures.request, { workflow_run: run }, repository)).toBe(0);
  expect(fixtures.writes[0]).toMatchObject({
    path: `statuses/${head}`,
    data: { context: "api-surface", state: "failure" },
  });
  for (const file of API_SURFACE_FIXTURE_FILES) {
    expect(fixtures.writes[0]!.data.description).toContain(file);
  }

  const exportsChanged = JSON.stringify({
    ...JSON.parse(basePackage),
    exports: {
      ".": { types: "./dist/index.d.ts", import: "./dist/index.js" },
      "./core": { types: "./dist/core.d.ts", import: "./dist/other.js" },
    },
  });
  const exportsMock = mock({
    files: ["package.json"],
    headPkg: exportsChanged,
  });
  expect(await publishApiSurface(exportsMock.request, { workflow_run: run }, repository)).toBe(0);
  expect(exportsMock.writes[0]).toMatchObject({
    path: `statuses/${head}`,
    data: { context: "api-surface", state: "failure" },
  });
  expect(exportsMock.writes[0]!.data.description).toContain("package.json exports");
});

test("package exports are compared at the PR merge base, not the later base tip", async () => {
  const laterTip = JSON.stringify({
    ...JSON.parse(basePackage),
    exports: {
      ".": { types: "./dist/index.d.ts", import: "./dist/index.js" },
      "./core": { types: "./dist/core.d.ts", import: "./dist/core.js" },
      "./added-after-the-pr": "./dist/extra.js",
    },
  });
  const { request, writes } = mock({
    current: pull(["backport"]),
    files: ["package.json"],
    basePkg: laterTip,
    mergeBasePkg: basePackage,
    headPkg: basePackage,
  });
  expect(await publishApiSurface(request, { workflow_run: run }, repository)).toBe(0);
  expect(writes[0]).toMatchObject({
    path: `statuses/${head}`,
    data: { context: "api-surface", state: "success" },
  });
});

test("a backport pull request passes when only non-surface files change", async () => {
  const scriptsOnly = JSON.stringify({
    ...JSON.parse(basePackage),
    scripts: { build: "bun run scripts/build.ts" },
  });
  const { request, writes } = mock({ files: ["scripts/release/backport.ts", "package.json"], headPkg: scriptsOnly });
  expect(await publishApiSurface(request, { workflow_run: run }, repository)).toBe(0);
  expect(writes[0]).toMatchObject({
    path: `statuses/${head}`,
    data: { context: "api-surface", state: "success" },
  });
});

test("a pull request into main is not checked by the next backport API surface gate", async () => {
  const mainPull = { ...pull(), base: { ...pull().base, ref: "main" } };
  const { request, writes } = mock({ current: mainPull, openPulls: [mainPull] });
  expect(await publishApiSurface(request, { workflow_run: run }, repository)).toBe(0);
  expect(writes).toEqual([]);
});

test("the API surface workflow trusts only the PR policy signal and posts statuses", async () => {
  const source = await Bun.file(".github/workflows/api-surface.yml").text();
  const wf = YAML.parse(source) as {
    on: { workflow_run: unknown };
    permissions: Record<string, string>;
    concurrency: { group: string; "cancel-in-progress": boolean };
    jobs: { "api-surface": { if: string; permissions: Record<string, string>; "timeout-minutes": number; steps: { uses?: string; with?: Record<string, unknown>; run?: string }[] } };
  };
  expect(wf.on.workflow_run).toEqual({ workflows: ["PR policy signal"], types: ["completed"] });
  expect(wf.permissions).toEqual({});
  expect(wf.concurrency.group).toContain("github.event.workflow_run.head_sha");
  expect(wf.concurrency["cancel-in-progress"]).toBe(false);
  const job = wf.jobs["api-surface"];
  expect(job.if).toContain("github.event.workflow_run.path == '.github/workflows/pr-policy-signal.yml'");
  expect(job.permissions).toEqual({
    actions: "read",
    contents: "read",
    "pull-requests": "read",
    statuses: "write",
  });
  expect(job["timeout-minutes"]).toBeGreaterThanOrEqual(5);
  expect(job.steps[0]).toMatchObject({ uses: expect.stringMatching(/^actions\/checkout@[0-9a-f]{40}$/), with: { ref: "${{ github.workflow_sha }}", "persist-credentials": false } });
  expect(job.steps.some((step) => step.run === "bun scripts/release/api-surface.ts")).toBe(true);
});
