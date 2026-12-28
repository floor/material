import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  APPROVAL_RESULT_FORMAT,
  APPROVAL_SNAPSHOT_FORMAT,
  decide,
  decideLane,
  decidePublish,
  detectLab,
  verifyCrossLabSign,
  type LaneSnapshot,
  type MergeEvidenceRules,
  type PublishSnapshot,
} from "../../scripts/approval-rules";
import { verifyEvidence } from "../../scripts/merge-evidence";
import { replayInput, type FrozenPullRequest } from "./fixtures/approval-rules/replay";

const root = resolve(import.meta.dir, "../..");
const rules = JSON.parse(readFileSync(resolve(root, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const frozen = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(readFileSync(resolve(root, "test/scripts/fixtures/approval-rules/merged-prs.json.gz"))))) as {
  format: string;
  entries: FrozenPullRequest[];
};
const baseline = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/approval-rules/merged-prs-expected.json"), "utf8")) as {
  format: string;
  results: { number: number; result: unknown }[];
};
const parity = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/merge-evidence/release-signature-parity.json"), "utf8")) as {
  number: number;
  name: string;
  head: string;
  expected: string[];
  comments: LaneSnapshot["comments"];
}[];
const reviewLabs = JSON.parse(readFileSync(resolve(root, "test/fixtures/review-labs.json"), "utf8")) as {
  number: number;
  head: string;
  trailer: string;
  comments: { id: number; body: string | null; user: { login: string } | null }[];
}[];

const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
  }
  return value;
};

describe("approval rules", () => {
  test("frozen last-60 merged PR inputs replay to the same decision as the pre-move reader", async () => {
    expect(frozen.format).toBe("approval-rules-frozen-prs-v1");
    expect(frozen.entries).toHaveLength(60);
    expect(baseline.results).toHaveLength(60);
    const expectedByNumber = new Map(baseline.results.map(item => [item.number, item.result]));
    for (const entry of frozen.entries) {
      const result = await verifyEvidence(replayInput(entry, rules));
      expect(result, `PR #${entry.number} decision`).toEqual(expectedByNumber.get(entry.number));
    }
  });

  test("frozen inputs contain no e-mail addresses", () => {
    const text = JSON.stringify(frozen);
    expect(text).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  });

  test("decide is pure, versioned, and returns stable reason codes and counted sign IDs", () => {
    const comment = {
      id: 123456,
      user: { login: "floor", type: "User" },
      author_association: "OWNER",
      created_at: "2026-12-28T08:46:12Z",
      body: `Approve at ${"a".repeat(40)}\n\n**Agent:** Grok 4.7 · reviewer`,
    };
    const snapshot: LaneSnapshot = deepFreeze({
      format: APPROVAL_SNAPSHOT_FORMAT,
      rulesRevision: rules.source.commit,
      head: "a".repeat(40),
      comments: [comment],
      reviews: [],
    });
    const before = JSON.stringify(snapshot);
    const lane = decide("lane", snapshot, rules);
    expect(lane.format).toBe(APPROVAL_RESULT_FORMAT);
    expect(lane.profile).toBe("lane");
    expect(lane.rulesRevision).toBe(rules.source.commit);
    expect(lane.reviewerLabs).toEqual(["xai"]);
    expect(lane.countedSigns).toEqual({ xai: [123456] });
    expect(lane.ok).toBe(true);
    expect(lane.reasons.every(reason => typeof reason.code === "string" && reason.kind !== undefined)).toBe(true);
    expect(JSON.stringify(snapshot)).toBe(before);
  });

  test("lane role parsing matches every recorded lane case", () => {
    for (const decision of parity) {
      const groups = decision.expected.slice().sort();
      const result = decideLane({
        format: APPROVAL_SNAPSHOT_FORMAT,
        rulesRevision: rules.source.commit,
        head: decision.head,
        comments: decision.comments,
        reviews: [],
      }, rules);
      expect(result.reviewerLabs, `#${decision.number} ${decision.name}`).toEqual(groups);
    }
  });

  test("publish decision matches verifyCrossLabSign for every recorded release-labs approval", () => {
    for (const record of reviewLabs) {
      const authorLabs = detectLab(/^Agent:\s*([^·]+?)\s*·/.exec(record.trailer)?.[1] ?? "");
      expect(authorLabs, `#${record.number} author lab`).not.toBeNull();
      const comments = deepFreeze(record.comments.map(comment => ({ ...comment })));
      const snapshot: PublishSnapshot = deepFreeze({
        format: APPROVAL_SNAPSHOT_FORMAT,
        rulesRevision: rules.source.commit,
        head: record.head,
        comments,
        authorLabs: authorLabs!,
        teamLogins: ["floor"],
      });
      const expected = verifyCrossLabSign(record.comments, record.head, authorLabs!, ["floor"]);
      const actual = decidePublish(snapshot, rules);
      expect(actual.publishSign?.ok, `#${record.number}`).toBe(expected.ok);
      if (!expected.ok && actual.publishSign?.ok === false) expect(actual.publishSign.reason).toBe(expected.reason);
      if (expected.ok) expect(actual.publishSign?.commentId).toBe(expected.commentId);
    }
  });
});
