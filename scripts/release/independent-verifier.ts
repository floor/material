import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { detectLab, RELEASE_BOT_LAB } from "../release-on-merge";

interface Comparison {
  readonly repositoryId: number;
  readonly pullRequest: number;
  readonly targetRef: string;
  readonly base: string;
  readonly head: string;
  readonly checkout: string;
  readonly tree: string;
}

interface Reader {
  readonly repositoryId: number;
  readonly ref: string;
  readonly revision: string;
  readonly policyRevision: string;
}

interface Producer {
  readonly repositoryId: number;
  readonly workflowRef: string;
  readonly workflowPath: string;
  readonly workflowRevision: string;
}

interface ProtectedPolicy {
  readonly readerRevision: string;
  readonly policyRevision: string;
  readonly receiptSchema: number;
  readonly planDigest: string;
  readonly plan: Comparison & {
    readonly workflowRevision: string;
    readonly policyRevision: string;
    readonly checks: readonly unknown[];
  };
  readonly producer: Producer;
  readonly requiredApprovals: number;
}

interface Review extends Pick<Comparison, "repositoryId" | "pullRequest" | "head"> {
  readonly reviewer: string;
  readonly lab: string;
  readonly scope: string;
  readonly sequence: number;
  readonly verdict: "approve" | "changes" | "withdraw";
}

interface Artifact {
  /** The authenticated supervisor's immutable metadata, read independently of bytes. */
  readonly expected: {
    readonly id: number;
    readonly runId: string;
    readonly attempt: number;
    readonly producer: Producer;
    readonly digest: string;
  };
  readonly observedId: number;
  readonly bytes: Uint8Array;
}

export interface VerifierInput {
  readonly comparison: Comparison;
  readonly scope: string;
  readonly liveBase: string;
  readonly baseIsAncestor: boolean;
  readonly reader: Reader;
  readonly policy: ProtectedPolicy;
  readonly authorLabs: readonly string[];
  /** Ordered, authenticated relay records, supplied by the protected caller. */
  readonly reviews: readonly Review[];
  readonly artifact: Artifact | null;
}

interface VerifierBinding {
  readonly comparison: Comparison;
  readonly scope: string;
  readonly planDigest: string;
  readonly run: { readonly runId: string; readonly attempt: number } | null;
}

export interface VerifierDecision {
  readonly binding: VerifierBinding;
  readonly decision: "pass" | "pending" | "refused";
  readonly missing: readonly string[];
  readonly refused: readonly string[];
}

type ReceiptValidation = { ok: true } | { ok: false; gaps: readonly string[] };
type CheckReceipt = (value: Record<string, unknown>) => ReceiptValidation;
const comparisonFields = ["repositoryId", "pullRequest", "targetRef", "base", "head", "checkout", "tree"] as const;
const canonicalIdentity = (value: string): string => typeof value === "string" ? value.normalize("NFC").trim().toLowerCase() : "";
const canonicalLab = (value: string): string => detectLab(canonicalIdentity(value)) ?? "";
const authorLab = (value: string): string => canonicalIdentity(value) === RELEASE_BOT_LAB ? RELEASE_BOT_LAB : canonicalLab(value);

function jsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkReader({ comparison, scope, reader, policy }: VerifierInput): string[] {
  const refused: string[] = [];
  if (reader.repositoryId !== comparison.repositoryId || reader.ref !== "refs/heads/main") {
    refused.push("Verifier is outside the protected main workflow");
  }
  if (reader.revision !== policy.readerRevision) refused.push("Verifier revision differs from protected main");
  if (reader.policyRevision !== policy.policyRevision) refused.push("Verifier policy revision is incompatible");
  if (typeof scope !== "string" || !scope.trim()) refused.push("Protected review scope is empty");
  if (!Number.isSafeInteger(policy.requiredApprovals) || policy.requiredApprovals < 2) {
    refused.push("Verifier policy requires at least two independent approvals");
  }
  return refused;
}

