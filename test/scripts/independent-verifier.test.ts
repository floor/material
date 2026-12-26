import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { verifyIndependentEvidence, type VerifierInput } from "../../scripts/release/independent-verifier";

const base = "1".repeat(40);
const head = "2".repeat(40);
const checkout = "3".repeat(40);
const tree = "4".repeat(40);
const workflowRevision = "5".repeat(40);
const readerRevision = "6".repeat(40);
const policyRevision = "release-policy-v2";
const scope = "reviewed-scope";
const planDigest = "7".repeat(64);
const comparison = { repositoryId: 31100067, pullRequest: 2213, targetRef: "refs/heads/next", base, head, checkout, tree };
const producer = { repositoryId: comparison.repositoryId, workflowRef: "refs/heads/main", workflowPath: ".github/workflows/ci.yml", workflowRevision };
const execution = { runId: "123", attempt: 2, head, checkout, tree };
const receipt = {
  schema: 1,
  plan: { ...comparison, workflowRevision, policyRevision, checks: [{ id: "unit", command: "bun test" }] },
  planDigest,
  execution,
  results: [{ outcome: "success" }],
};
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const bytes = encode(receipt);
const digest = createHash("sha256").update(bytes).digest("hex");
const approve = {
  repositoryId: comparison.repositoryId, pullRequest: comparison.pullRequest, head,
  reviewer: "reviewer.one", lab: "google", scope, sequence: 1, verdict: "approve" as const,
};
const input: VerifierInput = {
  comparison,
  scope,
  liveBase: base,
  baseIsAncestor: true,
  reader: { repositoryId: comparison.repositoryId, ref: "refs/heads/main", revision: readerRevision, policyRevision },
  policy: { readerRevision, policyRevision, receiptSchema: 1, planDigest, plan: receipt.plan, producer, requiredApprovals: 2 },
  authorLabs: ["openai"],
  reviews: [approve, { ...approve, reviewer: "reviewer.two", lab: "anthropic" }],
  artifact: {
    expected: { id: 51, runId: execution.runId, attempt: execution.attempt, producer, digest },
    observedId: 51,
    bytes,
  },
};

