import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { verifyEvidence, type EvidenceInput, type MergeEvidenceRules } from "../../scripts/merge-evidence";
import { fullNextPushGreen } from "../../scripts/next-preview";
import {
  reproduceForwardMergeTreeInRepo,
  runForwardMergeInRepo,
} from "../../scripts/release/forward-merge";
import {
  changelogCheckEnvironment,
  changelogCheckProcessEnvironment,
  checkForwardMergeChangelog,
  runForwardMergeAutoMerge,
  waitForCiAtHead,
  type AutoMergeDeps,
  type AutoMergeOptions,
  type ForwardMergePrInfo,
} from "../../scripts/release/auto-merge-forward-merge";

const root = resolve(import.meta.dir, "../..");
const rules = JSON.parse(readFileSyncUtf8(resolve(root, ".github/merge-evidence-rules.json"))) as MergeEvidenceRules;

function readFileSyncUtf8(path: string): string {
  return require("node:fs").readFileSync(path, "utf8");
}

function recordedForwardMergePr(): ForwardMergePrInfo {
  return {
    number: 2042,
    state: "open",
    baseRef: "next",
    headRef: "forward-merge/v3.22.0",
    headSha: "25715c7303bc705ecc51128bf4dbdc2ceb5c93bb",
    treeSha: "0123456789abcdef0123456789abcdef01234567",
    userLogin: "github-actions[bot]",
    authorLogin: "github-actions[bot]",
    verified: true,
    signature: "signature",
    parents: ["178ba1ed23ac41bcd2806ab886cd9f9edc0855ac", "f5254dbd95ca98265ae3f1bdf4d99cbe47079003"],
  };
}

