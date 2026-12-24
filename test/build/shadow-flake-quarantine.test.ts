import { expect, test } from "bun:test";
import { evaluateNightlyVerdict } from "../../scripts/ci-nightly-verdict";
import {
  evaluateCandidateQuarantine,
  type CandidateQuarantine,
  type CandidateRetryReceipt,
} from "../../scripts/shadow-flake-quarantine";

const sha = "358dc82cb0041277c793511c34678148ef9a1b0d";
const failedAt = "2026-12-13T06:00:00Z";
const timeout = {
  job: "conformance-matrix", check: "matrix:check", engine: "webkit", caseName: "card",
  stage: "conformance", classification: "flake",
  signature: "settle: the document timed out waiting for animation completion after 2000 ms (running animations: none)",
} as const;
const { job, check, engine } = timeout;
const webkitUnit = { job, check, engine } as const;
const chromiumUnit = { ...webkitUnit, engine: "chromium" } as const;
const timeoutCase = { ...webkitUnit, caseName: timeout.caseName };
const original = {
  id: "49073782796/1",
  completedAt: failedAt, firstFailureAt: failedAt,
  units: [{ ...webkitUnit, result: "fail" }, { ...chromiumUnit, result: "pass" }],
  failures: [timeout],
} as const;
const input: CandidateQuarantine = {
  sha, planDigest: "test-plan", policyRevision: "trusted-policy",
  nowUtc: "2026-12-13T06:30:00Z", requiredUnits: [webkitUnit, chromiumUnit],
  original: { ...original, sha, planDigest: "test-plan", policyRevision: "trusted-policy" },
  knownChecks: new Set([check]), openIssues: new Set([1632]),
  policy: {
    version: 1,
    entries: [{
      ...timeout, id: "card-webkit-settle", issue: 1632,
      evidenceUrl: "https://github.com/floor/material/actions/runs/49073782796",
      owner: "conformance", startedAt: "2026-12-13T05:30:00Z", expiresAt: "2026-12-14T05:30:00Z",
    }],
  },
  retries: [],
};

const claim = {
  id: "49073782796/2", originalId: original.id, sha, planDigest: input.planDigest,
  policyRevision: input.policyRevision, cleanWorker: true,
  startedAt: "2026-12-13T06:05:00Z", cases: [timeoutCase],
};
const passed: CandidateRetryReceipt = {
  ...claim, result: "pass", completedAt: "2026-12-13T06:10:00Z", passedCases: [timeoutCase],
};

test("the filed WebKit timeout allows one exact retry while keeping full candidate coverage", () => {
  const decision = evaluateCandidateQuarantine(input);
  expect(decision).toMatchObject({
    outcome: "retry", deadline: "2026-12-13T07:00:00.000Z",
    attemptsRemaining: 1, cases: [timeoutCase], issues: [1632],
  });
  expect(decision.requiredUnits).toEqual(input.requiredUnits);
  expect(evaluateCandidateQuarantine({ ...input, retries: [{ ...claim, result: "pending" }] }).outcome).toBe("red");
  expect(evaluateCandidateQuarantine({ ...input, retries: [passed] })).toMatchObject({
    outcome: "pass", requiredUnits: input.requiredUnits, attemptsRemaining: 0,
  });
});

test("a real list-item geometry assertion from #884 stays red and a changed signature cannot use the timeout policy", () => {
  const assertion = {
    ...timeout, job: "list-conformance", check: "list-conformance:check",
    caseName: "standard one-line list trailing slot at density zero",
    classification: "product" as const, signature: "trailing slot gap: expected 16px, measured 12px",
  };
  const failedList = { job: assertion.job, check: assertion.check, engine: assertion.engine };
  expect(evaluateCandidateQuarantine({
    ...input, requiredUnits: [failedList],
    original: { ...input.original, units: [{ ...failedList, result: "fail" }], failures: [assertion] },
  }).outcome).toBe("red");

  expect(evaluateCandidateQuarantine({
    ...input, original: { ...input.original, failures: [{ ...timeout, signature: assertion.signature }] },
  })).toMatchObject({ outcome: "red", attemptsRemaining: 0 });
});

test("missing and skipped checks stay red even with a passing targeted retry", () => {
  for (const units of [
    [{ ...webkitUnit, result: "fail" }] as const,
    [{ ...webkitUnit, result: "fail" }, { ...chromiumUnit, result: "skipped" }] as const,
  ]) {
    expect(evaluateCandidateQuarantine({ ...input, original: { ...input.original, units }, retries: [passed] }))
      .toMatchObject({ outcome: "red", missingUnits: [chromiumUnit], requiredUnits: input.requiredUnits });
  }
  expect(evaluateCandidateQuarantine({ ...input, retries: [{
    ...passed, passedCases: [{ ...timeoutCase, engine: "chromium" }],
  }] }).outcome).toBe("red");
});

