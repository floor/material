import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { JobSummary, MergeProof } from "../../scripts/main-ci-proof";
import {
  verifyReleaseRehearsal,
  type ReleaseRehearsalEvidence,
  type ReleaseRehearsalInput,
} from "../../scripts/release-rehearsal";

const root = resolve(import.meta.dir, "../..");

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

function baseInput(overrides: Partial<ReleaseRehearsalInput> = {}): ReleaseRehearsalInput {
  return {
    repository: "floor/material",
    pull: {
      number: 2020,
      baseRef: "main",
      headRef: "release/3.22.0",
      headSha: HEAD_SHA,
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
      };
    },
    async jobs(): Promise<JobSummary[]> {
      return FULL_GREEN_JOBS;
    },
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
          return { run: RUN_ID, pull: 2020, head: HEAD_SHA, merge: MERGE_SHA, scope: "patch" };
        },
      }),
    );
    expect(partialScope.ok).toBe(false);
    expect(partialScope.failures.join("\n")).toMatch(/scope 'patch'/i);

    const redJob = await verifyReleaseRehearsal(
      baseInput(),
      baseEvidence({
        async jobs(): Promise<JobSummary[]> {
          return FULL_GREEN_JOBS.map((j) => (j.name === "browser (host-02)" ? { ...j, conclusion: "failure" } : j));
        },
      }),
    );
    expect(redJob.ok).toBe(false);
    expect(redJob.failures.join("\n")).toMatch(/browser/i);
  });

  test("replays 3.21.0 (#2008) and 3.21.1 (#2013) release heads cleanly", async () => {
    // 3.21.0 (minor, PR #2008, head 99253b716b516cc9f3eddfb013f73c475ebf29c8, prior 3.20.2)
    const head3210 = "99253b716b516cc9f3eddfb013f73c475ebf29c8";
    const changelog3210 = `# Changelog\n\n## [3.21.0] - 2026-12-21\n\n### Added\n\n- **Tooltip**: support rich tooltip subhead and actions. (#1966)\n`;
    const r3210 = await verifyReleaseRehearsal(
      baseInput({
        pull: { number: 2008, baseRef: "main", headRef: "release/3.21.0", headSha: head3210 },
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
          throw new Error(`unexpected api path: ${path}`);
        },
        npmLatest: async () => "3.20.2",
        receipt: async () => ({
          run: 50707464547,
          pull: 2008,
          head: head3210,
          merge: MERGE_SHA,
          scope: "minor",
        }),
      }),
    );
    expect(r3210.ok, r3210.failures.join("\n")).toBe(true);
    expect(r3210.kind).toBe("minor");
    expect(r3210.authorLabs).toEqual(["deepseek"]);

    // 3.21.1 (patch, PR #2013, head 7981e5ab0660e5648fb2d0589118b4b0b3ec984f, prior 3.21.0)
    const head3211 = "7981e5ab0660e5648fb2d0589118b4b0b3ec984f";
    const changelog3211 = `# Changelog\n\n## [3.21.1] - 2026-12-21\n\n### Fixed\n\n- **Navigation rail**: rest a FAB in the rail at elevation level 0. (#2007)\n`;
    const r3211 = await verifyReleaseRehearsal(
      baseInput({
        pull: { number: 2013, baseRef: "main", headRef: "release/3.21.1", headSha: head3211 },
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
          throw new Error(`unexpected api path: ${path}`);
        },
        npmLatest: async () => "3.21.0",
        receipt: async () => ({
          run: 50731184577,
          pull: 2013,
          head: head3211,
          merge: MERGE_SHA,
          scope: "patch",
        }),
      }),
    );
    expect(r3211.ok, r3211.failures.join("\n")).toBe(true);
    expect(r3211.kind).toBe("patch");
    expect(r3211.authorLabs).toEqual(["deepseek"]);
  });

  test("ci.yml wires release-rehearsal into check on release PRs without pull_request_target", () => {
    const ci = readFileSync(resolve(root, ".github/workflows/ci.yml"), "utf8");
    expect(ci).not.toMatch(/^\s{2}pull_request_target:/m);
    expect(ci).toMatch(/^\s{2}release-rehearsal:/m);
    expect(ci).toMatch(/bun scripts\/release-rehearsal\.ts/);
    expect(ci).toMatch(/needs:\s*\[ci-ok,\s*changes,\s*release-rehearsal\]/);
  });
});
