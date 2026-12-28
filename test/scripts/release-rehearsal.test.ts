import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { verifyGateLogCoverage } from "../../scripts/gate-log";
import { verifyCrossLabSign } from "../../scripts/release-on-merge";
import { runForwardMergeAutoMerge } from "../../scripts/release/auto-merge-forward-merge";
import { reproduceForwardMergeTreeInRepo, runForwardMergeInRepo } from "../../scripts/release/forward-merge";
import type { JobSummary, MergeProof } from "../../scripts/main-ci-proof";
import { verifyEvidence, type MergeEvidenceRules } from "../../scripts/merge-evidence";
import {
  verifyReleaseRehearsal,
  type ReleaseRehearsalEvidence,
  type ReleaseRehearsalInput,
} from "../../scripts/release-rehearsal";

const root = resolve(import.meta.dir, "../..");
const rules = JSON.parse(readFileSync(resolve(root, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;

const HEAD_SHA = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
const MERGE_SHA = "b2c3d4e5f60718293a4b5c6d7e8f901234567890";
const PARENT_A = "c3d4e5f60718293a4b5c6d7e8f90123456789012";
const PARENT_B = "d4e5f60718293a4b5c6d7e8f9012345678901234";
const TREE_SHA = "e5f60718293a4b5c6d7e8f901234567890123456";
const RUN_ID = 50740000001;

const FULL_GREEN_JOBS: JobSummary[] = [
  { name: "changes", conclusion: "success" },
  { name: "static", conclusion: "success" },
  { name: "tests", conclusion: "success" },
  { name: "build", conclusion: "success" },
  { name: "package", conclusion: "success" },
  { name: "browser (host-01)", conclusion: "success" },
  { name: "browser (host-02)", conclusion: "success" },
  { name: "comparator (material-elements)", conclusion: "success" },
  { name: "ci-ok", conclusion: "success" },
];

const VALID_CHANGELOG = `# Changelog

## [3.22.0] - 2026-12-21

### Fixed

- **Menu**: wait for open animations before measuring geometry. (#2018)

## [3.21.1] - 2026-12-21

### Fixed

- **Navigation rail**: rest a FAB in the rail at elevation level 0. (#2007)
`;

const BASE_SHA = "f60718293a4b5c6d7e8f90123456789012345678";
const MERGE_TREE_SHA = "0718293a4b5c6d7e8f9012345678901234567890";

function baseInput(overrides: Partial<ReleaseRehearsalInput> = {}): ReleaseRehearsalInput {
  return {
    repository: "floor/material",
    pull: {
      number: 2020,
      baseRef: "main",
      baseSha: BASE_SHA,
      headRef: "release/3.22.0",
      headSha: HEAD_SHA,
      mergeTreeSha: MERGE_TREE_SHA,
    },
    runId: RUN_ID,
    packageName: "material",
    packageVersion: "3.22.0",
    changelog: VALID_CHANGELOG,
    ...overrides,
  };
}

function baseEvidence(overrides: Partial<ReleaseRehearsalEvidence> = {}): ReleaseRehearsalEvidence {
  return {
    async api<T>(path: string): Promise<T> {
      if (path.endsWith(`/git/commits/${HEAD_SHA}`)) {
        return {
          sha: HEAD_SHA,
          message: "release: bump material to 3.22.0\n\nAgent: Gemini Neon 4 · reviewer",
          tree: { sha: TREE_SHA },
          parents: [{ sha: PARENT_A }],
        } as T;
      }
      if (path.endsWith(`/git/commits/${MERGE_SHA}`)) {
        return {
          sha: MERGE_SHA,
          message: "Merge pull request #2020",
          tree: { sha: MERGE_TREE_SHA },
          parents: [{ sha: BASE_SHA }, { sha: HEAD_SHA }],
        } as T;
      }
      throw new Error(`unexpected api path: ${path}`);
    },
    async npmLatest(): Promise<string> {
      return "3.21.1";
    },
    async receipt(): Promise<MergeProof> {
      return {
        run: RUN_ID,
        pull: 2020,
        head: HEAD_SHA,
        merge: MERGE_SHA,
        scope: "minor",
        body: "",
        sizeTag: "",
        sizeBase: "",
      };
    },
    async jobs(): Promise<JobSummary[]> {
      // Pre-merge rehearsal runs before ci-ok, so ci-ok is not yet present.
      return FULL_GREEN_JOBS.filter((j) => j.name !== "ci-ok");
    },
    rehearseForwardMerge: async () => ({ ok: true, tree: TREE_SHA }),
    rehearseBackports: async () => ({ failures: [], pending: [] }),
    ...overrides,
  };
}

describe("release rehearsal", () => {
  test("passes a valid minor release PR before merge", async () => {
    const result = await verifyReleaseRehearsal(baseInput(), baseEvidence());
    expect(result.ok, result.failures.join("\n")).toBe(true);
    expect(result.kind).toBe("minor");
    expect(result.authorLabs).toEqual(["google"]);
    expect(result.failures).toEqual([]);
  });

  test("planted fault 1 (changelog): refuses empty section, missing date, missing entry, or parked Also in block", async () => {
    const emptySection = `# Changelog\n\n## [3.22.0] - 2026-12-21\n\n## [3.21.1] - 2026-12-21\n\n### Fixed\n\n- Old fix.\n`;
    const resEmpty = await verifyReleaseRehearsal(baseInput({ changelog: emptySection }), baseEvidence());
    expect(resEmpty.ok).toBe(false);
    expect(resEmpty.failures.join("\n")).toMatch(/empty/i);

    const noDate = `# Changelog\n\n## [3.22.0]\n\n### Fixed\n\n- Fix without date.\n`;
    const resNoDate = await verifyReleaseRehearsal(baseInput({ changelog: noDate }), baseEvidence());
    expect(resNoDate.ok).toBe(false);
    expect(resNoDate.failures.join("\n")).toMatch(/date/i);

    const noEntry = `# Changelog\n\n## [3.22.0] - 2026-12-21\n\n### Fixed\n\n## [3.21.1] - 2026-12-21\n\n### Fixed\n\n- Old fix.\n`;
    const resNoEntry = await verifyReleaseRehearsal(baseInput({ changelog: noEntry }), baseEvidence());
    expect(resNoEntry.ok).toBe(false);
    expect(resNoEntry.failures.join("\n")).toMatch(/entry/i);

    const parked = `# Changelog\n\n## [3.22.0] - 2026-12-21\n\n### Also in 3.21.1\n\n- Parked item.\n`;
    const resParked = await verifyReleaseRehearsal(baseInput({ changelog: parked }), baseEvidence());
    expect(resParked.ok).toBe(false);
    expect(resParked.failures.join("\n")).toMatch(/Also in/i);
  });

  test("planted fault 2 (version step): refuses a skipped version, equal version, or prerelease", async () => {
    const skipped = await verifyReleaseRehearsal(
      baseInput({
        packageVersion: "3.23.0",
        changelog: VALID_CHANGELOG.replace("3.22.0", "3.23.0"),
      }),
      baseEvidence({ npmLatest: async () => "3.21.1" }),
    );
    expect(skipped.ok).toBe(false);
    expect(skipped.failures.join("\n")).toMatch(/one patch|one minor/i);

    const skippedPatch = await verifyReleaseRehearsal(
      baseInput({
        packageVersion: "3.21.3",
        changelog: VALID_CHANGELOG.replace("3.22.0", "3.21.3"),
      }),
      baseEvidence({ npmLatest: async () => "3.21.1" }),
    );
    expect(skippedPatch.ok).toBe(false);
    expect(skippedPatch.failures.join("\n")).toMatch(/one patch|one minor/i);

    const prerelease = await verifyReleaseRehearsal(
      baseInput({
        packageVersion: "3.22.0-rc.1",
        changelog: VALID_CHANGELOG.replace("3.22.0", "3.22.0-rc.1"),
      }),
      baseEvidence(),
    );
    expect(prerelease.ok).toBe(false);
    expect(prerelease.failures.join("\n")).toMatch(/stable X\.Y\.Z/i);
  });

  test("planted fault 3 (author lab): refuses a plain head or merge head without a known terminal Agent trailer", async () => {
    const noTrailer = await verifyReleaseRehearsal(
      baseInput(),
      baseEvidence({
        async api<T>(path: string): Promise<T> {
          if (path.endsWith(`/git/commits/${HEAD_SHA}`)) {
            return {
              sha: HEAD_SHA,
              message: "release: bump material to 3.22.0\n",
              tree: { sha: TREE_SHA },
              parents: [{ sha: PARENT_A }],
            } as T;
          }
          if (path.endsWith(`/git/commits/${MERGE_SHA}`)) {
            return {
              sha: MERGE_SHA,
              message: "Merge pull request #2020",
              tree: { sha: MERGE_TREE_SHA },
              parents: [{ sha: BASE_SHA }, { sha: HEAD_SHA }],
            } as T;
          }
          throw new Error(`unexpected api path: ${path}`);
        },
      }),
    );
    expect(noTrailer.ok).toBe(false);
    expect(noTrailer.failures.join("\n")).toMatch(/Agent:/i);

    // Merge head whose merged PR contains a commit lacking a known author lab
    const badMergeHead = await verifyReleaseRehearsal(
      baseInput(),
      baseEvidence({
        async api<T>(path: string): Promise<T> {
          if (path.endsWith(`/git/commits/${HEAD_SHA}`)) {
            return {
              sha: HEAD_SHA,
              message: "Merge pull request #2019\n\nAgent: Claude Opus 5.5 · orchestrator",
              tree: { sha: TREE_SHA },
              parents: [{ sha: PARENT_A }, { sha: PARENT_B }],
            } as T;
          }
          if (path.includes(`/commits/${HEAD_SHA}/pulls`)) {
            return [{ number: 2019, merge_commit_sha: HEAD_SHA, merged_at: "2026-12-21T06:00:00Z" }] as T;
          }
          if (path.endsWith("/pulls/2019")) {
            return { commits: 1 } as T;
          }
          if (path.includes("/pulls/2019/commits")) {
            return [{ sha: PARENT_B, commit: { message: "feat: no agent trailer" } }] as T;
          }
          if (path.endsWith(`/git/commits/${MERGE_SHA}`)) {
            return {
              sha: MERGE_SHA,
              message: "Merge pull request #2020",
              tree: { sha: MERGE_TREE_SHA },
              parents: [{ sha: BASE_SHA }, { sha: HEAD_SHA }],
            } as T;
          }
          throw new Error(`unexpected api path: ${path}`);
        },
      }),
    );
    expect(badMergeHead.ok).toBe(false);
    expect(badMergeHead.failures.join("\n")).toMatch(/Agent:/i);
  });

  test("planted fault 4 (tested-tree receipt): refuses missing receipt, partial CI scope for minor, or red required job", async () => {
    const missingReceipt = await verifyReleaseRehearsal(
      baseInput(),
      baseEvidence({
        async receipt(): Promise<MergeProof> {
          throw new Error("artifact pr-merge-proof not found");
        },
      }),
    );
    expect(missingReceipt.ok).toBe(false);
    expect(missingReceipt.failures.join("\n")).toMatch(/pr-merge-proof/i);

    const partialScope = await verifyReleaseRehearsal(
      baseInput({ packageVersion: "3.22.0" }),
      baseEvidence({
        async receipt(): Promise<MergeProof> {
          return { run: RUN_ID, pull: 2020, head: HEAD_SHA, merge: MERGE_SHA, scope: "patch", body: "", sizeTag: "", sizeBase: "" };
        },
      }),
    );
    expect(partialScope.ok).toBe(false);
    expect(partialScope.failures.join("\n")).toMatch(/scope 'patch'/i);

    const redJob = await verifyReleaseRehearsal(
      baseInput(),
      baseEvidence({
        async jobs(): Promise<JobSummary[]> {
          return FULL_GREEN_JOBS.filter((j) => j.name !== "ci-ok").map((j) =>
            j.name === "browser (host-02)" ? { ...j, conclusion: "failure" } : j,
          );
        },
      }),
    );
    expect(redJob.ok).toBe(false);
    expect(redJob.failures.join("\n")).toMatch(/browser/i);

    const wrongTree = await verifyReleaseRehearsal(
      baseInput({
        pull: { ...baseInput().pull, mergeTreeSha: "ffffffffffffffffffffffffffffffffffffffff" },
      }),
      baseEvidence(),
    );
    expect(wrongTree.ok).toBe(false);
    expect(wrongTree.failures.join("\n")).toMatch(/differs from expected tree/i);
  });

  test("replays 3.21.0 (#2008) and 3.21.1 (#2013) release heads cleanly and verifies #2017 rejections", async () => {
    // 3.21.0 (minor, PR #2008, head 99253b716b516cc9f3eddfb013f73c475ebf29c8, prior 3.20.2)
    const head3210 = "99253b716b516cc9f3eddfb013f73c475ebf29c8";
    const changelog3210 = `# Changelog\n\n## [3.21.0] - 2026-12-21\n\n### Added\n\n- **Tooltip**: support rich tooltip subhead and actions. (#1966)\n`;
    const r3210 = await verifyReleaseRehearsal(
      baseInput({
        pull: { number: 2008, baseRef: "main", baseSha: BASE_SHA, headRef: "release/3.21.0", headSha: head3210, mergeTreeSha: MERGE_TREE_SHA },
        runId: 50707464547,
        packageVersion: "3.21.0",
        changelog: changelog3210,
      }),
      baseEvidence({
        async api<T>(path: string): Promise<T> {
          if (path.endsWith(`/git/commits/${head3210}`)) {
            return {
              sha: head3210,
              message: "chore(release): new head for the full-set gate log\n\nAgent: DeepSeek V4.1 Flash · implementer",
              tree: { sha: TREE_SHA },
              parents: [{ sha: "79a58c16a8cfb8a88d85ee61690a74f1bad085bf" }],
            } as T;
          }
          if (path.endsWith(`/git/commits/${MERGE_SHA}`)) {
            return {
              sha: MERGE_SHA,
              message: "Merge pull request #2008",
              tree: { sha: MERGE_TREE_SHA },
              parents: [{ sha: BASE_SHA }, { sha: head3210 }],
            } as T;
          }
          throw new Error(`unexpected api path: ${path}`);
        },
        npmLatest: async () => "3.20.2",
        receipt: async () => ({
          run: 50707464547,
          pull: 2008,
          head: head3210,
          merge: MERGE_SHA,
          scope: "minor",
          body: "",
          sizeTag: "",
          sizeBase: "",
        }),
      }),
    );
    expect(r3210.ok, r3210.failures.join("\n")).toBe(true);
    expect(r3210.kind).toBe("minor");
    expect(r3210.authorLabs).toEqual(["deepseek"]);

    // 3.21.1 (patch, PR #2013, head 7981e5ab0660e5648fb2d0589118b4b0b3ec984f, prior 3.21.0):
    // Its 4 pre-merge publish prerequisites pass, while its real bad sign-off form (comment 7902324692)
    // is refused by verifyCrossLabSign (enforced pre-merge on main PRs by #2017).
    const head3211 = "7981e5ab0660e5648fb2d0589118b4b0b3ec984f";
    const changelog3211 = `# Changelog\n\n## [3.21.1] - 2026-12-21\n\n### Fixed\n\n- **Navigation rail**: rest a FAB in the rail at elevation level 0. (#2007)\n`;
    const r3211 = await verifyReleaseRehearsal(
      baseInput({
        pull: { number: 2013, baseRef: "main", baseSha: BASE_SHA, headRef: "release/3.21.1", headSha: head3211, mergeTreeSha: MERGE_TREE_SHA },
        runId: 50731184577,
        packageVersion: "3.21.1",
        changelog: changelog3211,
      }),
      baseEvidence({
        async api<T>(path: string): Promise<T> {
          if (path.endsWith(`/git/commits/${head3211}`)) {
            return {
              sha: head3211,
              message: "chore(release): new head for a complete 3.21.1 gate log\n\nAgent: DeepSeek V4.1 Flash · implementer",
              tree: { sha: TREE_SHA },
              parents: [{ sha: "fa5b0812358fa37c8e65cd16836456e4820bb505" }],
            } as T;
          }
          if (path.endsWith(`/git/commits/${MERGE_SHA}`)) {
            return {
              sha: MERGE_SHA,
              message: "Merge pull request #2013",
              tree: { sha: MERGE_TREE_SHA },
              parents: [{ sha: BASE_SHA }, { sha: head3211 }],
            } as T;
          }
          throw new Error(`unexpected api path: ${path}`);
        },
        npmLatest: async () => "3.21.0",
        receipt: async () => ({
          run: 50731184577,
          pull: 2013,
          head: head3211,
          merge: MERGE_SHA,
          scope: "patch",
          body: "",
          sizeTag: "",
          sizeBase: "",
        }),
      }),
    );
    expect(r3211.ok, r3211.failures.join("\n")).toBe(true);
    expect(r3211.kind).toBe("patch");
    expect(r3211.authorLabs).toEqual(["deepseek"]);
    const badSign3211 = verifyCrossLabSign(
      [
        {
          id: 7902324692,
          user: { login: "floor" },
          body: `Reviewed 7981e5ab0660e5648fb2d0589118b4b0b3ec984f.\n\nApprove at ${head3211}\n\n**Agent:** Mistral Large 4 · reviewer\n\nLooks good.`,
        },
      ],
      head3211,
      r3211.authorLabs,
      ["floor"],
    );
    expect(badSign3211.ok).toBe(false);

    // 3.21.0 at a10530dbc goes red on its short gate log (missing required picks via verifyGateLogCoverage)
    const shortHead3210 = "a10530dbc9546524594c68879570a84a04fa9bce";
    const shortLog = `<!-- material-gate-log v1 -->\nGate log v1\nHead: ${shortHead3210}\nNext: ${BASE_SHA}\nLane: core\n\n| Gate | Command | Result | Seconds |\n| --- | --- | --- | ---: |\n| build | \`bun run build\` | pass | 40 |\n| browser | \`bun run core:check\` | n/a: covered by Full CI 50702944259 | 0 |\n\nEngines: chromium firefox webkit\nFull CI: 50702944259\nSize: 1,150,040 B packed\nResult: pass\nTotal: 40 s\n\n**Agent:** Gemini Neon 4 · reviewer\n`;
    const cov = verifyGateLogCoverage(
      shortLog,
      [
        { check: "build", command: "bun run build", engine: null },
        { check: "lint", command: "bun run lint", engine: null },
        { check: "core:check", command: "bun run core:check", engine: "chromium" },
      ],
      rules,
    );
    expect(cov.ok).toBe(false);
    expect(cov.missing).toContain("bun run lint");
  });

  test("after-release (#2024) rehearsal: catches forward-merge conflict, version regression, missing CI/export/auto-merge workflow_dispatch triggers, and proves issue-on-failure", async () => {
    const git = async (cwd: string, args: readonly string[]): Promise<string> => {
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
    };

    // 1. Clean minor 3.22.0 forward-merge fixture -> reproduces tree + bumps next to 3.23.0 + all 3 workflow_dispatch triggers pass
    const dir = await mkdtemp(join(tmpdir(), "mtrl-rehearsal-2024-"));
    try {
      await git(dir, ["init", "-b", "main"]);
      await git(dir, ["config", "user.name", "Test"]);
      await git(dir, ["config", "user.email", "test@example.invalid"]);
      await writeFile(join(dir, "package.json"), JSON.stringify({ name: "material", version: "3.21.1" }, null, 2) + "\n");
      await writeFile(join(dir, "CHANGELOG.md"), "# Changelog\n\n## [3.21.1] - 2026-12-21\n\n### Fixed\n\n- Base.\n");
      await writeFile(join(dir, "README.md"), "# Material\nbase\n");
      await writeFile(join(dir, "SIZES.md"), "base\n");
      await git(dir, ["add", "."]);
      await git(dir, ["commit", "-m", "chore: base"]);

      await git(dir, ["checkout", "-b", "next"]);
      await writeFile(join(dir, "package.json"), JSON.stringify({ name: "material", version: "3.22.0" }, null, 2) + "\n");
      await git(dir, ["add", "."]);
      await git(dir, ["commit", "-m", "chore: next 3.22.0"]);
      const nextSha = await git(dir, ["rev-parse", "HEAD"]);

      await git(dir, ["checkout", "main"]);
      await writeFile(join(dir, "package.json"), JSON.stringify({ name: "material", version: "3.22.0" }, null, 2) + "\n");
      await writeFile(join(dir, "CHANGELOG.md"), "# Changelog\n\n## [3.22.0] - 2026-12-22\n\n### Added\n\n- Release 3.22.0.\n\n## [3.21.1] - 2026-12-21\n\n### Fixed\n\n- Base.\n");
      await git(dir, ["add", "."]);
      await git(dir, ["commit", "-m", "release: 3.22.0"]);
      const releaseSha = await git(dir, ["rev-parse", "HEAD"]);

      const merged = await runForwardMergeInRepo({
        cwd: dir,
        remote: "origin",
        mainRef: releaseSha,
        nextRef: nextSha,
        version: "3.22.0",
        npmLatestVersion: "3.22.0",
        push: false,
      });
      expect(merged.status).toBe("merged");
      expect(JSON.parse(await readFile(join(dir, "package.json"), "utf8")).version).toBe("3.23.0");

      const okRes = await verifyReleaseRehearsal(
        baseInput({ packageVersion: "3.22.0", changelog: "# Changelog\n\n## [3.22.0] - 2026-12-22\n\n### Added\n\n- Release 3.22.0.\n" }),
        baseEvidence({
          npmLatest: async () => "3.21.1",
          rehearseForwardMerge: async (ver) => {
            const r = await reproduceForwardMergeTreeInRepo({ cwd: dir, version: ver, baseParent: nextSha, mainParent: releaseSha, npmLatestVersion: ver });
            return r.ok === false ? { ok: false, reason: "reason" in r ? r.reason : "failed" } : { ok: true, tree: "tree" in r ? r.tree : undefined };
          },
          readWorkflowFile: async (_ref, path) => readFileSync(resolve(root, path), "utf8"),
        }),
      );
      expect(okRes.ok, okRes.failures.join("\n")).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }

    // 2. Planted fault: forward-merge conflict -> rehearsal fails loudly
    const conflictRes = await verifyReleaseRehearsal(
      baseInput(),
      baseEvidence({
        rehearseForwardMerge: async () => ({ ok: false, reason: "conflict on conformance/matrix/index.json" }),
        readWorkflowFile: async (_ref, path) => readFileSync(resolve(root, path), "utf8"),
      }),
    );
    expect(conflictRes.ok).toBe(false);
    expect(conflictRes.failures.join("\n")).toMatch(/forward-merge rehearsal failed.*conformance\/matrix/i);

    // 3. Planted fault: version regression -> rehearsal fails loudly
    const regRes = await verifyReleaseRehearsal(
      baseInput(),
      baseEvidence({
        rehearseForwardMerge: async () => ({ ok: false, reason: "version-regression: next 3.21.0 <= published 3.22.0" }),
        readWorkflowFile: async (_ref, path) => readFileSync(resolve(root, path), "utf8"),
      }),
    );
    expect(regRes.ok).toBe(false);
    expect(regRes.failures.join("\n")).toMatch(/version-regression/i);

    // 4. Planted faults: missing workflow_dispatch on next ci.yml, next conformance-export.yml, or release PR forward-merge-auto-merge.yml
    for (const badPath of [
      ".github/workflows/ci.yml",
      ".github/workflows/conformance-export.yml",
      ".github/workflows/forward-merge-auto-merge.yml",
    ]) {
      const noDispatch = await verifyReleaseRehearsal(
        baseInput(),
        baseEvidence({
          rehearseForwardMerge: async () => ({ ok: true, tree: TREE_SHA }),
          readWorkflowFile: async (_ref, path) => (path === badPath ? "on:\n  push:\n    branches: [next]\n" : readFileSync(resolve(root, path), "utf8")),
        }),
      );
      expect(noDispatch.ok, badPath).toBe(false);
      expect(noDispatch.failures.join("\n"), badPath).toMatch(/lacks workflow_dispatch trigger/i);
    }

    // 5. Issue-on-failure check: if post-merge CI or conformance-export start fails after merge, #2024 opens an issue and fails loudly
    const issues: Array<{ title: string; body: string }> = [];
    const autoRes = await runForwardMergeAutoMerge(
      { version: "3.22.0", prNumber: 2050 },
      {
        readPr: async () => ({
          number: 2050,
          state: "open",
          baseRef: "next",
          headRef: "forward-merge/v3.22.0",
          headSha: HEAD_SHA,
          treeSha: TREE_SHA,
          userLogin: "github-actions[bot]",
          authorLogin: "github-actions[bot]",
          verified: true,
          signature: "-----BEGIN PGP SIGNATURE-----\nfake\n-----END PGP SIGNATURE-----",
          parents: [BASE_SHA, MERGE_SHA],
        }),
        readNextTip: async () => BASE_SHA,
        readPrMergeCommit: async () => ({ sha: MERGE_SHA, treeSha: TREE_SHA, parents: [BASE_SHA, HEAD_SHA] }),
        readTagCommit: async () => MERGE_SHA,
        isAncestorOfMain: async () => true,
        waitForCi: async () => ({ ok: true, runId: 50800001 }),
        checkChangelog: async () => ({ ok: true }),
        reproduceTree: async () => ({ ok: true, tree: TREE_SHA }),
        setMergeEvidenceStatus: async () => {},
        rebuildAndDispatch: async () => ({ ok: true, headSha: HEAD_SHA, nextParent: BASE_SHA }),
        mergePr: async () => {},
        dispatchNextCi: async () => {},
        dispatchNextConformanceExport: async () => { throw new Error("conformance-export dispatch failed"); },
        openIssue: async (title, body) => { issues.push({ title, body }); },
      },
    );
    expect(autoRes.ok).toBe(false);
    expect(issues.length).toBe(1);
    expect(issues[0]!.body).toMatch(/conformance-export\.yml/);
  }, 30_000);

  test("release-bot weekly-minor head on release/X.Y.Z: proven github-actions[bot] resolves to 'github-actions' and requires TWO distinct reviewer labs; spoofed human trailer is refused", async () => {
    const botHead = "2222222222222222222222222222222222222222";
    const weeklyMinorMessage = "release: bump material to 3.22.0\n\nAgent: GitHub Actions · weekly-minor";

    // 1. Proven github-actions[bot] commit (login + type=Bot + verified signature from REST commit API) on release/3.22.0
    const proven = await verifyReleaseRehearsal(
      baseInput({
        pull: { number: 2030, baseRef: "main", baseSha: BASE_SHA, headRef: "release/3.22.0", headSha: botHead, mergeTreeSha: MERGE_TREE_SHA },
      }),
      baseEvidence({
        async api<T>(path: string): Promise<T> {
          if (path.endsWith(`/git/commits/${botHead}`)) {
            return { sha: botHead, message: weeklyMinorMessage, tree: { sha: TREE_SHA }, parents: [{ sha: BASE_SHA }] } as T;
          }
          if (path.endsWith(`/commits/${botHead}`)) {
            return {
              sha: botHead,
              author: { login: "github-actions[bot]", type: "Bot" },
              committer: { login: "web-flow", type: "User" },
              commit: {
                message: weeklyMinorMessage,
                verification: { verified: true, reason: "valid", signature: "-----BEGIN PGP SIGNATURE-----\nfake\n-----END PGP SIGNATURE-----" },
              },
            } as T;
          }
          if (path.endsWith(`/git/commits/${MERGE_SHA}`)) {
            return { sha: MERGE_SHA, message: "Merge pull request #2030", tree: { sha: MERGE_TREE_SHA }, parents: [{ sha: BASE_SHA }, { sha: botHead }] } as T;
          }
          throw new Error(`unexpected api path: ${path}`);
        },
        receipt: async () => ({ run: RUN_ID, pull: 2030, head: botHead, merge: MERGE_SHA, scope: "minor", body: "", sizeTag: "", sizeBase: "" }),
      }),
    );
    expect(proven.ok, proven.failures.join("\n")).toBe(true);
    expect(proven.authorLabs).toEqual(["github-actions"]);

    // 2. verifyCrossLabSign requires TWO distinct reviewer labs for github-actions author (1 is refused, 2 same-lab is refused, 2 distinct passes)
    const oneSign = verifyCrossLabSign(
      [{ id: 1, user: { login: "floor" }, body: `Approve at ${botHead}\n\n**Agent:** Grok 4.7 · reviewer` }],
      botHead,
      proven.authorLabs,
      ["floor"],
    );
    expect(oneSign.ok).toBe(false);
    expect("reason" in oneSign ? oneSign.reason : "").toMatch(/2 distinct reviewer labs/i);

    const twoSameLab = verifyCrossLabSign(
      [
        { id: 1, user: { login: "floor" }, body: `Approve at ${botHead}\n\n**Agent:** Grok 4.7 · reviewer` },
        { id: 2, user: { login: "floor" }, body: `Approve at ${botHead}\n\n**Agent:** Grok 4.7 · auditor` },
      ],
      botHead,
      proven.authorLabs,
      ["floor"],
    );
    expect(twoSameLab.ok).toBe(false);

    const twoDistinct = verifyCrossLabSign(
      [
        { id: 1, user: { login: "floor" }, body: `Approve at ${botHead}\n\n**Agent:** Grok 4.7 · reviewer` },
        { id: 2, user: { login: "floor" }, body: `Approve at ${botHead}\n\n**Agent:** Mistral Large 4 · reviewer` },
      ],
      botHead,
      proven.authorLabs,
      ["floor"],
    );
    expect(twoDistinct.ok, "reason" in twoDistinct ? twoDistinct.reason : "").toBe(true);

    // 3. Spoofed trailer on a human commit (author login != github-actions[bot] or type != Bot) is REFUSED
    const spoofed = await verifyReleaseRehearsal(
      baseInput({
        pull: { number: 2031, baseRef: "main", baseSha: BASE_SHA, headRef: "release/3.22.0", headSha: botHead, mergeTreeSha: MERGE_TREE_SHA },
      }),
      baseEvidence({
        async api<T>(path: string): Promise<T> {
          if (path.endsWith(`/git/commits/${botHead}`)) {
            return { sha: botHead, message: weeklyMinorMessage, tree: { sha: TREE_SHA }, parents: [{ sha: BASE_SHA }] } as T;
          }
          if (path.endsWith(`/commits/${botHead}`)) {
            return {
              sha: botHead,
              author: { login: "floor", type: "User" },
              commit: {
                message: weeklyMinorMessage,
                verification: { verified: true, signature: "-----BEGIN PGP SIGNATURE-----\nfake\n-----END PGP SIGNATURE-----" },
              },
            } as T;
          }
          if (path.endsWith(`/git/commits/${MERGE_SHA}`)) {
            return { sha: MERGE_SHA, message: "Merge pull request #2031", tree: { sha: MERGE_TREE_SHA }, parents: [{ sha: BASE_SHA }, { sha: botHead }] } as T;
          }
          throw new Error(`unexpected api path: ${path}`);
        },
        receipt: async () => ({ run: RUN_ID, pull: 2031, head: botHead, merge: MERGE_SHA, scope: "minor", body: "", sizeTag: "", sizeBase: "" }),
      }),
    );
    expect(spoofed.ok).toBe(false);
    expect(spoofed.failures.join("\n")).toMatch(/lacks an unambiguous terminal Agent/i);

    // 4. Human-signed commit spoofing the bot's author email (author=github-actions[bot], committer=floor) -> REFUSED
    const humanSignedBotEmail = await verifyReleaseRehearsal(
      baseInput({
        pull: { number: 2032, baseRef: "main", baseSha: BASE_SHA, headRef: "release/3.22.0", headSha: botHead, mergeTreeSha: MERGE_TREE_SHA },
      }),
      baseEvidence({
        async api<T>(path: string): Promise<T> {
          if (path.endsWith(`/git/commits/${botHead}`)) {
            return { sha: botHead, message: weeklyMinorMessage, tree: { sha: TREE_SHA }, parents: [{ sha: BASE_SHA }] } as T;
          }
          if (path.endsWith(`/commits/${botHead}`)) {
            return {
              sha: botHead,
              author: { login: "github-actions[bot]", type: "Bot" },
              committer: { login: "floor", type: "User" },
              commit: {
                message: weeklyMinorMessage,
                verification: { verified: true, reason: "valid", signature: "-----BEGIN PGP SIGNATURE-----\nhuman\n-----END PGP SIGNATURE-----" },
              },
            } as T;
          }
          if (path.endsWith(`/git/commits/${MERGE_SHA}`)) {
            return { sha: MERGE_SHA, message: "Merge pull request #2032", tree: { sha: MERGE_TREE_SHA }, parents: [{ sha: BASE_SHA }, { sha: botHead }] } as T;
          }
          throw new Error(`unexpected api path: ${path}`);
        },
        receipt: async () => ({ run: RUN_ID, pull: 2032, head: botHead, merge: MERGE_SHA, scope: "minor", body: "", sizeTag: "", sizeBase: "" }),
      }),
    );
    expect(humanSignedBotEmail.ok).toBe(false);
    expect(humanSignedBotEmail.failures.join("\n")).toMatch(/lacks an unambiguous terminal Agent/i);

    // 5. Merge head of a bot-prepared release/3.22.0 PR promoted from next -> main resolves to ["github-actions"]
    const mergeHeadOfBotPr = "3333333333333333333333333333333333333333";
    const botCommitInMergedPr = {
      sha: botHead,
      author: { login: "github-actions[bot]", type: "Bot" },
      committer: { login: "web-flow", type: "User" },
      commit: {
        message: weeklyMinorMessage,
        verification: { verified: true, reason: "valid", signature: "-----BEGIN PGP SIGNATURE-----\nfake\n-----END PGP SIGNATURE-----" },
      },
    };
    const mergedFromNext = await verifyReleaseRehearsal(
      baseInput({
        pull: { number: 2033, baseRef: "main", baseSha: BASE_SHA, headRef: "next", headSha: mergeHeadOfBotPr, mergeTreeSha: MERGE_TREE_SHA },
      }),
      baseEvidence({
        async api<T>(path: string): Promise<T> {
          if (path.endsWith(`/git/commits/${mergeHeadOfBotPr}`)) {
            return {
              sha: mergeHeadOfBotPr,
              message: "Merge pull request #3000\n\nAgent: DeepSeek V4.1 Flash · operator",
              tree: { sha: TREE_SHA },
              parents: [{ sha: BASE_SHA }, { sha: botHead }],
            } as T;
          }
          if (path.includes(`/commits/${mergeHeadOfBotPr}/pulls`)) {
            return [{ number: 3000, merge_commit_sha: mergeHeadOfBotPr, merged_at: "2026-12-22T00:00:00Z", head: { ref: "release/3.22.0", sha: botHead } }] as T;
          }
          if (path.endsWith("/pulls/3000")) {
            return { number: 3000, commits: 1, head: { ref: "release/3.22.0", sha: botHead } } as T;
          }
          if (path.includes("/pulls/3000/commits")) {
            return [botCommitInMergedPr] as T;
          }
          if (path.endsWith(`/git/commits/${MERGE_SHA}`)) {
            return { sha: MERGE_SHA, message: "Merge pull request #2033", tree: { sha: MERGE_TREE_SHA }, parents: [{ sha: BASE_SHA }, { sha: mergeHeadOfBotPr }] } as T;
          }
          throw new Error(`unexpected api path: ${path}`);
        },
        receipt: async () => ({ run: RUN_ID, pull: 2033, head: mergeHeadOfBotPr, merge: MERGE_SHA, scope: "minor", body: "", sizeTag: "", sizeBase: "" }),
      }),
    );
    expect(mergedFromNext.ok, mergedFromNext.failures.join("\n")).toBe(true);
    expect(mergedFromNext.authorLabs).toEqual(["github-actions"]);

    // 6. next -> main when next's tip is the merge of an automatic after-release PR (forward-merge/vX.Y.Z)
    const fmHead = "9".repeat(40);
    const fmBotCommit = "8".repeat(40);
    const fmMessage = "chore(release): forward-merge v3.21.2 into next\n\nAgent: GitHub Actions · release-forward-merge";
    const mergedForwardMerge = await verifyReleaseRehearsal(
      baseInput({
        pull: { number: 2034, baseRef: "main", baseSha: BASE_SHA, headRef: "next", headSha: fmHead, mergeTreeSha: MERGE_TREE_SHA },
      }),
      baseEvidence({
        async api<T>(path: string): Promise<T> {
          if (path.endsWith(`/git/commits/${fmHead}`)) {
            return {
              sha: fmHead,
              message: "Merge pull request #2035 from floor/forward-merge/v3.21.2",
              tree: { sha: TREE_SHA },
              parents: [{ sha: BASE_SHA }, { sha: fmBotCommit }],
            } as T;
          }
          if (path.includes(`/commits/${fmHead}/pulls`)) {
            return [{ number: 2035, merge_commit_sha: fmHead, merged_at: "2026-12-21T09:00:00Z", head: { ref: "forward-merge/v3.21.2" } }] as T;
          }
          if (path.endsWith("/pulls/2035")) {
            return { number: 2035, commits: 1, head: { ref: "forward-merge/v3.21.2" } } as T;
          }
          if (path.includes("/pulls/2035/commits")) {
            return [{
              sha: fmBotCommit,
              author: { login: "github-actions[bot]", type: "Bot" },
              committer: { login: "github-actions[bot]", type: "Bot" },
              commit: {
                message: fmMessage,
                verification: { verified: true, reason: "valid", signature: "-----BEGIN PGP SIGNATURE-----\nvalid\n-----END PGP SIGNATURE-----" },
              },
            }] as T;
          }
          if (path.endsWith(`/git/commits/${MERGE_SHA}`)) {
            return { sha: MERGE_SHA, message: "Merge pull request #2034", tree: { sha: MERGE_TREE_SHA }, parents: [{ sha: BASE_SHA }, { sha: fmHead }] } as T;
          }
          throw new Error(`unexpected api path: ${path}`);
        },
        receipt: async () => ({ run: RUN_ID, pull: 2034, head: fmHead, merge: MERGE_SHA, scope: "minor", body: "", sizeTag: "", sizeBase: "" }),
      }),
    );
    expect(mergedForwardMerge.ok, mergedForwardMerge.failures.join("\n")).toBe(true);
    expect(mergedForwardMerge.authorLabs).toEqual(["github-actions"]);

    // 7. Direct (non-merge) head on forward-merge/vX.Y.Z stays refused (only release/X.Y.Z is allowed directly into main)
    const directForwardMerge = await verifyReleaseRehearsal(
      baseInput({
        pull: { number: 2036, baseRef: "main", baseSha: BASE_SHA, headRef: "forward-merge/v3.21.2", headSha: fmBotCommit, mergeTreeSha: MERGE_TREE_SHA },
      }),
      baseEvidence({
        async api<T>(path: string): Promise<T> {
          if (path.endsWith(`/git/commits/${fmBotCommit}`)) {
            return { sha: fmBotCommit, message: fmMessage, tree: { sha: TREE_SHA }, parents: [{ sha: BASE_SHA }] } as T;
          }
          if (path.endsWith(`/commits/${fmBotCommit}`)) {
            return {
              sha: fmBotCommit,
              author: { login: "github-actions[bot]", type: "Bot" },
              committer: { login: "github-actions[bot]", type: "Bot" },
              commit: {
                message: fmMessage,
                verification: { verified: true, reason: "valid", signature: "-----BEGIN PGP SIGNATURE-----\nvalid\n-----END PGP SIGNATURE-----" },
              },
            } as T;
          }
          if (path.endsWith(`/git/commits/${MERGE_SHA}`)) {
            return { sha: MERGE_SHA, message: "Merge pull request #2036", tree: { sha: MERGE_TREE_SHA }, parents: [{ sha: BASE_SHA }, { sha: fmBotCommit }] } as T;
          }
          throw new Error(`unexpected api path: ${path}`);
        },
        receipt: async () => ({ run: RUN_ID, pull: 2036, head: fmBotCommit, merge: MERGE_SHA, scope: "minor", body: "", sizeTag: "", sizeBase: "" }),
      }),
    );
    expect(directForwardMerge.ok).toBe(false);
    expect(directForwardMerge.failures.join("\n")).toMatch(/lacks an unambiguous terminal Agent/i);
  });

  test("a docs-only patch still requires the backport plan and a reproduced merge-back tree", async () => {
    const common = baseEvidence({
      npmLatest: async () => "3.21.1",
      receipt: async () => { throw new Error("docs-only runs have no package receipt"); },
    });
    const patch = baseInput({ docsOnly: true, packageVersion: "3.21.2",
      changelog: "## [3.21.2] - 2026-12-21\n\n- Clarify usage\n" });
    const success = await verifyReleaseRehearsal(patch, common);
    expect(success.ok, success.failures.join("\n")).toBe(true);
    const blocked = await verifyReleaseRehearsal(patch, { ...common,
      rehearseForwardMerge: async () => ({ ok: true }),
      rehearseBackports: async () => ({ failures: ["#2353 is missing"], pending: [] }),
    });
    expect(blocked.failures).toContain("after-release forward-merge rehearsal did not reproduce a tree");
    expect(blocked.failures).toContain("backport plan: #2353 is missing");
  });

  test("ci.yml runs release-rehearsal before ci-ok with read-only permissions and only downloads the tested-tree receipt for non-docs releases", () => {
    const ci = readFileSync(resolve(root, ".github/workflows/ci.yml"), "utf8");
    expect(ci).not.toMatch(/^\s{2}pull_request_target:/m);
    expect(ci).toMatch(/^\s{2}release-rehearsal:/m);
    const rehearsalBlock = ci.slice(ci.indexOf("  release-rehearsal:"), ci.indexOf("  ci-ok:"));
    expect(rehearsalBlock).toMatch(/actions: read/);
    expect(rehearsalBlock).toMatch(/contents: read/);
    expect(rehearsalBlock).toMatch(/pull-requests: read/);
    expect(rehearsalBlock).toMatch(/bun install --frozen-lockfile/);
    expect(rehearsalBlock).toMatch(/bun scripts\/release-rehearsal\.ts/);
    expect(rehearsalBlock).toMatch(/git fetch origin next --tags/);
    expect(rehearsalBlock).toMatch(/needs\.changes\.outputs\.release_type != 'docs'/);
    expect(ci).toMatch(/needs: \[changes, static, tests, build, package, size-comment, browser, identity, comparators, ssr-worker, release-rehearsal\]/);
    const rehearsalIdx = ci.indexOf("needs.release-rehearsal.result");
    const docsExitIdx = ci.indexOf('if [ "$RELEASE_TYPE" = docs ]');
    expect(rehearsalIdx).toBeGreaterThan(-1);
    expect(docsExitIdx).toBeGreaterThan(-1);
    expect(rehearsalIdx).toBeLessThan(docsExitIdx);
  });
});
