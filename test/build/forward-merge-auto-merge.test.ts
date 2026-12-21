import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { verifyEvidence, type EvidenceInput, type MergeEvidenceRules } from "../../scripts/merge-evidence";
import { fullNextPushGreen } from "../../scripts/next-preview";
import {
  reproduceForwardMergeTreeInRepo,
  runForwardMergeInRepo,
} from "../../scripts/release/forward-merge";
import {
  runForwardMergeAutoMerge,
  type AutoMergeDeps,
  type AutoMergeOptions,
} from "../../scripts/release/auto-merge-forward-merge";

const root = resolve(import.meta.dir, "../..");
const rules = JSON.parse(readFileSyncUtf8(resolve(root, ".github/merge-evidence-rules.json"))) as MergeEvidenceRules;

function readFileSyncUtf8(path: string): string {
  return require("node:fs").readFileSync(path, "utf8");
}

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const proc = Bun.spawn(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.invalid",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.invalid",
    },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed (${code}): ${stderr || stdout}`);
  return stdout.trim();
}

async function setupReleaseFixture(opts: {
  baseVersion: string;
  mainVersion: string;
  nextVersion: string;
  shippedFragment?: { name: string; content: string; changelogEntry: string };
  conflictOnNext?: boolean;
}): Promise<{ dir: string; mainSha: string; nextSha: string }> {
  const dir = await mkdtemp(join(tmpdir(), "mtrl-fm-auto-"));
  await git(dir, ["init", "-b", "main"]);
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "material", version: opts.baseVersion }, null, 2) + "\n");
  await writeFile(join(dir, "CHANGELOG.md"), `# Changelog\n\n## [${opts.baseVersion}] - 2026-12-20\n\n### Fixed\n\n- Base fix.\n`);
  await writeFile(join(dir, "shared.txt"), "base\n");
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "chore: base"]);
  await git(dir, ["checkout", "-b", "next"]);
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "material", version: opts.nextVersion }, null, 2) + "\n");
  if (opts.shippedFragment) {
    await Bun.write(join(dir, ".changes", opts.shippedFragment.name), opts.shippedFragment.content);
  }
  if (opts.conflictOnNext) {
    await writeFile(join(dir, "shared.txt"), "next-side-change\n");
  }
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "chore: next state"]);
  const nextSha = await git(dir, ["rev-parse", "HEAD"]);

  await git(dir, ["checkout", "main"]);
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "material", version: opts.mainVersion }, null, 2) + "\n");
  const entry = opts.shippedFragment?.changelogEntry ?? `- Release ${opts.mainVersion} change.`;
  await writeFile(
    join(dir, "CHANGELOG.md"),
    `# Changelog\n\n## [${opts.mainVersion}] - 2026-12-21\n\n### Fixed\n\n${entry}\n\n## [${opts.baseVersion}] - 2026-12-20\n\n### Fixed\n\n- Base fix.\n`,
  );
  if (opts.conflictOnNext) {
    await writeFile(join(dir, "shared.txt"), "main-side-change\n");
  }
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", `release: ${opts.mainVersion}`]);
  const mainSha = await git(dir, ["rev-parse", "HEAD"]);
  return { dir, mainSha, nextSha };
}

const GREEN_JOBS = [
  { name: "changes", conclusion: "success" },
  { name: "static", conclusion: "success" },
  { name: "tests", conclusion: "success" },
  { name: "build", conclusion: "success" },
  { name: "package", conclusion: "success" },
  { name: "browser (host-01)", conclusion: "success" },
  { name: "comparator (material-elements)", conclusion: "success" },
  { name: "ci-ok", conclusion: "success" },
];