function greenForwardMergeJobs(): Array<{ name: string; conclusion: string }> {
  return [
    { name: "build", conclusion: "success" },
    { name: "package", conclusion: "success" },
    { name: "browser (host-01)", conclusion: "success" },
    { name: "comparator (material-elements)", conclusion: "success" },
    { name: "ci-ok", conclusion: "success" },
  ];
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

function fixturePackage(version: string): string {
  return JSON.stringify({
    name: "material",
    version,
    scripts: { "changelog:check": "bun -e 'process.exit(0)'" },
  }, null, 2) + "\n";
}

function readme(intro: string, size: string, end = "Guide"): string {
  return `\n# Material\n${intro}\n\n<!-- sizes -->\n| Import | ${size} kB |\n<!-- /sizes -->\n\n${end}\n\n`;
}

async function setupReleaseFixture(opts: {
  baseVersion: string;
  mainVersion: string;
  nextVersion: string;
  mainReadme?: string;
  nextReadme?: string;
  shippedFragment?: { name: string; content: string; changelogEntry: string };
  conflictOnNext?: boolean;
}): Promise<{ dir: string; mainSha: string; nextSha: string }> {
  const dir = await mkdtemp(join(tmpdir(), "mtrl-fm-auto-"));
  await git(dir, ["init", "-b", "main"]);
  await git(dir, ["config", "user.name", "Test"]);
  await git(dir, ["config", "user.email", "test@example.invalid"]);
  await writeFile(join(dir, "package.json"), fixturePackage(opts.baseVersion));
  await writeFile(join(dir, "CHANGELOG.md"), `# Changelog\n\n## [${opts.baseVersion}] - 2026-12-20\n\n### Fixed\n\n- Base fix.\n`);
  await writeFile(join(dir, "README.md"), readme("Base", "1.0"));
  await writeFile(join(dir, "SIZES.md"), "base sizes\n");
  await writeFile(join(dir, "shared.txt"), "base\n");
  await git(dir, ["add", "."]);
  await git(dir, ["commit", "-m", "chore: base"]);
  await git(dir, ["checkout", "-b", "next"]);
  await writeFile(join(dir, "package.json"), fixturePackage(opts.nextVersion));
  await writeFile(join(dir, "README.md"), opts.nextReadme ?? readme("Next instructions", "2.0"));
  await writeFile(join(dir, "SIZES.md"), "next sizes\n");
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
  await writeFile(join(dir, "package.json"), fixturePackage(opts.mainVersion));
  await writeFile(join(dir, "README.md"), opts.mainReadme ?? readme("Base", "3.0", "Released guide"));
  await writeFile(join(dir, "SIZES.md"), `release ${opts.mainVersion} sizes\n`);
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
  await git(dir, ["tag", `v${opts.mainVersion}`, mainSha]);
  return { dir, mainSha, nextSha };
}

describe("after-release automated forward-merge (points 2 & 3)", () => {
  for (const [scenario, mainReadme, nextReadme, expected] of [
    ["unchanged main", readme("Base", "1.0"), readme("Next", "1.0"), readme("Next", "1.0")],
    ["clean size update", readme("Base", "3.0"), readme("Next", "1.0"), readme("Next", "3.0")],
    ["next-only size edit", readme("Base", "1.0"), readme("Next", "2.0"), readme("Next", "1.0")],
    ["conflicting prose", readme("Main", "3.0"), readme("Next", "2.0"), null],
    ["ambiguous markers", readme("Base", "3.0"), readme("Next", "2.0") + "<!-- sizes -->\n", null],
  ] as const) {
    test(`forward README: ${scenario}`, async () => {
      const { dir, mainSha, nextSha } = await setupReleaseFixture({
        baseVersion: "3.21.0", mainVersion: "3.21.1", nextVersion: "3.22.0", mainReadme, nextReadme,
      });
      try {
        const result = await runForwardMergeInRepo({
          cwd: dir, remote: "origin", mainRef: mainSha, nextRef: nextSha,
          version: "3.21.1", npmLatestVersion: "3.21.1", push: false,
        });
        if (expected === null) {
          expect(result.status).toBe("conflict");
          if (result.status === "conflict") expect(result.detail).toContain("README.md");
          expect(await git(dir, ["rev-parse", "HEAD"])).toBe(nextSha);
        } else {
          expect(result.status).toBe("merged");
        }
        expect(await readFile(join(dir, "README.md"), "utf8")).toBe(expected ?? nextReadme);
        expect(await git(dir, ["status", "--porcelain"])).toBe("");
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  }

  test("minor and patch replays merge README prose from both sides and take only the size tables from main", async () => {
    const f3210 = await setupReleaseFixture({
      baseVersion: "3.20.2",
      mainVersion: "3.21.0",
      nextVersion: "3.21.0",
    });
    try {
      const merged = await runForwardMergeInRepo({
        cwd: f3210.dir,
        remote: "origin",
        mainRef: f3210.mainSha,
        nextRef: f3210.nextSha,
        version: "3.21.0",
        npmLatestVersion: "3.21.0",
        push: false,
      });
      expect(merged.status).toBe("merged");
      if (merged.status !== "merged") return;
      const headTree = await git(f3210.dir, ["rev-parse", `${merged.headSha}^{tree}`]);
      expect(JSON.parse(await readFile(join(f3210.dir, "package.json"), "utf8")).version).toBe("3.22.0");
      expect(await readFile(join(f3210.dir, "README.md"), "utf8")).toBe(readme("Next instructions", "3.0", "Released guide"));
      expect(await git(f3210.dir, ["show", `${merged.headSha}:SIZES.md`])).toBe("release 3.21.0 sizes");

      const r1 = await reproduceForwardMergeTreeInRepo({
        cwd: f3210.dir,
        version: "3.21.0",
        baseParent: f3210.nextSha,
        mainParent: f3210.mainSha,
      });
      const r2 = await reproduceForwardMergeTreeInRepo({
        cwd: f3210.dir,
        version: "3.21.0",
        baseParent: f3210.nextSha,
        mainParent: f3210.mainSha,
      });
      expect(r1).toEqual({ ok: true, tree: headTree });
      expect(r2).toEqual({ ok: true, tree: headTree });
    } finally {
      await rm(f3210.dir, { recursive: true, force: true });
    }

    const f3211 = await setupReleaseFixture({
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
        cwd: f3211.dir,
        remote: "origin",
        mainRef: f3211.mainSha,
        nextRef: f3211.nextSha,
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: false,
      });
      expect(merged.status).toBe("merged");
      if (merged.status !== "merged") return;
      const headTree = await git(f3211.dir, ["rev-parse", `${merged.headSha}^{tree}`]);
      expect(JSON.parse(await readFile(join(f3211.dir, "package.json"), "utf8")).version).toBe("3.22.0");
      const reproduced = await reproduceForwardMergeTreeInRepo({
        cwd: f3211.dir,
        version: "3.21.1",
        baseParent: f3211.nextSha,
        mainParent: f3211.mainSha,
      });
      expect(reproduced).toEqual({ ok: true, tree: headTree });
    } finally {
      await rm(f3211.dir, { recursive: true, force: true });
    }
  }, 30_000);

  test("merge-evidence marks a verified bot forward-merge PR pending ('checked by the auto-merge workflow')", async () => {
    const headSha = "4444444444444444444444444444444444444444";
    const nextSha = "1111111111111111111111111111111111111111";
    const mainSha = "3333333333333333333333333333333333333333";
    const ev = await verifyEvidence({
      rules,
      head: headSha,
      pull: {
        number: 2050,
        state: "open",
        draft: false,
        author_association: "NONE",
        base: { ref: "next", sha: nextSha },
        head: { ref: "forward-merge/v3.21.1", sha: headSha, repo: { full_name: "floor/material" } },
        user: { login: "github-actions[bot]" },
      },
      branchTip: nextSha,
      changedFiles: ["package.json", "CHANGELOG.md"],
      commits: [
        {
          sha: headSha,
          parents: [{ sha: nextSha }, { sha: mainSha }],
          author: { login: "github-actions[bot]", type: "Bot" },
          committer: { login: "web-flow", type: "User" },
          commit: {
            message: "chore(release): forward-merge v3.21.1 from main into next\n\nAgent: GitHub Actions · release-forward-merge",
            verification: { verified: true, reason: "valid", signature: "-----BEGIN PGP SIGNATURE-----\nfake\n-----END PGP SIGNATURE-----" },
          },
        },
      ],
      comments: [],
      reviews: [],
      compare: () => ({ status: "ahead", ahead_by: 1, behind_by: 0 }),
      run: () => null,
      runJobs: () => null,
    });
    expect(ev.pending).toBe(true);
    expect(ev.ok).toBe(false);
    expect(ev.gaps).toEqual(["checked by the auto-merge workflow"]);
  });

  test("planted refusals in auto-merge: bad parent 2 (not tag / not on main), extra tree byte, unsigned, wrong opener, red CI, next moved, conflict, and post-merge mismatch", async () => {
    const nextSha1 = "1111111111111111111111111111111111111111";
    const nextSha2 = "2222222222222222222222222222222222222222";
    const mainSha = "3333333333333333333333333333333333333333";
    const rogueSha = "9999999999999999999999999999999999999999";
    const headSha1 = "4444444444444444444444444444444444444444";
    const headSha2 = "5555555555555555555555555555555555555555";
    const treeSha = "6666666666666666666666666666666666666666";
    const badTreeSha = "7777777777777777777777777777777777777777";
    const mergeCommitSha = "8888888888888888888888888888888888888888";

    const baseOpts: AutoMergeOptions = { version: "3.21.1", prNumber: 2050, maxRebuilds: 2 };

    const makeDeps = (overrides: Partial<AutoMergeDeps> = {}) => {
      const mergedCalls: Array<{ prNumber: number; headSha: string }> = [];
      const statuses: Array<{ headSha: string; state: string; description: string }> = [];
      const openedIssues: Array<{ title: string; body: string }> = [];
      let dispatchedNext = 0;
      return {
        mergedCalls,
        statuses,
        openedIssues,
        get dispatchedNext() { return dispatchedNext; },
        readPr: async () => ({
          number: 2050,
          state: "open",
          baseRef: "next",
          headRef: "forward-merge/v3.21.1",
          headSha: headSha1,
          treeSha,
          userLogin: "github-actions[bot]",
          authorLogin: "github-actions[bot]",
          verified: true,
          signature: "-----BEGIN PGP SIGNATURE-----\nfake\n-----END PGP SIGNATURE-----",
          parents: [nextSha1, mainSha],
        }),
        readNextTip: async () => nextSha1,
        readPrMergeCommit: async () => ({
          sha: mergeCommitSha,
          treeSha,
          parents: [nextSha1, headSha1],
        }),
        readTagCommit: async () => mainSha,
        isAncestorOfMain: async () => true,
        waitForCi: async () => ({ ok: true as const, runId: 50800001 }),
        checkChangelog: async () => ({ ok: true as const }),
        reproduceTree: async () => ({ ok: true as const, tree: treeSha }),
        setMergeEvidenceStatus: async (headSha: string, state: "success" | "failure", description: string) => {
          statuses.push({ headSha, state, description });
        },
        rebuildAndDispatch: async () => ({ ok: true as const, headSha: headSha2, nextParent: nextSha2 }),
        mergePr: async (prNumber: number, headSha: string) => {
          mergedCalls.push({ prNumber, headSha });
        },
        dispatchNextCi: async () => { dispatchedNext += 1; },
        dispatchNextConformanceExport: async () => {},
        openIssue: async (title: string, body: string) => { openedIssues.push({ title, body }); },
        ...overrides,
      };
    };

    // Happy path
    const happyDeps = makeDeps();
    const happy = await runForwardMergeAutoMerge(baseOpts, happyDeps);
    expect(happy.ok).toBe(true);
    expect(happyDeps.statuses).toEqual([
      { headSha: headSha1, state: "success", description: "Verified forward-merge bot commit and reproduced tree" },
    ]);
    expect(happyDeps.mergedCalls).toEqual([{ prNumber: 2050, headSha: headSha1 }]);
    expect(happyDeps.dispatchedNext).toBe(1);

    // 1a. Security refusal: parent 2 is NOT tag v3.21.1 commit
    const badTagParent = makeDeps({ readTagCommit: async () => rogueSha });
    const rBadTag = await runForwardMergeAutoMerge(baseOpts, badTagParent);
    expect(rBadTag.ok).toBe(false);
    expect(badTagParent.mergedCalls).toEqual([]);
    expect(badTagParent.statuses[0]?.state).toBe("failure");
    expect("reason" in rBadTag ? rBadTag.reason : "").toMatch(/not tag v3\.21\.1 commit/);

    // 1b. Security refusal: parent 2 is NOT on main
    const notOnMain = makeDeps({ isAncestorOfMain: async () => false });
    const rNotMain = await runForwardMergeAutoMerge(baseOpts, notOnMain);
    expect(rNotMain.ok).toBe(false);
    expect(notOnMain.mergedCalls).toEqual([]);
    expect("reason" in rNotMain ? rNotMain.reason : "").toMatch(/not an ancestor of main/);

    // 2. Extra byte in tree -> refused
    const extraByte = makeDeps({ reproduceTree: async () => ({ ok: true, tree: badTreeSha }) });
    const rExtra = await runForwardMergeAutoMerge(baseOpts, extraByte);
    expect(rExtra.ok).toBe(false);
    expect(extraByte.mergedCalls).toEqual([]);
    expect("reason" in rExtra ? rExtra.reason : "").toMatch(/tree mismatch/);

    // 3. Unsigned commit -> refused
    const unsigned = makeDeps({
      readPr: async () => ({ ...(await makeDeps().readPr(2050)), verified: false, signature: "" }),
    });
    const rUnsigned = await runForwardMergeAutoMerge(baseOpts, unsigned);
    expect(rUnsigned.ok).toBe(false);
    expect(unsigned.mergedCalls).toEqual([]);

    // 4. Wrong PR opener -> refused
    const wrongOpener = makeDeps({
      readPr: async () => ({ ...(await makeDeps().readPr(2050)), userLogin: "someone-else" }),
    });
    const rOpener = await runForwardMergeAutoMerge(baseOpts, wrongOpener);
    expect(rOpener.ok).toBe(false);
    expect(wrongOpener.mergedCalls).toEqual([]);

    // 5. Red CI -> refused
    const redCi = makeDeps({ waitForCi: async () => ({ ok: false, reason: "ci-ok failed" }) });
    const rRed = await runForwardMergeAutoMerge(baseOpts, redCi);
    expect(rRed.ok).toBe(false);
    expect(redCi.mergedCalls).toEqual([]);

    // 5b. Red changelog:check at the PR base and head -> refused before merge
    const changelogCalls: Array<{ headRef: string; headSha: string; baseSha: string }> = [];
    const redChangelog = makeDeps({
      checkChangelog: async (pr, baseSha) => {
        changelogCalls.push({ headRef: pr.headRef, headSha: pr.headSha, baseSha });
        return {
          ok: false as const,
          reason: "changelog:check: .changes/adapter-button-styles.md: fragments are deleted by the release assembler, not by a pull request",
        };
      },
    });
    const rChangelog = await runForwardMergeAutoMerge(baseOpts, redChangelog);
    expect(rChangelog.ok).toBe(false);
    expect(changelogCalls).toEqual([{ headRef: "forward-merge/v3.21.1", headSha: headSha1, baseSha: nextSha1 }]);
    expect("reason" in rChangelog ? rChangelog.reason : "").toMatch(/changelog:check failed at 4444444444444444444444444444444444444444/);
    expect(redChangelog.mergedCalls).toEqual([]);
    expect(redChangelog.openedIssues.length).toBe(1);

    // 6. next moved -> rebuilds and merges new head; conflict on rebuild -> refused + issue
    let curHead = headSha1;
    let curParent = nextSha1;
    const movedDeps = makeDeps({
      readPr: async () => ({ ...(await makeDeps().readPr(2050)), headSha: curHead, parents: [curParent, mainSha] }),
      readNextTip: async () => nextSha2,
      readPrMergeCommit: async () => ({ sha: mergeCommitSha, treeSha, parents: [nextSha2, headSha2] }),
      rebuildAndDispatch: async () => {
        curHead = headSha2;
        curParent = nextSha2;
        return { ok: true, headSha: headSha2, nextParent: nextSha2 };
      },
    });
    const rMoved = await runForwardMergeAutoMerge(baseOpts, movedDeps);
    expect(rMoved.ok).toBe(true);
    expect(movedDeps.mergedCalls).toEqual([{ prNumber: 2050, headSha: headSha2 }]);

    const conflictDeps = makeDeps({
      readNextTip: async () => nextSha2,
      rebuildAndDispatch: async () => ({ ok: false, reason: "merge conflict on conformance/matrix" }),
    });
    const rConflict = await runForwardMergeAutoMerge(baseOpts, conflictDeps);
    expect(rConflict.ok).toBe(false);
    expect(conflictDeps.mergedCalls).toEqual([]);
    expect(conflictDeps.openedIssues.length).toBe(1);

    // 7. Post-merge verification mismatch -> still dispatches CI on next, opens issue, and fails
    const postMismatch = makeDeps({
      readPrMergeCommit: async () => ({ sha: mergeCommitSha, treeSha: badTreeSha, parents: [nextSha1, headSha1] }),
    });
    const rPost = await runForwardMergeAutoMerge(baseOpts, postMismatch);
    expect(rPost.ok).toBe(false);
    expect(postMismatch.dispatchedNext).toBe(1);
    expect(postMismatch.openedIssues.length).toBe(1);
    expect("reason" in rPost ? rPost.reason : "").toMatch(/post-merge check failed/);
  });

  test("round 2 fail-loudly: thrown errors open issue with redacted token and flip status; overall deadline; concurrent merge on next; stale PR head after rebuild", async () => {
    const nextSha1 = "1111111111111111111111111111111111111111";
    const nextSha2 = "2222222222222222222222222222222222222222";
    const nextSha3 = "3333333333333333333333333333333333333330";
    const mainSha = "3333333333333333333333333333333333333333";
    const headSha1 = "4444444444444444444444444444444444444444";
    const headSha2 = "5555555555555555555555555555555555555555";
    const treeSha = "6666666666666666666666666666666666666666";
    const mergeCommitSha = "8888888888888888888888888888888888888888";
    const fakeSecret = "ghs_secret_token_9876543210";

    const makeDeps = (overrides: Partial<AutoMergeDeps> = {}) => {
      const statuses: Array<{ headSha: string; state: string; description: string }> = [];
      const openedIssues: Array<{ title: string; body: string }> = [];
      const mergedCalls: Array<{ prNumber: number; headSha: string }> = [];
      let dispatchedNext = 0;
      return {
        statuses,
        openedIssues,
        mergedCalls,
        get dispatchedNext() { return dispatchedNext; },
        readPr: async () => ({
          number: 2050,
          state: "open",
          baseRef: "next",
          headRef: "forward-merge/v3.21.1",
          headSha: headSha1,
          treeSha,
          userLogin: "github-actions[bot]",
          authorLogin: "github-actions[bot]",
          verified: true,
          signature: "-----BEGIN PGP SIGNATURE-----\nfake\n-----END PGP SIGNATURE-----",
          parents: [nextSha1, mainSha],
        }),
        readNextTip: async () => nextSha1,
        readPrMergeCommit: async () => ({
          sha: mergeCommitSha,
          treeSha,
          parents: [nextSha1, headSha1],
        }),
        readTagCommit: async () => mainSha,
        isAncestorOfMain: async () => true,
        waitForCi: async () => ({ ok: true as const, runId: 50800001 }),
        checkChangelog: async () => ({ ok: true as const }),
        reproduceTree: async () => ({ ok: true as const, tree: treeSha }),
        setMergeEvidenceStatus: async (headSha: string, state: "success" | "failure", description: string) => {
          statuses.push({ headSha, state, description });
        },
        rebuildAndDispatch: async () => ({ ok: true as const, headSha: headSha2, nextParent: nextSha2 }),
        mergePr: async (prNumber: number, headSha: string) => {
          mergedCalls.push({ prNumber, headSha });
        },
        dispatchNextCi: async () => { dispatchedNext += 1; },
        dispatchNextConformanceExport: async () => {},
        openIssue: async (title: string, body: string) => { openedIssues.push({ title, body }); },
        ...overrides,
      };
    };

    // 1a. mergePr throws (with token in error message) -> flips merge-evidence back to failure, opens redacted issue
    const mergeThrows = makeDeps({
      mergePr: async () => { throw new Error(`gh pr merge failed using token ${fakeSecret}: 405 Method Not Allowed`); },
    });
    const rMergeErr = await runForwardMergeAutoMerge(
      { version: "3.21.1", prNumber: 2050, redactTokens: [fakeSecret] },
      mergeThrows,
    );
    expect(rMergeErr.ok).toBe(false);
    expect(mergeThrows.statuses.map((s) => s.state)).toEqual(["success", "failure"]);
    expect(mergeThrows.openedIssues.length).toBe(1);
    expect(mergeThrows.openedIssues[0]!.body).toContain("[REDACTED]");
    expect(mergeThrows.openedIssues[0]!.body).not.toContain(fakeSecret);
    expect(mergeThrows.dispatchedNext).toBe(0);

    // 1b. waitForCi throws -> sets merge-evidence failure + opens redacted issue
    const ciThrows = makeDeps({
      waitForCi: async () => { throw new Error(`network drop with ${fakeSecret}`); },
    });
    const rCiErr = await runForwardMergeAutoMerge(
      { version: "3.21.1", prNumber: 2050, redactTokens: [fakeSecret] },
      ciThrows,
    );
    expect(rCiErr.ok).toBe(false);
    expect(ciThrows.statuses.at(-1)?.state).toBe("failure");
    expect(ciThrows.openedIssues.length).toBe(1);
    expect(ciThrows.openedIssues[0]!.body).not.toContain(fakeSecret);

    // 1c. reproduceTree throws -> sets merge-evidence failure + opens issue
    const reproThrows = makeDeps({
      reproduceTree: async () => { throw new Error("git clone failed: disk full"); },
    });
    const rReproErr = await runForwardMergeAutoMerge({ version: "3.21.1", prNumber: 2050 }, reproThrows);
    expect(rReproErr.ok).toBe(false);
    expect(reproThrows.statuses.at(-1)?.state).toBe("failure");
    expect(reproThrows.openedIssues.length).toBe(1);
    expect(reproThrows.openedIssues[0]!.body).toContain("disk full");

    // 2. Overall deadline: two rebuilds + slow CI ends in an issue instead of being killed by the 60-min job limit
    let clock = 1_000_000;
    let attempt = 0;
    let currentPrHead = headSha1;
    let currentPrBase = nextSha1;
    let currentNextTip = nextSha2;
    const deadlineDeps = makeDeps({
      readPr: async () => ({
        ...(await makeDeps().readPr(2050)),
        headSha: currentPrHead,
        parents: [currentPrBase, mainSha],
      }),
      readNextTip: async () => currentNextTip,
      waitForCi: async (_pr, deadlineEpoch) => {
        attempt += 1;
        // Each CI run takes 20 minutes; on the 3rd attempt (after 2 rebuilds) we pass the 55-minute deadline.
        clock += 20 * 60 * 1000;
        if (clock >= deadlineEpoch) {
          return { ok: false, reason: "overall auto-merge deadline exceeded while waiting for CI" };
        }
        return { ok: true, runId: 50800000 + attempt };
      },
      rebuildAndDispatch: async () => {
        const nextHead = attempt === 1 ? headSha2 : "5555555555555555555555555555555555555556";
        const nextBase = attempt === 1 ? nextSha2 : nextSha3;
        currentPrHead = nextHead;
        currentPrBase = nextBase;
        currentNextTip = attempt === 1 ? nextSha3 : nextBase;
        return { ok: true, headSha: nextHead, nextParent: nextBase };
      },
    });
    const rDeadline = await runForwardMergeAutoMerge(
      {
        version: "3.21.1",
        prNumber: 2050,
        deadlineMs: 55 * 60 * 1000,
        now: () => clock,
        sleep: async (ms) => { clock += ms; },
      },
      deadlineDeps,
    );
    expect(rDeadline.ok).toBe(false);
    expect(attempt).toBe(3);
    expect(deadlineDeps.mergedCalls).toEqual([]);
    expect(deadlineDeps.statuses.at(-1)?.state).toBe("failure");
    expect(deadlineDeps.openedIssues.length).toBe(1);
    expect(deadlineDeps.openedIssues[0]!.body).toMatch(/deadline/i);

    // 3. Post-merge check reads PR's merge_commit_sha even if another PR landed on next immediately after
    const concurrentNextDeps = makeDeps({
      // Next tip has already moved on, but PR's merge_commit_sha still has our baseParent + treeSha
      readPrMergeCommit: async () => ({ sha: mergeCommitSha, treeSha, parents: [nextSha1, headSha1] }),
    });
    const rConcurrent = await runForwardMergeAutoMerge({ version: "3.21.1", prNumber: 2050 }, concurrentNextDeps);
    expect(rConcurrent.ok).toBe(true);
    expect(concurrentNextDeps.dispatchedNext).toBe(1);
    expect(concurrentNextDeps.openedIssues).toEqual([]);

    // 4. After a rebuild, PR initially still reports old headSha1 twice before showing headSha2 -> uses only 1 rebuild
    let readCountAfterRebuild = 0;
    let rebuildCount = 0;
    let syncedClock = 0;
    const staleHeadDeps = makeDeps({
      readPr: async () => {
        if (rebuildCount === 0) {
          return { ...(await makeDeps().readPr(2050)), headSha: headSha1, parents: [nextSha1, mainSha] };
        }
        readCountAfterRebuild += 1;
        if (readCountAfterRebuild <= 2) {
          return { ...(await makeDeps().readPr(2050)), headSha: headSha1, parents: [nextSha1, mainSha] };
        }
        return { ...(await makeDeps().readPr(2050)), headSha: headSha2, parents: [nextSha2, mainSha] };
      },
      readNextTip: async () => nextSha2,
      readPrMergeCommit: async () => ({ sha: mergeCommitSha, treeSha, parents: [nextSha2, headSha2] }),
      rebuildAndDispatch: async () => {
        rebuildCount += 1;
        return { ok: true, headSha: headSha2, nextParent: nextSha2 };
      },
    });
    const rStale = await runForwardMergeAutoMerge(
      {
        version: "3.21.1",
        prNumber: 2050,
        headSyncTimeoutMs: 30_000,
        headSyncPollMs: 1_000,
        now: () => syncedClock,
        sleep: async (ms) => { syncedClock += ms; },
      },
      staleHeadDeps,
    );
    expect(rStale.ok).toBe(true);
    expect(rebuildCount).toBe(1);
    expect(readCountAfterRebuild).toBe(3);
    expect(staleHeadDeps.mergedCalls).toEqual([{ prNumber: 2050, headSha: headSha2 }]);
  });

  test("real 3.21.1 parents reproduce identical trees and refuse when the release changes a conflicting matrix row", async () => {
    const main3211 = "d4b82d2ef9ef6b39ba6eeee9b052638f420fd20b";
    const nextPreBump = "887ff441083bda331401032ea8489aa259df3e4d";
    const nextConflict = "9fe6802d7f738bd06d6bc80e8fd7a353dc918381";

    // 887ff4410 still carried 3.21.0 (before #2012 bumped next to 3.22.0), so the
    // version guard refuses it as version-regression; once next carries 3.22.0 on top
    // of 887ff4410, merging d4b82d2ef succeeds cleanly and reproduces the same tree twice.
    const unbumped = await reproduceForwardMergeTreeInRepo({
      cwd: root,
      version: "3.21.1",
      baseParent: nextPreBump,
      mainParent: main3211,
    });
    expect(unbumped.ok).toBe(false);
    if ("reason" in unbumped) expect(unbumped.reason).toMatch(/version-regression/);

    const scratch = await mkdtemp(join(tmpdir(), "mtrl-3211-repro-"));
    try {
      const cloneDir = join(scratch, "repo");
      await git(root, ["clone", "--shared", "--no-checkout", root, cloneDir]);
      await git(cloneDir, ["checkout", "--detach", nextPreBump]);
      const pkgRaw = await readFile(join(cloneDir, "package.json"), "utf8");
      await writeFile(join(cloneDir, "package.json"), pkgRaw.replace('"version": "3.21.0"', '"version": "3.22.0"'));
      await git(cloneDir, ["add", "package.json"]);
      await git(cloneDir, ["commit", "-m", "chore: bump next to 3.22.0"]);
      const bumpedNext = await git(cloneDir, ["rev-parse", "HEAD"]);

      const run1 = await reproduceForwardMergeTreeInRepo({
        cwd: cloneDir,
        version: "3.21.1",
        baseParent: bumpedNext,
        mainParent: main3211,
      });
      const run2 = await reproduceForwardMergeTreeInRepo({
        cwd: cloneDir,
        version: "3.21.1",
        baseParent: bumpedNext,
        mainParent: main3211,
      });
      expect(run1.ok, "reason" in run1 ? run1.reason : "").toBe(true);
      expect(run2.ok, "reason" in run2 ? run2.reason : "").toBe(true);
      if ("tree" in run1 && "tree" in run2) {
        expect(run1.tree).toBe(run2.tree);
      }

      // The historical hashes alone are now resolvable. Plant a real release
      // change in a conflicting record to exercise the content refusal.
      const file = "conformance/matrix/app-bar.json";
      await git(cloneDir, ["checkout", "--detach", main3211]);
      const record = JSON.parse(await readFile(join(cloneDir, file), "utf8")) as {
        component: { properties: [{ material: { value: string } }] };
      };
      record.component.properties[0].material.value = "Different surface";
      await writeFile(join(cloneDir, file), JSON.stringify(record, null, 2) + "\n");
      await git(cloneDir, ["add", file]);
      await git(cloneDir, ["commit", "-m", "test: change a measured release row"]);

      const conflict = await reproduceForwardMergeTreeInRepo({
        cwd: cloneDir,
        version: "3.21.1",
        baseParent: nextConflict,
        mainParent: await git(cloneDir, ["rev-parse", "HEAD"]),
      });
      expect(conflict).toMatchObject({
        ok: false,
        reason: expect.stringContaining(file),
      });
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }, 30_000);

  test("real entry script end-to-end in a fresh clone against a fake gh binary (zero injection)", async () => {
    const fixture = await setupReleaseFixture({
      baseVersion: "3.20.2",
      mainVersion: "3.21.0",
      nextVersion: "3.21.0",
    });
    const scratch = await mkdtemp(join(tmpdir(), "mtrl-fm-e2e-"));
    try {
      const originBare = join(scratch, "origin.git");
      await git(scratch, ["clone", "--bare", fixture.dir, originBare]);
      const work = join(scratch, "work");
      await git(scratch, ["clone", originBare, work]);
      await git(work, ["config", "user.name", "github-actions[bot]"]);
      await git(work, ["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
      await git(work, ["fetch", "origin", "main", "next", "--tags"]);

      // Produce a real forward-merge commit and push it to origin
      const fm = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.0",
        npmLatestVersion: "3.21.0",
        push: true,
      });
      expect(fm.status).toBe("merged");
      if (fm.status !== "merged") return;
      const prHeadSha = fm.headSha;
      const prTreeSha = await git(work, ["rev-parse", `${prHeadSha}^{tree}`]);

      // Switch work checkout back to next (simulating forward-merge-auto-merge.yml running from next)
      await git(work, ["checkout", "next"]);

      // Build a fake `gh` executable that logs calls and executes the real merge into origin/next
      const fakeBin = join(scratch, "bin");
      await Bun.write(join(fakeBin, ".keep"), "");
      const logFile = join(scratch, "gh-calls.log");
      const fakeGh = join(fakeBin, "gh");
      const fakeGhScript = `#!/usr/bin/env bun
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(logFile)}, args.join(" ") + "\\n");

const originBare = ${JSON.stringify(originBare)};
const workDir = ${JSON.stringify(work)};
const prHead = ${JSON.stringify(prHeadSha)};
const prTree = ${JSON.stringify(prTreeSha)};
const nextSha = ${JSON.stringify(fixture.nextSha)};
const mainSha = ${JSON.stringify(fixture.mainSha)};
const mergedShaFile = ${JSON.stringify(join(scratch, "merged-next.sha"))};

function gitOut(cwd, a) {
  const p = Bun.spawnSync(["git", ...a], { cwd, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(p.stderr.toString());
  return p.stdout.toString().trim();
}

if (args[0] === "api") {
  const path = args.find(a => a.startsWith("repos/")) ?? "";
  if (path.endsWith("/pulls/2050")) {
    let mergeCommitSha = null;
    try { mergeCommitSha = readFileSync(mergedShaFile, "utf8").trim(); } catch {}
    console.log(JSON.stringify({
      number: 2050, state: mergeCommitSha ? "closed" : "open",
      merged: Boolean(mergeCommitSha),
      merge_commit_sha: mergeCommitSha,
      base: { ref: "next" },
      head: { ref: "forward-merge/v3.21.0", sha: prHead },
      user: { login: "github-actions[bot]" },
    }));
  } else if (path.includes("/git/commits/")) {
    const sha = path.split("/").pop();
    const tree = gitOut(originBare, ["rev-parse", sha + "^{tree}"]);
    const parents = gitOut(originBare, ["rev-list", "--parents", "-n", "1", sha]).split(" ").slice(1).map(s => ({ sha: s }));
    console.log(JSON.stringify({ sha, tree: { sha: tree }, parents }));
  } else if (path.includes("/commits/" + prHead)) {
    console.log(JSON.stringify({
      author: { login: "github-actions[bot]" },
      parents: [{ sha: nextSha }, { sha: mainSha }],
      commit: {
        tree: { sha: prTree },
        verification: { verified: true, signature: "-----BEGIN PGP SIGNATURE-----\\nfake\\n-----END PGP SIGNATURE-----" },
      },
    }));
  } else if (path.endsWith("/git/ref/heads/next")) {
    let sha = nextSha;
    try { sha = readFileSync(mergedShaFile, "utf8").trim(); } catch {}
    console.log(JSON.stringify({ object: { sha } }));
  } else if (path.includes("/actions/workflows/ci.yml/runs")) {
    console.log(JSON.stringify({ workflow_runs: [{ id: 50800001, event: "workflow_dispatch", head_sha: prHead, status: "completed", conclusion: "success", head_branch: "forward-merge/v3.21.0" }] }));
  } else if (path.includes("/actions/runs/50800001/jobs")) {
    console.log(JSON.stringify({ jobs: [
      { name: "build", conclusion: "success" },
      { name: "package", conclusion: "success" },
      { name: "browser (host-01)", conclusion: "success" },
      { name: "comparator (material-elements)", conclusion: "success" },
      { name: "ci-ok", conclusion: "success" },
    ] }));
  } else if (path.includes("/contents/.github/workflows/ci.yml")) {
    console.log("on:\\n  workflow_dispatch:\\n");
  } else if (path.includes("/statuses/")) {
    console.log(JSON.stringify({ state: "success" }));
  } else {
    throw new Error("unexpected gh api: " + path);
  }
} else if (args[0] === "pr" && args[1] === "merge") {
  // Perform the real fast-forward/merge into origin/next so post-merge check reads real git commit
  gitOut(originBare, ["update-ref", "refs/heads/next", prHead]);
  writeFileSync(mergedShaFile, prHead);
} else if (args[0] === "workflow" && args[1] === "run") {
  // recorded in logFile
} else {
  throw new Error("unexpected gh command: " + args.join(" "));
}
`;
      await writeFile(fakeGh, fakeGhScript, "utf8");
      await chmod(fakeGh, 0o755);

      const scriptPath = resolve(root, "scripts/release/auto-merge-forward-merge.ts");
      const run = Bun.spawn(["bun", scriptPath], {
        cwd: work,
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
          RELEASE_VERSION: "3.21.0",
          PR_NUMBER: "2050",
          GITHUB_REPOSITORY: "floor/material",
          AUTO_MERGE_POLL_MS: "10",
        },
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(run.stdout).text(),
        new Response(run.stderr).text(),
        run.exited,
      ]);
      expect(exitCode, `stdout:\n${stdout}\nstderr:\n${stderr}`).toBe(0);
      const calls = await readFile(logFile, "utf8");
      expect(calls).toContain(`statuses/${prHeadSha} -f state=success -f context=merge-evidence`);
      expect(calls).toContain(`pr merge 2050 --merge --match-head-commit ${prHeadSha} --delete-branch`);
      expect(calls).toContain("workflow run ci.yml --ref next");
      expect(calls).toContain("workflow run conformance-export.yml --ref next");
    } finally {
      await rm(fixture.dir, { recursive: true, force: true });
      await rm(scratch, { recursive: true, force: true });
    }
  }, 30_000);

  test("round 3 e2e rebuild: real entry script + real publishSignedBranchForWorkflow when next moves once against a fake GitHub holding the existing branch", async () => {
    const fixture = await setupReleaseFixture({
      baseVersion: "3.20.2",
      mainVersion: "3.21.0",
      nextVersion: "3.21.0",
    });
    const scratch = await mkdtemp(join(tmpdir(), "mtrl-fm-rebuild-e2e-"));
    let server: ReturnType<typeof Bun.serve> | undefined;
    try {
      const originBare = join(scratch, "origin.git");
      await git(scratch, ["clone", "--bare", fixture.dir, originBare]);
      const work = join(scratch, "work");
      await git(scratch, ["clone", originBare, work]);
      await git(work, ["config", "user.name", "github-actions[bot]"]);
      await git(work, ["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
      await git(work, ["fetch", "origin", "main", "next", "--tags"]);

      // Initial forward-merge PR commit pushed to origin/forward-merge/v3.21.0
      const fm = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.0",
        npmLatestVersion: "3.21.0",
        push: true,
      });
      expect(fm.status).toBe("merged");
      if (fm.status !== "merged") return;
      const initialHeadSha = fm.headSha;

      // Now `next` moves forward by one commit on origin!
      await git(work, ["checkout", "next"]);
      await writeFile(join(work, "extra-on-next.txt"), "landed while PR was in flight\n");
      await git(work, ["add", "extra-on-next.txt"]);
      await git(work, ["commit", "-m", "feat: move next forward"]);
      await git(work, ["push", "origin", "next"]);
      const movedNextSha = await git(work, ["rev-parse", "HEAD"]);

      const stateFile = join(scratch, "pr-state.json");
      await writeFile(stateFile, JSON.stringify({ headSha: initialHeadSha, merged: false, mergeCommitSha: null }));

      const gitSync = (args: string[], input?: Buffer | string) => {
        const proc = spawnSync("git", args, {
          cwd: originBare,
          input,
          encoding: "utf8",
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: "github-actions[bot]",
            GIT_AUTHOR_EMAIL: "41898282+github-actions[bot]@users.noreply.github.com",
            GIT_COMMITTER_NAME: "github-actions[bot]",
            GIT_COMMITTER_EMAIL: "41898282+github-actions[bot]@users.noreply.github.com",
          },
        });
        if (proc.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${proc.stderr}`);
        return (proc.stdout ?? "").trim();
      };

      const apiCalls: string[] = [];
      server = Bun.serve({
        port: 0,
        async fetch(req) {
          const url = new URL(req.url);
          apiCalls.push(`${req.method} ${url.pathname}`);
          const json = (data: unknown, status = 200) =>
            new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

          if (req.method === "GET" && url.pathname.startsWith("/repos/floor/material/git/commits/")) {
            const sha = url.pathname.split("/").pop()!;
            const tree = gitSync(["rev-parse", `${sha}^{tree}`]);
            const parents = gitSync(["rev-list", "--parents", "-n", "1", sha]).split(" ").slice(1).map((s) => ({ sha: s }));
            return json({ sha, tree: { sha: tree }, parents });
          }
          if (req.method === "POST" && url.pathname === "/repos/floor/material/git/blobs") {
            const body = (await req.json()) as { content: string; encoding?: string };
            const buf = body.encoding === "base64" ? Buffer.from(body.content, "base64") : Buffer.from(body.content);
            const sha = gitSync(["hash-object", "-w", "--stdin"], buf);
            return json({ sha }, 201);
          }
          if (req.method === "POST" && url.pathname === "/repos/floor/material/git/trees") {
            const body = (await req.json()) as {
              base_tree: string;
              tree: Array<{ path: string; mode: string; type: string; sha: string | null }>;
            };
            const tmpIdx = join(scratch, `idx-${Date.now()}-${Math.random().toString(16).slice(2)}`);
            const idxEnv = { ...process.env, GIT_INDEX_FILE: tmpIdx };
            const runIdx = (a: string[]) => {
              const p = Bun.spawnSync(["git", ...a], { cwd: originBare, env: idxEnv, stdout: "pipe", stderr: "pipe" });
              if (p.exitCode !== 0) throw new Error(`git ${a.join(" ")} failed: ${p.stderr.toString()}`);
              return p.stdout.toString().trim();
            };
            runIdx(["read-tree", body.base_tree]);
            for (const entry of body.tree) {
              if (entry.sha === null) {
                runIdx(["update-index", "--force-remove", entry.path]);
              } else {
                runIdx(["update-index", "--add", "--cacheinfo", `${entry.mode},${entry.sha},${entry.path}`]);
              }
            }
            const treeSha = runIdx(["write-tree"]);
            await rm(tmpIdx, { force: true });
            return json({ sha: treeSha }, 201);
          }
          if (req.method === "POST" && url.pathname === "/repos/floor/material/git/commits") {
            const body = (await req.json()) as { message: string; tree: string; parents: string[] };
            const args = ["commit-tree", body.tree, ...body.parents.flatMap((p) => ["-p", p]), "-m", body.message];
            const sha = gitSync(args);
            return json({
              sha,
              verification: {
                verified: true,
                reason: "valid",
                signature: "-----BEGIN PGP SIGNATURE-----\nfake\n-----END PGP SIGNATURE-----",
              },
            }, 201);
          }
          if (req.method === "GET" && url.pathname.startsWith("/repos/floor/material/git/ref/heads/")) {
            const branch = decodeURIComponent(url.pathname.slice("/repos/floor/material/git/ref/heads/".length));
            try {
              const sha = gitSync(["rev-parse", `refs/heads/${branch}`]);
              return json({ object: { sha } });
            } catch {
              return json({ message: "Not Found" }, 404);
            }
          }
          if (req.method === "PATCH" && url.pathname.startsWith("/repos/floor/material/git/refs/heads/")) {
            const branch = decodeURIComponent(url.pathname.slice("/repos/floor/material/git/refs/heads/".length));
            const body = (await req.json()) as { sha: string; force?: boolean };
            if (!body.force) {
              return json({ message: "Update is not a fast forward" }, 422);
            }
            gitSync(["update-ref", `refs/heads/${branch}`, body.sha]);
            const cur = JSON.parse(await readFile(stateFile, "utf8"));
            cur.headSha = body.sha;
            await writeFile(stateFile, JSON.stringify(cur));
            return json({ object: { sha: body.sha } });
          }
          return json({ message: `Unhandled ${req.method} ${url.pathname}` }, 404);
        },
      });

      const fakeBin = join(scratch, "bin");
      await Bun.write(join(fakeBin, ".keep"), "");
      const logFile = join(scratch, "gh-calls.log");
      const fakeGh = join(fakeBin, "gh");
      const fakeGhScript = `#!/usr/bin/env bun
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(logFile)}, args.join(" ") + "\\n");

const originBare = ${JSON.stringify(originBare)};
const stateFile = ${JSON.stringify(stateFile)};

function gitOut(a) {
  const p = Bun.spawnSync(["git", ...a], { cwd: originBare, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(p.stderr.toString());
  return p.stdout.toString().trim();
}

const state = JSON.parse(readFileSync(stateFile, "utf8"));

if (args[0] === "api") {
  const path = args.find(a => a.startsWith("repos/")) ?? "";
  if (path.endsWith("/pulls/2050")) {
    console.log(JSON.stringify({
      number: 2050,
      state: state.merged ? "closed" : "open",
      merged: state.merged,
      merge_commit_sha: state.mergeCommitSha,
      base: { ref: "next" },
      head: { ref: "forward-merge/v3.21.0", sha: state.headSha },
      user: { login: "github-actions[bot]" },
    }));
  } else if (path.includes("/git/commits/")) {
    const sha = path.split("/").pop();
    const tree = gitOut(["rev-parse", sha + "^{tree}"]);
    const parents = gitOut(["rev-list", "--parents", "-n", "1", sha]).split(" ").slice(1).map(s => ({ sha: s }));
    console.log(JSON.stringify({ sha, tree: { sha: tree }, parents }));
  } else if (path.includes("/commits/")) {
    const sha = path.split("/").pop();
    const tree = gitOut(["rev-parse", sha + "^{tree}"]);
    const parents = gitOut(["rev-list", "--parents", "-n", "1", sha]).split(" ").slice(1).map(s => ({ sha: s }));
    console.log(JSON.stringify({
      author: { login: "github-actions[bot]" },
      parents,
      commit: {
        tree: { sha: tree },
        verification: { verified: true, signature: "-----BEGIN PGP SIGNATURE-----\\nfake\\n-----END PGP SIGNATURE-----" },
      },
    }));
  } else if (path.endsWith("/git/ref/heads/next")) {
    const sha = gitOut(["rev-parse", "refs/heads/next"]);
    console.log(JSON.stringify({ object: { sha } }));
  } else if (path.includes("/actions/workflows/ci.yml/runs")) {
    console.log(JSON.stringify({ workflow_runs: [{ id: 50800002, event: "workflow_dispatch", head_sha: state.headSha, status: "completed", conclusion: "success", head_branch: "forward-merge/v3.21.0" }] }));
  } else if (path.includes("/actions/runs/50800002/jobs")) {
    console.log(JSON.stringify({ jobs: [
      { name: "build", conclusion: "success" },
      { name: "package", conclusion: "success" },
      { name: "browser (host-01)", conclusion: "success" },
      { name: "comparator (material-elements)", conclusion: "success" },
      { name: "ci-ok", conclusion: "success" },
    ] }));
  } else if (path.includes("/contents/.github/workflows/ci.yml")) {
    console.log("on:\\n  workflow_dispatch:\\n");
  } else if (path.includes("/statuses/")) {
    console.log(JSON.stringify({ state: "success" }));
  } else {
    throw new Error("unexpected gh api: " + path);
  }
} else if (args[0] === "pr" && args[1] === "merge") {
  gitOut(["update-ref", "refs/heads/next", state.headSha]);
  state.merged = true;
  state.mergeCommitSha = state.headSha;
  writeFileSync(stateFile, JSON.stringify(state));
} else if (args[0] === "workflow" && args[1] === "run") {
  // logged
} else if (args[0] === "issue" && args[1] === "create") {
  // logged
} else {
  throw new Error("unexpected gh command: " + args.join(" "));
}
`;
      await writeFile(fakeGh, fakeGhScript, "utf8");
      await chmod(fakeGh, 0o755);

      const scriptPath = resolve(root, "scripts/release/auto-merge-forward-merge.ts");
      const run = Bun.spawn(["bun", scriptPath], {
        cwd: work,
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
          GH_TOKEN: "ghs_test_token_for_fake_server",
          GITHUB_API_URL: `http://127.0.0.1:${server.port}`,
          RELEASE_VERSION: "3.21.0",
          PR_NUMBER: "2050",
          GITHUB_REPOSITORY: "floor/material",
          AUTO_MERGE_POLL_MS: "10",
        },
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(run.stdout).text(),
        new Response(run.stderr).text(),
        run.exited,
      ]);
      expect(exitCode, `stdout:\n${stdout}\nstderr:\n${stderr}`).toBe(0);
      const finalState = JSON.parse(await readFile(stateFile, "utf8")) as { headSha: string; merged: boolean };
      expect(finalState.merged).toBe(true);
      expect(finalState.headSha).not.toBe(initialHeadSha);
      expect(apiCalls.some((c) => c.startsWith("PATCH /repos/floor/material/git/refs/heads/"))).toBe(true);
      const mergedParents = gitSync(["rev-list", "--parents", "-n", "1", finalState.headSha]).split(" ").slice(1);
      expect(mergedParents[0]).toBe(movedNextSha);
      const calls = await readFile(logFile, "utf8");
      expect(calls).toContain(`pr merge 2050 --merge --match-head-commit ${finalState.headSha} --delete-branch`);
      expect(calls).toContain("workflow run ci.yml --ref next");
      expect(calls).toContain("workflow run conformance-export.yml --ref next");
    } finally {
      server?.stop(true);
      await rm(fixture.dir, { recursive: true, force: true });
      await rm(scratch, { recursive: true, force: true });
    }
  }, 30_000);

  test("round 3 e2e not-merged: fake GitHub answers gh pr merge with exit 0 but keeps merged: false and a test merge_commit_sha -> opens issue and exits non-zero", async () => {
    const fixture = await setupReleaseFixture({
      baseVersion: "3.20.2",
      mainVersion: "3.21.0",
      nextVersion: "3.21.0",
    });
    const scratch = await mkdtemp(join(tmpdir(), "mtrl-fm-notmerged-e2e-"));
    try {
      const originBare = join(scratch, "origin.git");
      await git(scratch, ["clone", "--bare", fixture.dir, originBare]);
      const work = join(scratch, "work");
      await git(scratch, ["clone", originBare, work]);
      await git(work, ["config", "user.name", "github-actions[bot]"]);
      await git(work, ["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
      await git(work, ["fetch", "origin", "main", "next", "--tags"]);

      const fm = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.0",
        npmLatestVersion: "3.21.0",
        push: true,
      });
      expect(fm.status).toBe("merged");
      if (fm.status !== "merged") return;
      const prHeadSha = fm.headSha;
      const prTreeSha = await git(work, ["rev-parse", `${prHeadSha}^{tree}`]);
      await git(work, ["checkout", "next"]);

      const fakeBin = join(scratch, "bin");
      await Bun.write(join(fakeBin, ".keep"), "");
      const logFile = join(scratch, "gh-calls.log");
      const fakeGh = join(fakeBin, "gh");
      const fakeGhScript = `#!/usr/bin/env bun
import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(logFile)}, args.join(" ") + "\\n");
const originBare = ${JSON.stringify(originBare)};
const prHead = ${JSON.stringify(prHeadSha)};
const prTree = ${JSON.stringify(prTreeSha)};
const nextSha = ${JSON.stringify(fixture.nextSha)};
const mainSha = ${JSON.stringify(fixture.mainSha)};
function gitOut(a) {
  const p = Bun.spawnSync(["git", ...a], { cwd: originBare, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(p.stderr.toString());
  return p.stdout.toString().trim();
}
if (args[0] === "api") {
  const path = args.find(a => a.startsWith("repos/")) ?? "";
  if (path.endsWith("/pulls/2050")) {
    // GitHub populates merge_commit_sha as a test merge even while merged === false!
    console.log(JSON.stringify({
      number: 2050, state: "open", merged: false,
      merge_commit_sha: prHead,
      base: { ref: "next" },
      head: { ref: "forward-merge/v3.21.0", sha: prHead },
      user: { login: "github-actions[bot]" },
    }));
  } else if (path.includes("/git/commits/")) {
    const sha = path.split("/").pop();
    const tree = gitOut(["rev-parse", sha + "^{tree}"]);
    const parents = gitOut(["rev-list", "--parents", "-n", "1", sha]).split(" ").slice(1).map(s => ({ sha: s }));
    console.log(JSON.stringify({ sha, tree: { sha: tree }, parents }));
  } else if (path.includes("/commits/" + prHead)) {
    console.log(JSON.stringify({
      author: { login: "github-actions[bot]" },
      parents: [{ sha: nextSha }, { sha: mainSha }],
      commit: { tree: { sha: prTree }, verification: { verified: true, signature: "-----BEGIN PGP SIGNATURE-----\\nfake\\n-----END PGP SIGNATURE-----" } },
    }));
  } else if (path.endsWith("/git/ref/heads/next")) {
    console.log(JSON.stringify({ object: { sha: nextSha } }));
  } else if (path.includes("/actions/workflows/ci.yml/runs")) {
    console.log(JSON.stringify({ workflow_runs: [{ id: 50800001, event: "workflow_dispatch", head_sha: prHead, status: "completed", conclusion: "success", head_branch: "forward-merge/v3.21.0" }] }));
  } else if (path.includes("/actions/runs/50800001/jobs")) {
    console.log(JSON.stringify({ jobs: [
      { name: "build", conclusion: "success" },
      { name: "package", conclusion: "success" },
      { name: "browser (host-01)", conclusion: "success" },
      { name: "comparator (material-elements)", conclusion: "success" },
      { name: "ci-ok", conclusion: "success" },
    ] }));
  } else if (path.includes("/contents/.github/workflows/ci.yml")) {
    console.log("on:\\n  workflow_dispatch:\\n");
  } else if (path.includes("/statuses/")) {
    console.log(JSON.stringify({ state: "success" }));
  } else {
    throw new Error("unexpected gh api: " + path);
  }
} else if (args[0] === "pr" && args[1] === "merge") {
  // Exits 0 without actually merging
} else if (args[0] === "issue" && args[1] === "create") {
  // recorded
} else if (args[0] === "workflow" && args[1] === "run") {
  // recorded
} else {
  throw new Error("unexpected gh command: " + args.join(" "));
}
`;
      await writeFile(fakeGh, fakeGhScript, "utf8");
      await chmod(fakeGh, 0o755);

      const scriptPath = resolve(root, "scripts/release/auto-merge-forward-merge.ts");
      const run = Bun.spawn(["bun", scriptPath], {
        cwd: work,
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
          RELEASE_VERSION: "3.21.0",
          PR_NUMBER: "2050",
          GITHUB_REPOSITORY: "floor/material",
          AUTO_MERGE_POLL_MS: "10",
        },
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(run.stdout).text(),
        new Response(run.stderr).text(),
        run.exited,
      ]);
      expect(exitCode, `stdout:\n${stdout}\nstderr:\n${stderr}`).not.toBe(0);
      const calls = await readFile(logFile, "utf8");
      expect(calls).toContain("issue create");
      expect(calls).not.toContain("workflow run ci.yml --ref next");
      expect(calls).not.toContain("workflow run conformance-export.yml --ref next");
    } finally {
      await rm(fixture.dir, { recursive: true, force: true });
      await rm(scratch, { recursive: true, force: true });
    }
  }, 30_000);

  test("e2e conformance-export dispatch failure: real entry script still dispatches ci.yml, opens issue, and exits non-zero", async () => {
    const fixture = await setupReleaseFixture({
      baseVersion: "3.20.2",
      mainVersion: "3.21.0",
      nextVersion: "3.21.0",
    });
    const scratch = await mkdtemp(join(tmpdir(), "mtrl-fm-export-fail-"));
    try {
      const originBare = join(scratch, "origin.git");
      await git(scratch, ["clone", "--bare", fixture.dir, originBare]);
      const work = join(scratch, "work");
      await git(scratch, ["clone", originBare, work]);
      await git(work, ["config", "user.name", "github-actions[bot]"]);
      await git(work, ["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
      await git(work, ["fetch", "origin", "main", "next", "--tags"]);

      const fm = await runForwardMergeInRepo({
        cwd: work,
        remote: "origin",
        mainRef: "origin/main",
        nextRef: "origin/next",
        version: "3.21.0",
        npmLatestVersion: "3.21.0",
        push: true,
      });
      expect(fm.status).toBe("merged");
      if (fm.status !== "merged") return;
      const prHeadSha = fm.headSha;
      const prTreeSha = await git(work, ["rev-parse", `${prHeadSha}^{tree}`]);
      await git(work, ["checkout", "next"]);

      const fakeBin = join(scratch, "bin");
      await Bun.write(join(fakeBin, ".keep"), "");
      const logFile = join(scratch, "gh-calls.log");
      const mergedShaFile = join(scratch, "merged-next.sha");
      const fakeGh = join(fakeBin, "gh");
      const fakeGhScript = `#!/usr/bin/env bun
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(logFile)}, args.join(" ") + "\\n");
const originBare = ${JSON.stringify(originBare)};
const prHead = ${JSON.stringify(prHeadSha)};
const prTree = ${JSON.stringify(prTreeSha)};
const nextSha = ${JSON.stringify(fixture.nextSha)};
const mainSha = ${JSON.stringify(fixture.mainSha)};
const mergedShaFile = ${JSON.stringify(mergedShaFile)};
function gitOut(a) {
  const p = Bun.spawnSync(["git", ...a], { cwd: originBare, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(p.stderr.toString());
  return p.stdout.toString().trim();
}
if (args[0] === "api") {
  const path = args.find(a => a.startsWith("repos/")) ?? "";
  if (path.endsWith("/pulls/2050")) {
    let mergeCommitSha = null;
    try { mergeCommitSha = readFileSync(mergedShaFile, "utf8").trim(); } catch {}
    console.log(JSON.stringify({
      number: 2050, state: mergeCommitSha ? "closed" : "open",
      merged: Boolean(mergeCommitSha),
      merge_commit_sha: mergeCommitSha,
      base: { ref: "next" },
      head: { ref: "forward-merge/v3.21.0", sha: prHead },
      user: { login: "github-actions[bot]" },
    }));
  } else if (path.includes("/git/commits/")) {
    const sha = path.split("/").pop();
    const tree = gitOut(["rev-parse", sha + "^{tree}"]);
    const parents = gitOut(["rev-list", "--parents", "-n", "1", sha]).split(" ").slice(1).map(s => ({ sha: s }));
    console.log(JSON.stringify({ sha, tree: { sha: tree }, parents }));
  } else if (path.includes("/commits/" + prHead)) {
    console.log(JSON.stringify({
      author: { login: "github-actions[bot]" },
      parents: [{ sha: nextSha }, { sha: mainSha }],
      commit: { tree: { sha: prTree }, verification: { verified: true, signature: "-----BEGIN PGP SIGNATURE-----\\nfake\\n-----END PGP SIGNATURE-----" } },
    }));
  } else if (path.endsWith("/git/ref/heads/next")) {
    console.log(JSON.stringify({ object: { sha: nextSha } }));
  } else if (path.includes("/actions/workflows/ci.yml/runs")) {
    console.log(JSON.stringify({ workflow_runs: [{ id: 50800001, event: "workflow_dispatch", head_sha: prHead, status: "completed", conclusion: "success", head_branch: "forward-merge/v3.21.0" }] }));
  } else if (path.includes("/actions/runs/50800001/jobs")) {
    console.log(JSON.stringify({ jobs: [
      { name: "build", conclusion: "success" },
      { name: "package", conclusion: "success" },
      { name: "browser (host-01)", conclusion: "success" },
      { name: "comparator (material-elements)", conclusion: "success" },
      { name: "ci-ok", conclusion: "success" },
    ] }));
  } else if (path.includes("/contents/.github/workflows/ci.yml")) {
    console.log("on:\\n  workflow_dispatch:\\n");
  } else if (path.includes("/statuses/")) {
    console.log(JSON.stringify({ state: "success" }));
  } else {
    throw new Error("unexpected gh api: " + path);
  }
} else if (args[0] === "pr" && args[1] === "merge") {
  gitOut(["update-ref", "refs/heads/next", prHead]);
  writeFileSync(mergedShaFile, prHead);
} else if (args[0] === "workflow" && args[1] === "run") {
  if (args[2] === "conformance-export.yml") {
    console.error("HTTP 500 conformance-export dispatch failed");
    process.exit(1);
  }
} else if (args[0] === "issue" && args[1] === "create") {
  // recorded
} else {
  throw new Error("unexpected gh command: " + args.join(" "));
}
`;
      await writeFile(fakeGh, fakeGhScript, "utf8");
      await chmod(fakeGh, 0o755);

      const scriptPath = resolve(root, "scripts/release/auto-merge-forward-merge.ts");
      const run = Bun.spawn(["bun", scriptPath], {
        cwd: work,
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
          RELEASE_VERSION: "3.21.0",
          PR_NUMBER: "2050",
          GITHUB_REPOSITORY: "floor/material",
          AUTO_MERGE_POLL_MS: "10",
        },
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(run.stdout).text(),
        new Response(run.stderr).text(),
        run.exited,
      ]);
      expect(exitCode, `stdout:\n${stdout}\nstderr:\n${stderr}`).not.toBe(0);
      const calls = await readFile(logFile, "utf8");
      expect(calls).toContain("workflow run ci.yml --ref next");
      expect(calls).toContain("workflow run conformance-export.yml --ref next");
      expect(calls).toContain("issue create");
    } finally {
      await rm(fixture.dir, { recursive: true, force: true });
      await rm(scratch, { recursive: true, force: true });
    }
  }, 30_000);

  test("round 3: next moves between reproduced tree and merge -> does not merge on old base, rebuilds instead", async () => {
    const nextSha1 = "1111111111111111111111111111111111111111";
    const nextSha2 = "2222222222222222222222222222222222222222";
    const mainSha = "3333333333333333333333333333333333333333";
    const headSha1 = "4444444444444444444444444444444444444444";
    const headSha2 = "5555555555555555555555555555555555555555";
    const treeSha = "6666666666666666666666666666666666666666";
    const mergeCommitSha = "8888888888888888888888888888888888888888";

    let tipReads = 0;
    let curHead = headSha1;
    let curBase = nextSha1;
    const mergedCalls: Array<{ prNumber: number; headSha: string }> = [];
    const res = await runForwardMergeAutoMerge(
      { version: "3.21.1", prNumber: 2050 },
      {
        readPr: async () => ({
          number: 2050,
          state: "open",
          baseRef: "next",
          headRef: "forward-merge/v3.21.1",
          headSha: curHead,
          treeSha,
          userLogin: "github-actions[bot]",
          authorLogin: "github-actions[bot]",
          verified: true,
          signature: "-----BEGIN PGP SIGNATURE-----\nfake\n-----END PGP SIGNATURE-----",
          parents: [curBase, mainSha],
        }),
        readNextTip: async () => {
          tipReads += 1;
          // 1st read (after CI) still sees nextSha1; 2nd read (after reproduceTree, right before merge) sees nextSha2!
          return tipReads === 1 ? nextSha1 : nextSha2;
        },
        readPrMergeCommit: async () => ({ sha: mergeCommitSha, treeSha, parents: [nextSha2, headSha2] }),
        readTagCommit: async () => mainSha,
        isAncestorOfMain: async () => true,
        waitForCi: async () => ({ ok: true, runId: 50800001 }),
        checkChangelog: async () => ({ ok: true }),
        reproduceTree: async () => ({ ok: true, tree: treeSha }),
        setMergeEvidenceStatus: async () => {},
        rebuildAndDispatch: async () => {
          curHead = headSha2;
          curBase = nextSha2;
          return { ok: true, headSha: headSha2, nextParent: nextSha2 };
        },
        mergePr: async (prNumber, headSha) => { mergedCalls.push({ prNumber, headSha }); },
        dispatchNextCi: async () => {},
        dispatchNextConformanceExport: async () => {},
        openIssue: async () => {},
      },
    );
    expect(res.ok).toBe(true);
    expect(mergedCalls).toEqual([{ prNumber: 2050, headSha: headSha2 }]);
  });

  test("round 3 e2e forward-merge.ts: dispatches forward-merge-auto-merge.yml on open PR and on already-open skip; fails loudly with issue if dispatch fails", async () => {
    const fixture = await setupReleaseFixture({
      baseVersion: "3.20.2",
      mainVersion: "3.21.0",
      nextVersion: "3.21.0",
    });
    const scratch = await mkdtemp(join(tmpdir(), "mtrl-fm-dispatch-e2e-"));
    try {
      const originBare = join(scratch, "origin.git");
      await git(scratch, ["clone", "--bare", fixture.dir, originBare]);
      const work = join(scratch, "work");
      await git(scratch, ["clone", originBare, work]);
      await git(work, ["config", "user.name", "github-actions[bot]"]);
      await git(work, ["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
      await git(work, ["fetch", "origin", "main", "next", "--tags"]);

      const fakeBin = join(scratch, "bin");
      await Bun.write(join(fakeBin, ".keep"), "");
      const logFile = join(scratch, "gh-calls.log");
      const modeFile = join(scratch, "mode.txt");
      const fakeGh = join(fakeBin, "gh");
      const fakeGhScript = `#!/usr/bin/env bun
import { appendFileSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(logFile)}, args.join(" ") + "\\n");
const mode = readFileSync(${JSON.stringify(modeFile)}, "utf8").trim();
if (args[0] === "pr" && args[1] === "list") {
  console.log(JSON.stringify([{ number: 2077, headRefName: "forward-merge/v3.21.0" }]));
} else if (args[0] === "workflow" && args[1] === "run") {
  if (mode === "fail-dispatch") {
    console.error("HTTP 500 workflow dispatch error");
    process.exit(1);
  }
} else if (args[0] === "issue" && args[1] === "create") {
  // recorded
} else {
  throw new Error("unexpected gh command: " + args.join(" "));
}
`;
      await writeFile(fakeGh, fakeGhScript, "utf8");
      await chmod(fakeGh, 0o755);

      const scriptPath = resolve(root, "scripts/release/forward-merge.ts");

      // Case A: PR already open -> prints skip reason AND dispatches forward-merge-auto-merge.yml for PR #2077
      await writeFile(modeFile, "ok");
      const runOk = Bun.spawn(["bun", scriptPath], {
        cwd: work,
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
          RELEASE_VERSION: "3.21.0",
          NPM_LATEST_VERSION: "3.21.0",
        },
      });
      const [outOk, errOk, codeOk] = await Promise.all([
        new Response(runOk.stdout).text(),
        new Response(runOk.stderr).text(),
        runOk.exited,
      ]);
      expect(codeOk, `stdout:\n${outOk}\nstderr:\n${errOk}`).toBe(0);
      expect(outOk).toContain("already open");
      const callsOk = await readFile(logFile, "utf8");
      expect(callsOk).toContain("workflow run forward-merge-auto-merge.yml --ref next -f version=3.21.0 -f pr_number=2077");

      // Case B: dispatch fails -> opens bug issue and exits non-zero
      await writeFile(logFile, "");
      await writeFile(modeFile, "fail-dispatch");
      const runFail = Bun.spawn(["bun", scriptPath], {
        cwd: work,
        stdout: "pipe",
        stderr: "pipe",
        env: {
          ...process.env,
          PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
          RELEASE_VERSION: "3.21.0",
          NPM_LATEST_VERSION: "3.21.0",
        },
      });
      const [outFail, errFail, codeFail] = await Promise.all([
        new Response(runFail.stdout).text(),
        new Response(runFail.stderr).text(),
        runFail.exited,
      ]);
      expect(codeFail, `stdout:\n${outFail}\nstderr:\n${errFail}`).not.toBe(0);
      const callsFail = await readFile(logFile, "utf8");
      expect(callsFail).toContain("issue create");
    } finally {
      await rm(fixture.dir, { recursive: true, force: true });
      await rm(scratch, { recursive: true, force: true });
    }
  }, 30_000);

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

  test("waitForCi skips the held action_required run and awaits the dispatched run (recorded API answer)", async () => {
    const pr = recordedForwardMergePr();
    const heldRun = {
      id: 50901324248, event: "pull_request", status: "completed", conclusion: "action_required",
      head_branch: "forward-merge/v3.22.0", head_sha: pr.headSha,
    };
    const dispatchedRun = {
      id: 50901322027, event: "workflow_dispatch", status: "queued", conclusion: null,
      head_branch: "forward-merge/v3.22.0", head_sha: pr.headSha,
    };
    let polls = 0;
    let clock = 0;
    const result = await waitForCiAtHead(pr, 10_000, {
      repo: "floor/material",
      pollMs: 10,
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
      api: async (path) => {
        if (path.includes("/actions/workflows/ci.yml/runs")) {
          polls += 1;
          return polls === 1
            ? { workflow_runs: [heldRun, dispatchedRun] }
            : { workflow_runs: [heldRun, { ...dispatchedRun, status: "completed", conclusion: "success" }] };
        }
        if (path === "repos/floor/material/actions/runs/50901322027/jobs?per_page=100") {
          return { jobs: greenForwardMergeJobs() };
        }
        throw new Error(`unexpected API path ${path}`);
      },
    });
    expect(result).toEqual({ ok: true, runId: 50901322027 });
    expect(polls).toBe(2);
    expect(clock).toBe(10);
  });

  test("waitForCi refuses a real failed CI run beside a held run", async () => {
    const pr = recordedForwardMergePr();
    const result = await waitForCiAtHead(pr, 10_000, {
      repo: "floor/material",
      pollMs: 10,
      now: () => 0,
      sleep: async () => {},
      api: async (path) => {
        if (path.includes("/actions/workflows/ci.yml/runs")) {
          return {
            workflow_runs: [
              { id: 50901324248, event: "pull_request", status: "completed", conclusion: "action_required", head_branch: pr.headRef, head_sha: pr.headSha },
              { id: 50901323001, event: "workflow_dispatch", status: "completed", conclusion: "failure", head_branch: pr.headRef, head_sha: pr.headSha },
            ],
          };
        }
        throw new Error(`unexpected API path ${path}`);
      },
    });
    expect(result.ok).toBe(false);
    const reason = "reason" in result ? result.reason : "";
    expect(reason).toContain("50901323001");
    expect(reason).toContain("failure");
  });

  test("waitForCi waits until the deadline when only held runs exist and says so", async () => {
    const pr = recordedForwardMergePr();
    let clock = 0;
    let polls = 0;
    let sleeps = 0;
    const result = await waitForCiAtHead(pr, 100, {
      repo: "floor/material",
      pollMs: 30,
      now: () => clock,
      sleep: async (ms) => { sleeps += 1; clock += ms; },
      api: async (path) => {
        if (path.includes("/actions/workflows/ci.yml/runs")) {
          polls += 1;
          return {
            workflow_runs: [
              { id: 50901324248, event: "pull_request", status: "completed", conclusion: "action_required", head_branch: pr.headRef, head_sha: pr.headSha },
            ],
          };
        }
        throw new Error(`unexpected API path ${path}`);
      },
    });
    expect(result.ok).toBe(false);
    const reason = "reason" in result ? result.reason : "";
    expect(polls).toBeGreaterThan(1);
    expect(sleeps).toBeGreaterThan(0);
    expect(clock).toBe(100);
    expect(reason).toMatch(/only held/i);
    expect(reason).toContain("action_required");
    expect(reason).toContain("50901324248");
  });

  test("waitForCi ignores a run at another head_sha", async () => {
    const pr = recordedForwardMergePr();
    let polls = 0;
    let clock = 0;
    const wrongHead = { id: 90000001, event: "workflow_dispatch", status: "completed", conclusion: "success", head_branch: pr.headRef, head_sha: "f".repeat(40) };
    const rightHead = { id: 90000002, event: "workflow_dispatch", status: "queued", conclusion: null, head_branch: pr.headRef, head_sha: pr.headSha };
    const result = await waitForCiAtHead(pr, 10_000, {
      repo: "floor/material",
      pollMs: 10,
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
      api: async (path) => {
        if (path.includes("/actions/workflows/ci.yml/runs")) {
          polls += 1;
          return {
            workflow_runs: [
              wrongHead,
              polls === 1 ? rightHead : { ...rightHead, status: "completed", conclusion: "success" },
            ],
          };
        }
        if (path === "repos/floor/material/actions/runs/90000002/jobs?per_page=100") {
          return { jobs: greenForwardMergeJobs() };
        }
        throw new Error(`unexpected API path ${path}`);
      },
    });
    expect(result).toEqual({ ok: true, runId: 90000002 });
    expect(polls).toBe(2);
  });

  test("waitForCi only treats action_required as held for pull_request runs", async () => {
    const pr = recordedForwardMergePr();
    let polls = 0;
    let clock = 0;
    const result = await waitForCiAtHead(pr, 100, {
      repo: "floor/material",
      pollMs: 30,
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
      api: async (path) => {
        if (path.includes("/actions/workflows/ci.yml/runs")) {
          polls += 1;
          return {
            workflow_runs: [
              { id: 90000003, event: "workflow_dispatch", status: "completed", conclusion: "action_required", head_branch: pr.headRef, head_sha: pr.headSha },
            ],
          };
        }
        throw new Error(`unexpected API path ${path}`);
      },
    });
    expect(result.ok).toBe(false);
    const reason = "reason" in result ? result.reason : "";
    expect(polls).toBe(1);
    expect(reason).toContain("90000003");
    expect(reason).toContain("completed with action_required");
  });

  test("changelog check environment matches the pull_request CI job and refuses its red output", async () => {
    const pr = recordedForwardMergePr();
    const base = "178ba1ed23ac41bcd2806ab886cd9f9edc0855ac";
    const env = changelogCheckEnvironment(pr, base);
    expect(env).toEqual({
      GITHUB_EVENT_NAME: "pull_request",
      GITHUB_HEAD_REF: "forward-merge/v3.22.0",
      CHANGELOG_BASE: base,
      CHANGELOG_BASE_REF: "next",
      CHANGELOG_HEAD: pr.headSha,
      CHANGELOG_PR_BODY: "",
    });
    const inherited = {
      ...process.env,
      CHANGELOG_PR_BODY: "Merge-resolution: src/planted.ts",
    };
    expect(changelogCheckProcessEnvironment(pr, base, inherited).CHANGELOG_PR_BODY).toBe("");
    const red = await checkForwardMergeChangelog(pr, base, async (seen) => {
      expect(seen).toEqual(env);
      return {
        code: 1,
        stdout: "",
        stderr: "changelog:check: .changes/adapter-button-styles.md: fragments are deleted by the release assembler, not by a pull request\n",
      };
    });
    expect(red.ok).toBe(false);
    expect("reason" in red ? red.reason : "").toContain(".changes/adapter-button-styles.md");
    const green = await checkForwardMergeChangelog(pr, base, async () => ({ code: 0, stdout: "", stderr: "" }));
    expect(green).toEqual({ ok: true });
  });

  test("workflow wiring: concurrency group, timeout 75, statuses:write, runs from next, no pull_request_target, no token in git URLs", () => {
    const wf = readFileSyncUtf8(resolve(root, ".github/workflows/forward-merge-auto-merge.yml"));
    expect(wf).not.toMatch(/pull_request_target/);
    expect(wf).toMatch(/workflow_dispatch:/);
    expect(wf).toMatch(/concurrency:/);
    expect(wf).toMatch(/cancel-in-progress:\s*false/);
    expect(wf).toMatch(/timeout-minutes:\s*75/);
    expect(wf).toMatch(/statuses:\s*write/);
    expect(wf).toMatch(/bun scripts\/release\/auto-merge-forward-merge\.ts/);
    const fmSrc = readFileSyncUtf8(resolve(root, "scripts/release/forward-merge.ts"));
    expect(fmSrc).toMatch(/forward-merge-auto-merge\.yml/);
    expect(fmSrc).toMatch(/--ref",\s*"next"/);
    const pub = readFileSyncUtf8(resolve(root, ".github/workflows/publish.yml"));
    expect(pub).not.toMatch(/pr_num=\$\(gh pr list/);
    expect(pub).toMatch(/bun scripts\/release\/forward-merge\.ts/);
    const ce = readFileSyncUtf8(resolve(root, ".github/workflows/conformance-export.yml"));
    expect(ce).toMatch(/workflow_dispatch:/);
    const meSrc = readFileSyncUtf8(resolve(root, "scripts/merge-evidence.ts"));
    expect(meSrc).not.toContain("x-access-token");
  });

  test("waitForCiAtHead returns staleNext immediately when next moves during CI polling", async () => {
    const next1 = "1".repeat(40);
    const next2 = "2".repeat(40);
    const prHead = "3".repeat(40);
    let polls = 0;
    let apiCalls = 0;
    let clock = 1000;
    const res = await waitForCiAtHead(
      {
        number: 2313,
        state: "open",
        baseRef: "next",
        headRef: "forward-merge/v3.23.10",
        headSha: prHead,
        treeSha: "4".repeat(40),
        userLogin: "github-actions[bot]",
        authorLogin: "github-actions[bot]",
        verified: true,
        signature: "sig",
        parents: [next1, "5".repeat(40)],
      },
      clock + 60_000,
      {
        repo: "floor/material",
        expectedNextTip: next1,
        readNextTip: async () => {
          polls += 1;
          return polls >= 2 ? next2 : next1;
        },
        api: async () => {
          apiCalls += 1;
          return { workflow_runs: [{ id: 1, event: "workflow_dispatch", status: "in_progress", conclusion: null, head_branch: "forward-merge/v3.23.10", head_sha: prHead }] };
        },
        pollMs: 1_000,
        now: () => clock,
        sleep: async (ms) => { clock += ms; },
      },
    );
    expect(res).toEqual({ ok: false, staleNext: next2 });
    expect(polls).toBe(2);
    expect(apiCalls).toBe(1);
  });

  test("auto-merge restarts on a fresh checkout when next moves past checkoutSha during CI", async () => {
    const next1 = "a".repeat(40);
    const next2 = "b".repeat(40);
    const mainSha = "c".repeat(40);
    const prHead = "d".repeat(40);
    const restarted: Array<{ version: string; prNumber: number; nextTip: string; rebuilds: number }> = [];
    let rebuildCalled = false;
    const res = await runForwardMergeAutoMerge(
      { version: "3.23.10", prNumber: 2313 },
      {
        checkoutSha: next1,
        restartOnFreshCheckout: async (params) => { restarted.push(params); },
        readPr: async () => ({
          number: 2313,
          state: "open",
          baseRef: "next",
          headRef: "forward-merge/v3.23.10",
          headSha: prHead,
          treeSha: "e".repeat(40),
          userLogin: "github-actions[bot]",
          authorLogin: "github-actions[bot]",
          verified: true,
          signature: "sig",
          parents: [next1, mainSha],
        }),
        readNextTip: async () => next2,
        readPrMergeCommit: async () => null,
        readTagCommit: async () => mainSha,
        isAncestorOfMain: async () => true,
        waitForCi: async () => ({ ok: false, staleNext: next2 }),
        checkChangelog: async () => ({ ok: true }),
        reproduceTree: async () => ({ ok: true, tree: "e".repeat(40) }),
        setMergeEvidenceStatus: async () => {},
        rebuildAndDispatch: async () => {
          rebuildCalled = true;
          return { ok: false, reason: "should not rebuild in stale checkout" };
        },
        mergePr: async () => {},
        dispatchNextCi: async () => {},
        dispatchNextConformanceExport: async () => {},
        openIssue: async () => {},
      },
    );
    expect(res).toEqual({ ok: true, restarted: true, nextTip: next2, rebuilds: 0 });
    expect(rebuildCalled).toBe(false);
    expect(restarted).toEqual([{ version: "3.23.10", prNumber: 2313, nextTip: next2, rebuilds: 0 }]);
  });
});
