import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  ABSENT,
  BASELINE_COMMIT,
  CaptureCounts,
  CaptureErrorGuard,
  GhApiError,
  ReadCache,
  RecorderError,
  assertReleaseListsNotEmpty,
  formatCaptureNote,
  ghApi,
  ghRead,
  joinCommentFlags,
  normalizeCarriedPull,
  normalizeComment,
  normalizeReleasePull,
  normalizeReview,
  readArrayPages,
  readComparePages,
  readObjectArrayPages,
  parseFreezeArgs,
  readReleaseFiles,
  rebuildFromExistingArchive,
  reconcilePullCount,
  stripAbsentReviewFlags,
  type GhRunner,
  type ReadResult,
} from "../../scripts/freeze-approval-parity";

const root = resolve(import.meta.dir, "../..");
const sha = "a".repeat(40);
const commit = (index: number) => ({
  sha: String(index).padStart(40, "a"),
  parents: [],
  commit: { message: `commit ${index}` },
});
const file = (name: string) => ({
  filename: name,
  status: "modified",
  sha: "b".repeat(40),
  additions: 1,
  deletions: 2,
  patch: "-old\n+new",
});

describe("freeze-approval-parity recorder", () => {
  test("releaseFiles reads one page and two pages", async () => {
    const calls: string[] = [];
    const onePage = await readReleaseFiles(sha, async path => {
      calls.push(path);
      return { status: "complete", value: { sha, files: [file("src/a.ts"), file("src/b.ts")] } };
    });
    expect(calls).toEqual([`commits/${sha}?per_page=100&page=1`]);
    expect(onePage.status).toBe("complete");
    expect(onePage.status === "complete" && onePage.value.map(entry => entry.filename)).toEqual(["src/a.ts", "src/b.ts"]);

    const twoCalls: string[] = [];
    const firstPage = Array.from({ length: 100 }, (_, index) => file(`first-${index}.ts`));
    const twoPages = await readReleaseFiles(sha, async path => {
      twoCalls.push(path);
      if (path.endsWith("page=1")) return { status: "complete", value: { sha, files: firstPage } };
      return { status: "complete", value: { sha, files: [file("second-0.ts")] } };
    });
    expect(twoCalls).toEqual([
      `commits/${sha}?per_page=100&page=1`,
      `commits/${sha}?per_page=100&page=2`,
    ]);
    expect(twoPages.status).toBe("complete");
    expect(twoPages.status === "complete" && twoPages.value).toHaveLength(101);
  });

  test("releaseFiles stops on a bad second page and records 404 as absent", async () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => file(`first-${index}.ts`));
    await expect(readReleaseFiles(sha, async path =>
      path.endsWith("page=1")
        ? { status: "complete", value: { sha, files: firstPage } }
        : { status: "complete", value: { sha: "c".repeat(40), files: [file("wrong-sha.ts")] } },
    )).rejects.toThrow(new RegExp(`commits/${sha}\\?per_page=100&page=2.*sha ${sha}`));

    await expect(readReleaseFiles(sha, async path =>
      path.endsWith("page=1")
        ? { status: "complete", value: { sha, files: firstPage } }
        : { status: "complete", value: { sha, files: null } },
    )).rejects.toThrow(/page=2.*files array/);

    expect(await readReleaseFiles(sha, async () => ({ status: "absent" }))).toEqual({ status: "absent" });
    expect(await readReleaseFiles(sha, async () => {
      throw new GhApiError(`commits/${sha}?per_page=100&page=1`, 404, "Not Found");
    })).toEqual({ status: "absent" });
    expect(await readReleaseFiles(sha, async () => {
      throw new GhApiError(`commits/${sha}?per_page=100&page=1`, 410, "Gone");
    })).toEqual({ status: "absent" });
  });

  test("group 1: gh api retries 403/502/503 and timeouts, then stops with the path; errors are never null", async () => {
    let recoverCalls = 0;
    const recover: GhRunner = async () => {
      recoverCalls++;
      if (recoverCalls < 3) return { stdout: "", stderr: "gh: Service Unavailable (HTTP 503)", code: 1 };
      return { stdout: JSON.stringify({ ok: true }), stderr: "", code: 0 };
    };
    expect(await ghApi<{ ok: boolean }>("pulls/7", { runner: recover, retryDelayMs: 1, attempts: 3 })).toEqual({ ok: true });
    expect(recoverCalls).toBe(3);

    let forbiddenCalls = 0;
    const forbidden: GhRunner = async () => {
      forbiddenCalls++;
      return { stdout: "", stderr: "gh: Forbidden (HTTP 403)", code: 1 };
    };
    await expect(ghApi("pulls/8", { runner: forbidden, retryDelayMs: 1, attempts: 3 }))
      .rejects.toThrow(/pulls\/8.*403/);
    expect(forbiddenCalls).toBe(3);

    let timeoutCalls = 0;
    const timeout: GhRunner = async () => {
      timeoutCalls++;
      const error = new Error("timed out");
      error.name = "TimeoutError";
      throw error;
    };
    await expect(ghApi("pulls/9", { runner: timeout, retryDelayMs: 1, attempts: 3 }))
      .rejects.toThrow(/pulls\/9.*timeout/);
    expect(timeoutCalls).toBe(3);

    expect(await ghRead("pulls/10", {
      runner: async () => ({ stdout: "", stderr: "gh: Not Found (HTTP 404)", code: 1 }),
    })).toEqual({ status: "absent" });

    await expect(readComparePages("a", "b", async url => {
      throw new GhApiError(url, 502, "Bad Gateway");
    })).rejects.toThrow(/compare\/a\.\.\.b\?per_page=100&page=1.*Bad Gateway/);
  });

  test("group 2: pull counts must match GitHub and caps are recorded as truncated", async () => {
    expect(reconcilePullCount("commits", "pulls/1/commits", 10, 10)).toBe("complete");
    expect(() => reconcilePullCount("commits", "pulls/1/commits", 10, 9))
      .toThrow(/pulls\/1\/commits.*read 9 commits.*10/);
    expect(() => reconcilePullCount("files", "pulls/1/files", 4, 3))
      .toThrow(/pulls\/1\/files.*read 3 files.*4/);
    expect(reconcilePullCount("commits", "pulls/1/commits", 250, 250)).toBe("truncated");
    expect(reconcilePullCount("files", "pulls/1/files", 3000, 3000)).toBe("truncated");

    const many = Array.from({ length: 300 }, (_, index) => file(`f-${index}.ts`));
    const truncated = await readReleaseFiles(sha, async () => ({
      status: "complete",
      value: { sha, files: many },
    }));
    expect(truncated.status).toBe("truncated");
    expect(truncated.status === "truncated" && truncated.value).toHaveLength(300);
  });

  test("callback error after retries stops the capture before any entry is written", async () => {
    const guard = new CaptureErrorGuard();
    const failure = new RecorderError("compare/a...b?per_page=100&page=1", "502 after 3 attempts");
    const fakeVerify = async (callbacks: Array<() => Promise<unknown>>) => {
      for (const callback of callbacks) {
        try {
          await callback();
        } catch {
          // verifyEvidence's readAvailable hides the first callback error
        }
      }
    };
    await fakeVerify([
      () => guard.wrap(async () => { throw failure; }),
      () => guard.wrap(async () => "ok"),
    ]);
    expect(guard.error).toBe(failure);
    expect(() => guard.throwIfFailed()).toThrow(/compare\/a\.\.\.b\?per_page=100&page=1.*502/);
  });

  test("compare with 250 or more commits truncates only the commit list and keeps behind_by", async () => {
    const getPage = async (url: string): Promise<ReadResult<unknown>> => {
      const page = Number(/&page=(\d+)/.exec(url)?.[1] ?? "1");
      const start = (page - 1) * 100;
      const count = page < 3 ? 100 : 50;
      return {
        status: "complete",
        value: {
          status: "behind",
          ahead_by: 250,
          behind_by: 7,
          total_commits: 250,
          commits: Array.from({ length: count }, (_, index) => commit(start + index)),
        },
      };
    };
    const result = await readComparePages("base", "head", getPage);
    expect(result.status).toBe("complete");
    if (result.status === "complete") {
      expect(result.value.behind_by).toBe(7);
      expect(result.value.ahead_by).toBe(250);
      expect(result.value.commitsTruncated).toBe(true);
      expect(result.value.commits).toHaveLength(250);
    }
  });

  test("group 3: a page without the expected array stops, including compare page 2, jobs and more than 30 pages", async () => {
    const numbersPage = async (url: string): Promise<ReadResult<unknown>> =>
      url.endsWith("page=1")
        ? { status: "complete", value: Array.from({ length: 100 }, (_, index) => index) }
        : { status: "complete", value: {} };
    await expect(readArrayPages("items", numbersPage))
      .rejects.toThrow(/items\?per_page=100&page=2.*did not return an array/);

    const comparePage = async (url: string): Promise<ReadResult<unknown>> =>
      url.endsWith("page=1")
        ? {
            status: "complete",
            value: {
              status: "ahead",
              ahead_by: 150,
              behind_by: 0,
              total_commits: 150,
              commits: Array.from({ length: 100 }, (_, index) => commit(index)),
            },
          }
        : { status: "complete", value: { total_commits: 150 } };
    await expect(readComparePages("a", "b", comparePage))
      .rejects.toThrow(/compare\/a\.\.\.b\?per_page=100&page=2.*commits array/);

    const jobsPage = async (url: string): Promise<ReadResult<unknown>> =>
      url.endsWith("page=1")
        ? {
            status: "complete",
            value: {
              total_count: 150,
              jobs: Array.from({ length: 100 }, (_, index) => ({ name: `job-${index}` })),
            },
          }
        : { status: "complete", value: { total_count: 150 } };
    await expect(readObjectArrayPages("actions/runs/1/attempts/1/jobs", page => page?.jobs, jobsPage))
      .rejects.toThrow(/actions\/runs\/1\/attempts\/1\/jobs\?per_page=100&page=2.*expected array/);

    const alwaysFull = async (): Promise<ReadResult<unknown>> => ({
      status: "complete",
      value: Array.from({ length: 100 }, (_, index) => index),
    });
    await expect(readArrayPages("many", alwaysFull)).rejects.toThrow(/many: exceeded 30 pages/);
  });

  test("group 4: caches hold only complete or absent answers, never an error", async () => {
    const counts = new CaptureCounts();
    const cache = new ReadCache<number[]>("releaseFiles", counts);
    let calls = 0;
    await expect(cache.get("x", async () => {
      calls++;
      throw new RecorderError("commits/x", "boom");
    })).rejects.toThrow(/commits\/x/);
    expect(cache.toRecord()).toEqual({});
    expect(counts.summaryLines()).toEqual([]);

    expect(await cache.get("x", async () => {
      calls++;
      return { status: "complete", value: [1] };
    })).toEqual([1]);
    expect(cache.toRecord()).toEqual({ x: [1] });
    expect(counts.summaryLines()).toContain("releaseFiles: complete=1, absent=0, truncated=0");

    expect(await cache.get("y", async () => {
      calls++;
      return { status: "absent" };
    })).toBe(ABSENT);
    expect(await cache.get("y", async () => {
      calls++;
      return { status: "complete", value: [2] };
    })).toBe(ABSENT);
    expect(calls).toBe(3);
    expect(counts.summaryLines()).toContain("releaseFiles: complete=1, absent=1, truncated=0");
  });

  test("group 5: normalizers keep head.repo and gh pr view flags join by comment id", () => {
    const releasePull = normalizeReleasePull({
      number: 2346,
      head: { sha: "c0322", ref: "fix/bundle", repo: { full_name: "alice/material", fork: true } },
      base: { sha: "b", ref: "next", repo: { full_name: "floor/material", fork: false } },
      user: { login: "alice", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
    });
    expect(releasePull.head.repo).toEqual({ full_name: "alice/material", fork: true });

    const carried = normalizeCarriedPull({
      number: 2353,
      head: { sha: "817ff", ref: "fix/patch", repo: { full_name: "outside/material", fork: true } },
      base: { sha: "b", ref: "next", repo: { full_name: "floor/material" } },
      user: { login: "alice", type: "User" },
      author_association: "FIRST_TIME_CONTRIBUTOR",
    });
    expect(carried.head.repo).toEqual({ full_name: "outside/material", fork: true });

    const restComments = [
      { id: 10, user: { login: "floor", type: "User" }, author_association: "OWNER", created_at: "t", body: "a" },
      { id: 11, user: { login: "floor", type: "User" }, author_association: "OWNER", created_at: "t", body: "b" },
    ];
    const viewComments = [
      { url: "https://github.com/floor/material/pull/1#issuecomment-10", isMinimized: true },
      { url: "https://github.com/floor/material/pull/1#issuecomment-11", isMinimized: false },
    ];
    const joined = joinCommentFlags(restComments, viewComments, "pr view PR #1");
    expect(joined[0].isMinimized).toBe(true);
    expect("isMinimized" in joined[1]).toBe(false);
    expect(() => joinCommentFlags(restComments, viewComments.slice(0, 1), "pr view PR #1"))
      .toThrow(/pr view PR #1.*comment 11 is missing/);
    expect(() => joinCommentFlags(restComments, [...viewComments.slice(0, 1), {
      url: "https://github.com/floor/material/pull/1#issuecomment-99",
      isMinimized: false,
    }], "pr view PR #1")).toThrow(/pr view PR #1.*comment 11 is missing/);
    expect(() => joinCommentFlags(restComments, [
      ...viewComments,
      { url: "https://github.com/floor/material/pull/1#issuecomment-99", isMinimized: false },
    ], "pr view PR #1")).toThrow(/pr view PR #1.*comment ids differ/);

    const comment = normalizeComment({ ...restComments[0], isMinimized: true });
    expect(comment.isMinimized).toBe(true);
    const review = normalizeReview({
      id: 2,
      user: { login: "floor", type: "User" },
      author_association: "OWNER",
      submitted_at: "t",
      body: "b",
      state: "APPROVED",
      commit_id: "abc",
    });
    expect(review.commit_id).toBe("abc");
    const withMarker = { ...review, isMinimized: ABSENT };
    const stripped = stripAbsentReviewFlags([withMarker]);
    expect("isMinimized" in stripped[0]).toBe(false);
    expect(withMarker.isMinimized).toBe(ABSENT);
  });

  test("group 6: the note carries old and new sha256 sums and per-field read counts", () => {
    const counts = new CaptureCounts();
    counts.record("releaseFiles", "complete");
    counts.record("releaseFiles", "absent");
    counts.record("releaseFiles", "truncated");
    counts.record("comments", "complete");
    const note = formatCaptureNote({
      capturedAt: "2026-12-28T15:00:00Z",
      oldArchiveSha256: "old-archive",
      oldExpectedSha256: "old-expected",
      newArchiveSha256: "new-archive",
      newExpectedSha256: "new-expected",
      counts,
    });
    expect(note).toContain("old merged-prs.json.gz: old-archive");
    expect(note).toContain("old merged-prs-expected.json: old-expected");
    expect(note).toContain("new merged-prs.json.gz: new-archive");
    expect(note).toContain("new merged-prs-expected.json: new-expected");
    expect(note).toContain("releaseFiles: complete=1, absent=1, truncated=1");
    expect(note).toContain("comments: complete=1, absent=0, truncated=0");
  });

  test("existing archive option rebuilds baseline and note without GitHub reads", async () => {
    const dir = mkdtempSync(join(tmpdir(), "freeze-option-"));
    try {
      const archivePath = join(dir, "archive.json.gz");
      const expectedOut = join(dir, "expected.json");
      const noteOut = join(dir, "note.md");
      const frozen = {
        format: "approval-rules-frozen-prs-v1",
        entries: [{
          number: 1,
          pull: {},
          comments: [],
          reviews: [],
          commits: [],
          changedFiles: [],
          compares: { "a...b": { status: "ahead", ahead_by: 1, behind_by: 2, total_commits: 1, commitsTruncated: true } },
          releaseFiles: { a: ABSENT, b: { truncated: true, value: [] }, c: [{ filename: "x" }] },
        }],
      };
      writeFileSync(archivePath, Bun.gzipSync(JSON.stringify(frozen)));
      const before = readFileSync(archivePath);
      expect(parseFreezeArgs(["--archive", archivePath])).toEqual({ archive: archivePath, baselineRef: BASELINE_COMMIT });
      let baselineCalls = 0;
      const result = await rebuildFromExistingArchive({
        archivePath,
        expectedPath: expectedOut,
        notePath: noteOut,
        capturedAt: "2026-12-28T15:00:00Z",
        oldArchiveSha256: "old-a",
        oldExpectedSha256: "old-e",
        baselineRunner: (archive, baseline, out) => {
          baselineCalls++;
          expect(archive).toBe(archivePath);
          expect(baseline).toBe(BASELINE_COMMIT);
          writeFileSync(out, "baseline");
        },
      });
      expect(baselineCalls).toBe(1);
      expect(readFileSync(archivePath)).toEqual(before);
      expect(readFileSync(expectedOut, "utf8")).toBe("baseline");
      expect(result.counts.summaryLines()).toContain("releaseFiles: complete=1, absent=1, truncated=1");
      expect(result.counts.summaryLines()).toContain("compareCommits: complete=0, absent=0, truncated=1");
      const note = readFileSync(noteOut, "utf8");
      expect(note).toContain("old merged-prs.json.gz: old-a");
      expect(note).toContain("new merged-prs-expected.json:");
      expect(note).toContain("releaseFiles: complete=1, absent=1, truncated=1");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("recorder holds no login data and reads GitHub only through gh api", () => {
    const source = readFileSync(resolve(root, "scripts/freeze-approval-parity.ts"), "utf8");
    expect(source).not.toMatch(/GH_TOKEN|GITHUB_TOKEN|gh auth token|Authorization|Bearer|api\.github\.com|fetch\(/);
    expect(source).toMatch(/\["gh", \.\.\.args\]/);
    expect(source).toMatch(/\["api", fullPath\]/);
    expect(source).toMatch(/\["pr", "view"/);
    expect(source).not.toMatch(/"api", "graphql"/);
  });

  test("recorder stops when every list of a release is empty", () => {
    const releasePull = { number: 2323, labels: [{ name: "release" }] };
    expect(() => assertReleaseListsNotEmpty(2323, releasePull, {
      releaseFiles: { [sha]: ABSENT },
      releaseAssociations: { [sha]: [{ number: 2323 }] },
    })).toThrow(/release #2323: has every list empty/);

    expect(() => assertReleaseListsNotEmpty(2323, releasePull, {
      releaseFiles: { [sha]: [file("package.json")] },
    })).not.toThrow();

    expect(() => assertReleaseListsNotEmpty(2274, { number: 2274, labels: [{ name: "full-ci" }] }, {
      releaseFiles: {},
    })).not.toThrow();
  });
});
