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
  test("frozen last-60 merged PR inputs replay to the same decision as the pre-move reader, except the two outside unknown-lab cases the rule explains", async () => {
    expect(frozen.format).toBe("approval-rules-frozen-prs-v1");
    expect(frozen.entries).toHaveLength(62);
    expect(baseline.results).toHaveLength(62);
    const expectedByNumber = new Map(baseline.results.map(item => [item.number, item.result]));
    // The two real outside-contributor cases added for the unknown-lab rule:
    // the old reader refused the unrecognized Agent trailer; the new rule only
    // records it as lab unknown and does not refuse the line. The frozen replay
    // has no headRuns, so the outside CI wait remains.
    const unknownLabCases = new Map([
      [2375, 'commit 1a1fb5c1ec54 has unrecognized Agent trailer "OpenAI GPT (version not exposed) · effort not exposed"'],
      [2378, 'commit 8979d174540e has unrecognized Agent trailer "OpenAI GPT (version not exposed) · effort not exposed"'],
    ]);
    for (const entry of frozen.entries) {
      const result = await verifyEvidence(replayInput(entry, rules));
      const expected = expectedByNumber.get(entry.number) as Record<string, unknown>;
      const explainedRefusal = unknownLabCases.get(entry.number);
      if (!explainedRefusal) {
        expect(result, `PR #${entry.number} decision`).toEqual(expected);
        continue;
      }
      expect(result.refused, `PR #${entry.number} refused`).toEqual([]);
      expect(result.pending, `PR #${entry.number} pending`).toBe(true);
      expect((result.notes ?? []).join("\n"), `PR #${entry.number} notes`).toContain("lab unknown");
      expect(result.missing, `PR #${entry.number} missing`).toEqual(expected.missing);
      const actualRest = { ...(result as unknown as Record<string, unknown>) };
      delete actualRest.refused;
      delete actualRest.pending;
      delete actualRest.gaps;
      delete actualRest.notes;
      const expectedRest = { ...expected };
      delete expectedRest.refused;
      delete expectedRest.pending;
      delete expectedRest.gaps;
      expect(actualRest, `PR #${entry.number} unchanged fields`).toEqual(expectedRest);
      expect(expected.refused, `PR #${entry.number} old refusal`).toEqual([explainedRefusal]);
    }
  });

  test("frozen outside-contributor cases are lab unknown and wait for two distinct lab approvals in the lane", () => {
    for (const number of [2375, 2378]) {
      const entry = frozen.entries.find(candidate => candidate.number === number);
      expect(entry, `PR #${number}`).toBeDefined();
      const decision = decideLane({
        format: APPROVAL_SNAPSHOT_FORMAT,
        rulesRevision: rules.source.commit,
        head: entry!.pull.head.sha,
        comments: entry!.comments,
        reviews: entry!.reviews,
        pull: entry!.pull,
        commits: entry!.commits,
      }, rules);
      expect(decision.refused, `PR #${number} refused`).toEqual([]);
      expect(decision.pending, `PR #${number} pending`).toBe(true);
      expect((decision.notes ?? []).join("\n"), `PR #${number} notes`).toContain("lab unknown");
      expect(decision.missing.join("\n"), `PR #${number} missing`).toContain("need 2 distinct lab(s)");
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

  describe("lane outside-contributor unknown-lab rule", () => {
    const head = "b".repeat(40);
    const outsidePull = {
      number: 2375,
      state: "open",
      draft: false,
      author_association: "FIRST_TIME_CONTRIBUTOR",
      updated_at: "2026-12-28T00:00:00Z",
      base: { ref: "next", sha: "0".repeat(40) },
      head: { sha: head, ref: "fix/typo", repo: { full_name: "alice-contributor/material", fork: true } },
      user: { login: "alice-contributor", type: "User" },
      body: "fix: typo",
    };
    const commit = (message: string, author = "alice-contributor") => ({
      sha: "7".repeat(40),
      parents: [{ sha: "0".repeat(40) }],
      author: { login: author },
      committer: { login: author },
      commit: { message },
    });
    const sign = (id: number, model: string, at: string) => ({
      id,
      user: { login: "floor", type: "User" },
      author_association: "OWNER",
      created_at: at,
      body: `Approve at ${head}\n\n**Agent:** ${model} · reviewer`,
    });
    const gemini = sign(1, "Gemini Neon 4", "2026-12-28T01:00:00Z");
    const gemini2 = sign(2, "Gemini Pro 3", "2026-12-28T01:01:00Z");
    const grok = sign(3, "Grok 4.7", "2026-12-28T01:02:00Z");
    const snapshot = (commits: ReturnType<typeof commit>[], comments: LaneSnapshot["comments"] = []) => ({
      format: APPROVAL_SNAPSHOT_FORMAT,
      rulesRevision: rules.source.commit,
      head,
      comments,
      reviews: [],
      pull: outsidePull,
      commits,
    });

    for (const [label, message] of [
      ["unknown line", "fix: typo\n\nAgent: Acme Local Model 1 · contributor"],
      ["no line", "fix: typo"],
    ] as const) {
      test(`lane: outside contributor ${label} is lab unknown and needs two different labs`, () => {
        const noApproval = decideLane(snapshot([commit(message)]), rules);
        expect(noApproval.ok).toBe(false);
        expect(noApproval.refused).toEqual([]);
        expect(noApproval.missing.length).toBeGreaterThan(0);
        const oneApproval = decideLane(snapshot([commit(message)], [gemini]), rules);
        expect(oneApproval.ok).toBe(false);
        expect(oneApproval.refused).toEqual([]);
        const twoOfOneLab = decideLane(snapshot([commit(message)], [gemini, gemini2]), rules);
        expect(twoOfOneLab.ok).toBe(false);
        expect(twoOfOneLab.refused).toEqual([]);
        expect(twoOfOneLab.reviewerLabs).toEqual(["google"]);
        const twoOfTwoLabs = decideLane(snapshot([commit(message)], [gemini, grok]), rules);
        expect(twoOfTwoLabs.ok, twoOfTwoLabs.gaps.join("\n")).toBe(true);
        expect(twoOfTwoLabs.reviewerLabs).toEqual(["google", "xai"]);
        if (label === "unknown line") expect(noApproval.notes?.join("\n")).toContain("lab unknown");
      });

      test(`lane: team commit with an ${label} is refused`, () => {
        const result = decideLane(snapshot([commit(message, "floor")], [gemini, grok]), rules);
        expect(result.ok).toBe(false);
        expect(result.refused.join("\n")).toMatch(/unrecognized Agent trailer|no terminal Agent trailer/);
      });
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