function checkArtifact(
  artifact: Artifact, comparison: Comparison, policy: ProtectedPolicy, checkReceipt: CheckReceipt,
): string[] {
  const { expected, observedId, bytes } = artifact;
  if (observedId !== expected.id || !Number.isSafeInteger(expected.id) || expected.id < 1) {
    return ["Artifact ID differs from the authenticated inventory"];
  }
  if (!isDeepStrictEqual(expected.producer, policy.producer) || expected.producer.repositoryId !== comparison.repositoryId) {
    return ["Artifact producer is outside the protected policy"];
  }
  if (createHash("sha256").update(bytes).digest("hex") !== expected.digest) {
    return ["Artifact bytes differ from the authenticated digest"];
  }
  let receipt: unknown;
  try {
    receipt = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return ["Authenticated artifact is not a JSON receipt"];
  }
  if (!jsonObject(receipt) || receipt.schema !== policy.receiptSchema) return ["Unsupported CI receipt schema"];
  const { plan, execution } = receipt;
  if (!jsonObject(plan) || !Array.isArray(plan.checks) || plan.checks.length === 0 ||
      !isDeepStrictEqual(plan, policy.plan) || comparisonFields.some(key => plan[key] !== comparison[key]) ||
      plan.workflowRevision !== expected.producer.workflowRevision || plan.policyRevision !== policy.policyRevision ||
      receipt.planDigest !== policy.planDigest) {
    return ["CI receipt differs from the protected plan or tested tree"];
  }
  if (!jsonObject(execution) || !/^[1-9]\d*$/.test(expected.runId) || !Number.isSafeInteger(expected.attempt) ||
      expected.attempt < 1 || execution.runId !== expected.runId || execution.attempt !== expected.attempt ||
      execution.head !== comparison.head || execution.checkout !== comparison.checkout || execution.tree !== comparison.tree) {
    return ["CI receipt differs from the authenticated run attempt"];
  }
  try {
    const validated = checkReceipt(receipt);
    if (validated.ok === true) return [];
    return validated.gaps.length ? validated.gaps.map(gap => `CI receipt: ${gap}`) : ["CI receipt validation refused"];
  } catch {
    return ["CI receipt validation failed"];
  }
}

function checkApprovals(input: VerifierInput, missing: string[], refused: string[]): void {
  const { comparison, scope, policy, reviews, authorLabs } = input;
  const authors = new Set(authorLabs.map(authorLab));
  if (authors.has("")) refused.push("Author lab could not be resolved");
  const latest = new Map<string, Review>();
  for (const review of reviews) {
    if (review.repositoryId !== comparison.repositoryId || review.pullRequest !== comparison.pullRequest ||
        review.head !== comparison.head || review.scope !== scope) continue;
    const reviewer = canonicalIdentity(review.reviewer);
    const lab = canonicalLab(review.lab);
    if (!reviewer || !lab) {
      refused.push("Review identity is empty or lab could not be resolved");
      continue;
    }
    if (!Number.isSafeInteger(review.sequence) || review.sequence < 0) {
      refused.push("Review sequence must be a nonnegative safe integer");
      continue;
    }
    const previous = latest.get(reviewer);
    if (!previous || previous.sequence < review.sequence) latest.set(reviewer, { ...review, lab });
    if (previous?.sequence === review.sequence &&
        (previous.lab !== lab || previous.verdict !== review.verdict)) {
      refused.push("Conflicting review records at the same sequence");
    }
  }
  const approvingLabs = new Set<string>();
  for (const { lab, verdict } of latest.values()) {
    if (authors.has(lab)) continue;
    if (verdict === "approve") approvingLabs.add(lab);
    if (verdict === "changes") refused.push(`${lab} requested changes`);
    if (verdict === "withdraw") refused.push(`${lab} withdrew its approval`);
  }
  const needed = policy.requiredApprovals - approvingLabs.size;
  if (needed > 0) missing.push(`${needed} current approval(s) from other labs`);
}

/** Issue a shadow decision from protected observations and authenticated receipt bytes. */
export function verifyIndependentEvidence(input: VerifierInput, checkReceipt: CheckReceipt): VerifierDecision {
  const { comparison, liveBase, baseIsAncestor, artifact, policy } = input;
  const missing: string[] = [];
  const refused = checkReader(input);
  const trustedReader = refused.length === 0;
  if (comparison.base !== liveBase) refused.push("Comparison base differs from the current target");
  if (!baseIsAncestor) refused.push("The current target is not an ancestor of the PR head");
  if (artifact === null) {
    missing.push("Authenticated CI receipt");
  } else if (trustedReader) {
    refused.push(...checkArtifact(artifact, comparison, policy, checkReceipt));
  }
  checkApprovals(input, missing, refused);
  const binding: VerifierBinding = {
    comparison: { ...comparison },
    scope: input.scope,
    planDigest: policy.planDigest,
    run: artifact ? { runId: artifact.expected.runId, attempt: artifact.expected.attempt } : null,
  };
  return { decision: refused.length ? "refused" : missing.length ? "pending" : "pass", binding, missing, refused };
}
