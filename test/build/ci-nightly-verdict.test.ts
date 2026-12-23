import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { GROUPS } from "../../scripts/ci-checks";
import {
  evaluateNightlyVerdict,
  validateQuarantinePolicy,
  type FailureIdentity,
  type NightlyCommitStatus,
  type NightlyRunRecord,
  type QuarantineEntry,
  type QuarantinePolicy,
} from "../../scripts/ci-nightly-verdict";

const ROOT = resolve(import.meta.dir, "../..");
const KNOWN_CHECKS = new Set<string>(GROUPS.flatMap((g) => [...g.checks]));
const SHA_RED = "9d243478f88f397d50d476103ec39270537512f0";
const SHA_TIP = "6581bcf5e76f93e16b207f4c269b609417502a2a";
const SHA_OTHER = "54a83ebc798016867f7177072716025799999999";
const NOW = "2026-12-23T15:00:00Z";

const TIMEPICKER_ID: FailureIdentity = {
  job: "browser (conformance-matrix)",
  check: "matrix:check",
  engine: "webkit",
  caseName: "timepicker period-am pressed",
};

const VALID_ENTRY: QuarantineEntry = {
  id: "q-2049-timepicker-webkit",
  ...TIMEPICKER_ID,
  stage: "conformance",
  signature: "timepicker period-am pressed marker did not settle after 5000ms",
  evidenceUrl: "https://github.com/floor/material/actions/runs/51328158049",
  issue: 2049,
  owner: "auditor-gemini",
  startedAt: "2026-12-23T12:00:00Z",
  expiresAt: "2026-12-25T12:00:00Z",
};

const EMPTY_POLICY: QuarantinePolicy = { version: 1, entries: [] };
const ACTIVE_POLICY: QuarantinePolicy = { version: 1, entries: [VALID_ENTRY] };

const RED_HISTORY: NightlyCommitStatus[] = [
  { sha: SHA_RED, state: "failure", createdAt: "2026-12-23T06:00:00Z" },
];

const BASE_RUN: NightlyRunRecord = {
  testedSha: SHA_RED,
  runId: "51328158049",
  attempt: 1,
  policyRevision: SHA_RED,
  expectedUnits: ["matrix:check", "tooltip:check"],
  executedUnits: ["matrix:check", "tooltip:check"],
  rawFailures: [
    {
      ...TIMEPICKER_ID,
      stage: "conformance",
      signature: "timepicker period-am pressed marker did not settle after 5000ms",
      classification: "flake",
    },
  ],
};

const VALID_RERUN = {
  sha: SHA_RED,
  runId: "51328158049",
  attempt: 2,
  passedCases: [TIMEPICKER_ID],
  unaffectedJobsGreen: true,
};

