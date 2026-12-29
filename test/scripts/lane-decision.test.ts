import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  LANE_DELEGATED_REASON,
  LANE_REQUEST_FORMAT,
  LANE_RESULT_FORMAT,
  decideLaneApprovals,
  decideLaneRequest,
  type LaneApprovalRules,
  type LaneApprovalSnapshot,
  type LaneCommit,
  type LanePullMetadata,
  type MaterialLaneRequest,
  type MaterialLaneResult,
  type MergeEvidenceRules,
} from "../../scripts/approval-rules";
import {
  PINNED_RULES_PATH,
  evaluateLaneStdin,
  loadLaneRules,
  parseLaneRulesJson,
  rejectCliArgs,
} from "../../scripts/lane-decision";
import type { FrozenPullRequest } from "./fixtures/approval-rules/replay";

const REPO_ROOT = resolve(import.meta.dir, "../..");
const LANE_CLI = resolve(REPO_ROOT, "scripts/lane-decision.ts");
const RULES_PATH = resolve(REPO_ROOT, ".github/merge-evidence-rules.json");
const REPO_RULES = JSON.parse(readFileSync(RULES_PATH, "utf8")) as MergeEvidenceRules;
const GATE_MARKER = String(REPO_RULES.gateLog.marker);
const FROZEN = JSON.parse(
  new TextDecoder().decode(
    Bun.gunzipSync(readFileSync(resolve(REPO_ROOT, "test/scripts/fixtures/approval-rules/merged-prs.json.gz"))),
  ),
) as { format: string; entries: FrozenPullRequest[] };
const RELEASE_SIGNATURE_PARITY = JSON.parse(
  readFileSync(resolve(REPO_ROOT, "test/scripts/fixtures/merge-evidence/release-signature-parity.json"), "utf8"),
) as {
  name: string;
  number: number;
  head: string;
  lane: "fast" | "core";
  authors: string[];
  expected: string[];
  ready: boolean;
  comments: {
    source: string;
    body: string;
    author_association: string;
    created_at: string;
    isMinimized: boolean;
  }[];
}[];

const HEAD = "a".repeat(40);
const BASE_TIP = "b".repeat(40);
const TEAM_OID = "9".repeat(40);
const OUTSIDE_TRAILER = "Agent: OpenAI GPT (version not exposed) · effort not exposed · contributor";
const UNKNOWN_OUTSIDE_TRAILER = "Agent: Acme Local Model 1 · contributor";
const VALID_PGP = "-----BEGIN PGP SIGNATURE-----\nverified-bot\n-----END PGP SIGNATURE-----";

const ORACLE_RULES: LaneApprovalRules = {
  source: { commit: REPO_RULES.source.commit },
  lanes: { fast: { reviewers: 1 }, core: { reviewers: 2 } },
  labs: {
    google: { models: ["Gemini"] },
    openai: { models: ["GPT"] },
    xai: { models: ["Grok"] },
  },
  gateLog: { marker: GATE_MARKER },
};

const approval = (id: string, model: string, authorAssociation = "MEMBER", effort?: string) => ({
  id,
  kind: "comment" as const,
  authorAssociation,
  isMinimized: false,
  body: `Approve at ${HEAD}\n\n**Agent:** ${model}${effort ? ` · ${effort}` : ""} · reviewer`,
});

const review = (
  item: ReturnType<typeof approval>,
  state: string,
  commitOid = HEAD,
) => ({
  ...item,
  kind: "review" as const,
  state,
  commitOid,
});

const first = approval("1", "GPT");
const second = approval("2", "Grok");
const teamGeminiCommit: LaneCommit = {
  oid: TEAM_OID,
  messageBody: "Agent: Gemini · builder",
  origin: "team",
};
const outsideCommit: LaneCommit = {
  oid: HEAD,
  messageBody: UNKNOWN_OUTSIDE_TRAILER,
  origin: "verified-outside",
};

const baseSnapshot: LaneApprovalSnapshot = {
  repository: "floor/material",
  head: HEAD,
  lane: "fast",
  complete: true,
  body: "**Agent:** Gemini · builder",
  commits: [teamGeminiCommit, outsideCommit],
  events: [first, second],
};

const decide = (changes: Partial<LaneApprovalSnapshot> = {}, rules: LaneApprovalRules = ORACLE_RULES) =>
  decideLaneApprovals({ ...baseSnapshot, ...changes }, rules);

const makeRequest = (
  snapshotChanges: Partial<LaneApprovalSnapshot> = {},
  envelopeChanges: Partial<Omit<MaterialLaneRequest, "snapshot">> = {},
): MaterialLaneRequest => ({
  format: LANE_REQUEST_FORMAT,
  rulesRevision: REPO_RULES.source.commit,
  pr: 2375,
  baseTip: BASE_TIP,
  snapshot: { ...baseSnapshot, ...snapshotChanges },
  ...envelopeChanges,
});

const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
  }
  return value;
};

const runCli = (
  stdin: string | Uint8Array,
  args: string[] = [],
  options: { cwd?: string; env?: Record<string, string> } = {},
) => {
  const child = spawnSync(process.execPath, [LANE_CLI, ...args], {
    cwd: options.cwd ?? REPO_ROOT,
    env: options.env ?? { PATH: process.env.PATH ?? "" },
    input: typeof stdin === "string" ? stdin : Buffer.from(stdin),
    encoding: "utf8",
  });
  return {
    exitCode: child.status ?? 1,
    stdout: child.stdout ?? "",
    stderr: child.stderr ?? "",
  };
};

