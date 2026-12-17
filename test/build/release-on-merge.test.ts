// test/build/release-on-merge.test.ts
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  detectLab,
  parseCommitAuthorLab,
  verifyChangelogSection,
  verifyCrossLabSign,
  verifyReleaseOnMerge,
  verifyRollbackVersion,
  verifyVersionBump,
  type IssueComment,
  type ReleaseMergeEvidence,
  type ReleaseMergeInput,
} from "../../scripts/release-on-merge";
import type { JobSummary, MergeProof } from "../../scripts/main-ci-proof";

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };

const sha = (ch: string) => ch.repeat(40);
const MERGE_SHA = sha("a");
const PARENT_MAIN = sha("1");
const PR_HEAD_SHA = sha("b");
const FIX_BASE_SHA = sha("2");
const FIX_HEAD_SHA = sha("c");
const TESTED_MERGE_SHA = sha("d");
const FIX_TESTED_MERGE_SHA = sha("e");
const TREE_SHA = sha("f");
const OTHER_TREE = sha("0");
const REPO = "floor/material";
const REPO_ID = 7;

const FULL_JOBS: JobSummary[] = [
  { name: "changes", conclusion: "success" },
  { name: "build", conclusion: "success" },
  { name: "package", conclusion: "success" },
  { name: "browser (host-01)", conclusion: "success" },
  { name: "comparator (react)", conclusion: "success" },
  { name: "ci-ok", conclusion: "success" },
];

const VALID_CHANGELOG = `# Changelog

## [3.18.4] - 2026-12-13

### Fixed
- **Carousel**: example fix. (#1618)

## [3.18.3] - 2026-12-13
`;