describe("independent shadow verifier", () => {
  const validReceipt = () => ({ ok: true as const });

  test("accepts a trusted compatible reader and exact evidence", () => {
    expect(verifyIndependentEvidence(input, validReceipt)).toEqual({
      decision: "pass", missing: [], refused: [],
      binding: { comparison, scope, planDigest, run: { runId: execution.runId, attempt: execution.attempt } },
    });
  });

  test("refuses a stale protected reader even when its policy and receipt claim success", () => {
    const verdict = verifyIndependentEvidence({ ...input, reader: { ...input.reader, revision: "8".repeat(40) } }, () => {
      throw new Error("Untrusted artifact reached the receipt reader");
    });
    expect(verdict.decision).toBe("refused");
    expect(verdict.refused).toContain("Verifier revision differs from protected main");
  });

  test("refuses changed artifact bytes even when identity and all result claims look valid", () => {
    const verdict = verifyIndependentEvidence({
      ...input,
      artifact: { ...input.artifact!, bytes: encode({ ...receipt, results: [{ outcome: "success", durationMs: 1 }] }) },
    }, () => { throw new Error("Unverified artifact reached the receipt reader"); });
    expect(verdict.decision).toBe("refused");
    expect(verdict.refused).toContain("Artifact bytes differ from the authenticated digest");
  });

  test("a stale approval cannot satisfy the current head", () => {
    const verdict = verifyIndependentEvidence({
      ...input, reviews: [approve, { ...approve, reviewer: "reviewer.two", lab: "anthropic", head: base }],
    }, validReceipt);
    expect(verdict).toMatchObject({
      decision: "pending", missing: ["1 current approval(s) from other labs"], refused: [],
      binding: { comparison, scope, planDigest, run: { runId: execution.runId, attempt: execution.attempt } },
    });
  });

  test("an authenticated artifact needs a compatible schema, exact attempt, and full receipt validation", () => {
    const replace = (value: unknown): VerifierInput => {
      const replacement = encode(value);
      return {
        ...input,
        artifact: {
          ...input.artifact!, bytes: replacement,
          expected: { ...input.artifact!.expected, digest: createHash("sha256").update(replacement).digest("hex") },
        },
      };
    };
    expect(verifyIndependentEvidence(replace({ ...receipt, schema: 2 }), validReceipt).refused)
      .toContain("Unsupported CI receipt schema");
    expect(verifyIndependentEvidence(replace({ ...receipt, execution: { ...execution, attempt: 1 } }), validReceipt).refused)
      .toContain("CI receipt differs from the authenticated run attempt");
    expect(verifyIndependentEvidence(input, () => ({ ok: false, gaps: ["missing browser group"] })).refused)
      .toContain("CI receipt: missing browser group");
  });

  test("requires the current review scope and nonempty reviewer identities", () => {
    const second = input.reviews[1]!;
    for (const review of [
      { ...second, reviewer: "" },
      { ...second, lab: " " },
      { ...second, scope: "obsolete scope" },
    ]) {
      expect(verifyIndependentEvidence({ ...input, reviews: [approve, review] }, validReceipt).decision)
        .not.toBe("pass");
    }
  });

  test("case and spacing cannot turn an author or duplicate reviewer into an independent sign", () => {
    const second = input.reviews[1]!;
    expect(verifyIndependentEvidence({
      ...input, authorLabs: ["anthropic"], reviews: [approve, { ...second, lab: " Anthropic " }],
    }, validReceipt).decision).toBe("pending");
    expect(verifyIndependentEvidence({
      ...input, reviews: [approve, { ...second, reviewer: " REVIEWER.ONE ", sequence: 2 }],
    }, validReceipt).decision).toBe("pending");
  });

  test("aliases of a lab share one sign and cannot sign for that lab's authored work", () => {
    const second = input.reviews[1]!;
    expect(verifyIndependentEvidence({
      ...input, authorLabs: ["google"],
      reviews: [{ ...approve, lab: "GPT" }, { ...second, lab: "OpenAI" }],
    }, validReceipt).decision).toBe("pending");
    expect(verifyIndependentEvidence({
      ...input, reviews: [{ ...approve, lab: "GPT" }, second],
    }, validReceipt).decision).toBe("pending");
  });

  test("malformed sequence numbers cannot conceal a withdrawal or throw", () => {
    for (const sequence of ["bad", undefined, -1, 1.5, Number.NaN]) {
      const malformed = { ...approve, sequence } as unknown as typeof approve;
      const decision = verifyIndependentEvidence({
        ...input, reviews: [malformed, input.reviews[1]!, { ...approve, sequence: 2, verdict: "withdraw" }],
      }, validReceipt);
      expect(decision.decision).toBe("refused");
      expect(decision.refused).toContain("Review sequence must be a nonnegative safe integer");
      expect(decision.refused).toContain("google withdrew its approval");
    }
  });

  test("checks the complete embedded plan even if the CI validator accepts the payload", () => {
    for (const plan of [
      { ...receipt.plan, checks: [{ id: "unit", command: "different task" }] },
      { ...receipt.plan, checks: undefined },
    ]) {
      const altered = encode({ ...receipt, plan });
      expect(verifyIndependentEvidence({
        ...input, artifact: {
          ...input.artifact!, bytes: altered,
          expected: { ...input.artifact!.expected, digest: createHash("sha256").update(altered).digest("hex") },
        },
      }, validReceipt).decision).toBe("refused");
    }
  });

  test("a validator refusal with no detail cannot leave the receipt green", () => {
    expect(verifyIndependentEvidence(input, () => ({ ok: false, gaps: [] })).refused)
      .toContain("CI receipt validation refused");
  });

  test("a conflicting relay record cannot keep an earlier approval green", () => {
    const verdict = verifyIndependentEvidence({
      ...input, reviews: [...input.reviews, { ...approve, verdict: "withdraw" }],
    }, validReceipt);
    expect(verdict.decision).toBe("refused");
    expect(verdict.refused).toContain("Conflicting review records at the same sequence");
  });

  test("failures win over missing evidence for a moved base or withdrawn review", () => {
    const verdict = verifyIndependentEvidence({
      ...input, liveBase: head, artifact: null,
      reviews: [...input.reviews, { ...approve, sequence: 2, verdict: "withdraw" }],
    }, validReceipt);
    expect(verdict.decision).toBe("refused");
    expect(verdict.refused).toEqual(["Comparison base differs from the current target", "google withdrew its approval"]);
    expect(verdict.missing).toContain("Authenticated CI receipt");
    expect(verdict.binding.run).toBeNull();
  });
});
