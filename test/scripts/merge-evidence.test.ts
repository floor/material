import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  labOf,
  prNumberFromEvent,
  statusDescription,
  verifyEvidence,
  type EvidenceInput,
  type MergeEvidenceRules,
  type RunInfo,
} from "../../scripts/merge-evidence";

const root = resolve(import.meta.dir, "../..");
const rules = JSON.parse(readFileSync(resolve(root, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const fixture = JSON.parse(readFileSync(resolve(root, "test/scripts/fixtures/merge-evidence/recorded.json"), "utf8"));

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const input = (overrides: Partial<EvidenceInput> & { body?: string; compareOverride?: Record<string, unknown>; runOverride?: Record<string, RunInfo> } = {}): EvidenceInput => {
  const { body, compareOverride, runOverride, ...rest } = overrides;
  const comments = overrides.comments ?? clone(fixture.comments);
  if (body !== undefined) comments[0].body = body;
  const compareMap = { ...clone(fixture.compare), ...(compareOverride ?? {}) };
  const runs = { ...clone(fixture.runs), ...(runOverride ?? {}) };
  return {
    rules,
    head: fixture.head,
    pull: clone(fixture.pull),
    branchTip: fixture.branch.commit.sha,
    commits: clone(fixture.commits),
    comments,
    reviews: clone(fixture.reviews),
    compare: async (base: string, head: string) => compareMap[`${base}...${head}`] ?? null,
    run: async (id: string) => (runs[id] ?? null) as RunInfo | null,
    ...rest,
  };
};

const gateLog = (patch: (body: string) => string): string => patch(clone(fixture.comments[0].body));

describe("merge evidence", () => {
  test("passes core lane with two cross-lab signatures, a named green full CI and head behind base as information only", async () => {
    const result = await verifyEvidence(input());
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.gaps).toEqual([]);
    expect(result.lane).toBe("core");
    expect(result.reviewerLabs.sort()).toEqual(["anthropic", "google", "xai"]);
    expect(result.fullCi).toEqual(["12345678"]);
    expect(result.behindBy).toBe(4);
  });

  test("passes fast lane with one cross-lab signature, including a lead-posted first Agent line", async () => {
    const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const comments = clone(fixture.comments);
    comments[0].body = fast;
    const result = await verifyEvidence(input({ comments, reviews: [], body: undefined }));
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.reviewerLabs).toEqual(["google", "xai"]);
  });

  test("a lead-posted signature counts by its first Agent line, not the poster's later line", async () => {
    const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const comments = clone(fixture.comments);
    comments[0].body = fast;
    const result = await verifyEvidence(input({ comments: [comments[0], comments[2]], reviews: [] }));
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.reviewerLabs).toEqual(["xai"]);
  });

  test("a native GitHub APPROVED review at the head counts by its Agent line lab", async () => {
    const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const comments = clone(fixture.comments);
    comments[0].body = fast;
    const result = await verifyEvidence(input({ comments: [comments[0]], reviews: clone(fixture.reviews) }));
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.reviewerLabs).toEqual(["anthropic"]);
  });

  test("refuses a missing gate log", async () => {
    const result = await verifyEvidence(input({ comments: [] }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/gate log/i);
  });

  test("refuses a gate log at another head", async () => {
    const body = gateLog(text => text.replace(`Head: ${fixture.head}`, `Head: ${fixture.oldHead}`));
    const result = await verifyEvidence(input({ body }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/gate log/i);
  });

  test("refuses duplicate gate log comments at the same head", async () => {
    const comments = clone(fixture.comments);
    comments.push({ ...clone(comments[0]), id: 1099 });
    const result = await verifyEvidence(input({ comments }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/gate log/i);
    expect(result.gaps.join("\n")).toMatch(/one|duplicate|multiple/i);
  });

  test("refuses a red gate log row and Result: fail", async () => {
    const body = gateLog(text => text
      .replace("| tests | `bun test` | pass | 120 |", "| tests | `bun test` | fail | 120 |")
      .replace("Result: pass", "Result: fail"));
    const result = await verifyEvidence(input({ body }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/row|fail/i);
    expect(result.gaps.join("\n")).toMatch(/Result/i);
  });

  test("refuses when the head does not contain the gate log's Next", async () => {
    const key = `${fixture.next}...${fixture.head}`;
    const result = await verifyEvidence(input({ compareOverride: { [key]: { status: "behind", ahead_by: 0, behind_by: 2 } } }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/Next/i);
    expect(result.gaps.join("\n")).toMatch(/head/i);
  });

  test("refuses when the gate log's Next is not an ancestor of the base tip", async () => {
    const key = `${fixture.next}...${fixture.branch.commit.sha}`;
    const result = await verifyEvidence(input({ compareOverride: { [key]: { status: "behind", ahead_by: 0, behind_by: 1 } } }));
    expect(result.ok).toBe(false);
    expect(result.gaps.join("\n")).toMatch(/Next/i);
    expect(result.gaps.join("\n")).toMatch(/ancestor|base/i);
  });

  test("reports the behind count as information only when the head is queued behind the base", async () => {
    const key = `${fixture.branch.commit.sha}...${fixture.head}`;
    const result = await verifyEvidence(input({ compareOverride: { [key]: { status: "behind", ahead_by: 0, behind_by: 9 } } }));
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.behindBy).toBe(9);
    expect(result.gaps).toEqual([]);
  });

  test("accepts a full CI run named in a rules Full CI line or in prose 'CI run <id>'", async () => {
    const prose = gateLog(text => text.replace("Full CI: 12345678", "Full browser matrix: GitHub CI run 12345678 at this head, all jobs green."));
    const result = await verifyEvidence(input({ body: prose }));
    expect(result.ok, result.gaps.join("\n")).toBe(true);
    expect(result.fullCi).toEqual(["12345678"]);
  });

  test("refuses a named full CI run that is red or for another head", async () => {
    const red = gateLog(text => text.replace("Full CI: 12345678", "Full CI: 22222222"));
    const failed = await verifyEvidence(input({ body: red }));
    expect(failed.ok).toBe(false);
    expect(failed.gaps.join("\n")).toMatch(/22222222/);

    const old = gateLog(text => text.replace("Full CI: 12345678", "Full CI: 33333333"));
    const wrongHead = await verifyEvidence(input({ body: old }));
    expect(wrongHead.ok).toBe(false);
    expect(wrongHead.gaps.join("\n")).toMatch(/33333333/);
  });

  test("same-lab, unknown-lab, stale-head, truncated-head and changes-needed comments never count as signatures", async () => {
    const fast = gateLog(body => body.replace("Lane: core", "Lane: fast"));
    const gate = { ...clone(fixture.comments[0]), body: fast };
    const cases = [
      `Approve at ${fixture.head}\n\n**Agent:** DeepSeek V4.1 Flash · reviewer`,
      `Approve at ${fixture.head}\n\n**Agent:** Mystery Model 1 · reviewer`,
      `Approve at ${fixture.oldHead}\n\n**Agent:** Gemini Neon 4 · reviewer`,
      `Approve at ${fixture.head.slice(0, 12)}\n\n**Agent:** Gemini Neon 4 · reviewer`,
      `Changes needed at ${fixture.head}\n\n**Agent:** Gemini Neon 4 · reviewer`,
    ];
    for (const body of cases) {
      const comments = [gate, { id: 1100, user: { login: "floor", type: "User" }, created_at: "2026-12-20T13:10:00Z", body }];
      const result = await verifyEvidence(input({ comments, reviews: [] }));
      expect(result.ok, body).toBe(false);
      expect(result.gaps.join("\n"), body).toMatch(/reviewer|signature|cross-lab/i);
    }
  });

  test("refuses a PR that is not open, is a draft, targets an ungated base, or moved from the checked head", async () => {
    for (const [patch, expected] of [
      [{ state: "closed" }, /open|closed/i],
      [{ draft: true }, /draft/i],
      [{ base: { ref: "feature", sha: fixture.branch.commit.sha } }, /base|gated/i],
      [{ head: { sha: fixture.oldHead } }, /head/i],
    ] as const) {
      const pull = { ...clone(fixture.pull), ...clone(patch) };
      const result = await verifyEvidence(input({ pull }));
      expect(result.ok).toBe(false);
      expect(result.gaps.join("\n")).toMatch(expected);
    }
  });

  test("lab matching is the first prefix in the vendored labs table and is case-insensitive", () => {
    expect(labOf("DeepSeek V4.1 Flash", rules)).toBe("deepseek");
    expect(labOf("Claude Sonnet 5.5", rules)).toBe("anthropic");
    expect(labOf("Mystery 1", rules)).toBeNull();
  });

  test("the status description names the first gaps within 140 characters", () => {
    const gaps = ["first missing evidence", "second missing evidence", "x".repeat(200)];
    const text = statusDescription(false, gaps);
    expect(text.length).toBeLessThanOrEqual(140);
    expect(text).toContain("first missing evidence");
    expect(statusDescription(true, []).length).toBeLessThanOrEqual(140);
  });

  test("event payloads resolve the PR number for pull_request, pull_request_review and issue_comment", () => {
    expect(prNumberFromEvent("pull_request", { pull_request: { number: 42 } })).toBe(42);
    expect(prNumberFromEvent("pull_request_review", { pull_request: { number: 42 } })).toBe(42);
    expect(prNumberFromEvent("issue_comment", { issue: { number: 42, pull_request: { url: "x" } } })).toBe(42);
    expect(prNumberFromEvent("issue_comment", { issue: { number: 42 } })).toBeNull();
  });

  test("the vendored rules name the vault source commit and keep the required sections", () => {
    expect(rules.source.repository).toBe("floor/material-vault");
    expect(rules.source.path).toBe("tools/fast-lane-rules.json");
    expect(rules.source.commit).toMatch(/^[0-9a-f]{40}$/);
    for (const key of ["lanes", "labs", "labMatch", "reviewers", "gateLog"] as const) {
      expect(rules[key]).toBeDefined();
    }
  });
});