function makeFixture(overrides?: {
  labels?: string[];
  requireRelease?: boolean;
  mergeParents?: { sha: string }[];
  headParents?: { sha: string }[];
  headMessage?: string;
  testedTree?: string;
  testedParents?: { sha: string }[];
  fixMergedPr?: boolean;
  fixBaseRef?: string;
  fixTestedTree?: string;
  prRunsByHead?: Record<string, Array<{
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
  }>>;
  jobsByRun?: Record<number, JobSummary[]>;
  receiptsByRun?: Record<number, MergeProof>;
  comments?: IssueComment[];
  npmLatest?: string;
  packageVersion?: string;
  changelog?: string;
}) {
  const input: ReleaseMergeInput = {
    repository: REPO,
    sha: MERGE_SHA,
    packageName: "material",
    packageVersion: overrides?.packageVersion ?? "3.18.4",
    changelog: overrides?.changelog ?? VALID_CHANGELOG,
    teamLogins: ["floor", "drjonze"],
    requireRelease: overrides?.requireRelease,
  };

  const commits: Record<string, { sha: string; message: string; tree: { sha: string }; parents: { sha: string }[] }> = {
    [MERGE_SHA]: {
      sha: MERGE_SHA,
      message: "Merge pull request #1630 from floor/release/3.18.4",
      tree: { sha: TREE_SHA },
      parents: overrides?.mergeParents ?? [{ sha: PARENT_MAIN }, { sha: PR_HEAD_SHA }],
    },
    [PR_HEAD_SHA]: {
      sha: PR_HEAD_SHA,
      message: overrides?.headMessage ?? "chore(release): 3.18.4\n\nAgent: Gemini Neon 4 · reviewer",
      tree: { sha: TREE_SHA },
      parents: overrides?.headParents ?? [{ sha: PARENT_MAIN }],
    },
    [TESTED_MERGE_SHA]: {
      sha: TESTED_MERGE_SHA,
      message: "Merge PR #1630 into main",
      tree: { sha: overrides?.testedTree ?? TREE_SHA },
      parents: overrides?.testedParents ?? [{ sha: PARENT_MAIN }, { sha: PR_HEAD_SHA }],
    },
    [FIX_HEAD_SHA]: {
      sha: FIX_HEAD_SHA,
      message: "fix(carousel): example\n\nAgent: Gemini Neon 4 · reviewer",
      tree: { sha: TREE_SHA },
      parents: [{ sha: FIX_BASE_SHA }],
    },
    [FIX_TESTED_MERGE_SHA]: {
      sha: FIX_TESTED_MERGE_SHA,
      message: "Merge fix PR #1629 into 3.18.x",
      tree: { sha: overrides?.fixTestedTree ?? TREE_SHA },
      parents: [{ sha: FIX_BASE_SHA }, { sha: FIX_HEAD_SHA }],
    },
  };

  const prRunsByHead = overrides?.prRunsByHead ?? {
    [PR_HEAD_SHA]: [{
      id: 901,
      conclusion: "success",
      event: "pull_request",
      path: ".github/workflows/ci.yml",
      status: "completed",
      head_sha: PR_HEAD_SHA,
      head_branch: "release/3.18.4",
      repository: { id: REPO_ID },
      head_repository: { id: REPO_ID },
      updated_at: "2026-12-13T04:05:00Z",
    }],
  };
  const jobsByRun: Record<number, JobSummary[]> = overrides?.jobsByRun ?? { 901: FULL_JOBS };
  const receiptsByRun: Record<number, MergeProof> = overrides?.receiptsByRun ?? {
    901: {
      run: 901,
      pull: 1630,
      head: PR_HEAD_SHA,
      merge: TESTED_MERGE_SHA,
      body: sha("7"),
      sizeTag: "v3.18.3",
      sizeBase: PARENT_MAIN,
    },
  };
  const comments: IssueComment[] = overrides?.comments ?? [{
    id: 7001,
    user: { login: "floor" },
    body: `Approve at ${PR_HEAD_SHA}\n\nReviewed release diff.\n\n**Agent:** Claude Opus 5.5 · orchestrator`,
  }];

  const evidence: ReleaseMergeEvidence = {
    async api<T>(path: string): Promise<T> {
      const [route, query = ""] = path.split("?");
      const params = new URLSearchParams(query);
      const commitMatch = route!.match(/^repos\/floor\/material\/git\/commits\/([0-9a-f]{40})$/);
      if (commitMatch) {
        const c = commits[commitMatch[1]!];
        if (!c) throw new Error(`missing commit ${commitMatch[1]}`);
        return c as T;
      }
      if (route === `repos/${REPO}/commits/${MERGE_SHA}/pulls`) {
        return [{
          number: 1630,
          merged_at: "2026-12-13T04:10:00Z",
          merge_commit_sha: MERGE_SHA,
          labels: (overrides?.labels ?? ["release", "full-ci"]).map((name) => ({ name })),
          base: { ref: "main", repo: { id: REPO_ID } },
          head: { ref: "release/3.18.4", sha: PR_HEAD_SHA, repo: { id: REPO_ID } },
        }] as T;
      }
      if (route === `repos/${REPO}/commits/${PR_HEAD_SHA}/pulls`) {
        if (overrides?.fixMergedPr === false) return [] as T;
        return [{
          number: 1629,
          merged_at: "2026-12-13T04:08:00Z",
          merge_commit_sha: PR_HEAD_SHA,
          labels: [],
          base: { ref: overrides?.fixBaseRef ?? "3.18.x", repo: { id: REPO_ID } },
          head: { ref: "fix/1629", sha: FIX_HEAD_SHA, repo: { id: REPO_ID } },
        }] as T;
      }
      if (route === `repos/${REPO}/actions/workflows/ci.yml/runs`) {
        const headSha = params.get("head_sha") ?? "";
        return { workflow_runs: prRunsByHead[headSha] ?? [] } as T;
      }
      throw new Error(`unexpected api route ${path}`);
    },
    async jobs(run: number): Promise<JobSummary[]> {
      return jobsByRun[run] ?? [];
    },
    async receipt(run: number): Promise<MergeProof> {
      const r = receiptsByRun[run];
      if (!r) throw new Error(`missing receipt for run ${run}`);
      return r;
    },
    async comments(): Promise<IssueComment[]> {
      return comments;
    },
    async npmLatest(): Promise<string> {
      return overrides?.npmLatest ?? "3.18.3";
    },
  };

  return { input, evidence };
}

