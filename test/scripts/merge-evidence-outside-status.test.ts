import { describe, expect, test } from "bun:test";
import { mergeEvidenceStatus, outsideNextOpenStatus } from "../../scripts/merge-evidence";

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

const outsidePull = (baseRef: string, state = "open") => ({
  state,
  user: { login: "volkan-creator", type: "User" },
  base: { ref: baseRef, repo: { full_name: "floor/material" } },
  head: { sha: "a".repeat(40), repo: { full_name: "volkan-creator/material", fork: true } },
});

const teamPull = (baseRef: string, state = "open") => ({
  state,
  user: { login: "floor", type: "User" },
  base: { ref: baseRef, repo: { full_name: "floor/material" } },
  head: { sha: "a".repeat(40), repo: { full_name: "floor/material", fork: false } },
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
