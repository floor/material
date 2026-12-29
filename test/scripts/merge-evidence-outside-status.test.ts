import { describe, expect, test } from "bun:test";
import {
  hasLandedMergeEvidenceStatus,
  mergeEvidenceStatus,
  outsideNextOpenStatus,
  shouldPreserveLandedMergeEvidenceStatus,
} from "../../scripts/merge-evidence";
import { markCarriedMergeEvidenceLanded } from "../../scripts/outside-pr-state";

const failedEvidence = {
  ok: false,
  pending: false,
  missing: [],
  refused: ["outside PR requires a green pull_request CI run at head aaaaaaaaaaaa"],
};

const passedEvidence = {
  ok: true,
  pending: false,
  missing: [],
  refused: [],
};

const outsidePull = (baseRef: string, state: "open" | "closed" = "open") => ({
  number: 2459,
  state,
  draft: false,
  title: "fix(icon-button): normalize",
  body: "",
  author_association: "FIRST_TIME_CONTRIBUTOR",
  user: { login: "volkan-creator", type: "User" },
  base: { ref: baseRef, sha: "0".repeat(40), repo: { id: 1, full_name: "floor/material" } },
  head: { sha: "a".repeat(40), ref: "fix/normalize", repo: { id: 777, full_name: "volkan-creator/material" } },
});

const teamPull = (baseRef: string, state: "open" | "closed" = "open") => ({
  number: 2465,
  state,
  draft: false,
  title: "fix(icon-button): carry",
  body: "",
  author_association: "OWNER",
  user: { login: "floor", type: "User" },
  base: { ref: baseRef, sha: "0".repeat(40), repo: { id: 1, full_name: "floor/material" } },
  head: { sha: "a".repeat(40), ref: "carry/2459", repo: { id: 1, full_name: "floor/material" } },
});

describe("merge-evidence outside PR pending status (Part B)", () => {
  test("returns pending 'Waiting for maintainers' for an open real outside PR into next", () => {
    expect(outsideNextOpenStatus(outsidePull("next"), "floor/material")).toBe(true);
    expect(mergeEvidenceStatus(failedEvidence, { outsideNextOpen: true })).toEqual({
      state: "pending",
      description: "Waiting for maintainers",
    });
    expect(mergeEvidenceStatus(passedEvidence, { outsideNextOpen: true })).toEqual({
      state: "pending",
      description: "Waiting for maintainers",
    });
  });

  test("does NOT apply pending override to outside PRs targeting main, closed PRs, or team PRs", () => {
    expect(outsideNextOpenStatus(outsidePull("main"), "floor/material")).toBe(false);
    expect(outsideNextOpenStatus(outsidePull("release/3.23.18"), "floor/material")).toBe(false);
    expect(outsideNextOpenStatus(outsidePull("next", "closed"), "floor/material")).toBe(false);
    expect(outsideNextOpenStatus(teamPull("next"), "floor/material")).toBe(false);
    expect(outsideNextOpenStatus(teamPull("main"), "floor/material")).toBe(false);

    const status = mergeEvidenceStatus(failedEvidence, { outsideNextOpen: false });
    expect(status.state).toBe("failure");
    expect(status.description).toContain("outside PR requires a green pull_request CI run");
  });
});

