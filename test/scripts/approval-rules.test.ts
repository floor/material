import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  APPROVAL_RESULT_FORMAT,
  APPROVAL_SNAPSHOT_FORMAT,
  GATE_CORE_PATHS,
  decide,
  decisionCollector,
  decideLane,
  decidePublish,
  detectLab,
  laneOfChangedFiles,
  verifyCrossLabSign,
  type LaneSnapshot,
  type MergeEvidenceRules,
  type PublishSnapshot,
} from "../../scripts/approval-rules";
import { verifyEvidence, type EvidenceResult } from "../../scripts/merge-evidence";
import { replayInput, type FrozenPullRequest } from "./fixtures/approval-rules/replay";

const root = resolve(import.meta.dir, "../..");
const rules = JSON.parse(readFileSync(resolve(root, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const frozen = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(readFileSync(resolve(root, "test/scripts/fixtures/approval-rules/merged-prs.json.gz"))))) as {
  format: string;
  entries: FrozenPullRequest[];
};
const baseline = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/approval-rules/merged-prs-expected.json"), "utf8")) as {
  format: string;
  results: { number: number; result: EvidenceResult }[];
};
const replayDifferences = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/approval-rules/merged-prs-differences.json"), "utf8")) as {
  format: string;
  differences: Record<string, {
    ok: boolean;
    pending: boolean;
    lane: string | null;
    gaps: string[];
    missing: string[];
    reviewerLabs: string[];
    authorLabs: string[];
  }>;
  notes: Record<string, { count: number; firstCommits: string[] }>;
};
type ReplayResult = Awaited<ReturnType<typeof verifyEvidence>>;
const baselineResultByNumber = new Map(baseline.results.map(item => [item.number, item.result]));
const replayNoteSummary = (notes: unknown): { count: number; firstCommits: string[] } => {
  const list = Array.isArray(notes) ? notes : [];
  const commits: string[] = [];
  for (const note of list) {
    const match = /\b(?:release |carried )?commit ([0-9a-f]{7,40})\b/i.exec(String(note));
    if (match && !commits.includes(match[1]!)) commits.push(match[1]!);
  }
  return { count: list.length, firstCommits: commits.slice(0, 3) };
};
const withoutReplayNotes = (result: ReplayResult): Record<string, unknown> => {
  const copy = { ...result } as Record<string, unknown>;
  delete copy.notes;
  return copy;
};
const REPLAY_DIFF_FIELDS = ["ok", "pending", "lane", "gaps", "missing", "reviewerLabs", "authorLabs"] as const;
const withoutReplayDiffFields = (result: ReplayResult): Record<string, unknown> => {
  const copy = withoutReplayNotes(result);
  for (const field of REPLAY_DIFF_FIELDS) delete copy[field];
  return copy;
};
const expectReplayMatchesRecord = (number: number, result: ReplayResult): void => {
  expect(replayDifferences.format).toBe("approval-rules-replay-differences-v1");
  const expectedNotes = replayDifferences.notes[String(number)];
  expect(expectedNotes, `PR #${number} notes record exists`).toBeDefined();
  expect(replayNoteSummary((result as { notes?: unknown }).notes), `PR #${number} notes summary`).toEqual(expectedNotes);
  const baselineResult = baselineResultByNumber.get(number);
  expect(baselineResult, `PR #${number} baseline result exists`).toBeDefined();
  const expectedDiff = replayDifferences.differences[String(number)];
  if (!expectedDiff) {
    expect(withoutReplayNotes(result), `PR #${number} unexpected difference from base 37cd3db82`)
      .toEqual(withoutReplayNotes(baselineResult!));
    return;
  }
  for (const field of REPLAY_DIFF_FIELDS) {
    expect(result[field], `PR #${number} ${field}`).toEqual(expectedDiff[field]);
  }
  expect(withoutReplayDiffFields(result), `PR #${number} unexpected extra field difference`)
    .toEqual(withoutReplayDiffFields(baselineResult!));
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
  test("frozen 62 merged PR inputs replay with only the 17 written differences from base 37cd3db82", async () => {
    expect(frozen.format).toBe("approval-rules-frozen-prs-v1");
    expect(frozen.entries).toHaveLength(62);
    expect(baseline.results).toHaveLength(62);
    expect(replayDifferences.format).toBe("approval-rules-replay-differences-v1");
    expect(Object.keys(replayDifferences.differences)).toHaveLength(17);
    expect(Object.keys(replayDifferences.notes)).toHaveLength(62);
    for (const entry of frozen.entries) {
      const result = await verifyEvidence(replayInput(entry, rules));
      expectReplayMatchesRecord(entry.number, result);
    }
  });

  test("parity record turns red on an extra gap for #2115 and on a changed note", async () => {
    const entry2115 = frozen.entries.find(entry => entry.number === 2115);
    expect(entry2115, "frozen #2115").toBeDefined();
    const result2115 = await verifyEvidence(replayInput(entry2115!, rules));
    expectReplayMatchesRecord(2115, result2115);
    const extraGap = { ...result2115, gaps: [...result2115.gaps, "deliberate extra gap"] };
    expect(() => expectReplayMatchesRecord(2115, extraGap)).toThrow();

    const entry2342 = frozen.entries.find(entry => entry.number === 2342);
    expect(entry2342, "frozen #2342").toBeDefined();
    const result2342 = await verifyEvidence(replayInput(entry2342!, rules));
    expectReplayMatchesRecord(2342, result2342);
    const changedNote = {
      ...result2342,
      notes: (result2342.notes ?? []).map((note, index) =>
        index === 0 ? note.replace(/[0-9a-f]{12}/i, "deadbeefcafe") : note),
    };
    expect(changedNote.notes[0]).not.toBe(result2342.notes?.[0]);
    expect(() => expectReplayMatchesRecord(2342, changedNote)).toThrow();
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

  test("lane accepts raw first-line full-head approval with visible reviewer anywhere and rejects indented or non-reviewer signatures", () => {
    const head = "a".repeat(40);
    const makeComment = (body: string) => ({
      id: 1,
      user: { login: "floor", type: "User" },
      author_association: "OWNER",
      created_at: "2026-12-28T08:46:12Z",
      body,
    });
    for (const body of [
      `Approve at ${head}\n**Agent:** Grok 4.7 · reviewer`,
      `Approve at ${head}\nAgent: Grok 4.7 · reviewer`,
      `Approve at ${head}\r\n**Agent:** Grok 4.7 · xhigh · reviewer\r\n`,
      // (a) Approve at <sha> followed immediately by prose, blank line, then signature alone as last paragraph.
      `Approve at ${head}\nReviewed the diff and gate log.\n\n**Agent:** Grok 4.7 · reviewer`,
      // (b) Signature followed by a later paragraph.
      `Approve at ${head}\n\n**Agent:** Grok 4.7 · reviewer\n\nAdditional verification notes.`,
      `Approve at ${head}\n**Agent:** Grok 4.7 · reviewer\n\nAdditional verification notes.`,
    ]) {
      const res = decideLane({
        format: APPROVAL_SNAPSHOT_FORMAT,
        rulesRevision: rules.source.commit,
        head,
        comments: [makeComment(body)],
        reviews: [],
      }, rules);
      expect(res.ok, body).toBe(true);
      expect(res.reviewerLabs, body).toEqual(["xai"]);
    }
    for (const body of [
      `Approve at ${head}\n    **Agent:** Grok 4.7 · reviewer`,
      `Approve at ${head}\n**Agent:** Grok 4.7 · tester`,
    ]) {
      const res = decideLane({
        format: APPROVAL_SNAPSHOT_FORMAT,
        rulesRevision: rules.source.commit,
        head,
        comments: [makeComment(body)],
        reviews: [],
      }, rules);
      expect(res.ok, body).toBe(false);
      expect(res.reviewerLabs, body).toEqual([]);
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
      base: { ref: "next", sha: "0".repeat(40), repo: { full_name: rules.repository } },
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
    const snapshot = (commits: ReturnType<typeof commit>[], comments: LaneSnapshot["comments"] = []): LaneSnapshot => ({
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
        if (label !== "no line") expect(noApproval.notes?.join("\n")).toContain("lab unknown");
      });
    }

    test("lane: outside contributor non-terminal Agent line is lab unknown and its recognised lab cannot sign", () => {
      const message = "fix: typo\n\nAgent: Gemini Neon 4 · contributor\n\nTrailing line";
      const mistral = sign(4, "Mistral Large 4", "2026-12-28T01:03:00Z");
      const noApproval = decideLane(snapshot([commit(message)]), rules);
      expect(noApproval.ok).toBe(false);
      expect(noApproval.refused).toEqual([]);
      expect(noApproval.authorLabs).toEqual(["google"]);
      expect(noApproval.notes?.join("\n")).toContain("lab unknown");
      const twoGemini = decideLane(snapshot([commit(message)], [gemini, gemini2]), rules);
      expect(twoGemini.ok).toBe(false);
      expect(twoGemini.refused).toEqual([]);
      expect(twoGemini.reviewerLabs).toEqual([]);
      const geminiAndGrok = decideLane(snapshot([commit(message)], [gemini, grok]), rules);
      expect(geminiAndGrok.ok).toBe(false);
      expect(geminiAndGrok.reviewerLabs).toEqual(["xai"]);
      const twoOtherLabs = decideLane(snapshot([commit(message)], [grok, mistral]), rules);
      expect(twoOtherLabs.ok, twoOtherLabs.gaps.join("\n")).toBe(true);
      expect(twoOtherLabs.reviewerLabs).toEqual(["mistral", "xai"]);
    });

    for (const [label, message] of [
      ["unknown Agent line", "fix: typo\n\nAgent: Acme Local Model 1 · contributor"],
      ["no Agent line", "fix: typo"],
      ["non-terminal Agent line", "fix: typo\n\nAgent: Gemini Neon 4 · contributor\n\nTrailing line"],
    ] as const) {
      test(`lane: team commit with an ${label} is refused`, () => {
        const result = decideLane(snapshot([commit(message, "floor")], [gemini, grok]), rules);
        expect(result.ok).toBe(false);
        expect(result.refused.join("\n")).toMatch(/unrecognized Agent trailer|no terminal Agent trailer/);
      });
    }

    test("lane: an outside commit with a valid known Agent line keeps the two-lab floor and excludes its lab", () => {
      const message = "fix: typo\n\nAgent: Gemini Neon 4 · contributor";
      const oneLab = decideLane(snapshot([commit(message)], [grok]), rules);
      expect(oneLab.ok).toBe(false);
      expect(oneLab.refused).toEqual([]);
      expect(oneLab.authorLabs).toEqual(["google"]);
      expect(oneLab.reviewerLabs).toEqual(["xai"]);
      expect(oneLab.missing.join("\n")).toContain("need 2 distinct lab(s)");

      const namedLabAndOne = decideLane(snapshot([commit(message)], [gemini, grok]), rules);
      expect(namedLabAndOne.ok).toBe(false);
      expect(namedLabAndOne.refused).toEqual([]);
      expect(namedLabAndOne.authorLabs).toEqual(["google"]);
      expect(namedLabAndOne.reviewerLabs).toEqual(["xai"]);
      expect(namedLabAndOne.missing.join("\n")).toContain("need 2 distinct lab(s)");

      const mistral = sign(4, "Mistral Large 4", "2026-12-28T01:03:00Z");
      const twoOtherLabs = decideLane(snapshot([commit(message)], [grok, mistral]), rules);
      expect(twoOtherLabs.ok, twoOtherLabs.gaps.join("\n")).toBe(true);
      expect(twoOtherLabs.reviewerLabs).toEqual(["mistral", "xai"]);
    });

    test("lane: a carried outside commit with a valid known Agent line keeps the two-lab floor", () => {
      const message = "fix: typo\n\nAgent: Gemini Neon 4 · contributor";
      const outsideCommit = { ...commit(message), sha: "6".repeat(40) };
      const teamCommit = { ...commit("chore: fix\n\nAgent: DeepSeek Flash V4.1 · builder", "floor"), sha: "9".repeat(40) };
      const internalPull = {
        ...outsidePull,
        number: 2400,
        author_association: "OWNER",
        user: { login: "floor", type: "User" },
        head: { sha: head, ref: "fix/internal", repo: { full_name: "floor/material", fork: false } },
        body: "Carries #2375",
      };
      const baseSnapshot = {
        format: APPROVAL_SNAPSHOT_FORMAT,
        rulesRevision: rules.source.commit,
        head,
        reviews: [],
        pull: internalPull,
        commits: [outsideCommit, teamCommit],
        carriedNumbers: [2375],
        carriedPulls: {
          "2375": { pull: { ...outsidePull, state: "closed" }, commits: [{ sha: outsideCommit.sha }] },
        },
        hasCarriedPullReader: true,
      } as unknown as LaneSnapshot;
      const oneLab = decideLane({ ...baseSnapshot, comments: [grok] }, rules);
      expect(oneLab.ok).toBe(false);
      expect(oneLab.refused).toEqual([]);
      expect(oneLab.authorLabs).toEqual(["google", "deepseek"]);
      expect(oneLab.reviewerLabs).toEqual(["xai"]);
      expect(oneLab.missing.join("\n")).toContain("need 2 distinct lab(s)");

      const namedLabAndOne = decideLane({ ...baseSnapshot, comments: [gemini, grok] }, rules);
      expect(namedLabAndOne.ok).toBe(false);
      expect(namedLabAndOne.reviewerLabs).toEqual(["xai"]);
      expect(namedLabAndOne.missing.join("\n")).toContain("need 2 distinct lab(s)");

      const mistral = sign(4, "Mistral Large 4", "2026-12-28T01:03:00Z");
      const twoOtherLabs = decideLane({ ...baseSnapshot, comments: [grok, mistral] }, rules);
      expect(twoOtherLabs.ok, twoOtherLabs.gaps.join("\n")).toBe(true);
      expect(twoOtherLabs.reviewerLabs).toEqual(["mistral", "xai"]);
    });

    test("lane: our own team commit keeps the one-lab fast floor", () => {
      const internalPull = {
        ...outsidePull,
        number: 2401,
        author_association: "OWNER",
        user: { login: "floor", type: "User" },
        head: { sha: head, ref: "fix/internal", repo: { full_name: "floor/material", fork: false } },
      };
      const result = decideLane({
        format: APPROVAL_SNAPSHOT_FORMAT,
        rulesRevision: rules.source.commit,
        head,
        comments: [grok],
        reviews: [],
        pull: internalPull,
        commits: [commit("fix: typo\n\nAgent: Gemini Neon 4 · builder", "floor")],
      } as LaneSnapshot, rules);
      expect(result.ok, result.gaps.join("\n")).toBe(true);
      expect(result.reviewerLabs).toEqual(["xai"]);
    });

    test("lane: recorded #2376 carries #2375 by cherry-pick and keeps the two-lab floor", () => {
      const entry2375 = frozen.entries.find(candidate => candidate.number === 2375)!;
      const recordedHead = "3ffaae6174cedfbf33d1096abbd79a35002a5478";
      const recordedPull = {
        number: 2376,
        state: "open",
        draft: false,
        author_association: "OWNER",
        updated_at: "2026-12-28T12:22:14Z",
        base: { ref: "next", sha: "ae41536fd7e366ee670bc91379da928f24df5444" },
        head: { sha: recordedHead, ref: "land/2375-carried", repo: { full_name: "floor/material", fork: false } },
        user: { login: "floor", type: "User" },
        body: "Carries #2375",
      };
      const recordedCommits = [
        {
          sha: "8fc747ac32532489bee25a3302aa05291cf3d151",
          parents: [{ sha: "ae41536fd7e366ee670bc91379da928f24df5444" }],
          author: { login: "Murtuza-Chawala", type: "User" },
          committer: { login: "floor", type: "User" },
          commit: { message: "fix(progress): omit aria-valuenow while indeterminate\n\n(cherry picked from commit 1a1fb5c1ec544f8c637701a71eb023f600908f13)\n\nCo-authored-by: Codex <noreply@openai.com>\nAgent: Gemini Neon 4 · builder" },
        },
        {
          sha: recordedHead,
          parents: [{ sha: "8fc747ac32532489bee25a3302aa05291cf3d151" }],
          author: { login: "floor", type: "User" },
          committer: { login: "floor", type: "User" },
          commit: { message: "chore(pins): update progress payload baseline\n\nAgent: Gemini Neon 4 · builder" },
        },
      ] as LaneSnapshot["commits"];
      const recordedApprovals = [
        {
          id: 8149752894,
          user: { login: "floor", type: "User" },
          author_association: "OWNER",
          created_at: "2026-12-28T12:10:00Z",
          body: `Approve at ${recordedHead}\n\n**Agent:** DeepSeek V4.1 Flash · reviewer`,
        },
        {
          id: 8149847874,
          user: { login: "floor", type: "User" },
          author_association: "OWNER",
          created_at: "2026-12-28T12:13:00Z",
          body: `Approve at ${recordedHead}\n\n**Agent:** Grok 4.7 · reviewer`,
        },
      ];
      const carried2476 = (comments: LaneSnapshot["comments"]) => ({
        format: APPROVAL_SNAPSHOT_FORMAT,
        rulesRevision: rules.source.commit,
        head: recordedHead,
        comments,
        reviews: [],
        pull: recordedPull,
        commits: recordedCommits,
        carriedNumbers: [2375],
        carriedPulls: {
          "2375": { pull: entry2375.pull, commits: entry2375.commits.map(c => ({ sha: c.sha })) },
        },
        hasCarriedPullReader: true,
      }) as LaneSnapshot;
      const oneLab = decideLane(carried2476([recordedApprovals[0]!]), rules);
      expect(oneLab.ok).toBe(false);
      expect(oneLab.refused).toEqual([]);
      expect(oneLab.authorLabs).toEqual(["google"]);
      expect(oneLab.reviewerLabs).toEqual(["deepseek"]);
      expect(oneLab.missing.join("\n")).toContain("need 2 distinct lab(s)");

      const twoLabs = decideLane(carried2476(recordedApprovals), rules);
      expect(twoLabs.ok, twoLabs.gaps.join("\n")).toBe(true);
      expect(twoLabs.reviewerLabs).toEqual(["deepseek", "xai"]);
    });

    test("lane: recorded #2373 forward-merge is unchanged with or without #2376's contributor commit", () => {
      const entry = frozen.entries.find(candidate => candidate.number === 2373)!;
      const contributorCommit = {
        sha: "8fc747ac32532489bee25a3302aa05291cf3d151",
        parents: [{ sha: "ae41536fd7e366ee670bc91379da928f24df5444" }],
        author: { login: "Murtuza-Chawala", type: "User" },
        committer: { login: "floor", type: "User" },
        commit: { message: "fix(progress): omit aria-valuenow while indeterminate\n\n(cherry picked from commit 1a1fb5c1ec544f8c637701a71eb023f600908f13)\n\nAgent: Gemini Neon 4 · builder" },
      } as LaneSnapshot["commits"][number];
      for (const [label, commits] of [
        ["as recorded", entry.commits],
        ["with #2376 contributor commit added", [contributorCommit, ...entry.commits]],
      ] as const) {
        const decision = decideLane({
          format: APPROVAL_SNAPSHOT_FORMAT,
          rulesRevision: rules.source.commit,
          head: entry.pull.head.sha,
          comments: [],
          reviews: [],
          pull: entry.pull,
          commits,
        } as LaneSnapshot, rules);
        expect(decision.refused, label).toEqual([]);
        expect(decision.missing.join("\n"), label).toContain("no eligible cross-lab approval at head");
        expect(decision.missing.join("\n"), label).not.toContain("need 2 distinct lab(s)");
      }
    });

    test("lane: own pull request with one commit by an unknown git name matches 23d387166", () => {
      const unknownHead = "d".repeat(40);
      const unknownPull = {
        ...outsidePull,
        number: 2402,
        author_association: "MEMBER",
        user: { login: "floor", type: "User" },
        head: { sha: unknownHead, ref: "fix/unknown-git-name", repo: { full_name: "floor/material", fork: false } },
      };
      const unknownCommit = {
        sha: unknownHead,
        parents: [{ sha: "0".repeat(40) }],
        author: null,
        committer: null,
        commit: {
          message: "fix: typo\n\nAgent: Gemini Neon 4 · builder",
          author: { name: "Unknown Git Name" },
          committer: { name: "Unknown Git Name" },
        },
      };
      const grokApproval = {
        id: 99,
        user: { login: "floor", type: "User" },
        author_association: "OWNER",
        created_at: "2026-12-28T01:00:00Z",
        body: `Approve at ${unknownHead}\n\n**Agent:** Grok 4.7 · reviewer`,
      };
      const snapshot = (commits: LaneSnapshot["commits"]) => ({
        format: APPROVAL_SNAPSHOT_FORMAT,
        rulesRevision: rules.source.commit,
        head: unknownHead,
        comments: [grokApproval],
        reviews: [],
        pull: unknownPull,
        commits,
      }) as LaneSnapshot;
      const validLab = decideLane(snapshot([unknownCommit]), rules);
      expect(validLab.ok, validLab.gaps.join("\n")).toBe(true);
      expect(validLab.authorLabs).toEqual(["google"]);
      expect(validLab.reviewerLabs).toEqual(["xai"]);

      const missingTrailer = decideLane(snapshot([{ ...unknownCommit, commit: { ...unknownCommit.commit, message: "fix: typo" } }]), rules);
      expect(missingTrailer.ok).toBe(false);
      expect(missingTrailer.refused.join("\n")).toContain("no terminal Agent trailer");
    });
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
      if (!expected.ok && actual.publishSign?.ok === false) expect(actual.publishSign.reason).toBe((expected as unknown as { reason: string }).reason);
      if (expected.ok) expect(actual.publishSign?.commentId).toBe(expected.commentId);
    }
  });

  test("decisionCollector's outcome, reasons, gaps, missing and refused win even when handed in by a cast", () => {
    const collector = decisionCollector();
    collector.refusedPush("test.refused", "collector refused");
    collector.missingPush("test.missing", "collector missing");
    const forged = {
      outcome: "pass",
      reasons: [{ code: "forged", kind: "refused", message: "forged" }],
      gaps: ["forged gap"],
      missing: ["forged missing"],
      refused: ["forged refused"],
    };
    const decision = collector.decision("merge-evidence", "test-revision", {
      ok: false,
      pending: false,
      ...forged,
    } as unknown as Parameters<ReturnType<typeof decisionCollector>["decision"]>[2]);
    expect(decision.outcome).toBe("refused");
    expect(decision.reasons).toEqual([
      { code: "test.refused", kind: "refused", message: "collector refused" },
      { code: "test.missing", kind: "missing", message: "collector missing" },
    ]);
    expect(decision.gaps).toEqual(["collector refused", "collector missing"]);
    expect(decision.missing).toEqual(["collector missing"]);
    expect(decision.refused).toEqual(["collector refused"]);
  });

  test("GATE_CORE_PATHS protects scripts/approval-rules.ts and scripts/lane-decision.ts even without corePaths entries", () => {
    expect(GATE_CORE_PATHS).toContain("scripts/approval-rules.ts");
    expect(GATE_CORE_PATHS).toContain("scripts/lane-decision.ts");
    const stripped: MergeEvidenceRules = {
      ...rules,
      corePaths: rules.corePaths.filter(
        path => path !== "scripts/approval-rules.ts" && path !== "scripts/lane-decision.ts",
      ),
    };
    expect(laneOfChangedFiles(["scripts/approval-rules.ts"], stripped)).toBe("core");
    expect(laneOfChangedFiles(["scripts/lane-decision.ts"], stripped)).toBe("core");
    expect(laneOfChangedFiles(["docs/note.md"], stripped)).toBe("fast");
  });

  test("merge-evidence enforces core lane when a PR edits scripts/approval-rules.ts or scripts/lane-decision.ts", async () => {
    const fastNumber = baseline.results.find(item => item.result.lane === "fast")?.number;
    const entry = frozen.entries.find(candidate => candidate.number === fastNumber)!;
    expect(entry).toBeDefined();
    const stripped: MergeEvidenceRules = {
      ...rules,
      corePaths: rules.corePaths.filter(
        path => path !== "scripts/approval-rules.ts" && path !== "scripts/lane-decision.ts",
      ),
    };
    for (const protectedPath of ["scripts/approval-rules.ts", "scripts/lane-decision.ts"]) {
      const baseInput = replayInput(entry, stripped);
      const res = await verifyEvidence({
        ...baseInput,
        changedFiles: [protectedPath],
      });
      expect(res.lane, protectedPath).toBe("core");
      expect(res.refused.join("\n"), protectedPath).toContain("gate log declares Lane: fast but changed files require core");
    }
  });
});