describe("decideLaneApprovals core lane rules", () => {
  test("Material #2375/#2378 outside contributor lines are lab unknown and exclude recognised labs, with two distinct labs even on fast", () => {
    expect(decide({ events: [] })).toMatchObject({
      outcome: "waiting",
      required: 2,
      unknownCommits: [HEAD],
    });
    expect(decide({ events: [first, approval("3", "GPT 6")] }).outcome).toBe("waiting");
    expect(decide()).toMatchObject({
      outcome: "pass",
      required: 2,
      authorLabs: ["google"],
      unknownCommits: [HEAD],
      approvals: [
        { lab: "openai", id: "1" },
        { lab: "xai", id: "2" },
      ],
    });
    expect(decide({ lane: "core" }).required).toBe(2);
    expect(decide({}, REPO_RULES)).toMatchObject({
      outcome: "pass",
      required: 2,
      authorLabs: ["google"],
      unknownCommits: [HEAD],
      approvals: [
        { lab: "openai", id: "1" },
        { lab: "xai", id: "2" },
      ],
    });
    expect(decide({ commits: [teamGeminiCommit, { ...outsideCommit, messageBody: OUTSIDE_TRAILER }] })).toMatchObject({
      outcome: "waiting",
      required: 2,
      authorLabs: ["google", "openai"],
      unknownCommits: [HEAD],
      approvals: [{ lab: "xai", id: "2" }],
    });
  });

  test("authors come ONLY from commit trailers (including merge commits), never PR body/opener, and unsigned PR body is a notice only", () => {
    const claudeApproval = approval("10", "Claude Opus 5.6");
    const openerNotAuthor = decide(
      {
        body: "Summary\n\n**Agent:** Claude Opus 5.6 · orchestrator",
        commits: [
          { oid: "1".repeat(40), messageBody: "Agent: Gemini Neon 4 · builder", origin: "team", parentCount: 1 },
          { oid: HEAD, messageBody: "Agent: GPT Sol 6.2 · orchestrator", origin: "team", parentCount: 1 },
        ],
        events: [claudeApproval],
      },
      REPO_RULES,
    );
    expect(openerNotAuthor).toEqual({
      outcome: "pass",
      reason: "required cross-lab approvals at the exact head",
      authorLabs: ["google", "openai"],
      unknownCommits: [],
      required: 1,
      approvals: [{ lab: "anthropic", id: "10" }],
    });

    const mergeCounted = decide(
      {
        commits: [
          { oid: "1".repeat(40), messageBody: "Agent: Gemini Neon 4 · builder", origin: "team", parentCount: 1 },
          { oid: HEAD, messageBody: "Merge next\n\nAgent: DeepSeek V4.1 Flash · operator", origin: "team", parentCount: 2 },
        ],
        events: [approval("11", "DeepSeek V4.1 Flash")],
      },
      REPO_RULES,
    );
    expect(mergeCounted).toMatchObject({
      outcome: "waiting",
      authorLabs: ["google", "deepseek"],
      approvals: [],
    });
    expect(
      decide({
        commits: [
          { oid: "1".repeat(40), messageBody: "Agent: Gemini Neon 4 · builder", origin: "team", parentCount: 1 },
          { oid: HEAD, messageBody: "Merge next\n\nAgent: DeepSeek V4.1 Flash · operator", origin: "team", parentCount: 2 },
        ],
        events: [approval("11", "DeepSeek V4.1 Flash"), approval("12", "Grok 4.7")],
      }, REPO_RULES),
    ).toMatchObject({
      outcome: "pass",
      authorLabs: ["google", "deepseek"],
      approvals: [{ lab: "xai", id: "12" }],
    });

    // Historical fixture omitting parentCount stays conservative (no merge exemption -> refuses trailerless merge text).
    expect(
      decide({
        commits: [
          { oid: "1".repeat(40), messageBody: "Agent: Gemini · builder", origin: "team" },
          { oid: HEAD, messageBody: "Merge branch 'next' into feature", origin: "team" },
        ],
      }).outcome,
    ).toBe("refused");

    // Non-delegated PR with ONLY non-bot merge commits (zero non-merge authors) refuses.
    expect(
      decide({
        commits: [{ oid: HEAD, messageBody: "Merge branch 'next'", origin: "team", parentCount: 2 }],
      }).outcome,
    ).toBe("refused");

    // Unsigned, empty, trailing-Size, non-bold, or contributor PR bodies emit a notice ONLY (no hold or refusal).
    for (const body of [
      "",
      "Release summary without Agent line",
      "**Agent:** Gemini · builder\n\nSize: 1,226,402 B",
      "Agent: Gemini · builder",
      OUTSIDE_TRAILER,
      "**Agent:** Gemini · low · builder",
      "**Agent:** Claude Gemini · builder",
    ]) {
      const res = decide({
        body,
        commits: [{ oid: HEAD, messageBody: "Agent: Gemini · builder", origin: "team" }],
        events: [first],
      });
      expect(res.outcome, body).toBe("pass");
      expect(res.authorLabs, body).toEqual(["google"]);
      expect(res.notices, body).toEqual(["PR body has no valid terminal Agent signature"]);
    }
  });

  test("verified outside PRs and exact outside carries retain Material's reviewed outside policy and enforce team strictness", () => {
    const outsidePullMeta: LanePullMetadata = {
      login: "alice-contributor",
      type: "User",
      headRepo: "alice-contributor/material",
      headRef: "fix/outside",
      baseRef: "next",
      outside: true,
    };

    // Missing or unrecognized Agent lines on non-team verified-outside commits count as lab unknown
    // (never refuse) and require >=2 distinct eligible labs.
    for (const messageBody of [
      "",
      "fix(button): fix typo in aria label",
      UNKNOWN_OUTSIDE_TRAILER,
      "fix: typo\n\nAgent: Acme Local Model 1 · contributor",
      "fix: x\n\n**Agent:** OpenAI GPT · contributor",
    ]) {
      expect(
        decide({
          body: "",
          pull: outsidePullMeta,
          commits: [{ oid: HEAD, messageBody, origin: "verified-outside", parentCount: 1 }],
          events: [],
        }),
        `waiting 0/2: ${messageBody}`,
      ).toMatchObject({
        outcome: "waiting",
        required: 2,
        authorLabs: [],
        unknownCommits: [HEAD],
        approvals: [],
      });
      expect(
        decide({
          body: "",
          pull: outsidePullMeta,
          commits: [{ oid: HEAD, messageBody, origin: "verified-outside", parentCount: 1 }],
          events: [first],
        }),
        `waiting 1/2: ${messageBody}`,
      ).toMatchObject({
        outcome: "waiting",
        required: 2,
        authorLabs: [],
        unknownCommits: [HEAD],
        approvals: [{ lab: "openai", id: "1" }],
      });
      expect(
        decide({
          body: "",
          pull: outsidePullMeta,
          commits: [{ oid: HEAD, messageBody, origin: "verified-outside", parentCount: 1 }],
          events: [first, second],
        }),
        `pass 2/2: ${messageBody}`,
      ).toMatchObject({
        outcome: "pass",
        required: 2,
        authorLabs: [],
        unknownCommits: [HEAD],
        approvals: [
          { lab: "openai", id: "1" },
          { lab: "xai", id: "2" },
        ],
      });
    }

    // A recognized lab named in a contributor line cannot sign, even when the Agent line is
    // non-terminal or uses a vendor label rather than the exact model prefix.
    for (const messageBody of [
      "fix: typo\n\nAgent: Gemini · contributor\n\nTrailing line",
      OUTSIDE_TRAILER,
      "fix: typo\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>",
    ]) {
      const expectedLab = messageBody.includes("Gemini") ? "google" : messageBody.includes("Claude") ? "anthropic" : "openai";
      const snapshotFor = (events: LaneApprovalSnapshot["events"]) => decide({
        body: "",
        pull: outsidePullMeta,
        commits: [{ oid: HEAD, messageBody, origin: "verified-outside", parentCount: 1 }],
        events,
      }, REPO_RULES);
      expect(snapshotFor([]), `${messageBody} blocks ${expectedLab}`).toMatchObject({
        outcome: "waiting",
        required: 2,
        authorLabs: [expectedLab],
        unknownCommits: [HEAD],
        approvals: [],
      });
      const otherSigners = expectedLab === "google"
        ? [first, second]
        : expectedLab === "anthropic"
          ? [first, second]
          : [second, approval("3", "Gemini")];
      const signed = snapshotFor(otherSigners);
      expect(signed.outcome, `${messageBody} two other labs: ${signed.reason}`).toBe("pass");
      expect(signed.approvals.map(item => item.lab).sort(), messageBody).not.toContain(expectedLab);
    }

    // Recognized outside author (GPT -> openai) excludes openai AND still requires >=2 distinct eligible labs.
    const knownOutside: LaneCommit = { oid: HEAD, messageBody: "Agent: GPT · contributor", origin: "verified-outside" };
    expect(decide({ commits: [knownOutside], events: [first, second] })).toMatchObject({
      outcome: "waiting",
      required: 2,
      authorLabs: ["openai"],
      unknownCommits: [],
      approvals: [{ lab: "xai", id: "2" }],
    });
    const thirdLab = approval("3", "Gemini");
    expect(decide({ commits: [knownOutside], events: [second, thirdLab] })).toMatchObject({
      outcome: "pass",
      required: 2,
      authorLabs: ["openai"],
      unknownCommits: [],
      approvals: [
        { lab: "xai", id: "2" },
        { lab: "google", id: "3" },
      ],
    });

    // Positive team author or committer identity prevents outside exemption even if origin is verified-outside.
    for (const [label, patch] of [
      ["team author", { author: { login: "floor", type: "User" }, committer: { login: "alice-contributor", type: "User" } }],
      ["team committer", { author: { login: "alice-contributor", type: "User" }, committer: { login: "floor", type: "User" } }],
      ["second team login", { author: { login: "drjonze", type: "User" }, committer: { login: "alice-contributor", type: "User" } }],
    ] as const) {
      expect(
        decide({
          pull: outsidePullMeta,
          commits: [{ oid: HEAD, messageBody: OUTSIDE_TRAILER, origin: "verified-outside", parentCount: 1, ...patch }],
          events: [first, second],
        }).outcome,
        `${label} unknown`,
      ).toBe("refused");
      expect(
        decide({
          pull: outsidePullMeta,
          commits: [{ oid: HEAD, messageBody: "", origin: "verified-outside", parentCount: 1, ...patch }],
          events: [first, second],
        }).outcome,
        `${label} missing`,
      ).toBe("refused");
    }

    // Per-oid provenance preserved: pull.outside=true NEVER exempts team commits.
    expect(
      decide({
        pull: outsidePullMeta,
        commits: [{ oid: HEAD, messageBody: OUTSIDE_TRAILER, origin: "team", parentCount: 1 }],
      }).outcome,
    ).toBe("refused");
    expect(
      decide({
        pull: outsidePullMeta,
        commits: [{ oid: HEAD, messageBody: "", origin: "team", parentCount: 1 }],
      }).outcome,
    ).toBe("refused");

    expect(decide({ repository: "floor/other" }).outcome).toBe("refused");
    expect(decide({ complete: false }).outcome).toBe("waiting");
    expect(decide({ commits: [] }).outcome).toBe("waiting");
  });

  test("enforces strict commit origin rules: unverified refuses before any exemption, invalid enum uses constant reason, missing/null waits", () => {
    const botPullMeta: LanePullMetadata = {
      login: "github-actions[bot]",
      type: "Bot",
      headRepo: "floor/material",
      headRef: "forward-merge/v3.23.16",
      baseRef: "next",
      outside: false,
    };
    const verifiedBotFields = {
      author: { login: "github-actions[bot]", type: "Bot" },
      committer: { login: "web-flow", type: "User" },
      verification: { verified: true, reason: "valid", signature: VALID_PGP },
    };

    // Explicit origin "unverified" MUST refuse with "unverified commit origin" even with known-lab trailer,
    // merge parentCount > 1, verified release-bot metadata, or bot forward-merge delegation candidate.
    const unverifiedCases: Array<[string, Partial<LaneApprovalSnapshot>]> = [
      [
        "known-lab team trailer",
        {
          commits: [{ oid: HEAD, messageBody: "fix: change\n\nAgent: Gemini · builder", origin: "unverified", parentCount: 1 }],
          events: [first, second],
        },
      ],
      [
        "2-parent merge commit",
        {
          commits: [
            teamGeminiCommit,
            { oid: HEAD, messageBody: "Merge next\n\nAgent: Gemini · builder", origin: "unverified", parentCount: 2 },
          ],
          events: [first, second],
        },
      ],
      [
        "verified 1-parent release-bot commit",
        {
          pull: { ...botPullMeta, headRef: "release/3.23.17", baseRef: "main" },
          commits: [
            {
              oid: HEAD,
              messageBody: "release: bump\n\nAgent: GitHub Actions · release-prepare",
              origin: "unverified",
              parentCount: 1,
              ...verifiedBotFields,
            },
          ],
          events: [first, second],
        },
      ],
      [
        "verified 2-parent forward-merge bot delegation candidate",
        {
          pull: botPullMeta,
          commits: [
            teamGeminiCommit,
            {
              oid: HEAD,
              messageBody: "chore(release): forward-merge v3.23.16\n\nAgent: GitHub Actions · release-forward-merge",
              origin: "unverified",
              parentCount: 2,
              ...verifiedBotFields,
            },
          ],
          events: [],
        },
      ],
      [
        "outside pull with unverified commit",
        {
          pull: {
            login: "alice-contributor",
            type: "User",
            headRepo: "alice-contributor/material",
            headRef: "fix/outside",
            baseRef: "next",
            outside: true,
          },
          commits: [{ oid: HEAD, messageBody: OUTSIDE_TRAILER, origin: "unverified", parentCount: 1 }],
          events: [first, second],
        },
      ],
    ];
    for (const [label, patch] of unverifiedCases) {
      const direct = decide(patch);
      expect(direct.outcome, label).toBe("refused");
      expect(direct.reason, label).toBe("unverified commit origin");
      expect(direct.delegated, label).toBeUndefined();

      const cli = evaluateLaneStdin(JSON.stringify(makeRequest(patch)), REPO_RULES);
      expect(cli.outcome, `CLI ${label}`).toBe("refused");
      expect(cli.reason, `CLI ${label}`).toBe("unverified commit origin");
      expect(cli.delegated, `CLI ${label}`).toBeUndefined();
    }

    // Invalid enum values MUST refuse with exact constant "invalid commit origin" (never echoing raw input).
    for (const badOrigin of ["outside", "", "bot", "raw-secret-payload-xyz", 123, true, {}]) {
      const badCommit = {
        oid: HEAD,
        messageBody: "Agent: Gemini · builder",
        origin: badOrigin as unknown as LaneCommit["origin"],
        parentCount: 2,
      };
      const direct = decide({ commits: [badCommit], events: [first, second] });
      expect(direct.outcome, String(badOrigin)).toBe("refused");
      expect(direct.reason, String(badOrigin)).toBe("invalid commit origin");
      expect(direct.reason, String(badOrigin)).not.toContain("raw-secret-payload-xyz");

      const req = makeRequest({ commits: [badCommit], events: [first, second] });
      const fromRequest = decideLaneRequest(req, REPO_RULES);
      expect(fromRequest.outcome, `request ${String(badOrigin)}`).toBe("refused");
      expect(fromRequest.reason, `request ${String(badOrigin)}`).toBe("invalid commit origin");
    }

    // Missing or null origin MUST wait with exact reason "missing commit origin" (before merge or bot exemption).
    for (const missingOrigin of [undefined, null]) {
      const missingCommit = {
        oid: HEAD,
        messageBody: "Agent: Gemini · builder",
        origin: missingOrigin as unknown as LaneCommit["origin"],
        parentCount: 2,
        ...verifiedBotFields,
      };
      const direct = decide({ pull: botPullMeta, commits: [missingCommit], events: [first, second] });
      expect(direct.outcome, String(missingOrigin)).toBe("waiting");
      expect(direct.reason, String(missingOrigin)).toBe("missing commit origin");
      expect(direct.delegated, String(missingOrigin)).toBeUndefined();

      const rawReq = makeRequest({ pull: botPullMeta, commits: [missingCommit], events: [first, second] });
      const fromRequest = decideLaneRequest(JSON.parse(JSON.stringify(rawReq)), REPO_RULES);
      expect(fromRequest.outcome, `request ${String(missingOrigin)}`).toBe("waiting");
      expect(fromRequest.reason, `request ${String(missingOrigin)}`).toBe("missing commit origin");
    }

    // Mixed missing + unverified commits: refusal wins over waiting regardless of order.
    const mixedOrderA = decide({
      commits: [
        { oid: TEAM_OID, messageBody: "Agent: Gemini · builder", origin: null as unknown as LaneCommit["origin"] },
        { oid: HEAD, messageBody: "Agent: Gemini · builder", origin: "unverified" },
      ],
    });
    expect(mixedOrderA.outcome).toBe("refused");
    expect(mixedOrderA.reason).toBe("unverified commit origin");
  });

  test("accepts two-field and three-field (medium/high/xhigh/standard) author and reviewer signatures and rejects malformed efforts and ambiguous models", () => {
    for (const effort of ["medium", "high", "xhigh", "standard"] as const) {
      const teamWithEffort: LaneCommit = {
        oid: HEAD,
        messageBody: `fix: work\n\nAgent: Gemini Neon 4 · ${effort} · builder`,
        origin: "team",
      };
      const reviewerWithEffort = approval("e1", "Grok 4.7", "MEMBER", effort);
      expect(
        decide({ commits: [teamWithEffort], events: [reviewerWithEffort] }),
        `effort ${effort}`,
      ).toMatchObject({
        outcome: "pass",
        authorLabs: ["google"],
        approvals: [{ lab: "xai", id: "e1" }],
      });
      const compactEffort = {
        ...reviewerWithEffort,
        body: `Approve at ${HEAD}\n**Agent:** Grok 4.7 · ${effort} · reviewer`,
      };
      expect(
        decide({ commits: [teamWithEffort], events: [compactEffort] }).outcome,
        `compact effort ${effort}`,
      ).toBe("pass");
      const reqChanges = review(reviewerWithEffort, "CHANGES_REQUESTED");
      expect(decide({ commits: [teamWithEffort], events: [reviewerWithEffort, reqChanges] }).outcome).toBe("waiting");
      expect(
        decide({
          commits: [teamWithEffort],
          events: [reviewerWithEffort, reqChanges, review({ ...reviewerWithEffort, id: "e2" }, "APPROVED")],
        }).outcome,
      ).toBe("pass");
    }

    for (const badCommitBody of [
      "Agent: Gemini · low · builder",
      "Agent: Gemini · max · builder",
      "Agent: Gemini · fast · builder",
      "Agent: Gemini · Medium · builder",
      "Agent: Gemini · HIGH · builder",
      "Agent: Gemini · XHigh · builder",
      "Agent: Gemini ·  medium · builder",
      "Agent: Gemini · medium  · builder",
      "Agent: Gemini · builder · reviewer",
      "Agent: Gemini · high · xhigh · builder",
      "Agent: Gemini · · builder",
      "**Agent:** GPT · builder",
      "Agent: GPT · builder\n\nplain text",
      "Agent: GPT",
      "Agent: GPTFoo · builder",
      "https://example.org\nAgent: GPT · builder",
    ]) {
      expect(
        decide({ commits: [{ oid: HEAD, messageBody: badCommitBody, origin: "team" }] }).outcome,
        badCommitBody,
      ).toBe("refused");
    }

    for (const ambiguousModel of [
      "Claude Gemini 4",
      "Gemini Claude 4",
      "Claude Kimi 2",
      "GPT Claude 5",
      "Grok OpenAI 1",
      "ClaudeGemini 4",
      "GrokFoo",
    ]) {
      expect(
        decide(
          { commits: [{ oid: HEAD, messageBody: `Agent: ${ambiguousModel} · builder`, origin: "team" }] },
          REPO_RULES,
        ).outcome,
        `commit ${ambiguousModel}`,
      ).toBe("refused");
      expect(
        decide(
          {
            commits: [{ oid: HEAD, messageBody: "Agent: DeepSeek V4.1 Flash · builder", origin: "team" }],
            events: [approval("a1", ambiguousModel)],
          },
          REPO_RULES,
        ).outcome,
        `reviewer ${ambiguousModel}`,
      ).toBe("waiting");
    }

    for (const badVoteBody of [
      `Approve at ${HEAD}\n\n**Agent:** Grok 4.7 · low · reviewer`,
      `Approve at ${HEAD}\n\n**Agent:** Grok 4.7 · High · reviewer`,
      `Approve at ${HEAD}\n\n**Agent:** Grok 4.7 · builder · reviewer`,
      `Approve at ${HEAD}\n\n**Agent:** Grok 4.7 · high · builder`,
      `Approve at ${HEAD}\n\n**Agent:** Grok 4.7 · high · tester`,
      `Approve at ${HEAD}\n\n**Agent:** Grok 4.7 · high · Reviewer`,
      `Approve at ${HEAD}\n**Agent:** Grok 4.7 · low · reviewer`,
    ]) {
      expect(
        decide({
          commits: [{ oid: HEAD, messageBody: "Agent: Gemini · builder", origin: "team" }],
          events: [{ ...second, body: badVoteBody }],
        }).outcome,
        badVoteBody,
      ).toBe("waiting");
    }
  });

  test("only visible, trusted, exact-head reviewer approvals from non-author labs qualify", () => {
    for (const other of [
      approval("3", "Gemini"),
      approval("3", "unlisted"),
      { ...second, authorAssociation: "CONTRIBUTOR" },
      { ...second, isMinimized: true },
      { ...second, body: second.body.replace(HEAD, "c".repeat(40)) },
      { ...second, body: second.body.replace("reviewer", "builder") },
    ]) {
      expect(decide({ events: [first, other] }).outcome).toBe("waiting");
    }
    expect(decide({ events: [first, review(second, "CHANGES_REQUESTED")] }).outcome).toBe("waiting");
    expect(decide({ events: [first, review(second, "APPROVED")] }).outcome).toBe("pass");
    expect(decide({ events: [approval("1", "GPT", "OWNER"), approval("2", "Grok", "COLLABORATOR")] }).outcome).toBe(
      "pass",
    );
  });

  test("known authors stay excluded on mixed commits and ordinary fast/core thresholds remain intact", () => {
    const known: LaneCommit = {
      oid: "b".repeat(40),
      origin: "team",
      messageBody: "Agent: GPT · builder",
    };
    expect(decide({ commits: [known, outsideCommit] })).toMatchObject({
      outcome: "waiting",
      required: 2,
      authorLabs: ["openai"],
      approvals: [{ lab: "xai", id: "2" }],
    });
    expect(decide({ commits: [{ ...known, oid: HEAD }] })).toMatchObject({
      outcome: "pass",
      required: 1,
      authorLabs: ["openai"],
      unknownCommits: [],
      approvals: [{ lab: "xai", id: "2" }],
    });
    expect(decide({ commits: [{ ...known, oid: HEAD }], lane: "core" }).outcome).toBe("waiting");
  });

  test("a carried outside trailer works with co-authors and cherry-pick notes", () => {
    const messageBody = [
      "Description",
      "",
      "Co-authored-by: Example <example@example.org>",
      UNKNOWN_OUTSIDE_TRAILER,
      "",
      `(cherry picked from commit ${"c".repeat(40)})`,
      `(cherry picked from commit ${"d".repeat(40)})`,
    ].join("\r\n");
    expect(decide({ commits: [teamGeminiCommit, { ...outsideCommit, messageBody }] })).toMatchObject({
      outcome: "pass",
      required: 2,
      unknownCommits: [HEAD],
    });
  });

  test("require a unique complete commit list containing the full head, ignoring SHA case", () => {
    for (const oid of ["b".repeat(40), "a".repeat(39), "z".repeat(40)]) {
      expect(decide({ commits: [{ ...outsideCommit, oid }] }).outcome).toBe("waiting");
    }
    expect(decide({ head: HEAD.slice(0, 7) }).outcome).toBe("waiting");
    expect(decide({ head: HEAD.toUpperCase() }).outcome).toBe("pass");
    expect(decide({ commits: [outsideCommit, { ...outsideCommit, oid: HEAD.toUpperCase() }] }).outcome).toBe(
      "waiting",
    );
    expect(decide({ lane: "other" as LaneApprovalSnapshot["lane"] }).outcome).toBe("refused");
  });

  test("a later change request or dismissal supersedes the same lab across both evidence sources", () => {
    const prior = review(second, "APPROVED");
    for (const earlier of [second, prior]) {
      for (const state of ["CHANGES_REQUESTED", "DISMISSED"]) {
        const later = review(approval("3", "Grok"), state);
        expect(decide({ events: [first, earlier, later] }).outcome).toBe("waiting");
        const fresh = review(approval("4", "Grok"), "APPROVED");
        expect(decide({ events: [first, earlier, later, fresh] }).outcome).toBe("pass");
      }
    }
    const stale = "c".repeat(40);
    expect(decide({ events: [first, { ...prior, commitOid: stale }] }).outcome).toBe("waiting");
    expect(decide({ events: [first, prior, review(approval("3", "Grok"), "CHANGES_REQUESTED", stale)] }).outcome).toBe(
      "pass",
    );
    for (const state of ["CHANGES_REQUESTED", "DISMISSED"]) {
      expect(
        decide({ events: [first, prior, review({ ...second, id: "3", body: "Fix this" }, state)] }),
      ).toMatchObject({ outcome: "waiting", reason: "cannot attribute review withdrawal" });
    }
  });

  test("one lab cannot count twice across comments and formal reviews", () => {
    for (const earlier of [first, review(first, "APPROVED")]) {
      expect(decide({ events: [earlier, review(approval("3", "GPT Sol"), "APPROVED")] }).outcome).toBe("waiting");
    }
  });

  test("ignore misleading approval text, role spoofing and conflicting signatures", () => {
    const sign = "**Agent:** Grok · reviewer";
    const line = `Approve at ${HEAD}`;
    for (const body of [
      second.body.replace("Grok", "GrokFoo"),
      second.body.replace("Grok", "Grok · builder"),
      `${second.body}\n${sign}`,
      `Approve at ${"c".repeat(40)}\n${second.body}`,
      `Approve at \`${HEAD}\n\n${sign}`,
      `${line}\`\n\n${sign}`,
      `~~~\n${line}\n~~~\n${sign}`,
      `\`\`\`ts\n${line}\n\`\`\`\n${sign}`,
      `> Example\n${second.body}`,
      `Example only:\n${second.body}`,
      `Do not merge\n\n${second.body}`,
    ]) {
      expect(decide({ events: [first, { ...second, body }] }).outcome).toBe("waiting");
    }
    const body = `Approve at \`${HEAD.toUpperCase()}\`.\n\n${sign}`;
    expect(decide({ events: [first, { ...second, body }] }).outcome).toBe("pass");
  });

  test("the two-lab minimum applies once per PR regardless of order or unknown commit count", () => {
    const other = { ...outsideCommit, oid: "d".repeat(40) };
    expect(decide({ commits: [teamGeminiCommit, outsideCommit, other], lane: "core" })).toMatchObject({
      outcome: "pass",
      required: 2,
      unknownCommits: [HEAD, other.oid],
    });
    const known: LaneCommit = { ...other, origin: "team", messageBody: "Agent: GPT · builder" };
    expect(decide({ commits: [teamGeminiCommit, outsideCommit, known] })).toMatchObject({
      outcome: "waiting",
      required: 2,
    });
  });

  test("plain reviewer signatures still work, and two other approvals cannot override a current change request", () => {
    const plain = { ...second, body: second.body.replace("**Agent:**", "Agent:") };
    expect(decide({ events: [first, plain] }).outcome).toBe("pass");
    const moreRules: LaneApprovalRules = {
      ...ORACLE_RULES,
      labs: { ...ORACLE_RULES.labs, mistral: { models: ["Mistral"] } },
    };
    const block = review(approval("3", "Mistral"), "CHANGES_REQUESTED");
    expect(decide({ events: [block, first, second] }, moreRules).outcome).toBe("waiting");
    expect(decide({ events: [block, first, second, approval("4", "Mistral")] }, moreRules).outcome).toBe("waiting");
  });

  test("dismissing a different review from the same lab leaves an active change request open", () => {
    const moreRules: LaneApprovalRules = {
      ...ORACLE_RULES,
      labs: { ...ORACLE_RULES.labs, mistral: { models: ["Mistral"] } },
    };
    const request = review(approval("r1", "Mistral"), "CHANGES_REQUESTED");
    const dismissed = review(approval("r2", "Mistral"), "DISMISSED");
    const check = (events: LaneApprovalSnapshot["events"]) => decide({ events }, moreRules);
    expect(check([request, dismissed, first, second])).toMatchObject({
      outcome: "waiting",
      reason: "changes requested at the exact head",
    });
    expect(check([{ ...request, state: "DISMISSED" }, dismissed, first, second]).outcome).toBe("pass");
    expect(check([request, dismissed, first, second, review(approval("r3", "Mistral"), "APPROVED")]).outcome).toBe(
      "pass",
    );
  });

  test("standalone approvals survive quoted context and fenced output, but examples and continuations do not vote", () => {
    const vote = (body: string) => decide({ events: [first, { ...second, body }] }).outcome;
    const line = `Approve at ${HEAD}`;
    const sign = "**Agent:** Grok · reviewer";
    const ticks = "`".repeat(3);
    for (const context of [
      "> quoted test output",
      `> ${line}`,
      "~~~log\nnot approved\n~~~",
      `${ticks}ts\n${line}\n${ticks}`,
      `~~~~\n~~~\n${line}\n~~~~`,
    ]) {
      expect(vote(`${context}\n\n${second.body}`)).toBe("pass");
    }
    for (const body of [
      `${line}\nis not ready yet\n\n${sign}`,
      `> ${line}\n\n${sign}`,
      `${ticks}\n\n${line}\n\n${ticks}\n\n${sign}`,
      `~~~~\n~~~\n\n${second.body}`,
      `${line}\n\n~~~\n${sign}`,
    ]) {
      expect(vote(body)).toBe("waiting");
    }
  });

  test("fails closed on missing evidence ID, missing review commit, and unknown evidence type", () => {
    expect(decide({ events: [first, { ...second, id: "" }] })).toMatchObject({
      outcome: "waiting",
      reason: "missing evidence ID",
    });
    expect(decide({ events: [first, review(second, "APPROVED", "short")] })).toMatchObject({
      outcome: "waiting",
      reason: "missing review commit",
    });
    expect(
      decide({ events: [first, { ...second, kind: "issue" } as unknown as LaneApprovalSnapshot["events"][number]] }),
    ).toMatchObject({
      outcome: "waiting",
      reason: "unknown evidence type",
    });
  });

  test("is pure and never mutates deep-frozen snapshots, requests, or rules", () => {
    const frozenRules = deepFreeze(structuredClone(REPO_RULES));
    const frozenRequest = deepFreeze(makeRequest());
    const before = JSON.stringify(frozenRequest);
    const result = decideLaneRequest(frozenRequest, frozenRules);
    expect(result.outcome).toBe("pass");
    expect(JSON.stringify(frozenRequest)).toBe(before);
  });
});