describe("Item 5b: quarantine policy validation", () => {
  test("repository .github/ci-quarantine.json validates cleanly", () => {
    const raw = JSON.parse(readFileSync(join(ROOT, ".github/ci-quarantine.json"), "utf8")) as unknown;
    const res = validateQuarantinePolicy(raw, KNOWN_CHECKS);
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  test("rejects wildcards, unknown checks, duplicates, missing job/case/owner/evidence, inverted/long expiry, product regressions, and missing knownChecks", () => {
    const cases: Array<{ name: string; entry: Record<string, unknown>; expectedError: string }> = [
      { name: "wildcard check", entry: { ...VALID_ENTRY, check: "matrix:*" }, expectedError: "wildcard" },
      { name: "wildcard job", entry: { ...VALID_ENTRY, job: "browser (*)" }, expectedError: "wildcard" },
      { name: "wildcard caseName", entry: { ...VALID_ENTRY, caseName: "timepicker *" }, expectedError: "wildcard" },
      { name: "wildcard signature", entry: { ...VALID_ENTRY, signature: "timepicker *" }, expectedError: "wildcard" },
      { name: "unknown check", entry: { ...VALID_ENTRY, check: "nonexistent:check" }, expectedError: "unknown check" },
      { name: "missing job", entry: { ...VALID_ENTRY, job: "" }, expectedError: "missing job" },
      { name: "missing caseName", entry: { ...VALID_ENTRY, caseName: "" }, expectedError: "missing caseName" },
      { name: "missing owner", entry: { ...VALID_ENTRY, owner: "" }, expectedError: "missing owner" },
      { name: "missing evidence", entry: { ...VALID_ENTRY, evidenceUrl: "https://example.com" }, expectedError: "evidenceUrl" },
      { name: "inverted expiry", entry: { ...VALID_ENTRY, expiresAt: "2026-12-22T00:00:00Z" }, expectedError: "after startedAt" },
      { name: "duration > 14d", entry: { ...VALID_ENTRY, expiresAt: "2027-02-01T00:00:00Z" }, expectedError: "exceeds 14 days" },
      { name: "product regression", entry: { ...VALID_ENTRY, productRegression: true }, expectedError: "product regressions" },
    ];
    for (const tc of cases) {
      const res = validateQuarantinePolicy({ version: 1, entries: [tc.entry] }, KNOWN_CHECKS);
      expect(res.ok, tc.name).toBe(false);
      expect(res.errors.some((e) => e.includes(tc.expectedError)), tc.name).toBe(true);
    }

    const dup = validateQuarantinePolicy({ version: 1, entries: [VALID_ENTRY, { ...VALID_ENTRY, id: "q-dup" }] }, KNOWN_CHECKS);
    expect(dup.ok).toBe(false);
    expect(dup.errors.some((e) => e.includes("duplicate quarantine key"))).toBe(true);

    // Non-empty policy without knownChecks fails closed.
    const noKnown = validateQuarantinePolicy(ACTIVE_POLICY);
    expect(noKnown.ok).toBe(false);
    expect(noKnown.errors.some((e) => e.includes("knownChecks is required"))).toBe(true);
  });
});

describe("Item 5b: table-driven nightly verdict assessment", () => {
  test("replay 51322623906 where affected checks never ran: ordinary merge proceeds, release stays blocked, watcher alerts", () => {
    const verdict = evaluateNightlyVerdict({
      history: RED_HISTORY,
      run: {
        ...BASE_RUN,
        runId: "51322623906",
        expectedUnits: ["matrix:check", "tooltip:check", "carousel-fluid:check"],
        executedUnits: ["tooltip:check"],
        rawFailures: [],
      },
      policy: ACTIVE_POLICY,
      knownChecks: KNOWN_CHECKS,
      openIssues: new Set([2049]),
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(verdict.ordinaryMerge).toBe("allow");
    expect(verdict.release).toBe("block");
    expect(verdict.watcher).toBe("alert");
    expect(verdict.recoveryState).toBe("missing_coverage");
    expect(verdict.missingUnits).toEqual(["matrix:check", "carousel-fluid:check"]);
  });

  test("listed WebKit flake: assigned in watcher, release blocked until same-run newer-attempt exact-case rerun passes", () => {
    const unrecovered = evaluateNightlyVerdict({
      history: RED_HISTORY,
      run: BASE_RUN,
      policy: ACTIVE_POLICY,
      knownChecks: KNOWN_CHECKS,
      openIssues: new Set([2049]),
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(unrecovered.watcher).toBe("assigned");
    expect(unrecovered.ordinaryMerge).toBe("allow");
    expect(unrecovered.release).toBe("block");
    expect(unrecovered.matchedEntryIds).toEqual([VALID_ENTRY.id]);

    const recovered = evaluateNightlyVerdict({
      history: RED_HISTORY,
      run: { ...BASE_RUN, rerunEvidence: VALID_RERUN },
      policy: ACTIVE_POLICY,
      knownChecks: KNOWN_CHECKS,
      openIssues: new Set([2049]),
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(recovered.watcher).toBe("assigned");
    expect(recovered.ordinaryMerge).toBe("allow");
    expect(recovered.release).toBe("allow");
    expect(recovered.recoveryState).toBe("recovered");
  });

  test("Thisbe findings: exact typed failure identity, product vs flake separation, strict rerun proof, mandatory trusted inputs, and finite UTC nowUtc", () => {
    // 1. Substring signature, different caseName, different job, or product classification must NOT match.
    const identityFailures: Array<{ name: string; failure: NightlyRunRecord["rawFailures"][number] }> = [
      { name: "substring signature only", failure: { ...BASE_RUN.rawFailures[0]!, signature: `${VALID_ENTRY.signature} (extra)` } },
      { name: "different caseName", failure: { ...BASE_RUN.rawFailures[0]!, caseName: "timepicker period-pm pressed" } },
      { name: "different job", failure: { ...BASE_RUN.rawFailures[0]!, job: "browser (other-shard)" } },
      { name: "product classification never quarantined", failure: { ...BASE_RUN.rawFailures[0]!, classification: "product" } },
    ];
    for (const tc of identityFailures) {
      const verdict = evaluateNightlyVerdict({
        history: RED_HISTORY,
        run: { ...BASE_RUN, rawFailures: [tc.failure], rerunEvidence: VALID_RERUN },
        policy: ACTIVE_POLICY,
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
        nightlyStops: "release",
        nowUtc: NOW,
      });
      expect(verdict.release, tc.name).toBe("block");
      expect(verdict.watcher, tc.name).toBe("alert");
    }

    // 2. Recovery rejects wrong runId, non-newer attempt, wrong engine, wrong caseName, wrong job, or wrong SHA.
    const badReruns: Array<{ name: string; rerun: typeof VALID_RERUN }> = [
      { name: "different runId", rerun: { ...VALID_RERUN, runId: "99999999999" } },
      { name: "same attempt (not newer)", rerun: { ...VALID_RERUN, attempt: 1 } },
      { name: "wrong engine in passedCases", rerun: { ...VALID_RERUN, passedCases: [{ ...TIMEPICKER_ID, engine: "chromium" }] } },
      { name: "wrong caseName in passedCases", rerun: { ...VALID_RERUN, passedCases: [{ ...TIMEPICKER_ID, caseName: "other case" }] } },
      { name: "wrong job in passedCases", rerun: { ...VALID_RERUN, passedCases: [{ ...TIMEPICKER_ID, job: "browser (other)" }] } },
      { name: "stale SHA", rerun: { ...VALID_RERUN, sha: SHA_OTHER } },
    ];
    for (const tc of badReruns) {
      const verdict = evaluateNightlyVerdict({
        history: RED_HISTORY,
        run: { ...BASE_RUN, rerunEvidence: tc.rerun },
        policy: ACTIVE_POLICY,
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
        nightlyStops: "release",
        nowUtc: NOW,
      });
      expect(verdict.release, tc.name).toBe("block");
    }

    // 3. Mandatory knownChecks and openIssues when policy is non-empty.
    const missingKnown = evaluateNightlyVerdict({
      history: RED_HISTORY,
      run: { ...BASE_RUN, rerunEvidence: VALID_RERUN },
      policy: ACTIVE_POLICY,
      openIssues: new Set([2049]),
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(missingKnown.release).toBe("block");
    expect(missingKnown.watcher).toBe("alert");

    const missingOpenIssues = evaluateNightlyVerdict({
      history: RED_HISTORY,
      run: { ...BASE_RUN, rerunEvidence: VALID_RERUN },
      policy: ACTIVE_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(missingOpenIssues.release).toBe("block");
    expect(missingOpenIssues.watcher).toBe("alert");

    // 4. Non-finite or malformed nowUtc fails closed (never disables expiry).
    for (const badNow of ["", "not-a-date", "2026-12-23T15:00:00+01:00"]) {
      const verdict = evaluateNightlyVerdict({
        history: RED_HISTORY,
        run: { ...BASE_RUN, rerunEvidence: VALID_RERUN },
        policy: ACTIVE_POLICY,
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
        nightlyStops: "release",
        nowUtc: badNow,
      });
      expect(verdict.release, badNow).toBe("block");
      expect(verdict.watcher, badNow).toBe("alert");
    }
  });

  test("expiry, closed issue, unlisted second failure, red+unreported tip, newer green, and stale green (>36h)", () => {
    const expired = evaluateNightlyVerdict({
      history: RED_HISTORY,
      run: { ...BASE_RUN, rerunEvidence: VALID_RERUN },
      policy: ACTIVE_POLICY,
      knownChecks: KNOWN_CHECKS,
      openIssues: new Set([2049]),
      nightlyStops: "release",
      nowUtc: "2026-12-26T00:00:00Z",
    });
    expect(expired.release).toBe("block");
    expect(expired.watcher).toBe("alert");

    const closedIssue = evaluateNightlyVerdict({
      history: RED_HISTORY,
      run: { ...BASE_RUN, rerunEvidence: VALID_RERUN },
      policy: ACTIVE_POLICY,
      knownChecks: KNOWN_CHECKS,
      openIssues: new Set(),
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(closedIssue.release).toBe("block");
    expect(closedIssue.watcher).toBe("alert");

    const secondFailure = evaluateNightlyVerdict({
      history: RED_HISTORY,
      run: {
        ...BASE_RUN,
        rawFailures: [
          BASE_RUN.rawFailures[0]!,
          { job: "browser (conformance-matrix)", check: "tooltip:check", engine: "webkit", caseName: "tooltip offset", stage: "browser", signature: "tooltip offset mismatch", classification: "flake" },
        ],
        rerunEvidence: VALID_RERUN,
      },
      policy: ACTIVE_POLICY,
      knownChecks: KNOWN_CHECKS,
      openIssues: new Set([2049]),
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(secondFailure.release).toBe("block");
    expect(secondFailure.watcher).toBe("alert");

    const redThenUnreported = evaluateNightlyVerdict({
      history: [
        { sha: SHA_TIP, state: null },
        { sha: SHA_RED, state: "failure", createdAt: "2026-12-23T06:00:00Z" },
      ],
      run: BASE_RUN,
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(redThenUnreported.release).toBe("block");
    expect(redThenUnreported.ordinaryMerge).toBe("allow");
    expect(redThenUnreported.testedSha).toBe(SHA_RED);

    const mergeStops = evaluateNightlyVerdict({
      history: [
        { sha: SHA_TIP, state: null },
        { sha: SHA_RED, state: "failure", createdAt: "2026-12-23T06:00:00Z" },
      ],
      run: BASE_RUN,
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "merge",
      nowUtc: NOW,
    });
    expect(mergeStops.ordinaryMerge).toBe("block");

    const newerGreen = evaluateNightlyVerdict({
      history: [
        { sha: SHA_TIP, state: "success", createdAt: "2026-12-23T12:00:00Z" },
        { sha: SHA_RED, state: "failure", createdAt: "2026-12-23T06:00:00Z" },
      ],
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(newerGreen.release).toBe("allow");
    expect(newerGreen.ordinaryMerge).toBe("allow");
    expect(newerGreen.watcher).toBe("clear");
    expect(newerGreen.recoveryState).toBe("green");

    const staleGreen = evaluateNightlyVerdict({
      history: [{ sha: SHA_TIP, state: "success", createdAt: "2026-12-21T00:00:00Z" }],
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(staleGreen.release).toBe("block");
    expect(staleGreen.recoveryState).toBe("stale");
  });
});
