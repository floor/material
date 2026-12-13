// test/build/release-on-merge.test.ts
import { describe, expect, test } from "bun:test";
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
import type { JobSummary } from "../../scripts/main-ci-proof";

const { YAML } = Bun as unknown as { YAML: { parse(text: string): unknown } };

const sha = (ch: string) => ch.repeat(40);
const MERGE_SHA = sha("a");
const PARENT_MAIN = sha("1");
const PR_HEAD_SHA = sha("b");
const FIX_HEAD_SHA = sha("c");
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
  mergeParents?: { sha: string }[];
  headTree?: string;
  headParents?: { sha: string }[];
  headMessage?: string;
  fixHeadTree?: string;
  fixHeadMessage?: string;
  prRunsByHead?: Record<string, Array<{ id: number; conclusion: string; event?: string; path?: string; status?: string; head_sha?: string }>>;
  jobsByRun?: Record<number, JobSummary[]>;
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
      tree: { sha: overrides?.headTree ?? TREE_SHA },
      parents: overrides?.headParents ?? [{ sha: PARENT_MAIN }],
    },
    [FIX_HEAD_SHA]: {
      sha: FIX_HEAD_SHA,
      message: overrides?.fixHeadMessage ?? "fix(carousel): example\n\nAgent: Gemini Neon 4 · reviewer",
      tree: { sha: overrides?.fixHeadTree ?? TREE_SHA },
      parents: [{ sha: PARENT_MAIN }],
    },
  };

  const prRunsByHead = overrides?.prRunsByHead ?? {
    [PR_HEAD_SHA]: [{ id: 901, conclusion: "success", event: "pull_request", path: ".github/workflows/ci.yml", status: "completed", head_sha: PR_HEAD_SHA }],
  };
  const jobsByRun: Record<number, JobSummary[]> = overrides?.jobsByRun ?? { 901: FULL_JOBS };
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
      if (route === `repos/${REPO}/actions/workflows/ci.yml/runs`) {
        const headSha = params.get("head_sha") ?? "";
        return { workflow_runs: prRunsByHead[headSha] ?? [] } as T;
      }
      throw new Error(`unexpected api route ${path}`);
    },
    async jobs(run: number): Promise<JobSummary[]> {
      return jobsByRun[run] ?? [];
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

describe("publish.yml release-on-merge and rollback wiring", () => {
  test("triggers on main push and workflow_dispatch, hard-codes team logins, and keeps OIDC jobs minimal", async () => {
    const workflow = YAML.parse(await Bun.file(".github/workflows/publish.yml").text()) as {
      on: { push: { branches: string[]; tags: string[] }; workflow_dispatch?: { inputs?: Record<string, { required?: boolean }> } };
      jobs: Record<string, { if?: string; permissions?: Record<string, string>; steps: Array<{ name?: string; uses?: string; env?: Record<string, string>; run?: string }> }>;
    };
    expect(workflow.on.push.branches).toEqual(["main", "next"]);
    expect(workflow.on.workflow_dispatch?.inputs?.version?.required).toBe(true);

    const verifyJob = workflow.jobs["release-verify"]!;
    expect(verifyJob.permissions).toEqual({ contents: "read", actions: "read", "pull-requests": "read", checks: "read" });
    const gateStep = verifyJob.steps.find((s) => s.name === "Verify release-on-merge gate");
    expect(gateStep?.env?.TEAM_LOGINS).toBe("floor,drjonze");

    const publishJob = workflow.jobs["release-publish"]!;
    expect(publishJob.permissions).toEqual({ "id-token": "write" });
    expect(publishJob.steps.some((s) => s.uses?.startsWith("actions/checkout@"))).toBe(false);

    const ghJob = workflow.jobs["release-github"]!;
    expect(ghJob.permissions).toEqual({ contents: "write" });

    const rollbackVerify = workflow.jobs["rollback-verify"]!;
    expect(rollbackVerify.if).toContain("github.ref == 'refs/heads/main'");

    const rollbackJob = workflow.jobs["rollback-latest"]!;
    expect(rollbackJob.if).toContain("github.ref == 'refs/heads/main'");
    expect(rollbackJob.permissions).toEqual({ "id-token": "write" });
    expect(rollbackJob.steps.some((s) => s.uses?.startsWith("actions/checkout@"))).toBe(false);
  });
});

describe("verifyReleaseOnMerge", () => {
  test("passes when tree is equal, full ci-ok is green, cross-lab sign is valid, version is +1 patch, and changelog matches", async () => {
    const { input, evidence } = makeFixture();
    const res = await verifyReleaseOnMerge(input, evidence);
    expect(res).toMatchObject({ release: true, ok: true, version: "3.18.4", pull: 1630, run: 901, head: PR_HEAD_SHA });
  });

  test("passes for a +1 minor bump (3.18.3 -> 3.19.0)", async () => {
    const { input, evidence } = makeFixture({
      packageVersion: "3.19.0",
      changelog: "## [3.19.0] - 2026-12-20\n\n### Added\n- Feature.\n",
    });
    const res = await verifyReleaseOnMerge(input, evidence);
    expect(res).toMatchObject({ release: true, ok: true, version: "3.19.0" });
  });

  test("supports one-CI-per-patch when promotion PR head merges a tree-identical fix PR with green full ci-ok", async () => {
    const { input, evidence } = makeFixture({
      headParents: [{ sha: PARENT_MAIN }, { sha: FIX_HEAD_SHA }],
      prRunsByHead: {
        [PR_HEAD_SHA]: [],
        [FIX_HEAD_SHA]: [{ id: 902, conclusion: "success", event: "pull_request", path: ".github/workflows/ci.yml", status: "completed", head_sha: FIX_HEAD_SHA }],
      },
      jobsByRun: { 902: FULL_JOBS },
    });
    const res = await verifyReleaseOnMerge(input, evidence);
    expect(res).toMatchObject({ release: true, ok: true, run: 902, ciHead: FIX_HEAD_SHA });
  });

  test("skips cleanly when PR is not labelled release or commit is not a merge commit", async () => {
    const nonRelease = makeFixture({ labels: ["full-ci"] });
    expect(await verifyReleaseOnMerge(nonRelease.input, nonRelease.evidence)).toMatchObject({ release: false });

    const nonMerge = makeFixture({ mergeParents: [{ sha: PARENT_MAIN }] });
    expect(await verifyReleaseOnMerge(nonMerge.input, nonMerge.evidence)).toMatchObject({ release: false });
  });

  test("refuses when merge tree differs from release PR head tree", async () => {
    const { input, evidence } = makeFixture({ headTree: OTHER_TREE });
    const res = await verifyReleaseOnMerge(input, evidence);
    expect(res).toMatchObject({ release: true, ok: false });
  });

  test("refuses when ci-ok is missing, red, or from a non-full run", async () => {
    const missing = makeFixture({ prRunsByHead: {} });
    expect(await verifyReleaseOnMerge(missing.input, missing.evidence)).toMatchObject({ release: true, ok: false });

    const red = makeFixture({
      prRunsByHead: {
        [PR_HEAD_SHA]: [{ id: 901, conclusion: "failure", event: "pull_request", path: ".github/workflows/ci.yml", status: "completed", head_sha: PR_HEAD_SHA }],
      },
    });
    expect(await verifyReleaseOnMerge(red.input, red.evidence)).toMatchObject({ release: true, ok: false });

    const noCiOk = makeFixture({ jobsByRun: { 901: FULL_JOBS.filter((j) => j.name !== "ci-ok") } });
    expect(await verifyReleaseOnMerge(noCiOk.input, noCiOk.evidence)).toMatchObject({ release: true, ok: false });

    const nonFull = makeFixture({ jobsByRun: { 901: FULL_JOBS.filter((j) => !j.name.startsWith("browser")) } });
    expect(await verifyReleaseOnMerge(nonFull.input, nonFull.evidence)).toMatchObject({ release: true, ok: false });
  });

  test("refuses sign at different sha, from non-team login, or from same lab", async () => {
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
  test("detectLab and parseCommitAuthorLab identify labs", () => {
    expect(detectLab("Claude Opus 5.5")).toBe("anthropic");
    expect(detectLab("Gemini Neon 4")).toBe("google");
    expect(detectLab("DeepSeek V4.1")).toBe("deepseek");
    expect(detectLab("Grok 4.7")).toBe("xai");
    expect(detectLab("Mistral Large")).toBe("mistral");
    expect(detectLab("unknown-model")).toBeNull();
    expect(parseCommitAuthorLab("fix: x\n\nAgent: Gemini Neon 4 · reviewer")).toEqual({ model: "Gemini Neon 4", lab: "google" });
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
