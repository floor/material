import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const repo = resolve(import.meta.dir, "../..");
const contributions = require(resolve(repo, ".github/scripts/contributions.cjs")) as {
  LABELS: {
    contribution: { name: string };
    needsAnswer: { name: string };
    overdue: { name: string };
  };
  NEEDS_ANSWER_OVERDUE_MS: number;
  DECISION_OVERDUE_MS: number;
  decideEventLabels: (input: Record<string, unknown>) => { add: string[]; remove: string[] };
  decideOverdue: (input: Record<string, unknown>) => {
    overdue: boolean;
    reasons: string[];
    add: string[];
    remove: string[];
  };
  findNeedsAnswerSince: (events: unknown[], fallback: string) => string;
  findLastMaintainerAnswerAt: (comments: unknown[], reviews: unknown[]) => string | null;
};

describe("contributions.cjs event labelling", () => {
  test("labels outside-author issues and PRs with contribution and needs-answer", () => {
    for (const eventName of ["issues", "pull_request_target"]) {
      const delta = contributions.decideEventLabels({
        eventName,
        action: "opened",
        itemAuthorLogin: "outside-dev",
        itemAuthorAssociation: "NONE",
        itemAuthorUser: { login: "outside-dev", type: "User" },
        actorLogin: "outside-dev",
        actorUser: { login: "outside-dev", type: "User" },
        currentLabels: [],
      });
      expect(delta).toEqual({ add: ["contribution", "needs-answer"], remove: [] });
    }
  });

  test("ignores member, owner, collaborator, and bot authors", () => {
    for (const assoc of ["OWNER", "MEMBER", "COLLABORATOR"]) {
      const delta = contributions.decideEventLabels({
        eventName: "pull_request_target",
        action: "opened",
        itemAuthorLogin: "team-member",
        itemAuthorAssociation: assoc,
        itemAuthorUser: { login: "team-member", type: "User" },
        actorLogin: "team-member",
        actorUser: { login: "team-member", type: "User" },
        currentLabels: [],
      });
      expect(delta).toEqual({ add: [], remove: [] });
    }

    const botDelta = contributions.decideEventLabels({
      eventName: "pull_request_target",
      action: "opened",
      itemAuthorLogin: "dependabot[bot]",
      itemAuthorAssociation: "NONE",
      itemAuthorUser: { login: "dependabot[bot]", type: "Bot" },
      actorLogin: "dependabot[bot]",
      actorUser: { login: "dependabot[bot]", type: "Bot" },
      currentLabels: [],
    });
    expect(botDelta).toEqual({ add: [], remove: [] });
  });

  test("member comment or review removes needs-answer", () => {
    for (const [eventName, action] of [
      ["issue_comment", "created"],
      ["pull_request_review", "submitted"],
      ["pull_request_review_comment", "created"],
    ]) {
      const delta = contributions.decideEventLabels({
        eventName,
        action,
        itemAuthorLogin: "outside-dev",
        itemAuthorAssociation: "FIRST_TIME_CONTRIBUTOR",
        itemAuthorUser: { login: "outside-dev", type: "User" },
        actorLogin: "maintainer",
        actorAssociation: "MEMBER",
        actorUser: { login: "maintainer", type: "User" },
        currentLabels: ["contribution", "needs-answer"],
      });
      expect(delta).toEqual({ add: [], remove: ["needs-answer"] });
    }
  });

  test("outside author comment re-adds needs-answer; bot comment is ignored", () => {
    const authorDelta = contributions.decideEventLabels({
      eventName: "issue_comment",
      action: "created",
      itemAuthorLogin: "outside-dev",
      itemAuthorAssociation: "CONTRIBUTOR",
      itemAuthorUser: { login: "outside-dev", type: "User" },
      actorLogin: "outside-dev",
      actorAssociation: "CONTRIBUTOR",
      actorUser: { login: "outside-dev", type: "User" },
      currentLabels: ["contribution"],
    });
    expect(authorDelta).toEqual({ add: ["needs-answer"], remove: [] });

    const botDelta = contributions.decideEventLabels({
      eventName: "issue_comment",
      action: "created",
      itemAuthorLogin: "outside-dev",
      itemAuthorAssociation: "CONTRIBUTOR",
      itemAuthorUser: { login: "outside-dev", type: "User" },
      actorLogin: "github-actions[bot]",
      actorAssociation: "NONE",
      actorUser: { login: "github-actions[bot]", type: "Bot" },
      currentLabels: ["contribution", "needs-answer"],
    });
    expect(botDelta).toEqual({ add: [], remove: [] });
  });

  test("synchronize checks sender write access: maintainer push removes needs-answer, author push re-adds it", () => {
    const memberPush = contributions.decideEventLabels({
      eventName: "pull_request_target",
      action: "synchronize",
      itemAuthorLogin: "outside-dev",
      itemAuthorAssociation: "FIRST_TIME_CONTRIBUTOR",
      itemAuthorUser: { login: "outside-dev", type: "User" },
      actorLogin: "maintainer",
      actorUser: { login: "maintainer", type: "User" },
      senderHasWriteAccess: true,
      currentLabels: ["contribution", "needs-answer"],
    });
    expect(memberPush).toEqual({ add: [], remove: ["needs-answer"] });

    const authorPush = contributions.decideEventLabels({
      eventName: "pull_request_target",
      action: "synchronize",
      itemAuthorLogin: "outside-dev",
      itemAuthorAssociation: "FIRST_TIME_CONTRIBUTOR",
      itemAuthorUser: { login: "outside-dev", type: "User" },
      actorLogin: "outside-dev",
      actorUser: { login: "outside-dev", type: "User" },
      senderHasWriteAccess: false,
      currentLabels: ["contribution"],
    });
    expect(authorPush).toEqual({ add: ["needs-answer"], remove: [] });
  });
});

