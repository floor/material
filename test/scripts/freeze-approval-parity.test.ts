import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ABSENT,
  COMMENTS_QUERY,
  CaptureCounts,
  GhApiError,
  ReadCache,
  REVIEWS_QUERY,
  RecorderError,
  assertReleaseListsNotEmpty,
  formatCaptureNote,
  ghApi,
  ghRead,
  normalizeCarriedPull,
  normalizeGraphqlComment,
  normalizeGraphqlReview,
  normalizeReleasePull,
  readArrayPages,
  readComparePages,
  readObjectArrayPages,
  readReleaseFiles,
  reconcilePullCount,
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

  test("group 5: normalizers keep head.repo and GraphQL isMinimized", () => {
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

    const comment = normalizeGraphqlComment({
      databaseId: 1,
      author: { login: "floor" },
      authorAssociation: "OWNER",
      createdAt: "2026-12-28T00:00:00Z",
      body: "body",
      isMinimized: true,
    });
    expect(comment.isMinimized).toBe(true);

    const review = normalizeGraphqlReview({
      databaseId: 2,
      author: { login: "floor" },
      authorAssociation: "OWNER",
      submittedAt: "2026-12-28T00:00:00Z",
      body: "body",
      state: "APPROVED",
      isMinimized: true,
      commit: { oid: "abc" },
    });
    expect(review.isMinimized).toBe(true);
    expect(review.commit_id).toBe("abc");
    expect(COMMENTS_QUERY).toContain("isMinimized");
    expect(REVIEWS_QUERY).toContain("isMinimized");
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

  test("recorder holds no login data and reads GitHub only through gh api", () => {
    const source = readFileSync(resolve(root, "scripts/freeze-approval-parity.ts"), "utf8");
    expect(source).not.toMatch(/GH_TOKEN|GITHUB_TOKEN|gh auth token|Authorization|Bearer|api\.github\.com|fetch\(/);
    expect(source).toMatch(/\["gh", \.\.\.args\]/);
    expect(source).toMatch(/\["api", fullPath\]/);
    expect(source).toMatch(/\["api", "graphql"/);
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