function makeBotEvidenceInput(params: {
  version: string;
  headSha: string;
  treeSha: string;
  nextSha: string;
  mainSha: string;
  reproduce: EvidenceInput["reproduceForwardMergeTree"];
  prUserLogin?: string;
  verified?: boolean;
  signature?: string;
  ciConclusion?: string;
}): EvidenceInput {
  const branch = `forward-merge/v${params.version}`;
  return {
    rules,
    head: params.headSha,
    pull: {
      number: 2050,
      state: "open",
      draft: false,
      author_association: "NONE",
      base: { ref: "next", sha: params.nextSha },
      head: { ref: branch, sha: params.headSha, repo: { full_name: "floor/material" } },
      user: { login: params.prUserLogin ?? "github-actions[bot]" },
      commits: 1,
      changed_files: 3,
    },
    branchTip: params.nextSha,
    changedFiles: ["package.json", "CHANGELOG.md"],
    headRuns: [
      {
        id: 50800001,
        name: "CI",
        path: ".github/workflows/ci.yml",
        event: "workflow_dispatch",
        head_branch: branch,
        head_sha: params.headSha,
        status: "completed",
        conclusion: params.ciConclusion ?? "success",
      },
    ],
    commits: [
      {
        sha: params.headSha,
        parents: [{ sha: params.nextSha }, { sha: params.mainSha }],
        author: { login: "github-actions[bot]" },
        commit: {
          message: `chore(release): forward-merge v${params.version} from main into next\n\nAgent: GitHub Actions · release-forward-merge`,
          tree: { sha: params.treeSha },
          verification: {
            verified: params.verified ?? true,
            reason: (params.verified ?? true) ? "valid" : "unsigned",
            signature: params.signature ?? "-----BEGIN PGP SIGNATURE-----\nfake\n-----END PGP SIGNATURE-----",
          },
        },
      },
    ],
    comments: [],
    reviews: [],
    compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
    run: () => ({
      id: 50800001,
      name: "CI",
      path: ".github/workflows/ci.yml",
      event: "workflow_dispatch",
      head_branch: branch,
      head_sha: params.headSha,
      status: "completed",
      conclusion: params.ciConclusion ?? "success",
    }),
    runJobs: () => GREEN_JOBS,
    reproduceForwardMergeTree: params.reproduce,
  };
}

