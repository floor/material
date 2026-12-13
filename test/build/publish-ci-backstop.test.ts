// test/build/publish-ci-backstop.test.ts
//
// The publish workflow's CI backstop, run for real through bash with `gh`
// stubbed on PATH: refuses to publish unless a completed push-to-main CI run
// at GITHUB_SHA concluded `success` with `build`, `package`, `browser`, and
// `comparator` actually run — or was covered by a verified `merge_group` or
// `pull_request` full run (at the proven tree) that actually ran all four.
import { afterAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface Step { name?: string; run?: string; env?: Record<string, string> }
interface Workflow {
  jobs: {
    verify: { permissions?: Record<string, string>; steps: Step[] };
    publish: { permissions?: Record<string, string>; steps: Step[] };
  };
}

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };
const workflow = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as Workflow;
const step = workflow.jobs.verify.steps.find((s) => s.name === "The tagged commit must have a full green CI run");

const git = (args: string[]) => Bun.spawnSync(["git", ...args], { stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();
const REAL_BEFORE = git(["rev-parse", "HEAD~1"]);
const REAL_SIZE_TAG = git(["describe", "--tags", "--match", "v*", "--abbrev=0", REAL_BEFORE]);
const REAL_SIZE_BASE = git(["rev-parse", `${REAL_SIZE_TAG}^{commit}`]);

const REPO = "floor/material";
const REPO_ID = 7;
const TAGGED_SHA = "a".repeat(40);
const PR_HEAD_SHA = "c".repeat(40);
const MERGE_REF_SHA = "e".repeat(40);
const TREE_SHA = "f".repeat(40);

const stubDir = mkdtempSync(join(tmpdir(), "publish-backstop-gh-"));
const ghPath = join(stubDir, "gh");
writeFileSync(
  ghPath,
  `#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const mock = JSON.parse(process.env.MOCK_GH || "{}");
const args = process.argv.slice(2);

if (args[0] === "api") {
  const pathArg = args.find((a) => a.startsWith("repos/"));
  if (!pathArg) {
    console.error("missing api path:", args);
    process.exit(1);
  }
  const [route, query = ""] = pathArg.split("?");
  const params = new URLSearchParams(query);

  if (route === "repos/${REPO}/actions/workflows/ci.yml/runs") {
    const event = params.get("event") || "";
    const list = (mock.runsByEvent && mock.runsByEvent[event]) || [];
    process.stdout.write(JSON.stringify({ workflow_runs: list }));
    process.exit(0);
  }

  const jobsMatch = route.match(/^repos\\/${REPO.replace("/", "\\/")}\\/actions\\/runs\\/(\\d+)\\/jobs$/);
  if (jobsMatch) {
    const list = (mock.jobsByRun && mock.jobsByRun[jobsMatch[1]]) || [];
    process.stdout.write(list.map((j: unknown) => JSON.stringify(j)).join("\\n"));
    process.exit(0);
  }

  const commitMatch = route.match(/^repos\\/${REPO.replace("/", "\\/")}\\/git\\/commits\\/([0-9a-f]{40})$/);
  if (commitMatch) {
    const commit = mock.commits && mock.commits[commitMatch[1]];
    if (!commit) process.exit(1);
    process.stdout.write(JSON.stringify(commit));
    process.exit(0);
  }

  if (route === "repos/${REPO}/commits/${TAGGED_SHA}/pulls") {
    process.stdout.write(JSON.stringify(mock.pulls || []));
    process.exit(0);
  }

  if (route === "repos/${REPO}") {
    process.stdout.write(JSON.stringify({ id: ${REPO_ID} }));
    process.exit(0);
  }

  console.error("unexpected gh api route:", pathArg);
  process.exit(1);
}

if (args[0] === "run" && args[1] === "download") {
  const runId = args[2];
  const dirIndex = args.indexOf("--dir");
  const dir = dirIndex >= 0 ? args[dirIndex + 1] : "";
  const receipt = mock.receipts && mock.receipts[runId];
  if (!receipt || !dir) process.exit(1);
  writeFileSync(join(dir, "pr-merge-proof.json"), JSON.stringify(receipt));
  process.exit(0);
}

console.error("unexpected gh invocation:", args);
process.exit(1);
`,
);
chmodSync(ghPath, 0o755);

afterAll(() => {
  rmSync(stubDir, { recursive: true, force: true });
});

interface JobStub { name: string; conclusion: string }
interface RunStub {
  id: number;
  conclusion: string;
  event?: string;
  path?: string;
  status?: string;
  head_sha?: string;
  head_branch?: string;
  repository?: { id: number };
  head_repository?: { id: number };
  updated_at?: string;
}
interface MockGh {
  runsByEvent?: Record<string, RunStub[]>;
  jobsByRun?: Record<number, JobStub[]>;
  commits?: Record<string, { sha: string; tree: { sha: string }; parents: { sha: string }[] }>;
  pulls?: unknown[];
  receipts?: Record<number, unknown>;
}

const runBackstopWithMock = (mock: MockGh, extraEnv: Record<string, string> = {}) => {
  expect(step?.run, "publish.yml must check for a full green push-to-main CI run").toBeDefined();
  const child = Bun.spawnSync(["bash", "-e", "-o", "pipefail", "-c", step!.run!], {
    env: {
      PATH: `${stubDir}:${process.env.PATH ?? ""}`,
      HOME: process.env.HOME ?? "",
      GITHUB_REPOSITORY: REPO,
      GITHUB_SHA: TAGGED_SHA,
      GH_TOKEN: "stub",
      MOCK_GH: JSON.stringify(mock),
      ...extraEnv,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: child.exitCode, out: child.stdout.toString() + child.stderr.toString() };
};

const runBackstop = (runs: RunStub[], jobsByRun: Record<number, JobStub[]>) =>
  runBackstopWithMock({ runsByEvent: { push: runs }, jobsByRun });

const fullJobs: JobStub[] = [
  { name: "changes", conclusion: "success" },
  { name: "build", conclusion: "success" },
  { name: "package", conclusion: "success" },
  { name: "browser (host-01)", conclusion: "success" },
  { name: "browser (container-01)", conclusion: "success" },
  { name: "comparator (react)", conclusion: "success" },
  { name: "ci-ok", conclusion: "success" },
];

const coveredPushJobs: JobStub[] = [
  { name: "changes", conclusion: "success" },
  { name: "build", conclusion: "skipped" },
  { name: "package", conclusion: "skipped" },
  { name: "browser (host-01)", conclusion: "skipped" },
  { name: "comparator (react)", conclusion: "skipped" },
  { name: "ci-ok", conclusion: "success" },
];

const pushRunStub = (id: number, conclusion = "success"): RunStub => ({
  id,
  conclusion,
  event: "push",
  path: ".github/workflows/ci.yml",
  status: "completed",
  head_sha: TAGGED_SHA,
  repository: { id: REPO_ID },
});

const mergeGroupRunStub = (id: number, conclusion = "success"): RunStub => ({
  id,
  conclusion,
  event: "merge_group",
  path: ".github/workflows/ci.yml",
  status: "completed",
  head_sha: TAGGED_SHA,
  head_branch: `gh-readonly-queue/main/pr-99-${PR_HEAD_SHA}`,
  repository: { id: REPO_ID },
  head_repository: { id: REPO_ID },
  updated_at: "2026-12-05T18:00:00Z",
});

function pullRequestCoveredFixture(coverJobs: JobStub[] = fullJobs, testedTree = TREE_SHA): MockGh {
  const body = "Release 3.17.3";
  return {
    runsByEvent: {
      push: [pushRunStub(301)],
      merge_group: [],
      pull_request: [{
        id: 401,
        conclusion: "success",
        event: "pull_request",
        path: ".github/workflows/ci.yml",
        status: "completed",
        head_sha: PR_HEAD_SHA,
        head_branch: "release/3.17.3",
        repository: { id: REPO_ID },
        head_repository: { id: REPO_ID },
        updated_at: "2026-12-05T17:59:00Z",
      }],
    },
    jobsByRun: {
      301: coveredPushJobs,
      401: coverJobs,
    },
    commits: {
      [TAGGED_SHA]: { sha: TAGGED_SHA, tree: { sha: TREE_SHA }, parents: [{ sha: REAL_BEFORE }, { sha: PR_HEAD_SHA }] },
      [MERGE_REF_SHA]: { sha: MERGE_REF_SHA, tree: { sha: testedTree }, parents: [{ sha: REAL_BEFORE }, { sha: PR_HEAD_SHA }] },
    },
    pulls: [{
      number: 99,
      merged_at: "2026-12-05T18:00:00Z",
      merge_commit_sha: TAGGED_SHA,
      base: { ref: "main", repo: { id: REPO_ID } },
      head: { ref: "release/3.17.3", sha: PR_HEAD_SHA, repo: { id: REPO_ID } },
      body,
    }],
    receipts: {
      401: {
        run: 401,
        pull: 99,
        head: PR_HEAD_SHA,
        merge: MERGE_REF_SHA,
        body: createHash("sha256").update(body).digest("hex"),
        sizeTag: REAL_SIZE_TAG,
        sizeBase: REAL_SIZE_BASE,
      },
    },
  };
}

describe("publish.yml CI backstop", () => {
  test("grants verify actions: read and pull-requests: read, and keeps publish minimal", () => {
    expect(workflow.jobs.verify.permissions?.actions).toBe("read");
    expect(workflow.jobs.verify.permissions?.["pull-requests"]).toBe("read");
    expect(workflow.jobs.publish.permissions?.actions).toBeUndefined();
    expect(workflow.jobs.publish.permissions?.["pull-requests"]).toBeUndefined();
    expect(step?.env?.GH_TOKEN).toBe("${{ github.token }}");
  });

  test("passes when push-to-main CI run succeeded with build, package, browser, and comparator", () => {
    const res = runBackstop([pushRunStub(101)], { 101: fullJobs });
    expect(res.code).toBe(0);
    expect(res.out).toContain("101");
  });

  test("refuses when no green push-to-main CI run exists for the tagged commit", () => {
    const res = runBackstop([pushRunStub(101, "failure")], { 101: fullJobs });
    expect(res.code).not.toBe(0);
    expect(res.out).toContain("no green push-to-main CI run");
  });

  for (const [label, match] of [
    ["build", (j: JobStub) => j.name === "build"],
    ["package", (j: JobStub) => j.name === "package"],
    ["browser", (j: JobStub) => j.name.startsWith("browser (")],
    ["comparator", (j: JobStub) => j.name.startsWith("comparator (")],
    ["ci-ok", (j: JobStub) => j.name === "ci-ok"],
  ] as const) {
    test(`refuses when ${label} is missing`, () => {
      const res = runBackstop([pushRunStub(201)], { 201: fullJobs.filter((j) => !match(j)) });
      expect(res.code).not.toBe(0);
      expect(res.out).toContain(`${label}: missing`);
    });

    test(`refuses when ${label} was skipped`, () => {
      const res = runBackstop(
        [pushRunStub(202)],
        { 202: fullJobs.map((j) => (match(j) ? { ...j, conclusion: "skipped" } : j)) },
      );
      expect(res.code).not.toBe(0);
      expect(res.out).toContain(`${label}: skipped`);
    });

    test(`refuses when ${label} failed`, () => {
      const res = runBackstop(
        [pushRunStub(203)],
        { 203: fullJobs.map((j) => (match(j) ? { ...j, conclusion: "failure" } : j)) },
      );
      expect(res.code).not.toBe(0);
      expect(res.out).toContain(`${label}: failure`);
    });
  }

  test("passes when push-to-main run was covered by a green full merge_group run", () => {
    const res = runBackstopWithMock({
      runsByEvent: { push: [pushRunStub(301)], merge_group: [mergeGroupRunStub(302)] },
      jobsByRun: { 301: coveredPushJobs, 302: fullJobs },
      commits: { [TAGGED_SHA]: { sha: TAGGED_SHA, tree: { sha: TREE_SHA }, parents: [{ sha: REAL_BEFORE }] } },
    });
    expect(res.code).toBe(0);
    expect(res.out).toContain("merge_group");
    expect(res.out).toContain("302");
  });

  test("refuses when covered push-to-main run's merge_group run skipped comparator", () => {
    const res = runBackstopWithMock({
      runsByEvent: { push: [pushRunStub(301)], merge_group: [mergeGroupRunStub(302)] },
      jobsByRun: {
        301: coveredPushJobs,
        302: fullJobs.map((j) => (j.name.startsWith("comparator (") ? { ...j, conclusion: "skipped" } : j)),
      },
      commits: { [TAGGED_SHA]: { sha: TAGGED_SHA, tree: { sha: TREE_SHA }, parents: [{ sha: REAL_BEFORE }] } },
    });
    expect(res.code).not.toBe(0);
    expect(res.out).toContain("302");
    expect(res.out).toContain("comparator: skipped");
  });

  test("passes when push-to-main run was covered by a green full pull_request run at the proven tree", () => {
    const res = runBackstopWithMock(pullRequestCoveredFixture());
    expect(res.code).toBe(0);
    expect(res.out).toContain("pull_request #99");
    expect(res.out).toContain("401");
  });

  test("refuses when covered push-to-main run's pull_request run skipped browser", () => {
    const res = runBackstopWithMock(
      pullRequestCoveredFixture(
        fullJobs.map((j) => (j.name.startsWith("browser (") ? { ...j, conclusion: "skipped" } : j)),
      ),
    );
    expect(res.code).not.toBe(0);
    expect(res.out).toContain("401");
    expect(res.out).toContain("browser: skipped");
  });

  test("refuses when covered push-to-main run's pull_request proof tree does not match main", () => {
    const res = runBackstopWithMock(pullRequestCoveredFixture(fullJobs, "0".repeat(40)));
    expect(res.code).not.toBe(0);
    expect(res.out).toContain("the tested PR merge tree does not match main");
  });

  test("refuses when covered push-to-main run has no covering merge_group or pull_request run", () => {
    const res = runBackstopWithMock({
      runsByEvent: { push: [pushRunStub(301)], merge_group: [], pull_request: [] },
      jobsByRun: { 301: coveredPushJobs },
      commits: { [TAGGED_SHA]: { sha: TAGGED_SHA, tree: { sha: TREE_SHA }, parents: [{ sha: REAL_BEFORE }] } },
      pulls: [],
    });
    expect(res.code).not.toBe(0);
    expect(res.out).toContain("has no valid covering proof");
  });
});

describe("publish.yml release-PR tree-identical shortcut", () => {
  function releasePrTreeFixture(overrides?: {
    prConclusion?: string;
    prJobs?: JobStub[];
    prRuns?: RunStub[];
    testedTree?: string;
    testedParents?: { sha: string }[];
    receiptAvailable?: boolean;
    parents?: { sha: string }[];
    pushRuns?: RunStub[];
    pushJobs?: JobStub[];
  }): MockGh {
    const prRun: RunStub = {
      id: 501,
      conclusion: overrides?.prConclusion ?? "success",
      event: "pull_request",
      path: ".github/workflows/ci.yml",
      status: "completed",
      head_sha: PR_HEAD_SHA,
      head_branch: "release/3.18.3",
      repository: { id: REPO_ID },
      head_repository: { id: REPO_ID },
      updated_at: "2026-12-13T03:50:00Z",
    };
    const jobsByRun: Record<number, JobStub[]> = {
      501: overrides?.prJobs ?? fullJobs,
    };
    if (overrides?.pushJobs) jobsByRun[601] = overrides.pushJobs;
    return {
      runsByEvent: {
        push: overrides?.pushRuns ?? [],
        merge_group: [],
        pull_request: overrides?.prRuns ?? [prRun],
      },
      jobsByRun,
      commits: {
        [TAGGED_SHA]: {
          sha: TAGGED_SHA,
          tree: { sha: TREE_SHA },
          parents: overrides?.parents ?? [{ sha: REAL_BEFORE }, { sha: PR_HEAD_SHA }],
        },
        [MERGE_REF_SHA]: {
          sha: MERGE_REF_SHA,
          tree: { sha: overrides?.testedTree ?? TREE_SHA },
          parents: overrides?.testedParents ?? [{ sha: REAL_BEFORE }, { sha: PR_HEAD_SHA }],
        },
      },
      pulls: [{
        number: 1622,
        merged_at: "2026-12-13T03:55:00Z",
        merge_commit_sha: TAGGED_SHA,
        base: { ref: "main", repo: { id: REPO_ID } },
        head: { ref: "release/3.18.3", sha: PR_HEAD_SHA, repo: { id: REPO_ID } },
        body: "Release 3.18.3",
      }],
      receipts: overrides?.receiptAvailable === false ? {} : {
        501: {
          run: 501,
          pull: 1622,
          head: PR_HEAD_SHA,
          merge: MERGE_REF_SHA,
          body: createHash("sha256").update("Release 3.18.3").digest("hex"),
          sizeTag: REAL_SIZE_TAG,
          sizeBase: REAL_SIZE_BASE,
        },
      },
    };
  }

  test("passes without main push CI when tagged tree matches tested merge tree of merged release PR with green full ci-ok, and logs step summary", () => {
    const summaryPath = join(stubDir, "step-summary.md");
    writeFileSync(summaryPath, "");
    const res = runBackstopWithMock(releasePrTreeFixture(), {
      GITHUB_REF_NAME: "v3.18.3",
      GITHUB_STEP_SUMMARY: summaryPath,
    });
    expect(res.code).toBe(0);
    const expected = `Tagged tree matches the tested merge tree of release PR #1622 (head ${PR_HEAD_SHA}, CI 501 green).`;
    expect(res.out).toContain(expected);
    expect(readFileSync(summaryPath, "utf8")).toContain(expected);
  });

  test("falls back to main push CI when release PR CI is red", () => {
    const failRes = runBackstopWithMock(releasePrTreeFixture({ prConclusion: "failure" }), { GITHUB_REF_NAME: "v3.18.3" });
    expect(failRes.code).not.toBe(0);
    expect(failRes.out).toContain("no green push-to-main CI run");

    const passRes = runBackstopWithMock(
      releasePrTreeFixture({ prConclusion: "failure", pushRuns: [pushRunStub(601)], pushJobs: fullJobs }),
      { GITHUB_REF_NAME: "v3.18.3" },
    );
    expect(passRes.code).toBe(0);
    expect(passRes.out).toContain("601");
  });

  test("falls back to main push CI when release PR CI is missing or pr-merge-proof receipt is missing", () => {
    const missing = runBackstopWithMock(releasePrTreeFixture({ prRuns: [] }), { GITHUB_REF_NAME: "v3.18.3" });
    expect(missing.code).not.toBe(0);
    expect(missing.out).toContain("no green push-to-main CI run");

    const noReceipt = runBackstopWithMock(releasePrTreeFixture({ receiptAvailable: false }), { GITHUB_REF_NAME: "v3.18.3" });
    expect(noReceipt.code).not.toBe(0);
    expect(noReceipt.out).toContain("no green push-to-main CI run");
  });

  test("falls back to main push CI when release PR CI missed ci-ok or required full-matrix jobs", () => {
    const noCiOk = runBackstopWithMock(
      releasePrTreeFixture({ prJobs: fullJobs.filter((j) => j.name !== "ci-ok") }),
      { GITHUB_REF_NAME: "v3.18.3" },
    );
    expect(noCiOk.code).not.toBe(0);
    expect(noCiOk.out).toContain("no green push-to-main CI run");

    const fastTier = runBackstopWithMock(
      releasePrTreeFixture({ prJobs: fullJobs.filter((j) => !j.name.startsWith("browser (")) }),
      { GITHUB_REF_NAME: "v3.18.3" },
    );
    expect(fastTier.code).not.toBe(0);
    expect(fastTier.out).toContain("no green push-to-main CI run");
  });

  test("falls back to main push CI when tested merge tree or parents differ", () => {
    const diffTree = runBackstopWithMock(releasePrTreeFixture({ testedTree: "0".repeat(40) }), { GITHUB_REF_NAME: "v3.18.3" });
    expect(diffTree.code).not.toBe(0);
    expect(diffTree.out).toContain("no green push-to-main CI run");

    const diffParents = runBackstopWithMock(
      releasePrTreeFixture({ testedParents: [{ sha: "9".repeat(40) }, { sha: PR_HEAD_SHA }] }),
      { GITHUB_REF_NAME: "v3.18.3" },
    );
    expect(diffParents.code).not.toBe(0);
    expect(diffParents.out).toContain("no green push-to-main CI run");
  });

  test("falls back to main push CI when tagged commit is not a merge commit", () => {
    const res = runBackstopWithMock(
      releasePrTreeFixture({ parents: [{ sha: REAL_BEFORE }] }),
      { GITHUB_REF_NAME: "v3.18.3" },
    );
    expect(res.code).not.toBe(0);
    expect(res.out).toContain("no green push-to-main CI run");
  });

  test("falls back to main push CI for a pre-release tag", () => {
    const res = runBackstopWithMock(releasePrTreeFixture(), { GITHUB_REF_NAME: "v3.19.0-next.1" });
    expect(res.code).not.toBe(0);
    expect(res.out).toContain("no green push-to-main CI run");
  });
});