describe("merge-evidence carried outside PR landed status (Part C)", () => {
  const mergeSha = "1234567890abcdef1234567890abcdef12345678";
  const outsideHead = "fedcba0987654321fedcba0987654321fedcba09";

  test("hasLandedMergeEvidenceStatus recognizes landed success status and ignores pending/failure/other contexts", () => {
    expect(hasLandedMergeEvidenceStatus([
      { context: "merge-evidence", state: "success", description: "Landed in next as 1234567890ab" },
    ])).toBe(true);
    expect(hasLandedMergeEvidenceStatus([
      { context: "merge-evidence", state: "pending", description: "Waiting for maintainers" },
    ])).toBe(false);
    expect(hasLandedMergeEvidenceStatus([
      { context: "other", state: "success", description: "Landed in next as 1234567890ab" },
    ])).toBe(false);
    expect(hasLandedMergeEvidenceStatus([
      { context: "merge-evidence", state: "failure", description: "Landed in next as 1234567890ab" },
    ])).toBe(false);
  });

  test("shouldPreserveLandedMergeEvidenceStatus never lets a second PR into main or next inherit a landed status (F2)", () => {
    const landed = [{ context: "merge-evidence", state: "success", description: "Landed in next as 1234567890ab" }];
    // Closed outside PR into next with no other open PR at this head: preserve.
    expect(shouldPreserveLandedMergeEvidenceStatus(outsidePull("next", "closed"), "floor/material", landed, [])).toBe(true);
    // A second open PR sharing the same head (into next or main) must NOT inherit it.
    expect(shouldPreserveLandedMergeEvidenceStatus(outsidePull("next", "closed"), "floor/material", landed, [9999])).toBe(false);
    expect(shouldPreserveLandedMergeEvidenceStatus(outsidePull("next", "open"), "floor/material", landed, [])).toBe(false);
    expect(shouldPreserveLandedMergeEvidenceStatus(outsidePull("main", "closed"), "floor/material", landed, [])).toBe(false);
    expect(shouldPreserveLandedMergeEvidenceStatus(teamPull("next", "closed"), "floor/material", landed, [])).toBe(false);
  });

  test("markCarriedMergeEvidenceLanded posts success 'Landed in next as <sha>' once after verifying isOurCarrier and shared author (F3)", async () => {
    const posted: Array<{ path: string; data: unknown }> = [];
    const statuses: Array<{ context: string; state: string; description: string }> = [];
    const api = async (path: string, method = "GET", data?: unknown) => {
      const route = path.split("?")[0];
      if (method === "GET" && route === "pulls/2459") {
        return Response.json({
          number: 2459,
          state: "closed",
          author_association: "FIRST_TIME_CONTRIBUTOR",
          user: { login: "volkan-creator", type: "User" },
          base: { ref: "next", repo: { full_name: "floor/material" } },
          head: { sha: outsideHead, repo: { full_name: "volkan-creator/material", fork: true } },
        });
      }
      if (method === "GET" && route === "pulls/2459/commits") {
        return Response.json([{ sha: outsideHead, author: { login: "volkan-creator" }, commit: { author: { email: "volkan@example.com" } } }]);
      }
      if (method === "GET" && route === "pulls/2465/commits") {
        return Response.json([{ sha: "c".repeat(40), author: { login: "volkan-creator" }, commit: { author: { email: "volkan@example.com" } } }]);
      }
      if (method === "GET" && route === "pulls/2467/commits") {
        return Response.json([{ sha: "d".repeat(40), author: { login: "floor" }, commit: { author: { email: "floor@example.com" } } }]);
      }
      if (method === "GET" && route === `commits/${outsideHead}/statuses`) {
        return Response.json(statuses);
      }
      if (method === "POST" && route === `statuses/${outsideHead}`) {
        posted.push({ path, data });
        statuses.unshift(data as { context: string; state: string; description: string });
        return Response.json(data, { status: 201 });
      }
      return Response.json({}, { status: 404 });
    };

    const carrier = {
      number: 2465,
      state: "closed" as const,
      draft: false,
      commits: 1,
      created_at: "2026-12-29T00:00:00Z",
      labels: [],
      merged: true,
      merge_commit_sha: mergeSha,
      author_association: "OWNER",
      body: "Carries #2459\nFixes #2453",
      user: { login: "floor", type: "User" },
      base: { ref: "next", repo: { full_name: "floor/material" } },
      head: { sha: "b".repeat(40), ref: "carry/2459", repo: { id: 1, full_name: "floor/material" } },
    };

    // Non-carrier (no OWNER/MEMBER) must be ignored.
    expect(await markCarriedMergeEvidenceLanded(api, { ...carrier, author_association: "NONE" })).toEqual([]);
    // Carrier whose commits do NOT share an author with #2459 must be ignored ('Carries #2459' text alone is not enough).
    expect(await markCarriedMergeEvidenceLanded(api, { ...carrier, number: 2467 })).toEqual([]);
    expect(posted.length).toBe(0);

    const first = await markCarriedMergeEvidenceLanded(api, carrier);
    expect(first).toEqual([2459]);
    expect(posted).toEqual([{
      path: `statuses/${outsideHead}`,
      data: {
        state: "success",
        context: "merge-evidence",
        description: "Landed in next as 1234567890ab",
      },
    }]);

    // Second call (even with a different mergeSha) must NOT overwrite the landed status.
    const second = await markCarriedMergeEvidenceLanded(api, { ...carrier, merge_commit_sha: "a".repeat(40) });
    expect(second).toEqual([]);
    expect(posted.length).toBe(1);
  });

  test("markCarriedMergeEvidenceLanded ignores carriers targeting main", async () => {
    let called = false;
    const api = async () => {
      called = true;
      return Response.json({});
    };
    const res = await markCarriedMergeEvidenceLanded(api, {
      number: 2466,
      state: "closed",
      draft: false,
      commits: 1,
      created_at: "2026-12-29T00:00:00Z",
      labels: [],
      merged: true,
      merge_commit_sha: mergeSha,
      author_association: "OWNER",
      body: "Carries #2459",
      user: { login: "floor", type: "User" },
      base: { ref: "main", repo: { full_name: "floor/material" } },
      head: { sha: "b".repeat(40), ref: "carry/2459", repo: { id: 1, full_name: "floor/material" } },
    });
    expect(res).toEqual([]);
    expect(called).toBe(false);
  });
});