test("expires at 60 minutes including at the boundary, and respects an earlier policy expiry or a closed issue", () => {
  expect(evaluateCandidateQuarantine({ ...input, nowUtc: "2026-12-13T06:59:59.999Z" }).outcome).toBe("retry");
  expect(evaluateCandidateQuarantine({ ...input, nowUtc: "2026-12-13T07:00:00Z" }).outcome).toBe("red");
  expect(evaluateCandidateQuarantine({ ...input, nowUtc: "2026-12-13T07:00:00Z", retries: [passed] }).outcome).toBe("red");
  expect(evaluateCandidateQuarantine({
    ...input, policy: { version: 1, entries: [{ ...input.policy.entries[0]!, expiresAt: "2026-12-13T06:20:00Z" }] },
  }).outcome).toBe("red");
  expect(evaluateCandidateQuarantine({ ...input, openIssues: new Set() }).outcome).toBe("red");
});

test("never retries a second failure or accepts a third attempt, even under a replacement run", () => {
  const failed: CandidateRetryReceipt = { ...claim, result: "fail", completedAt: passed.completedAt };
  expect(evaluateCandidateQuarantine({ ...input, retries: [failed] })).toMatchObject({
    outcome: "red", attemptsRemaining: 0,
  });
  expect(evaluateCandidateQuarantine({ ...input, retries: [failed, { ...passed, id: "49073782797/1" }] }))
    .toMatchObject({ outcome: "red", attemptsRemaining: 0 });
  for (const receipt of [
    { ...passed, sha: "different-head" }, { ...passed, planDigest: "different-plan" },
    { ...passed, policyRevision: "different-policy" }, { ...passed, originalId: "different-receipt" },
    { ...passed, cleanWorker: false }, { ...passed, startedAt: failedAt, completedAt: failedAt },
  ]) {
    expect(evaluateCandidateQuarantine({ ...input, retries: [receipt] }).outcome).toBe("red");
  }
});

test("candidate deadline is tied to the first failure, while the existing nightly reader stays compatible", () => {
  const nowUtc = "2026-12-13T07:05:00Z";
  const legacy = evaluateNightlyVerdict({
    nowUtc, policy: input.policy, openIssues: input.openIssues, knownChecks: input.knownChecks,
    history: [{ sha, state: "failure", createdAt: failedAt }],
    run: {
      testedSha: sha, runId: "49073782796", attempt: 1, policyRevision: input.policyRevision,
      expectedUnits: [check], executedUnits: [check], rawFailures: [timeout],
      rerunEvidence: {
        sha, runId: "49073782796", attempt: 2, completedAt: "2026-12-13T06:40:00Z",
        passedCases: [timeoutCase], unaffectedJobsGreen: true,
      },
    },
  });
  expect(legacy.recoveryState).toBe("recovered");
  expect(evaluateCandidateQuarantine({
    ...input, nowUtc, original: { ...input.original, completedAt: "2026-12-13T06:20:00Z" },
  })).toMatchObject({ outcome: "red", reason: "Quarantine expired" });
});

test("every matched quarantine must be active when the retry starts", () => {
  for (const startedAt of ["2026-12-13T06:06:00Z", "2026-12-13T06:20:00Z"]) {
    const policy = { version: 1 as const, entries: [{ ...input.policy.entries[0]!, startedAt }] };
    expect(evaluateCandidateQuarantine({ ...input, policy, retries: [passed] })).toMatchObject({
      outcome: "red", attemptsRemaining: 0,
    });
  }
  const policy = {
    version: 1 as const, entries: [{ ...input.policy.entries[0]!, startedAt: passed.startedAt }],
  };
  expect(evaluateCandidateQuarantine({ ...input, policy, retries: [passed] }).outcome).toBe("pass");
});

test("rejects a retry with a nonexistent calendar day", () => {
  const policy = {
    version: 1 as const,
    entries: [{
      ...input.policy.entries[0]!,
      startedAt: "2026-03-02T05:30:00Z", expiresAt: "2026-03-03T05:30:00Z",
    }],
  };
  expect(evaluateCandidateQuarantine({
    ...input, nowUtc: "2026-03-02T06:30:00Z", policy,
    original: {
      ...input.original, firstFailureAt: "2026-03-02T06:00:00Z", completedAt: "2026-03-02T06:00:00Z",
    },
    retries: [{
      ...passed, startedAt: "2026-02-30T06:05:00Z", completedAt: "2026-02-30T06:10:00Z",
    }],
  })).toMatchObject({ outcome: "red", attemptsRemaining: 0 });
});
