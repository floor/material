import { describe, expect, test } from "bun:test";
import {
  mergeEvidenceStatus,
  outsideNextOpenStatus,
  shouldSkipClosedFailureStatus,
} from "../../scripts/merge-evidence";

const pendingEvidence = {
  ok: false,
  pending: true,
  missing: ["outside PR requires a green pull_request CI run at head aaaaaaaaaaaa"],
  refused: [],
};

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
  title: "fix(ci): update",
  body: "",
  author_association: "OWNER",
  user: { login: "floor", type: "User" },
  base: { ref: baseRef, sha: "0".repeat(40), repo: { id: 1, full_name: "floor/material" } },
  head: { sha: "a".repeat(40), ref: "fix/ci", repo: { id: 1, full_name: "floor/material" } },
});

describe("merge-evidence outside path (Part 4)", () => {
  test("open outside PR into next without a green run gets pending 'Waiting for maintainers'", () => {
    expect(outsideNextOpenStatus(outsidePull("next"), "floor/material")).toBe(true);
    expect(mergeEvidenceStatus(pendingEvidence, { outsideNextOpen: true })).toEqual({
      state: "pending",
      description: "Waiting for maintainers",
    });
  });

  test("open outside PR into next gets success with green pull_request CI and failure when its own code fails", () => {
    expect(mergeEvidenceStatus(passedEvidence, { outsideNextOpen: true })).toEqual({
      state: "success",
      description: "Merge evidence passes at this head",
    });
    const failed = mergeEvidenceStatus(failedEvidence, { outsideNextOpen: true });
    expect(failed.state).toBe("failure");
    expect(failed.description).toContain("outside PR requires a green pull_request CI run");
  });

  test("team PRs and PRs targeting main or release branches keep existing behavior", () => {
    expect(outsideNextOpenStatus(outsidePull("main"), "floor/material")).toBe(false);
    expect(outsideNextOpenStatus(outsidePull("release/3.23.18"), "floor/material")).toBe(false);
    expect(outsideNextOpenStatus(outsidePull("next", "closed"), "floor/material")).toBe(false);
    expect(outsideNextOpenStatus(teamPull("next"), "floor/material")).toBe(false);
    expect(outsideNextOpenStatus(teamPull("main"), "floor/material")).toBe(false);

    const teamPending = mergeEvidenceStatus(pendingEvidence, { outsideNextOpen: false });
    expect(teamPending.state).toBe("pending");
    expect(teamPending.description).not.toBe("Waiting for maintainers");
  });

  test("merged or closed PR never gets a new red status", () => {
    expect(shouldSkipClosedFailureStatus({ state: "closed" }, { state: "failure" })).toBe(true);
    expect(shouldSkipClosedFailureStatus({ state: "closed" }, { state: "success" })).toBe(false);
    expect(shouldSkipClosedFailureStatus({ state: "closed" }, { state: "pending" })).toBe(false);
    expect(shouldSkipClosedFailureStatus({ state: "open" }, { state: "failure" })).toBe(false);
  });
});