describe("bot commit verification and delegated forward-merge rules", () => {
  const botPull = (overrides: Partial<LanePullMetadata> = {}): LanePullMetadata => ({
    login: "github-actions[bot]",
    type: "Bot",
    headRepo: "floor/material",
    headRef: "forward-merge/v3.23.16",
    baseRef: "next",
    outside: false,
    ...overrides,
  });

  const botCommit = (overrides: Partial<LaneCommit> = {}): LaneCommit => ({
    oid: HEAD,
    messageBody: "chore(release): forward-merge v3.23.16\n\nAgent: GitHub Actions · release-forward-merge",
    origin: "team",
    parentCount: 2,
    author: { login: "github-actions[bot]", type: "Bot" },
    committer: { login: "web-flow", type: "User" },
    verification: { verified: true, reason: "valid", signature: VALID_PGP },
    ...overrides,
  });

  const humanGateComment = (overrides: Partial<{ id: string; authorAssociation: string; isMinimized: boolean }> = {}) => ({
    id: overrides.id ?? "gate-1",
    kind: "comment" as const,
    authorAssociation: overrides.authorAssociation ?? "OWNER",
    isMinimized: overrides.isMinimized ?? false,
    body: `${GATE_MARKER}\nGate log v1\nHead: ${HEAD}\n\n**Agent:** Gemini · builder`,
  });

  test("verifies release-bot identity per oid on same-repo release/X.Y.Z and forward-merge/vX.Y.Z with web-flow or bot committer", () => {
    for (const headRef of ["release/3.23.17", "forward-merge/v3.23.17"]) {
      for (const committer of [
        { login: "web-flow", type: "User" },
        { login: "github-actions[bot]", type: "Bot" },
      ]) {
        const res = decide({
          body: "**Agent:** GitHub Actions · release-prepare",
          pull: botPull({ headRef, baseRef: headRef.startsWith("release/") ? "main" : "next" }),
          commits: [
            { oid: "1".repeat(40), messageBody: "Agent: Gemini · builder", origin: "team", parentCount: 1 },
            botCommit({ parentCount: 1, committer }),
          ],
          events: [first, second],
        });
        expect(res.outcome, `${headRef}/${committer.login}`).toBe("pass");
        expect(res.delegated).toBeUndefined();
        expect(res.authorLabs).toEqual(["google"]);
      }
    }
  });

  test("rejects spoofed release-bot commits and waits on incomplete bot verification metadata", () => {
    const baseRelease = botPull({ headRef: "release/3.23.17", baseRef: "main" });
    const spoofs: Array<[string, Partial<LanePullMetadata> | undefined, Partial<LaneCommit>]> = [
      ["missing pull metadata (historical conservative)", undefined, {}],
      ["fork headRepo", { headRepo: "fork/material" }, {}],
      ["non-release branch", { headRef: "fix/spoof" }, {}],
      ["wrong author login", {}, { author: { login: "floor", type: "User" } }],
      ["non-Bot author type", {}, { author: { login: "github-actions[bot]", type: "User" } }],
      ["human committer", {}, { committer: { login: "floor", type: "User" } }],
      ["bot committer with User type", {}, { committer: { login: "github-actions[bot]", type: "User" } }],
      ["verified false", {}, { verification: { verified: false, reason: "unsigned", signature: null } }],
      ["reason not valid", {}, { verification: { verified: true, reason: "expired_key", signature: VALID_PGP } }],
      ["null signature", {}, { verification: { verified: true, reason: "valid", signature: null } }],
      ["empty signature", {}, { verification: { verified: true, reason: "valid", signature: "   " } }],
    ];
    for (const [label, pullPatch, commitPatch] of spoofs) {
      const res = decide({
        pull: pullPatch === undefined ? undefined : { ...baseRelease, ...pullPatch },
        commits: [botCommit({ parentCount: 1, ...commitPatch })],
        events: [first, second],
      });
      expect(res.outcome, label).toBe("refused");
      expect(res.delegated, label).toBeUndefined();
    }

    for (const [label, patch] of [
      ["missing verification", { verification: undefined }],
      ["missing committer", { committer: undefined }],
    ] as const) {
      const res = decide({
        pull: baseRelease,
        commits: [botCommit({ parentCount: 1, ...patch })],
        events: [first, second],
      });
      expect(res.outcome, label).toBe("waiting");
      expect(res.delegated, label).toBeUndefined();
    }
  });

  test("delegates bot forward-merge ONLY for bot-opened same-repo forward-merge/vX.Y.Z to next with verified two-parent head and no visible trusted gate log", () => {
    const delegated = decide({
      body: "**Agent:** GitHub Actions · release-forward-merge",
      pull: botPull(),
      commits: [
        { oid: "1".repeat(40), messageBody: "Agent: Gemini · builder", origin: "team", parentCount: 1 },
        botCommit({ parentCount: 2 }),
      ],
      events: [],
    });
    expect(delegated).toEqual({
      outcome: "waiting",
      reason: LANE_DELEGATED_REASON,
      delegated: true,
      authorLabs: ["google"],
      unknownCommits: [],
      required: 1,
      approvals: [],
      notices: ["PR body has no valid terminal Agent signature"],
    });

    for (const nonGateEvent of [
      humanGateComment({ authorAssociation: "CONTRIBUTOR" }),
      humanGateComment({ isMinimized: true }),
      {
        id: "rev-gate",
        kind: "review" as const,
        state: "COMMENTED",
        commitOid: HEAD,
        authorAssociation: "OWNER",
        isMinimized: false,
        body: `${GATE_MARKER}\nGate log v1`,
      },
    ]) {
      const res = decide({
        pull: botPull(),
        commits: [
          { oid: "1".repeat(40), messageBody: "Agent: Gemini · builder", origin: "team", parentCount: 1 },
          botCommit({ parentCount: 2 }),
        ],
        events: [nonGateEvent],
      });
      expect(res.outcome).toBe("waiting");
      expect(res.delegated).toBe(true);
      expect(res.reason).toBe(LANE_DELEGATED_REASON);
    }

    const restoredWait = decide({
      pull: botPull(),
      commits: [
        { oid: "1".repeat(40), messageBody: "Agent: Gemini · builder", origin: "team", parentCount: 1 },
        botCommit({ parentCount: 2 }),
      ],
      events: [humanGateComment()],
    });
    expect(restoredWait.outcome).toBe("waiting");
    expect(restoredWait.delegated).toBeUndefined();
    expect(restoredWait.reason).toContain("0 of 1 required cross-lab approvals");

    const restoredPass = decide({
      pull: botPull(),
      commits: [
        { oid: "1".repeat(40), messageBody: "Agent: Gemini · builder", origin: "team", parentCount: 1 },
        botCommit({ parentCount: 2 }),
      ],
      events: [humanGateComment(), first],
    });
    expect(restoredPass.outcome).toBe("pass");
    expect(restoredPass.delegated).toBeUndefined();
  });

  test("never delegates on non-bot opener, wrong branch/base/repo, 1-parent head, unverified head, incomplete proof, or tampered non-merge commit", () => {
    const validNonMerge: LaneCommit = { oid: "1".repeat(40), messageBody: "Agent: Gemini · builder", origin: "team", parentCount: 1 };
    const nonDelegated: Array<[string, LanePullMetadata | undefined, LaneCommit[], LaneApprovalRules?]> = [
      ["human opener", botPull({ login: "floor", type: "User" }), [validNonMerge, botCommit()]],
      ["non-Bot opener type", botPull({ type: "User" }), [validNonMerge, botCommit()]],
      ["baseRef not next", botPull({ baseRef: "main" }), [validNonMerge, botCommit()]],
      ["headRef not forward-merge/vX.Y.Z", botPull({ headRef: "release/3.23.16" }), [validNonMerge, botCommit()]],
      ["fork headRepo", botPull({ headRepo: "fork/material" }), [validNonMerge, botCommit()]],
      ["outside pull flag", botPull({ outside: true }), [validNonMerge, botCommit()]],
      ["1-parent head", botPull(), [validNonMerge, botCommit({ parentCount: 1 })]],
      ["unverified 2-parent head", botPull(), [validNonMerge, botCommit({ verification: { verified: false, reason: "unsigned", signature: null } })]],
      ["human committer on 2-parent head", botPull(), [validNonMerge, botCommit({ committer: { login: "floor", type: "User" } })]],
      ["incomplete head parentCount", botPull(), [validNonMerge, botCommit({ parentCount: undefined })]],
      ["incomplete head verification", botPull(), [validNonMerge, botCommit({ verification: undefined })]],
      ["missing gateLog marker in rules", botPull(), [validNonMerge, botCommit()], { ...ORACLE_RULES, gateLog: {} }],
      ["historical snapshot without pull", undefined, [validNonMerge, botCommit({ parentCount: 2 })]],
    ];
    for (const [label, pull, commits, customRules] of nonDelegated) {
      const res = decide({ pull, commits, events: [] }, customRules ?? ORACLE_RULES);
      expect(res.delegated, label).toBeUndefined();
      expect(res.reason, label).not.toBe(LANE_DELEGATED_REASON);
      expect(res.outcome, label).not.toBe("pass");
    }

    const tampered = decide({
      pull: botPull(),
      commits: [
        { oid: "1".repeat(40), messageBody: "tampered commit without trailer", origin: "team", parentCount: 1 },
        botCommit({ parentCount: 2 }),
      ],
      events: [],
    });
    expect(tampered.outcome).toBe("refused");
    expect(tampered.delegated).toBeUndefined();

    const spoofedJson = JSON.stringify({
      ...makeRequest({
        pull: botPull({ login: "floor", type: "User" }),
        commits: [validNonMerge, botCommit()],
        events: [],
      }),
      delegated: true,
      botVerified: true,
    });
    const spoofedRes = evaluateLaneStdin(spoofedJson, REPO_RULES);
    expect(spoofedRes.delegated).toBeUndefined();
    expect(spoofedRes.reason).not.toBe(LANE_DELEGATED_REASON);
  });
});