describe("publish.yml release-on-merge, tag guards, and rollback wiring", () => {
  test("guards tag jobs against workflow_dispatch/deletions, hard-codes team logins, binds tarball sha512, and rechecks npm latest", async () => {
    const workflow = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as {
      on: { push: { branches: string[]; tags: string[] }; workflow_dispatch?: { inputs?: Record<string, { required?: boolean }> } };
      jobs: Record<string, { if?: string; permissions?: Record<string, string>; outputs?: Record<string, string>; steps: Array<{ name?: string; uses?: string; env?: Record<string, string>; run?: string }> }>;
    };
    expect(workflow.on.push.branches).toEqual(["main", "next"]);
    expect(workflow.on.workflow_dispatch?.inputs?.version?.required).toBe(false);

    for (const tagJob of ["verify", "publish", "dist-tags", "github-release"]) {
      expect(workflow.jobs[tagJob]!.if).toBe("github.event_name == 'push' && github.ref_type == 'tag' && !github.event.deleted");
    }
    expect(workflow.jobs["verify"]!.steps.some((s) => s.name === "Stable tag release gate" && s.run === "bun scripts/release-on-merge.ts verify-tag")).toBe(true);

    const verifyJob = workflow.jobs["release-verify"]!;
    expect(verifyJob.permissions).toEqual({ contents: "read", actions: "read", "pull-requests": "read", checks: "read" });
    expect(verifyJob.outputs?.prior_latest).toBe("${{ steps.gate.outputs.prior_latest }}");
    expect(verifyJob.outputs?.tarball_sha512).toBe("${{ steps.candidate.outputs.reused == 'true' && steps.candidate.outputs.sha512 || steps.pack.outputs.sha512 }}");
    const gateStep = verifyJob.steps.find((s) => s.name === "Verify release-on-merge gate");
    expect(gateStep?.env?.TEAM_LOGINS).toBe("floor,drjonze");

    const publishJob = workflow.jobs["release-publish"]!;
    expect(publishJob.permissions).toEqual({ "id-token": "write" });
    expect(publishJob.steps.some((s) => s.uses?.startsWith("actions/checkout@"))).toBe(false);
    const pubStep = publishJob.steps.find((s) => s.name === "Publish the tarball");
    expect(pubStep?.env?.EXPECTED_SHA512).toBe("${{ needs.release-verify.outputs.tarball_sha512 }}");
    expect(pubStep?.env?.PRIOR_LATEST).toBe("${{ needs.release-verify.outputs.prior_latest }}");
    expect(pubStep?.run).toContain("npm latest drifted before publish");

    const tagPublishStep = workflow.jobs["publish"]!.steps.find((s) => s.name === "Publish the tarball");
    expect(tagPublishStep?.env?.EXPECTED_SHA512).toBe("${{ needs.verify.outputs.tarball_sha512 }}");
    expect(tagPublishStep?.env?.PRIOR_LATEST).toBe("${{ needs.verify.outputs.prior_latest }}");
    expect(tagPublishStep?.run).toContain("npm latest drifted before publish");

    const ghJob = workflow.jobs["release-github"]!;
    expect(ghJob.permissions).toEqual({ contents: "write" });

    const rollbackVerify = workflow.jobs["rollback-verify"]!;
    expect(rollbackVerify.if).toContain("github.ref == 'refs/heads/main'");

    const rollbackJob = workflow.jobs["rollback-latest"]!;
    expect(rollbackJob.if).toContain("github.ref == 'refs/heads/main'");
    expect(rollbackJob.permissions).toEqual({ "id-token": "write" });
    expect(rollbackJob.steps.some((s) => s.uses?.startsWith("actions/checkout@"))).toBe(false);
    const rollbackStep = rollbackJob.steps.find((s) => s.name === "Roll back npm latest dist-tag");
    expect(rollbackStep?.run).toContain("npm latest drifted before rollback");
  });

  test("rollback handles multi-megabyte registry metadata and stops before npm on drift", async () => {
    const workflow = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as {
      jobs: Record<string, { steps: Array<{ name?: string; run?: string }> }>;
    };
    const step = workflow.jobs["rollback-latest"]!.steps.find((s) => s.name === "Roll back npm latest dist-tag");
    if (!step?.run) throw new Error("Missing rollback step");
    const directory = await mkdtemp(join(tmpdir(), "material-rollback-"));
    try {
      const fixture = join(directory, "registry.json");
      // The registry repeats the package's export map for every published version.
      const exports = Object.fromEntries(Array.from({ length: 250 }, (_, i) =>
        [`./component-${i}`, `./dist/components/component-${i}/index.js`]));
      const versions = Object.fromEntries(Array.from({ length: 184 }, (_, i) => {
        const version = `3.${Math.floor(i / 10)}.${i % 10}`;
        return [version, { name: "material", version, exports }];
      }));
      const bytes = await Bun.write(fixture, JSON.stringify({ "dist-tags": { latest: "3.18.3" }, versions }));
      expect(bytes).toBeGreaterThan(2_000_000);
      const script = [
        'curl() { if [ "$1" = "-o" ]; then cat "$FIXTURE" > "$2"; else cat "$FIXTURE"; fi; }',
        'npm() { echo "npm $*"; }',
        step.run,
      ].join("\n");
      const run = (from: string) => Bun.spawnSync(["bash", "-eo", "pipefail", "-c", script], {
        cwd: directory,
        stderr: "pipe",
        env: {
          ...process.env,
          RUNNER_TEMP: directory,
          GITHUB_STEP_SUMMARY: join(directory, "summary.md"),
          FIXTURE: fixture,
          PKG_NAME: "material",
          TARGET_VERSION: "3.18.2",
          FROM_VERSION: from,
        },
      });
      const valid = run("3.18.3");
      expect(valid.exitCode).toBe(0);
      expect(valid.stdout.toString().trim()).toBe("npm dist-tag add material@3.18.2 latest");
      const stale = run("3.18.4");
      expect(stale.exitCode).not.toBe(0);
      expect(stale.stderr?.toString()).toContain("npm latest drifted before rollback");
      expect(stale.stdout.toString()).toBe("");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("pins environment: npm-publish on every job that writes to npm with OIDC", async () => {
    const workflow = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as {
      jobs: Record<string, {
        environment?: string | { name?: string };
        permissions?: Record<string, string>;
        steps: Array<{ run?: string }>;
      }>;
    };
    const npmWriters = Object.entries(workflow.jobs)
      .filter(([, job]) =>
        job.permissions?.["id-token"] === "write"
        || job.steps.some((s) => /\bnpm\s+(publish|dist-tag)\b/.test(s.run ?? "")),
      )
      .map(([name]) => name)
      .sort();
    expect(npmWriters).toEqual(["preview-publish", "publish", "release-publish", "rollback-latest"]);
    for (const name of npmWriters) {
      expect(workflow.jobs[name]!.environment).toBe("npm-publish");
    }
  });
});

describe("verifyReleaseOnMerge", () => {
  test("passes when tested merge tree is equal, full ci-ok is green, cross-lab sign is valid, version is +1 patch, and changelog matches", async () => {
    const { input, evidence } = makeFixture();
    const res = await verifyReleaseOnMerge(input, evidence);
    expect(res).toMatchObject({ release: true, ok: true, version: "3.18.4", priorLatest: "3.18.3", pull: 1630, run: 901, head: PR_HEAD_SHA });
    expect(res).toMatchObject({ message: expect.stringContaining("matches the tested merge tree of PR #1630") });
  });

  test("passes for a +1 minor bump (3.18.3 -> 3.19.0)", async () => {
    const { input, evidence } = makeFixture({
      packageVersion: "3.19.0",
      changelog: "## [3.19.0] - 2026-12-20\n\n### Added\n- Feature.\n",
    });
    const res = await verifyReleaseOnMerge(input, evidence);
    expect(res).toMatchObject({ release: true, ok: true, version: "3.19.0" });
  });

  test("supports one-CI-per-patch only when backed by a merged fix PR into X.Y.x with valid tested merge tree", async () => {
    const validFix = makeFixture({
      headParents: [{ sha: FIX_BASE_SHA }, { sha: FIX_HEAD_SHA }],
      prRunsByHead: {
        [PR_HEAD_SHA]: [],
        [FIX_HEAD_SHA]: [{
          id: 902,
          conclusion: "success",
          event: "pull_request",
          path: ".github/workflows/ci.yml",
          status: "completed",
          head_sha: FIX_HEAD_SHA,
          head_branch: "fix/1629",
          repository: { id: REPO_ID },
          head_repository: { id: REPO_ID },
          updated_at: "2026-12-13T04:07:00Z",
        }],
      },
      jobsByRun: { 902: FULL_JOBS },
      receiptsByRun: {
        902: {
          run: 902,
          pull: 1629,
          head: FIX_HEAD_SHA,
          merge: FIX_TESTED_MERGE_SHA,
          body: sha("8"),
          sizeTag: "v3.18.3",
          sizeBase: FIX_BASE_SHA,
        },
      },
    });
    expect(await verifyReleaseOnMerge(validFix.input, validFix.evidence)).toMatchObject({ release: true, ok: true, run: 902, ciHead: FIX_HEAD_SHA, ciPull: 1629 });

    // Without a merged fix PR into X.Y.x, refuse.
    const noFixPr = makeFixture({
      headParents: [{ sha: FIX_BASE_SHA }, { sha: FIX_HEAD_SHA }],
      fixMergedPr: false,
      prRunsByHead: { [PR_HEAD_SHA]: [] },
    });
    expect(await verifyReleaseOnMerge(noFixPr.input, noFixPr.evidence)).toMatchObject({ release: true, ok: false });

    // Merged into a non-release branch (e.g. `next`), refuse.
    const wrongBase = makeFixture({
      headParents: [{ sha: FIX_BASE_SHA }, { sha: FIX_HEAD_SHA }],
      fixBaseRef: "next",
      prRunsByHead: { [PR_HEAD_SHA]: [] },
    });
    expect(await verifyReleaseOnMerge(wrongBase.input, wrongBase.evidence)).toMatchObject({ release: true, ok: false });
  });

  test("skips cleanly on main push when PR is not labelled release, but refuses when requireRelease is true (stable tag)", async () => {
    const nonRelease = makeFixture({ labels: ["full-ci"] });
    expect(await verifyReleaseOnMerge(nonRelease.input, nonRelease.evidence)).toMatchObject({ release: false });

    const stableTagNonRelease = makeFixture({ labels: ["full-ci"], requireRelease: true });
    expect(await verifyReleaseOnMerge(stableTagNonRelease.input, stableTagNonRelease.evidence)).toMatchObject({ release: true, ok: false });
  });

  test("refuses when tested merge tree, parents, or pr-merge-proof receipt fail", async () => {
    const diffTree = makeFixture({ testedTree: OTHER_TREE });
    expect(await verifyReleaseOnMerge(diffTree.input, diffTree.evidence)).toMatchObject({ release: true, ok: false });

    const diffParents = makeFixture({ testedParents: [{ sha: sha("9") }, { sha: PR_HEAD_SHA }] });
    expect(await verifyReleaseOnMerge(diffParents.input, diffParents.evidence)).toMatchObject({ release: true, ok: false });

    const missingReceipt = makeFixture({ receiptsByRun: {} });
    expect(await verifyReleaseOnMerge(missingReceipt.input, missingReceipt.evidence)).toMatchObject({ release: true, ok: false });
  });

  test("refuses when ci-ok is missing, red, or from a non-full run", async () => {
    const missing = makeFixture({ prRunsByHead: {} });
    expect(await verifyReleaseOnMerge(missing.input, missing.evidence)).toMatchObject({ release: true, ok: false });

    const red = makeFixture({
      prRunsByHead: {
        [PR_HEAD_SHA]: [{ id: 901, conclusion: "failure", event: "pull_request", path: ".github/workflows/ci.yml", status: "completed", head_sha: PR_HEAD_SHA, head_branch: "release/3.18.4", repository: { id: REPO_ID }, head_repository: { id: REPO_ID }, updated_at: "2026-12-13T04:05:00Z" }],
      },
    });
    expect(await verifyReleaseOnMerge(red.input, red.evidence)).toMatchObject({ release: true, ok: false });

    const noCiOk = makeFixture({ jobsByRun: { 901: FULL_JOBS.filter((j) => j.name !== "ci-ok") } });
    expect(await verifyReleaseOnMerge(noCiOk.input, noCiOk.evidence)).toMatchObject({ release: true, ok: false });

    const nonFull = makeFixture({ jobsByRun: { 901: FULL_JOBS.filter((j) => !j.name.startsWith("browser")) } });
    expect(await verifyReleaseOnMerge(nonFull.input, nonFull.evidence)).toMatchObject({ release: true, ok: false });
  });

  test("refuses sign at different sha, from non-team login, from same lab, or superseded by Changes requested", async () => {
    const wrongSha = makeFixture({
      comments: [{ id: 1, user: { login: "floor" }, body: `Approve at ${sha("9")}\n\n**Agent:** Claude Opus 5.5 · orchestrator` }],
    });
    expect(await verifyReleaseOnMerge(wrongSha.input, wrongSha.evidence)).toMatchObject({ release: true, ok: false });

    const outsider = makeFixture({
      comments: [{ id: 2, user: { login: "random-outsider" }, body: `Approve at ${PR_HEAD_SHA}\n\n**Agent:** Claude Opus 5.5 · orchestrator` }],
    });
    expect(await verifyReleaseOnMerge(outsider.input, outsider.evidence)).toMatchObject({ release: true, ok: false });

    const sameLab = makeFixture({
      comments: [{ id: 3, user: { login: "drjonze" }, body: `Approve at ${PR_HEAD_SHA}\n\n**Agent:** Gemini Neon 4 · auditor` }],
    });
    expect(await verifyReleaseOnMerge(sameLab.input, sameLab.evidence)).toMatchObject({ release: true, ok: false });

    const superseded = makeFixture({
      comments: [
        { id: 10, user: { login: "floor" }, body: `Approve at ${PR_HEAD_SHA}\n\n**Agent:** Claude Opus 5.5 · orchestrator` },
        { id: 11, user: { login: "floor" }, body: `Changes requested at ${PR_HEAD_SHA}\n\nFound a regression.\n\n**Agent:** gpt astra 6.3 · tester` },
      ],
    });
    expect(await verifyReleaseOnMerge(superseded.input, superseded.evidence)).toMatchObject({ release: true, ok: false });

    const reApproved = makeFixture({
      comments: [
        { id: 10, user: { login: "floor" }, body: `Approve at ${PR_HEAD_SHA}\n\n**Agent:** Claude Opus 5.5 · orchestrator` },
        { id: 11, user: { login: "floor" }, body: `Changes requested at ${PR_HEAD_SHA}\n\n**Agent:** gpt astra 6.3 · tester` },
        { id: 12, user: { login: "drjonze" }, body: `Approve at ${PR_HEAD_SHA}\n\n**Agent:** Claude Opus 5.5 · orchestrator` },
      ],
    });
    expect(await verifyReleaseOnMerge(reApproved.input, reApproved.evidence)).toMatchObject({ release: true, ok: true });
  });

  test("refuses quoted non-terminal Agent line in commit body or ambiguous model label", async () => {
    const quotedInBody = makeFixture({
      headMessage: "chore: release\n\nAgent: Gemini Neon 4 · reviewer\n\nTrailing prose after quoted trailer.",
    });
    expect(await verifyReleaseOnMerge(quotedInBody.input, quotedInBody.evidence)).toMatchObject({ release: true, ok: false });

    const ambiguousModel = makeFixture({
      headMessage: "chore: release\n\nAgent: Claude Gemini Hybrid · reviewer",
    });
    expect(await verifyReleaseOnMerge(ambiguousModel.input, ambiguousModel.evidence)).toMatchObject({ release: true, ok: false });
  });

  test("refuses major bump, prerelease, equal, or lower version", async () => {
    for (const badVersion of ["4.0.0", "3.18.4-next.0", "3.18.3", "3.18.2", "3.18.5"]) {
      const { input, evidence } = makeFixture({
        packageVersion: badVersion,
        changelog: `## [${badVersion}] - 2026-12-13\n`,
      });
      expect(await verifyReleaseOnMerge(input, evidence)).toMatchObject({ release: true, ok: false });
    }
  });

  test("refuses when CHANGELOG.md lacks the version section", async () => {
    const { input, evidence } = makeFixture({ changelog: "# Changelog\n\n## [3.18.3] - 2026-12-13\n" });
    expect(await verifyReleaseOnMerge(input, evidence)).toMatchObject({ release: true, ok: false });
  });
});

describe("pure helpers and rollback validation", () => {
  test("detectLab rejects unknown or ambiguous labels and parseCommitAuthorLab requires terminal trailer", () => {
    expect(detectLab("Claude Opus 5.5")).toBe("anthropic");
    expect(detectLab("Gemini Neon 4")).toBe("google");
    expect(detectLab("DeepSeek V4.1")).toBe("deepseek");
    expect(detectLab("Grok 4.7")).toBe("xai");
    expect(detectLab("Mistral Large")).toBe("mistral");
    expect(detectLab("gpt astra 6.3")).toBe("openai");
    expect(detectLab("Claude Gemini")).toBeNull();
    expect(detectLab("unknown-model")).toBeNull();
    expect(parseCommitAuthorLab("fix: x\n\nAgent: Gemini Neon 4 · reviewer")).toEqual({ model: "Gemini Neon 4", lab: "google" });
    expect(parseCommitAuthorLab("fix: x\n\nAgent: Gemini Neon 4 · reviewer\nnot terminal")).toBeNull();
  });

  test("verifyCrossLabSign, verifyVersionBump, verifyChangelogSection", () => {
    expect(verifyCrossLabSign(
      [{ id: 1, user: { login: "drjonze" }, body: `Approve at ${PR_HEAD_SHA}\n**Agent:** Claude Opus 5.5 · orchestrator` }],
      PR_HEAD_SHA, "google", ["floor", "drjonze"],
    )).toMatchObject({ ok: true, login: "drjonze", reviewerLab: "anthropic" });
    expect(verifyVersionBump("3.18.4", "3.18.3")).toEqual({ ok: true, kind: "patch" });
    expect(verifyVersionBump("3.19.0", "3.18.3")).toEqual({ ok: true, kind: "minor" });
    expect(verifyChangelogSection(VALID_CHANGELOG, "3.18.4")).toBe(true);
    expect(verifyChangelogSection(VALID_CHANGELOG, "3.18.9")).toBe(false);
  });

  test("verifyRollbackVersion accepts existing earlier stable version and refuses non-existent, later, equal, or prerelease", () => {
    const published = ["3.18.0", "3.18.1", "3.18.2", "3.18.3", "3.19.0-next.0"];
    expect(verifyRollbackVersion("3.18.2", "3.18.3", published)).toEqual({ ok: true, target: "3.18.2", from: "3.18.3" });
    expect(verifyRollbackVersion("3.17.9", "3.18.3", published)).toMatchObject({ ok: false });
    expect(verifyRollbackVersion("3.18.3", "3.18.3", published)).toMatchObject({ ok: false });
    expect(verifyRollbackVersion("3.18.4", "3.18.3", published)).toMatchObject({ ok: false });
    expect(verifyRollbackVersion("3.19.0-next.0", "3.18.3", published)).toMatchObject({ ok: false });
  });
});