describe("contributions.cjs overdue schedule logic", () => {
  const baseMs = Date.parse("2026-12-10T00:00:00Z");

  test("24h boundary for needs-answer with no member answer", () => {
    const at24h = contributions.decideOverdue({
      nowMs: baseMs + contributions.NEEDS_ANSWER_OVERDUE_MS,
      createdAt: "2026-12-10T00:00:00Z",
      currentLabels: ["contribution", "needs-answer"],
      needsAnswerSince: "2026-12-10T00:00:00Z",
    });
    expect(at24h).toEqual({ overdue: false, reasons: [], add: [], remove: [] });

    const past24h = contributions.decideOverdue({
      nowMs: baseMs + contributions.NEEDS_ANSWER_OVERDUE_MS + 1,
      createdAt: "2026-12-10T00:00:00Z",
      currentLabels: ["contribution", "needs-answer"],
      needsAnswerSince: "2026-12-10T00:00:00Z",
    });
    expect(past24h).toEqual({
      overdue: true,
      reasons: ["needs-answer>24h"],
      add: ["overdue"],
      remove: [],
    });

    const answered = contributions.decideOverdue({
      nowMs: baseMs + contributions.NEEDS_ANSWER_OVERDUE_MS + 60_000,
      createdAt: "2026-12-10T00:00:00Z",
      currentLabels: ["contribution", "needs-answer", "overdue"],
      needsAnswerSince: "2026-12-10T00:00:00Z",
      lastMaintainerAnswerAt: "2026-12-10T12:00:00Z",
    });
    expect(answered).toEqual({ overdue: false, reasons: [], add: [], remove: ["overdue"] });
  });

  test("72h boundary without a decision, and decision clears overdue", () => {
    const at72h = contributions.decideOverdue({
      nowMs: baseMs + contributions.DECISION_OVERDUE_MS,
      createdAt: "2026-12-10T00:00:00Z",
      currentLabels: ["contribution"],
      reviews: [],
    });
    expect(at72h).toEqual({ overdue: false, reasons: [], add: [], remove: [] });

    const past72h = contributions.decideOverdue({
      nowMs: baseMs + contributions.DECISION_OVERDUE_MS + 1,
      createdAt: "2026-12-10T00:00:00Z",
      currentLabels: ["contribution"],
      reviews: [{ state: "COMMENTED" }],
    });
    expect(past72h).toEqual({
      overdue: true,
      reasons: ["no-decision>72h"],
      add: ["overdue"],
      remove: [],
    });

    for (const state of ["CHANGES_REQUESTED", "APPROVED"]) {
      const decided = contributions.decideOverdue({
        nowMs: baseMs + contributions.DECISION_OVERDUE_MS + 3_600_000,
        createdAt: "2026-12-10T00:00:00Z",
        currentLabels: ["contribution", "overdue"],
        reviews: [{ state }],
      });
      expect(decided).toEqual({ overdue: false, reasons: [], add: [], remove: ["overdue"] });
    }
  });
});

describe("contributions.yml security invariants", () => {
  test("never checks out code, pins github-script to a full SHA, and uses minimal permissions", () => {
    const yml = readFileSync(resolve(repo, ".github/workflows/contributions.yml"), "utf8");
    expect(yml).toContain("permissions: {}");
    expect(yml).not.toContain("actions/checkout");
    expect(yml).toMatch(/uses:\s+actions\/github-script@[0-9a-f]{40}\b/);
    expect(yml).not.toMatch(/^\s+run:/m);
    expect(yml).toContain("concurrency:");
  });
});