describe("scripts/lane-decision.ts offline CLI contract", () => {
  test("emits exact material-lane-result-v1 schema with stripped env and neutral cwd", () => {
    const request = makeRequest();
    const run = runCli(JSON.stringify(request), [], {
      cwd: tmpdir(),
      env: { PATH: process.env.PATH ?? "" },
    });
    expect(run.exitCode, run.stderr).toBe(0);
    expect(run.stderr).toBe("");
    const result = JSON.parse(run.stdout) as MaterialLaneResult;
    expect(Object.keys(result).sort()).toEqual([
      "approvals",
      "authorLabs",
      "baseTip",
      "format",
      "head",
      "lane",
      "outcome",
      "pr",
      "reason",
      "required",
      "rulesRevision",
      "unknownCommits",
    ]);
    expect(result).toEqual({
      format: LANE_RESULT_FORMAT,
      rulesRevision: REPO_RULES.source.commit,
      pr: 2375,
      baseTip: BASE_TIP,
      head: HEAD,
      lane: "fast",
      outcome: "pass",
      reason: "required cross-lab approvals at the exact head",
      required: 2,
      authorLabs: ["google"],
      unknownCommits: [HEAD],
      approvals: [
        { lab: "openai", id: "1" },
        { lab: "xai", id: "2" },
      ],
    });
  });

  test("exits 0 with structured refusal on unknown or missing format and derives rulesRevision from trusted rules", () => {
    for (const format of ["material-lane-request-v2", "", undefined, 123]) {
      const payload = { ...makeRequest({}, { rulesRevision: "9".repeat(40) }), format };
      const run = runCli(JSON.stringify(payload));
      expect(run.exitCode, run.stderr).toBe(0);
      const result = JSON.parse(run.stdout) as MaterialLaneResult;
      expect(result.format).toBe(LANE_RESULT_FORMAT);
      expect(result.rulesRevision).toBe(REPO_RULES.source.commit);
      expect(result.outcome).toBe("refused");
      expect(result.approvals).toEqual([]);
    }
  });

  test("refuses a valid-format different rulesRevision and derives output rulesRevision from trusted rules", () => {
    const differentValidSha = "1".repeat(40);
    expect(differentValidSha).not.toBe(REPO_RULES.source.commit);
    for (const candidate of [
      differentValidSha,
      REPO_RULES.source.commit.toUpperCase(),
      ` ${REPO_RULES.source.commit} `,
      "arbitrary-revision",
    ]) {
      const run = runCli(JSON.stringify(makeRequest({}, { rulesRevision: candidate })));
      expect(run.exitCode, run.stderr).toBe(0);
      const result = JSON.parse(run.stdout) as MaterialLaneResult;
      expect(result.format).toBe(LANE_RESULT_FORMAT);
      expect(result.outcome).toBe("refused");
      expect(result.reason).toBe("rulesRevision does not match pinned rules");
      expect(result.rulesRevision).toBe(REPO_RULES.source.commit);
      expect(result.approvals).toEqual([]);
    }

    const badRulesResult = decideLaneRequest(makeRequest(), {
      lanes: { fast: { reviewers: 1 }, core: { reviewers: 2 } },
      labs: ORACLE_RULES.labs,
    });
    expect(badRulesResult.outcome).toBe("refused");
    expect(badRulesResult.rulesRevision).toBe("");
  });

  test("returns waiting (never pass) for missing or invalid envelope, snapshot, pull, or commit metadata fields", () => {
    const cases: Array<[string, Record<string, unknown>]> = [
      ["missing rulesRevision", { ...makeRequest(), rulesRevision: "" }],
      ["whitespace-only rulesRevision", { ...makeRequest(), rulesRevision: "   " }],
      ["non-string rulesRevision", { ...makeRequest(), rulesRevision: 42 }],
      ["zero pr", { ...makeRequest(), pr: 0 }],
      ["non-integer pr", { ...makeRequest(), pr: 1.5 }],
      ["short baseTip", { ...makeRequest(), baseTip: "abcdef1" }],
      ["non-hex baseTip", { ...makeRequest(), baseTip: "z".repeat(40) }],
      ["missing snapshot", { format: LANE_REQUEST_FORMAT, rulesRevision: REPO_RULES.source.commit, pr: 1, baseTip: BASE_TIP }],
      ["non-array commits", { ...makeRequest(), snapshot: { ...baseSnapshot, commits: "bad" } }],
      ["non-array events", { ...makeRequest(), snapshot: { ...baseSnapshot, events: null } }],
      ["malformed pull metadata", { ...makeRequest(), snapshot: { ...baseSnapshot, pull: { login: "floor" } } }],
      ["negative parentCount", { ...makeRequest(), snapshot: { ...baseSnapshot, commits: [{ ...outsideCommit, parentCount: -1 }] } }],
      ["malformed commit author", { ...makeRequest(), snapshot: { ...baseSnapshot, commits: [{ ...outsideCommit, author: { login: 123, type: "User" } }] } }],
      ["malformed commit verification", { ...makeRequest(), snapshot: { ...baseSnapshot, commits: [{ ...outsideCommit, verification: { verified: "yes", reason: "valid", signature: null } }] } }],
      ["missing event isMinimized", {
        ...makeRequest(),
        snapshot: { ...baseSnapshot, events: [{ id: "1", kind: "comment", body: first.body, authorAssociation: "MEMBER" }] },
      }],
    ];
    for (const [label, payload] of cases) {
      const result = evaluateLaneStdin(JSON.stringify(payload), REPO_RULES);
      expect(result.format, label).toBe(LANE_RESULT_FORMAT);
      expect(result.rulesRevision, label).toBe(REPO_RULES.source.commit);
      expect(result.outcome, label).toBe("waiting");
      expect(result.delegated, label).toBeUndefined();
      expect(result.reason.length, label).toBeGreaterThan(0);
    }
  });

  test("exits non-zero with empty stdout on malformed stdin, multiple JSON objects, or invalid UTF-8", () => {
    const single = JSON.stringify(makeRequest());
    for (const bad of ["", "   \n", "{not json", `${single}${single}`, `${single}\n${single}`, "[]", "null", '"hi"']) {
      const run = runCli(bad);
      expect(run.exitCode).not.toBe(0);
      expect(run.stdout).toBe("");
      expect(run.stderr).toContain("lane-decision:");
    }
    const invalidUtf8 = runCli(new Uint8Array([0xff, 0xfe, 0xfd]));
    expect(invalidUtf8.exitCode).not.toBe(0);
    expect(invalidUtf8.stdout).toBe("");
    expect(invalidUtf8.stderr).toContain("lane-decision:");
  });

  test("keeps production rules path fixed, rejects CLI overrides, and validates rules JSON including gateLog.marker", () => {
    expect(PINNED_RULES_PATH).toBe(RULES_PATH);
    expect(loadLaneRules().source.commit).toBe(REPO_RULES.source.commit);
    expect(loadLaneRules().gateLog.marker).toBe(GATE_MARKER);
    expect(() => rejectCliArgs([])).not.toThrow();
    expect(() => rejectCliArgs(["--rules", RULES_PATH])).toThrow(/rules path is fixed/);

    const dir = mkdtempSync(join(tmpdir(), "lane-decision-rules-"));
    try {
      const customPath = join(dir, "rules.json");
      writeFileSync(customPath, JSON.stringify({
        repository: "floor/material",
        source: { commit: "1".repeat(40) },
        lanes: { fast: { reviewers: 1 }, core: { reviewers: 2 } },
        labs: {
          google: { models: ["Gemini"] },
          openai: { models: ["GPT"] },
          xai: { models: ["Grok"] },
        },
        gateLog: { marker: GATE_MARKER },
      }));
      expect(loadLaneRules(customPath).source.commit).toBe("1".repeat(40));

      const badRulesPath = join(dir, "bad-rules.json");
      writeFileSync(badRulesPath, JSON.stringify({ repository: "floor/other", lanes: {}, labs: {} }));
      const missingCommitPath = join(dir, "no-commit-rules.json");
      writeFileSync(missingCommitPath, JSON.stringify({
        repository: "floor/material",
        lanes: { fast: { reviewers: 1 }, core: { reviewers: 2 } },
        labs: { google: { models: ["Gemini"] } },
        gateLog: { marker: GATE_MARKER },
      }));
      const missingMarkerPath = join(dir, "no-marker-rules.json");
      writeFileSync(missingMarkerPath, JSON.stringify({
        repository: "floor/material",
        source: { commit: "1".repeat(40) },
        lanes: { fast: { reviewers: 1 }, core: { reviewers: 2 } },
        labs: { google: { models: ["Gemini"] } },
      }));
      expect(() => parseLaneRulesJson("{bad")).toThrow(/invalid rules JSON/);
      expect(() => loadLaneRules(badRulesPath)).toThrow(/floor\/material/);
      expect(() => loadLaneRules(missingCommitPath)).toThrow(/source\.commit/);
      expect(() => loadLaneRules(missingMarkerPath)).toThrow(/gateLog\.marker/);

      for (const badArgs of [
        ["--unknown"],
        ["--rules", customPath],
        [`--rules=${customPath}`],
        [customPath],
      ]) {
        const failRun = runCli(JSON.stringify(makeRequest()), badArgs);
        expect(failRun.exitCode, badArgs.join(" ")).not.toBe(0);
        expect(failRun.stdout, badArgs.join(" ")).toBe("");
        expect(failRun.stderr, badArgs.join(" ")).toContain("rules path is fixed");
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("replays real frozen merged PR fixtures through the CLI including #2346, 3.23.12-16, #2373, #2375, and #2378", () => {
    const toRequest = (
      entry: FrozenPullRequest,
      lane: "fast" | "core",
      opts: {
        outside?: boolean;
        extraEvents?: LaneApprovalSnapshot["events"];
        maxCommentId?: number;
      } = {},
    ): MaterialLaneRequest => {
      const outside = opts.outside ?? false;
      const comments = entry.comments.filter(c => opts.maxCommentId === undefined || (c.id ?? 0) <= opts.maxCommentId);
      const events = [
        ...comments.map(c => ({
          at: c.created_at ?? "",
          item: {
            id: String(c.id ?? ""),
            kind: "comment" as const,
            body: c.body ?? "",
            authorAssociation: c.author_association ?? "NONE",
            isMinimized: Boolean(c.isMinimized),
          },
        })),
        ...entry.reviews.map(r => ({
          at: r.submitted_at ?? "",
          item: {
            id: String(r.id ?? ""),
            kind: "review" as const,
            state: r.state ?? "",
            commitOid: r.commit_id ?? "",
            body: r.body ?? "",
            authorAssociation: r.author_association ?? "NONE",
            isMinimized: Boolean(r.isMinimized),
          },
        })),
      ]
        .sort((a, b) => a.at.localeCompare(b.at))
        .map(x => x.item);

      return {
        format: LANE_REQUEST_FORMAT,
        rulesRevision: REPO_RULES.source.commit,
        pr: entry.number,
        baseTip: entry.pull.base.sha,
        snapshot: {
          repository: "floor/material",
          head: entry.pull.head.sha,
          lane,
          complete: true,
          body: entry.pull.body ?? "",
          pull: {
            login: entry.pull.user?.login ?? "",
            type: entry.pull.user?.type ?? "",
            headRepo: entry.pull.head.repo?.full_name ?? "",
            headRef: entry.pull.head.ref ?? "",
            baseRef: entry.pull.base.ref ?? "",
            outside,
          },
          commits: entry.commits.map(c => ({
            oid: c.sha,
            messageBody: c.commit.message ?? "",
            origin: outside ? ("verified-outside" as const) : ("team" as const),
            parentCount: c.parents?.length ?? 1,
            author: c.author ? { login: c.author.login ?? "", type: c.author.type ?? "" } : null,
            committer: c.committer ? { login: c.committer.login ?? "", type: c.committer.type ?? "" } : null,
            verification: c.commit.verification
              ? {
                  verified: Boolean(c.commit.verification.verified),
                  reason: c.commit.verification.reason ?? "",
                  signature: c.commit.verification.signature ?? null,
                }
              : null,
          })),
          events: [...events, ...(opts.extraEvents ?? [])],
        },
      };
    };

    const byNumber = new Map(FROZEN.entries.map(entry => [entry.number, entry]));

    // PR #2346: excludes ONLY google + openai from non-merge commits (never PR opener anthropic).
    const res2346 = JSON.parse(runCli(JSON.stringify(toRequest(byNumber.get(2346)!, "fast"))).stdout) as MaterialLaneResult;
    expect(res2346).toMatchObject({
      format: LANE_RESULT_FORMAT,
      pr: 2346,
      lane: "fast",
      outcome: "pass",
      required: 1,
      authorLabs: ["google", "openai"],
      unknownCommits: [],
      approvals: [{ lab: "deepseek", id: "8126984758" }],
    });

    // PR #2370 (3.23.16) and #2347 (3.23.15): pass with unsigned/non-terminal PR body notice only.
    const res2370 = JSON.parse(runCli(JSON.stringify(toRequest(byNumber.get(2370)!, "core"))).stdout) as MaterialLaneResult;
    expect(res2370).toMatchObject({
      pr: 2370,
      outcome: "pass",
      authorLabs: ["openai"],
      approvals: [
        { lab: "xai", id: "8144700755" },
        { lab: "zhipu", id: "8144756901" },
      ],
      notices: ["PR body has no valid terminal Agent signature"],
    });
    const res2347 = JSON.parse(runCli(JSON.stringify(toRequest(byNumber.get(2347)!, "core"))).stdout) as MaterialLaneResult;
    expect(res2347).toMatchObject({
      pr: 2347,
      outcome: "pass",
      authorLabs: ["google", "openai"],
      approvals: [
        { lab: "deepseek", id: "8129815493" },
        { lab: "xai", id: "8129832500" },
      ],
      notices: ["PR body has no valid terminal Agent signature"],
    });

    // PR #2342 (3.23.14) and #2353 (3.23.16 integration): 3-part effort trailers + merge commit lines -> pass.
    const res2342 = JSON.parse(runCli(JSON.stringify(toRequest(byNumber.get(2342)!, "core"))).stdout) as MaterialLaneResult;
    expect(res2342).toMatchObject({
      pr: 2342,
      outcome: "pass",
      approvals: [
        { lab: "google", id: "8122948272" },
        { lab: "xai", id: "8123133408" },
      ],
    });
    const res2353 = JSON.parse(runCli(JSON.stringify(toRequest(byNumber.get(2353)!, "core"))).stdout) as MaterialLaneResult;
    expect(res2353).toMatchObject({
      pr: 2353,
      outcome: "pass",
      approvals: [
        { lab: "xai", id: "8139970170" },
        { lab: "zhipu", id: "8143801638" },
      ],
    });

    // PR #2323 (3.23.12) and #2325 (3.23.13): tester role excluded -> waiting 1/2.
    for (const prNum of [2323, 2325]) {
      const res = JSON.parse(runCli(JSON.stringify(toRequest(byNumber.get(prNum)!, "core"))).stdout) as MaterialLaneResult;
      expect(res.outcome, `#${prNum}`).toBe("waiting");
      expect(res.approvals.map(a => a.lab), `#${prNum}`).toEqual(["xai"]);
    }

    // Frozen outside PRs #2375 and #2378: Agent line lab unknown, recognized OpenAI mention
    // excluded from signing, waiting for 2 distinct labs.
    for (const prNum of [2375, 2378]) {
      const res = JSON.parse(
        runCli(JSON.stringify(toRequest(byNumber.get(prNum)!, "fast", { outside: true }))).stdout,
      ) as MaterialLaneResult;
      expect(res.outcome, `#${prNum}`).toBe("waiting");
      expect(res.required, `#${prNum}`).toBe(2);
      expect(res.authorLabs, `#${prNum}`).toEqual(["openai"]);
      expect(res.unknownCommits, `#${prNum}`).toEqual([byNumber.get(prNum)!.pull.head.sha]);
    }

    // PR #2373 (bot forward-merge v3.23.16 -> next): delegated without gate log; restored with trusted human gate log.
    const pr2373 = byNumber.get(2373)!;
    const res2373Delegated = JSON.parse(runCli(JSON.stringify(toRequest(pr2373, "fast"))).stdout) as MaterialLaneResult;
    expect(res2373Delegated).toMatchObject({
      pr: 2373,
      outcome: "waiting",
      delegated: true,
      reason: LANE_DELEGATED_REASON,
      authorLabs: ["openai", "deepseek"],
      approvals: [],
    });
    const res2373Restored = JSON.parse(
      runCli(
        JSON.stringify(
          toRequest(pr2373, "fast", {
            extraEvents: [
              {
                id: "human-gate",
                kind: "comment",
                authorAssociation: "OWNER",
                isMinimized: false,
                body: `${GATE_MARKER}\nGate log v1\nHead: ${pr2373.pull.head.sha}\n\n**Agent:** GPT Sol 6.2 · builder`,
              },
              {
                id: "human-approve",
                kind: "comment",
                authorAssociation: "OWNER",
                isMinimized: false,
                body: `Approve at ${pr2373.pull.head.sha}\n\n**Agent:** Grok 4.7 · reviewer`,
              },
            ],
          }),
        ),
      ).stdout,
    ) as MaterialLaneResult;
    expect(res2373Restored.outcome).toBe("pass");
    expect(res2373Restored.delegated).toBeUndefined();
    expect(res2373Restored.approvals).toEqual([{ lab: "xai", id: "human-approve" }]);

    // PR #2259 (core): waits before the second reviewer.
    const pr2259 = byNumber.get(2259)!;
    const res2259Wait = JSON.parse(
      runCli(JSON.stringify(toRequest(pr2259, "core", { maxCommentId: 8075430143 }))).stdout,
    ) as MaterialLaneResult;
    expect(res2259Wait).toMatchObject({
      pr: 2259,
      outcome: "waiting",
      required: 2,
      approvals: [{ lab: "mistral", id: "8075430143" }],
    });
  });
});

describe("adjacent terminal reviewer signature compatibility", () => {
  test("replays all seven release-signature-parity.json cases (all 15 adjacent two-line comments) through both engine and CLI", () => {
    expect(RELEASE_SIGNATURE_PARITY).toHaveLength(7);
    expect(RELEASE_SIGNATURE_PARITY.reduce((sum, entry) => sum + entry.comments.length, 0)).toBe(15);

    for (const entry of RELEASE_SIGNATURE_PARITY) {
      const authorModels = entry.authors.map(lab => REPO_RULES.labs[lab]!.models[0]!);
      const commits = authorModels.map((model, index) => ({
        oid: index === authorModels.length - 1 ? entry.head : String(index + 1).padStart(40, "0"),
        messageBody: `fix: source change\n\nAgent: ${model} · builder`,
        origin: "team" as const,
      }));
      const snapshot: LaneApprovalSnapshot = {
        repository: "floor/material",
        head: entry.head,
        lane: entry.lane,
        complete: true,
        body: `**Agent:** ${authorModels[0]} · builder`,
        commits,
        events: entry.comments.map(comment => ({
          id: comment.source,
          kind: "comment" as const,
          body: comment.body,
          authorAssociation: comment.author_association,
          isMinimized: comment.isMinimized,
        })),
      };

      const direct = decideLaneApprovals(snapshot, REPO_RULES);
      expect(direct.approvals.map(a => a.lab).sort(), `#${entry.number} ${entry.name}`).toEqual(
        entry.expected.slice().sort(),
      );
      expect(direct.outcome, `#${entry.number} ${entry.name}`).toBe(entry.ready ? "pass" : "waiting");

      const req: MaterialLaneRequest = {
        format: LANE_REQUEST_FORMAT,
        rulesRevision: REPO_RULES.source.commit,
        pr: entry.number,
        baseTip: BASE_TIP,
        snapshot,
      };
      const run = runCli(JSON.stringify(req));
      expect(run.exitCode, `${entry.name}: ${run.stderr}`).toBe(0);
      const cliResult = JSON.parse(run.stdout) as MaterialLaneResult;
      expect(cliResult.format).toBe(LANE_RESULT_FORMAT);
      expect(cliResult.rulesRevision).toBe(REPO_RULES.source.commit);
      expect(cliResult.approvals.map(a => a.lab).sort(), `CLI #${entry.number} ${entry.name}`).toEqual(
        entry.expected.slice().sort(),
      );
      expect(cliResult.outcome, `CLI #${entry.number} ${entry.name}`).toBe(entry.ready ? "pass" : "waiting");
    }
  });

  test("accepts compact two-line approvals with bold or plain terminal reviewer signature and preserves context/formal review checks", () => {
    const line = `Approve at ${HEAD}`;
    for (const body of [
      `${line}\n**Agent:** Grok 4.7 · reviewer`,
      `${line}\n**Agent:** Grok 4.7 · xhigh · reviewer`,
      `${line}\nAgent: Grok 4.7 · reviewer`,
      `${line}\r\n**Agent:** Grok 4.7 · reviewer\r\n`,
      `Approve at \`${HEAD.toUpperCase()}\`.\n**Agent:** Grok 4.7 · reviewer`,
      `> quoted output\n\n${line}\n**Agent:** Grok 4.7 · reviewer`,
      `~~~log\nnot approved\n~~~\n\n${line}\n**Agent:** Grok 4.7 · reviewer`,
    ]) {
      expect(decide({ events: [first, { ...second, body }] }).outcome, body).toBe("pass");
    }
    const adjacentReview = review({ ...second, body: `${line}\n**Agent:** Grok 4.7 · reviewer` }, "APPROVED");
    expect(decide({ events: [first, adjacentReview] }).outcome).toBe("pass");
  });

  test("rejects continuation prose, trailing lines, quoted/fenced approvals, contradictory or stale signs, and non-reviewer roles", () => {
    const line = `Approve at ${HEAD}`;
    const sign = "**Agent:** Grok · reviewer";
    const stale = "c".repeat(40);
    for (const body of [
      `${line}\nis not ready yet\n${sign}`,
      `${line}\nis not ready yet\n\n${sign}`,
      `${line}\n${sign}\ntrailing prose`,
      `${line} extra words\n${sign}`,
      `Example only:\n${line}\n${sign}`,
      `> ${line}\n${sign}`,
      `> ${line}\n> ${sign}`,
      `> quoted context\n${line}\n${sign}`,
      `~~~\n${line}\n${sign}\n~~~`,
      `\`\`\`ts\n${line}\n${sign}\n\`\`\``,
      `\`\`\`\n${line}\n\`\`\`\n${sign}`,
      `~~~~\n~~~\n${line}\n${sign}`,
      `~~~~\n~~~\n\n${line}\n${sign}`,
      `${line}\n~~~\n${sign}`,
      `${line}\n    ${sign}`,
      `${line}\n    Agent: Grok 4.7 · reviewer`,
      `${line}\n\t${sign}`,
      `${line}\n${sign}\n${sign}`,
      `${line}\n${sign}\n\n${sign}`,
      `Earlier note\n**Agent:** Claude · reviewer\n\n${line}\n${sign}`,
      `Do not merge\n\n${line}\n${sign}`,
      `Not approved\n\n${line}\n${sign}`,
      `Changes requested\n\n${line}\n${sign}`,
      `<!-- comment\n${line}\n${sign}`,
      `<pre>\n${line}\n${sign}`,
      `Approve at ${stale}\n${sign}`,
      `Approve at ${stale}\n\n${line}\n${sign}`,
      `${line}\n\n${line}\n${sign}`,
      `${line}\n**Agent:** Grok · tester`,
      `${line}\n**Agent:** Grok · orchestrator`,
      `${line}\n**Agent:** Grok · builder`,
      `${line}\n**Agent:** Grok · Reviewer`,
      `${line}\n**Agent:** Grok · low · reviewer`,
      `${line}\n**Agent:** Grok · builder · reviewer`,
      `${line}\n**Agent:** GrokFoo · reviewer`,
    ]) {
      expect(decide({ events: [first, { ...second, body }] }).outcome, body).toBe("waiting");
    }
  });

  test("preserves trust, visibility, author-exclusion, and ordered withdrawal checks on adjacent two-line approvals", () => {
    const adjacent = { ...second, body: `Approve at ${HEAD}\n**Agent:** Grok · reviewer` };
    expect(decide({ events: [first, { ...adjacent, authorAssociation: "CONTRIBUTOR" }] }).outcome).toBe("waiting");
    expect(decide({ events: [first, { ...adjacent, isMinimized: true }] }).outcome).toBe("waiting");
    expect(
      decide({ events: [first, { ...adjacent, body: `Approve at ${HEAD}\n**Agent:** Gemini · reviewer` }] }).outcome,
    ).toBe("waiting");

    for (const state of ["CHANGES_REQUESTED", "DISMISSED"]) {
      expect(
        decide({
          events: [first, adjacent, review({ ...second, id: "u1", body: "Needs work" }, state)],
        }),
      ).toMatchObject({ outcome: "waiting", reason: "cannot attribute review withdrawal" });
    }

    const changeReq = review(approval("c1", "Grok"), "CHANGES_REQUESTED");
    expect(decide({ events: [first, adjacent, changeReq] })).toMatchObject({
      outcome: "waiting",
      reason: "changes requested at the exact head",
    });
    expect(decide({ events: [first, adjacent, changeReq, { ...adjacent, id: "c2" }] })).toMatchObject({
      outcome: "waiting",
      reason: "changes requested at the exact head",
    });
    expect(decide({ events: [first, adjacent, changeReq, review({ ...adjacent, id: "c3" }, "APPROVED")] }).outcome).toBe(
      "pass",
    );

    const dismissed = review(approval("d1", "Grok"), "DISMISSED");
    expect(decide({ events: [first, adjacent, dismissed] }).outcome).toBe("waiting");
    expect(decide({ events: [first, adjacent, dismissed, { ...adjacent, id: "d2" }] }).outcome).toBe("pass");
    expect(
      decide({ events: [first, review(adjacent, "APPROVED"), dismissed, review({ ...adjacent, id: "d3" }, "APPROVED")] })
        .outcome,
    ).toBe("pass");

    expect(decide({ events: [first, review(adjacent, "APPROVED", "c".repeat(40))] }).outcome).toBe("waiting");
  });
});


describe("outside real commits, recognised labs and merge commits", () => {
  test("recognised labs in contributor Agent or Co-authored lines cannot sign and two others are needed on fast", () => {
    const cases = [
      {
        name: "#2378 OpenAI GPT line",
        messageBody: "fix(divider): preserve the line\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: OpenAI GPT (version not exposed) · effort not exposed · contributor",
        blockedModel: "OpenAI GPT (version not exposed)",
        otherModel: "Claude Opus 5.5",
        blockedLab: "openai",
      },
      {
        name: "#2399 Codex GPT line",
        messageBody: "fix(elements): preserve focus\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: Codex GPT-6 · unspecified · contributor",
        blockedModel: "GPT-6",
        otherModel: "Claude Opus 5.5",
        blockedLab: "openai",
      },
      {
        name: "#2416 Co-authored-by Claude line",
        messageBody: "fix(button): remove aria-label\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>",
        blockedModel: "Claude Opus 5.6",
        otherModel: "Gemini Neon 4",
        blockedLab: "anthropic",
      },
      {
        name: "#2403 Codex outside contributor role",
        messageBody: "fix: contributor change\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: Codex GPT-6 · unspecified · outside contributor",
        blockedModel: "GPT-6",
        otherModel: "Claude Opus 5.5",
        blockedLab: "openai",
      },
      {
        name: "#2386 GPT-6 three-part contributor line",
        messageBody: "fix: contributor change\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: GPT-6 · effort not exposed · contributor",
        blockedModel: "GPT-6",
        otherModel: "Claude Opus 5.5",
        blockedLab: "openai",
      },
    ];
    for (const entry of cases) {
      const contributor: LaneCommit = {
        oid: HEAD,
        messageBody: entry.messageBody,
        origin: "verified-outside",
        parentCount: 1,
        author: { login: "contributor", type: "User" },
        committer: { login: "contributor", type: "User" },
      };
      const snapshot: LaneApprovalSnapshot = {
        ...baseSnapshot,
        commits: [teamGeminiCommit, contributor],
        events: [
          approval("30", entry.blockedModel),
          approval("31", entry.otherModel),
        ],
      };
      const blocked = decideLaneApprovals(snapshot, REPO_RULES);
      expect(blocked.authorLabs, entry.name).toContain(entry.blockedLab);
      expect(blocked.outcome, `${entry.name} blocked signer`).toBe("waiting");
      expect(blocked.approvals.map(item => item.lab), entry.name).not.toContain(entry.blockedLab);
      expect(blocked.required, entry.name).toBe(2);

      const otherLabs: Record<string, string> = entry.blockedLab === "anthropic"
        ? { first: "Grok 4.7", second: "GPT-6" }
        : { first: "Grok 4.7", second: "Claude Opus 5.5" };
      const allowed = decideLaneApprovals({
        ...snapshot,
        events: [approval("32", otherLabs.first), approval("33", otherLabs.second)],
      }, REPO_RULES);
      expect(allowed.outcome, `${entry.name}: ${allowed.reason}`).toBe("pass");
      expect(allowed.required).toBe(2);
    }
  });

  test("team merge commits need an Agent line and count their lab; outside merge commits follow the outside rule", () => {
    const mergeWithLine: LaneCommit = {
      oid: HEAD,
      messageBody: "Merge next\n\nAgent: DeepSeek V4.1 Flash · operator",
      origin: "team",
      parentCount: 2,
    };
    const selfSign = decideLaneApprovals({
      ...baseSnapshot,
      commits: [teamGeminiCommit, mergeWithLine],
      events: [approval("40", "DeepSeek V4.1 Flash")],
    }, REPO_RULES);
    expect(selfSign.authorLabs).toContain("deepseek");
    expect(selfSign.outcome).toBe("waiting");

    const mergeWithoutLine: LaneCommit = {
      oid: HEAD,
      messageBody: "Merge branch 'next' into feature",
      origin: "team",
      parentCount: 2,
    };
    expect(decideLaneApprovals({
      ...baseSnapshot,
      commits: [teamGeminiCommit, mergeWithoutLine],
      events: [first, second],
    }, REPO_RULES).outcome).toBe("refused");

    const outsideMerge: LaneCommit = {
      oid: HEAD,
      messageBody: "Merge branch 'next' into contributor",
      origin: "verified-outside",
      parentCount: 2,
    };
    const outsideResult = decideLaneApprovals({
      ...baseSnapshot,
      commits: [teamGeminiCommit, outsideMerge],
      events: [approval("41", "Grok 4.7"), approval("42", "Claude Opus 5.5")],
    }, REPO_RULES);
    expect(outsideResult.outcome, outsideResult.reason).toBe("pass");
    expect(outsideResult.required).toBe(2);
  });

  test("internal fast PR with one signed commit and an unsigned two-parent merge commit is refused even with two eligible signs", () => {
    const signedOurCommit: LaneCommit = {
      oid: "f".repeat(40),
      messageBody: "fix: our signed change\n\nAgent: Gemini · builder",
      origin: "team",
      parentCount: 1,
    };
    const unsignedOurMerge: LaneCommit = {
      oid: HEAD,
      messageBody: "Merge branch 'next' into feature",
      origin: "team",
      parentCount: 2,
    };
    const result = decideLaneApprovals({
      ...baseSnapshot,
      lane: "fast",
      commits: [signedOurCommit, unsignedOurMerge],
      events: [approval("70", "Grok 4.7"), approval("71", "Claude Opus 5.5")],
    }, REPO_RULES);
    expect(result.outcome).toBe("refused");
    expect(result.reason).toBe("a PR or commit signature has no recognized author lab");
    expect(result.approvals).toEqual([]);
  });

  test("a copied team commit with outside GitHub identities is neither ours signed nor outside", () => {
    const copied: LaneCommit = {
      oid: HEAD,
      messageBody: "chore(train): merge bottom sheet motion fix (#2292, caa442c00)\n\nAgent: DeepSeek V4.1 Flash · operator",
      origin: "team",
      parentCount: 1,
      author: { login: "jay23606", type: "User" },
      committer: { login: "jay23606", type: "User" },
    };
    const result = decideLaneApprovals({
      ...baseSnapshot,
      commits: [copied],
      events: [second, approval("72", "Claude Opus 5.5")],
    }, REPO_RULES);
    expect(result.outcome).toBe("refused");
    expect(result.reason).toBe("team commit has no team GitHub identity");
    expect(result.authorLabs).toEqual([]);
  });

  test("pull metadata number, baseRepo, headOid and GitHub author login are checked", () => {
    const pullBase: LanePullMetadata = {
      number: 2375,
      login: "alice-contributor",
      type: "User",
      baseRepo: "floor/material",
      headRepo: "alice-contributor/material",
      headRef: "fix/outside",
      baseRef: "next",
      headOid: HEAD,
      outside: true,
    };
    const contributor: LaneCommit = {
      oid: HEAD,
      messageBody: UNKNOWN_OUTSIDE_TRAILER,
      origin: "verified-outside",
      parentCount: 1,
      author: { login: "alice-contributor", type: "User" },
      committer: { login: "alice-contributor", type: "User" },
    };
    const valid = decide({
      commits: [contributor],
      pull: pullBase,
      events: [approval("80", "GPT"), approval("81", "Grok")],
    }, REPO_RULES);
    expect(valid.outcome, valid.reason).toBe("pass");
    expect(valid.required).toBe(2);
    const parsedValid = decideLaneRequest(makeRequest({
      commits: [contributor],
      pull: pullBase,
      events: [approval("80", "GPT"), approval("81", "Grok")],
    }, { pr: 2375 }), REPO_RULES);
    expect(parsedValid.outcome, parsedValid.reason).toBe("pass");

    const numberMismatch = decideLaneRequest(makeRequest({
      commits: [contributor],
      pull: pullBase,
      events: [approval("80", "GPT"), approval("81", "Grok")],
    }, { pr: 2376 }), REPO_RULES);
    expect(numberMismatch.outcome).toBe("refused");
    expect(numberMismatch.reason).toBe("pull number does not match request");

    expect(decide({
      commits: [contributor],
      pull: { ...pullBase, baseRepo: "alice-contributor/material" },
      events: [approval("80", "GPT"), approval("81", "Grok")],
    }, REPO_RULES).outcome).toBe("refused");

    expect(decide({
      commits: [contributor],
      pull: { ...pullBase, headOid: "c".repeat(40) },
      events: [approval("80", "GPT"), approval("81", "Grok")],
    }, REPO_RULES).outcome).toBe("waiting");

    const authorMismatch = decide({
      commits: [{ ...contributor, author: { login: "someone-else", type: "User" } }],
      pull: pullBase,
      events: [approval("80", "GPT"), approval("81", "Grok")],
    }, REPO_RULES);
    expect(authorMismatch.outcome).toBe("refused");
    expect(decide({
      commits: [{ ...contributor, author: null }],
      pull: pullBase,
      events: [approval("80", "GPT"), approval("81", "Grok")],
    }, REPO_RULES).outcome).toBe("waiting");

    for (const badPull of [
      { ...pullBase, number: 0 },
      { ...pullBase, baseRepo: " " },
      { ...pullBase, headOid: "short" },
      { ...pullBase, headOid: undefined },
    ]) {
      expect(decide({
        commits: [contributor],
        pull: badPull,
        events: [approval("80", "GPT"), approval("81", "Grok")],
      }, REPO_RULES).outcome).toBe("waiting");
    }
  });

  test("snapshot.carriesOutside keeps two labs on fast even when all commits look like ours", () => {
    const ownCommit: LaneCommit = {
      oid: HEAD,
      messageBody: "fix: our own signed change\n\nAgent: Gemini · builder",
      origin: "team",
      parentCount: 1,
    };
    const one = decideLaneApprovals({
      ...baseSnapshot,
      commits: [ownCommit],
      events: [second],
    }, REPO_RULES);
    expect(one.outcome, one.reason).toBe("pass");
    expect(one.required).toBe(1);

    const carriedOne = decideLaneApprovals({
      ...baseSnapshot,
      commits: [ownCommit],
      events: [second],
      carriesOutside: true,
    }, REPO_RULES);
    expect(carriedOne.outcome).toBe("waiting");
    expect(carriedOne.required).toBe(2);

    const carriedTwo = decideLaneApprovals({
      ...baseSnapshot,
      commits: [ownCommit],
      events: [second, approval("90", "Claude Opus 5.5")],
      carriesOutside: true,
    }, REPO_RULES);
    expect(carriedTwo.outcome, carriedTwo.reason).toBe("pass");
    expect(carriedTwo.required).toBe(2);

    const request = decideLaneRequest(makeRequest({
      commits: [ownCommit],
      events: [second],
      carriesOutside: true,
    }), REPO_RULES);
    expect(request.outcome).toBe("waiting");
    expect(request.required).toBe(2);

    const badFlag = evaluateLaneStdin(JSON.stringify(makeRequest({
      commits: [ownCommit],
      events: [second],
      carriesOutside: "yes" as unknown as boolean,
    })), REPO_RULES);
    expect(badFlag.outcome).toBe("waiting");
  });
});