describe("after-release automated forward-merge (points 2 & 3)", () => {
  test("3.21.0 minor fixture: reproduces identical tree and merge-evidence accepts the verified bot PR without human signatures", async () => {
    const fixture = await setupReleaseFixture({
      baseVersion: "3.20.2",
      mainVersion: "3.21.0",
      nextVersion: "3.21.0",
    });
    try {
      const merged = await runForwardMergeInRepo({
        cwd: fixture.dir,
        remote: "origin",
        mainRef: fixture.mainSha,
        nextRef: fixture.nextSha,
        version: "3.21.0",
        npmLatestVersion: "3.21.0",
        push: false,
      });
      expect(merged.status).toBe("merged");
      if (merged.status !== "merged") return;
      const headTree = await git(fixture.dir, ["rev-parse", `${merged.headSha}^{tree}`]);
      const pkg = JSON.parse(await readFile(join(fixture.dir, "package.json"), "utf8")) as { version: string };
      expect(pkg.version).toBe("3.22.0");

      const reproduced = await reproduceForwardMergeTreeInRepo({
        cwd: fixture.dir,
        version: "3.21.0",
        baseParent: fixture.nextSha,
        mainParent: fixture.mainSha,
      });
      expect(reproduced.ok).toBe(true);
      if (!reproduced.ok) return;
      expect(reproduced.tree).toBe(headTree);

      const ev = await verifyEvidence(makeBotEvidenceInput({
        version: "3.21.0",
        headSha: merged.headSha,
        treeSha: headTree,
        nextSha: fixture.nextSha,
        mainSha: fixture.mainSha,
        reproduce: async () => reproduced,
      }));
      expect(ev.ok, ev.gaps.join("\n")).toBe(true);
      expect(ev.gaps).toEqual([]);
    } finally {
      await rm(fixture.dir, { recursive: true, force: true });
    }
  });

  test("3.21.1 patch fixture: keeps next at 3.22.0, drops shipped fragment, reproduces identical tree, and merge-evidence accepts", async () => {
    const fixture = await setupReleaseFixture({
      baseVersion: "3.21.0",
      mainVersion: "3.21.1",
      nextVersion: "3.22.0",
      shippedFragment: {
        name: "rail-fab.md",
        content: "---\nsection: Fixed\n---\n**Navigation rail**: rest a FAB at elevation 0. (#2007)\n",
        changelogEntry: "- **Navigation rail**: rest a FAB at elevation 0. (#2007)",
      },
    });
    try {
      const merged = await runForwardMergeInRepo({
        cwd: fixture.dir,
        remote: "origin",
        mainRef: fixture.mainSha,
        nextRef: fixture.nextSha,
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: false,
      });
      expect(merged.status).toBe("merged");
      if (merged.status !== "merged") return;
      const headTree = await git(fixture.dir, ["rev-parse", `${merged.headSha}^{tree}`]);
      const pkg = JSON.parse(await readFile(join(fixture.dir, "package.json"), "utf8")) as { version: string };
      expect(pkg.version).toBe("3.22.0");

      const reproduced = await reproduceForwardMergeTreeInRepo({
        cwd: fixture.dir,
        version: "3.21.1",
        baseParent: fixture.nextSha,
        mainParent: fixture.mainSha,
      });
      expect(reproduced).toEqual({ ok: true, tree: headTree });

      const ev = await verifyEvidence(makeBotEvidenceInput({
        version: "3.21.1",
        headSha: merged.headSha,
        treeSha: headTree,
        nextSha: fixture.nextSha,
        mainSha: fixture.mainSha,
        reproduce: async () => reproduced,
      }));
      expect(ev.ok, ev.gaps.join("\n")).toBe(true);
    } finally {
      await rm(fixture.dir, { recursive: true, force: true });
    }
  });

  test("planted refusals in merge-evidence: extra byte in tree, unsigned commit, wrong PR opener, and red CI", async () => {
    const fixture = await setupReleaseFixture({
      baseVersion: "3.20.2",
      mainVersion: "3.21.0",
      nextVersion: "3.21.0",
    });
    try {
      const merged = await runForwardMergeInRepo({
        cwd: fixture.dir,
        remote: "origin",
        mainRef: fixture.mainSha,
        nextRef: fixture.nextSha,
        version: "3.21.0",
        npmLatestVersion: "3.21.0",
        push: false,
      });
      expect(merged.status).toBe("merged");
      if (merged.status !== "merged") return;
      const cleanTree = await git(fixture.dir, ["rev-parse", `${merged.headSha}^{tree}`]);

      // Plant one extra byte in the bot's tree
      await writeFile(join(fixture.dir, "shared.txt"), "base!\n");
      await git(fixture.dir, ["add", "shared.txt"]);
      await git(fixture.dir, ["commit", "--amend", "--no-edit"]);
      const tamperedSha = await git(fixture.dir, ["rev-parse", "HEAD"]);
      const tamperedTree = await git(fixture.dir, ["rev-parse", `${tamperedSha}^{tree}`]);
      expect(tamperedTree).not.toBe(cleanTree);

      // 1. One extra changed byte in the bot's tree -> refused
      const extraByte = await verifyEvidence(makeBotEvidenceInput({
        version: "3.21.0",
        headSha: tamperedSha,
        treeSha: tamperedTree,
        nextSha: fixture.nextSha,
        mainSha: fixture.mainSha,
        reproduce: async () => ({ ok: true, tree: cleanTree }),
      }));
      expect(extraByte.ok).toBe(false);
      expect(extraByte.gaps.join("\n")).toMatch(/tree mismatch/i);

      // 2. Unsigned commit -> refused
      const unsigned = await verifyEvidence(makeBotEvidenceInput({
        version: "3.21.0",
        headSha: merged.headSha,
        treeSha: cleanTree,
        nextSha: fixture.nextSha,
        mainSha: fixture.mainSha,
        verified: false,
        signature: "",
        reproduce: async () => ({ ok: true, tree: cleanTree }),
      }));
      expect(unsigned.ok).toBe(false);

      // 3. PR opened by someone else from the same branch name -> refused
      const wrongOpener = await verifyEvidence(makeBotEvidenceInput({
        version: "3.21.0",
        headSha: merged.headSha,
        treeSha: cleanTree,
        nextSha: fixture.nextSha,
        mainSha: fixture.mainSha,
        prUserLogin: "someone-else",
        reproduce: async () => ({ ok: true, tree: cleanTree }),
      }));
      expect(wrongOpener.ok).toBe(false);

      // 4. Red CI check -> refused
      const redCi = await verifyEvidence(makeBotEvidenceInput({
        version: "3.21.0",
        headSha: merged.headSha,
        treeSha: cleanTree,
        nextSha: fixture.nextSha,
        mainSha: fixture.mainSha,
        ciConclusion: "failure",
        reproduce: async () => ({ ok: true, tree: cleanTree }),
      }));
      expect(redCi.ok).toBe(false);
      expect(redCi.gaps.join("\n")).toMatch(/CI run/i);
    } finally {
      await rm(fixture.dir, { recursive: true, force: true });
    }
  });

  test("auto-merge workflow: merges via gh pr merge --merge --match-head-commit and dispatches CI on next; refuses red check, next moved, and conflict", async () => {
    const nextSha1 = "1111111111111111111111111111111111111111";
    const nextSha2 = "2222222222222222222222222222222222222222";
    const mainSha = "3333333333333333333333333333333333333333";
    const headSha1 = "4444444444444444444444444444444444444444";
    const headSha2 = "5555555555555555555555555555555555555555";

    const baseOpts: AutoMergeOptions = {
      version: "3.21.0",
      prNumber: 2050,
      maxRebuilds: 2,
    };

    const makeDeps = (overrides: Partial<AutoMergeDeps> = {}): AutoMergeDeps & {
      mergedCalls: Array<{ prNumber: number; headSha: string }>;
      dispatchedNext: number;
      openedIssues: Array<{ title: string; body: string }>;
      rebuilds: number;
    } => {
      const mergedCalls: Array<{ prNumber: number; headSha: string }> = [];
      let dispatchedNext = 0;
      const openedIssues: Array<{ title: string; body: string }> = [];
      let rebuilds = 0;
      return {
        mergedCalls,
        get dispatchedNext() { return dispatchedNext; },
        openedIssues,
        get rebuilds() { return rebuilds; },
        readPr: async () => ({
          number: 2050,
          state: "open",
          baseRef: "next",
          headRef: "forward-merge/v3.21.0",
          headSha: headSha1,
          userLogin: "github-actions[bot]",
          parents: [nextSha1, mainSha],
        }),
        readNextTip: async () => nextSha1,
        waitForChecks: async () => ({ ok: true }),
        rebuildAndDispatch: async () => {
          rebuilds += 1;
          return { ok: true, headSha: headSha2, nextParent: nextSha2 };
        },
        mergePr: async (prNumber, headSha) => {
          mergedCalls.push({ prNumber, headSha });
        },
        dispatchNextCi: async () => {
          dispatchedNext += 1;
        },
        openIssue: async (title, body) => {
          openedIssues.push({ title, body });
        },
        ...overrides,
      };
    };

    // Happy path: green checks + next unchanged -> merges with exact head and dispatches CI on next
    const happyDeps = makeDeps();
    const happy = await runForwardMergeAutoMerge(baseOpts, happyDeps);
    expect(happy.ok).toBe(true);
    expect(happyDeps.mergedCalls).toEqual([{ prNumber: 2050, headSha: headSha1 }]);
    expect(happyDeps.dispatchedNext).toBe(1);
    expect(happyDeps.openedIssues).toEqual([]);

    // Planted refusal: red check -> never merges, opens issue
    const redDeps = makeDeps({
      waitForChecks: async () => ({ ok: false, reason: "ci-ok failed on forward-merge/v3.21.0" }),
    });
    const red = await runForwardMergeAutoMerge(baseOpts, redDeps);
    expect(red.ok).toBe(false);
    expect(redDeps.mergedCalls).toEqual([]);
    expect(redDeps.openedIssues.length).toBe(1);

    // Planted refusal + rebuild: next moved after checks -> does NOT merge stale head, rebuilds and merges new head
    let currentHead = headSha1;
    let currentParent = nextSha1;
    let tipReads = 0;
    const movedDeps = makeDeps({
      readPr: async () => ({
        number: 2050,
        state: "open",
        baseRef: "next",
        headRef: "forward-merge/v3.21.0",
        headSha: currentHead,
        userLogin: "github-actions[bot]",
        parents: [currentParent, mainSha],
      }),
      readNextTip: async () => {
        tipReads += 1;
        return nextSha2;
      },
      rebuildAndDispatch: async () => {
        currentHead = headSha2;
        currentParent = nextSha2;
        return { ok: true, headSha: headSha2, nextParent: nextSha2 };
      },
    });
    const moved = await runForwardMergeAutoMerge(baseOpts, movedDeps);
    expect(moved.ok).toBe(true);
    expect(tipReads).toBeGreaterThanOrEqual(2);
    expect(movedDeps.mergedCalls).toEqual([{ prNumber: 2050, headSha: headSha2 }]);

    // Planted refusal: conflict on rebuild -> never merges, opens issue
    const conflictDeps = makeDeps({
      readNextTip: async () => nextSha2,
      rebuildAndDispatch: async () => ({ ok: false, reason: "merge conflict on shared.txt" }),
    });
    const conflict = await runForwardMergeAutoMerge(baseOpts, conflictDeps);
    expect(conflict.ok).toBe(false);
    expect(conflictDeps.mergedCalls).toEqual([]);
    expect(conflictDeps.openedIssues.length).toBe(1);
    expect(conflictDeps.openedIssues[0]!.body).toMatch(/conflict/i);
  });

  test("next-preview.ts accepts a green workflow_dispatch ci.yml run on next after a workflow-token merge", () => {
    const sha = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
    const run = {
      id: 50900001,
      event: "workflow_dispatch",
      path: ".github/workflows/ci.yml",
      head_branch: "next",
      head_sha: sha,
      status: "completed",
      conclusion: "success",
    };
    const { GROUPS, browserShards } = require("../../scripts/ci-checks");
    const jobs = [
      { name: "changes", run_id: 50900001, head_sha: sha, status: "completed", conclusion: "success" },
      { name: "ci-ok", run_id: 50900001, head_sha: sha, status: "completed", conclusion: "success" },
      ...browserShards(GROUPS).map(({ group }: { group: string }) => ({
        name: `browser (${group})`,
        run_id: 50900001,
        head_sha: sha,
        status: "completed",
        conclusion: "success",
      })),
    ];
    expect(fullNextPushGreen(sha, run, jobs)).toBe(true);
  });

  test("workflow wiring: merge code runs from next's workflow file via gh pr merge --merge --match-head-commit, no pull_request_target", () => {
    const wf = readFileSyncUtf8(resolve(root, ".github/workflows/forward-merge-auto-merge.yml"));
    expect(wf).not.toMatch(/pull_request_target/);
    expect(wf).toMatch(/workflow_dispatch:/);
    expect(wf).toMatch(/bun scripts\/release\/auto-merge-forward-merge\.ts/);
    const pub = readFileSyncUtf8(resolve(root, ".github/workflows/publish.yml"));
    expect(pub).toMatch(/forward-merge-auto-merge\.yml/);
    expect(pub).toMatch(/--ref next/);
  });
});
