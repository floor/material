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
const SHA_CUT = "7dca54aa71111111111111111111111111111111";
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
  owner: "ci-maintainer",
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

const GREEN_RUN = (sha: string): NightlyRunRecord => ({
  testedSha: sha,
  runId: "51330000001",
  attempt: 1,
  policyRevision: sha,
  expectedUnits: ["matrix:check", "tooltip:check"],
  executedUnits: ["matrix:check", "tooltip:check"],
  rawFailures: [],
});

const VALID_RERUN = {
  sha: SHA_RED,
  runId: "51328158049",
  attempt: 2,
  completedAt: "2026-12-23T13:00:00Z",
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

  test("rejects wildcards, unknown checks, duplicates, trailing junk on evidenceUrl, missing fields, and missing knownChecks", () => {
    const cases: Array<{ name: string; entry: Record<string, unknown>; expectedError: string }> = [
      { name: "wildcard check", entry: { ...VALID_ENTRY, check: "matrix:*" }, expectedError: "wildcard" },
      { name: "wildcard job", entry: { ...VALID_ENTRY, job: "browser (*)" }, expectedError: "wildcard" },
      { name: "wildcard caseName", entry: { ...VALID_ENTRY, caseName: "timepicker *" }, expectedError: "wildcard" },
      { name: "wildcard signature", entry: { ...VALID_ENTRY, signature: "timepicker *" }, expectedError: "wildcard" },
      { name: "unknown check", entry: { ...VALID_ENTRY, check: "nonexistent:check" }, expectedError: "unknown check" },
      { name: "missing job", entry: { ...VALID_ENTRY, job: "" }, expectedError: "missing job" },
      { name: "missing caseName", entry: { ...VALID_ENTRY, caseName: "" }, expectedError: "missing caseName" },
      { name: "missing owner", entry: { ...VALID_ENTRY, owner: "" }, expectedError: "missing owner" },
      { name: "bad host evidence", entry: { ...VALID_ENTRY, evidenceUrl: "https://example.com" }, expectedError: "evidenceUrl" },
      { name: "trailing junk after evidenceUrl", entry: { ...VALID_ENTRY, evidenceUrl: `${VALID_ENTRY.evidenceUrl}/extra?foo=1` }, expectedError: "evidenceUrl" },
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

    const noKnown = validateQuarantinePolicy(ACTIVE_POLICY);
    expect(noKnown.ok).toBe(false);
    expect(noKnown.errors.some((e) => e.includes("knownChecks is required"))).toBe(true);
  });
});

describe("Item 5b: table-driven nightly verdict assessment", () => {
  test("(a) pinned release cut: a green strictly AFTER the cut does not certify the release; green AT or BELOW the cut does", () => {
    const historyAfterCut: NightlyCommitStatus[] = [
      { sha: SHA_TIP, state: "success", createdAt: "2026-12-23T14:00:00Z" },
      { sha: SHA_CUT, state: null },
      { sha: SHA_RED, state: "failure", createdAt: "2026-12-23T06:00:00Z" },
    ];
    const blocked = evaluateNightlyVerdict({
      history: historyAfterCut,
      releaseCutSha: SHA_CUT,
      run: BASE_RUN,
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(blocked.release).toBe("block");
    expect(blocked.testedSha).toBe(SHA_TIP);
    expect(blocked.certificateSha).toBe(SHA_RED);
    expect(blocked.ordinaryMerge).toBe("allow");

    const greenAtCut = evaluateNightlyVerdict({
      history: [
        { sha: SHA_TIP, state: null },
        { sha: SHA_CUT, state: "success", createdAt: "2026-12-23T12:00:00Z" },
      ],
      releaseCutSha: SHA_CUT,
      run: GREEN_RUN(SHA_CUT),
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(greenAtCut.release).toBe("allow");
    expect(greenAtCut.watcher).toBe("clear");

    const unknownCut = evaluateNightlyVerdict({
      history: [{ sha: SHA_TIP, state: "success", createdAt: "2026-12-23T12:00:00Z" }],
      releaseCutSha: SHA_CUT,
      run: GREEN_RUN(SHA_TIP),
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(unknownCut.release).toBe("block");
  });

  test("(b) recovery requires same runId, newer attempt, same SHA, exact (job, check, engine, caseName), and fresh completedAt", () => {
    const recovered = evaluateNightlyVerdict({
      history: RED_HISTORY,
      run: { ...BASE_RUN, rerunEvidence: VALID_RERUN },
      policy: ACTIVE_POLICY,
      knownChecks: KNOWN_CHECKS,
      openIssues: new Set([2049]),
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(recovered.release).toBe("allow");
    expect(recovered.watcher).toBe("assigned");
    expect(recovered.recoveryState).toBe("recovered");

    const badReruns: Array<{ name: string; history?: NightlyCommitStatus[]; rerun: typeof VALID_RERUN }> = [
      { name: "different runId", rerun: { ...VALID_RERUN, runId: "99999999999" } },
      { name: "reused attempt 1", rerun: { ...VALID_RERUN, attempt: 1 } },
      { name: "wrong engine in passedCases", rerun: { ...VALID_RERUN, passedCases: [{ ...TIMEPICKER_ID, engine: "chromium" }] } },
      { name: "wrong caseName in passedCases", rerun: { ...VALID_RERUN, passedCases: [{ ...TIMEPICKER_ID, caseName: "other case" }] } },
      { name: "wrong job in passedCases", rerun: { ...VALID_RERUN, passedCases: [{ ...TIMEPICKER_ID, job: "browser (other)" }] } },
      { name: "stale SHA", rerun: { ...VALID_RERUN, sha: SHA_OTHER } },
      { name: "undated rerun", rerun: { ...VALID_RERUN, completedAt: "" } },
      { name: "future rerun", rerun: { ...VALID_RERUN, completedAt: "2026-12-24T00:00:00Z" } },
      {
        name: "four-day-old red exceeds 36h freshness window",
        history: [{ sha: SHA_RED, state: "failure", createdAt: "2026-12-19T06:00:00Z" }],
        rerun: VALID_RERUN,
      },
    ];
    for (const tc of badReruns) {
      const verdict = evaluateNightlyVerdict({
        history: tc.history ?? RED_HISTORY,
        run: { ...BASE_RUN, rerunEvidence: tc.rerun },
        policy: ACTIVE_POLICY,
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
        nightlyStops: "release",
        nowUtc: NOW,
      });
      expect(verdict.release, tc.name).toBe("block");
    }
  });

  test("(c) undated green, future green, stale green (>36h), green with missing units, and empty expected/executed sets all block release", () => {
    const cases: Array<{ name: string; status: NightlyCommitStatus; run?: NightlyRunRecord | null }> = [
      { name: "undated green", status: { sha: SHA_TIP, state: "success" }, run: GREEN_RUN(SHA_TIP) },
      { name: "future green", status: { sha: SHA_TIP, state: "success", createdAt: "2026-12-24T00:00:00Z" }, run: GREEN_RUN(SHA_TIP) },
      { name: "stale green (>36h)", status: { sha: SHA_TIP, state: "success", createdAt: "2026-12-21T00:00:00Z" }, run: GREEN_RUN(SHA_TIP) },
      { name: "green without run record", status: { sha: SHA_TIP, state: "success", createdAt: "2026-12-23T12:00:00Z" }, run: null },
      {
        name: "green with missing expected unit",
        status: { sha: SHA_TIP, state: "success", createdAt: "2026-12-23T12:00:00Z" },
        run: { ...GREEN_RUN(SHA_TIP), expectedUnits: ["matrix:check", "tooltip:check"], executedUnits: ["tooltip:check"] },
      },
      {
        name: "green with empty expectedUnits",
        status: { sha: SHA_TIP, state: "success", createdAt: "2026-12-23T12:00:00Z" },
        run: { ...GREEN_RUN(SHA_TIP), expectedUnits: [], executedUnits: [] },
      },
    ];
    for (const tc of cases) {
      const verdict = evaluateNightlyVerdict({
        history: [tc.status],
        run: tc.run,
        policy: EMPTY_POLICY,
        knownChecks: KNOWN_CHECKS,
        nightlyStops: "release",
        nowUtc: NOW,
      });
      expect(verdict.release, tc.name).toBe("block");
    }
  });

  test("(d) exact normalized signatures, repeat-failure escalation, product failures, mandatory trusted inputs, empty sets, and finite UTC nowUtc", () => {
    const blockedCases: Array<{
      name: string;
      run: NightlyRunRecord;
      knownChecks?: ReadonlySet<string>;
      openIssues?: ReadonlySet<number>;
      nowUtc?: string;
    }> = [
      {
        name: "substring signature does not match",
        run: { ...BASE_RUN, rawFailures: [{ ...BASE_RUN.rawFailures[0]!, signature: `${VALID_ENTRY.signature} extra` }], rerunEvidence: VALID_RERUN },
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
      },
      {
        name: "repeat-failure escalation (consecutiveFailures >= 2) denies quarantine",
        run: { ...BASE_RUN, consecutiveFailures: 2, rerunEvidence: VALID_RERUN },
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
      },
      {
        name: "explicit escalationTriggered denies quarantine",
        run: { ...BASE_RUN, escalationTriggered: true, rerunEvidence: VALID_RERUN },
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
      },
      {
        name: "product classification never quarantined",
        run: { ...BASE_RUN, rawFailures: [{ ...BASE_RUN.rawFailures[0]!, classification: "product" }], rerunEvidence: VALID_RERUN },
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
      },
      {
        name: "missing failure classification fails closed (affirmative classification only)",
        run: {
          ...BASE_RUN,
          rawFailures: [{ ...BASE_RUN.rawFailures[0]!, classification: undefined as unknown as "flake" }],
          rerunEvidence: VALID_RERUN,
        },
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
      },
      {
        name: "missing knownChecks fails closed",
        run: { ...BASE_RUN, rerunEvidence: VALID_RERUN },
        openIssues: new Set([2049]),
      },
      {
        name: "missing openIssues fails closed",
        run: { ...BASE_RUN, rerunEvidence: VALID_RERUN },
        knownChecks: KNOWN_CHECKS,
      },
      {
        name: "empty expectedUnits on red run fails closed",
        run: { ...BASE_RUN, expectedUnits: [], executedUnits: [], rerunEvidence: VALID_RERUN },
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
      },
      {
        name: "invalid nowUtc fails closed",
        run: { ...BASE_RUN, rerunEvidence: VALID_RERUN },
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
        nowUtc: "not-a-date",
      },
    ];
    for (const tc of blockedCases) {
      const verdict = evaluateNightlyVerdict({
        history: RED_HISTORY,
        run: tc.run,
        policy: ACTIVE_POLICY,
        knownChecks: tc.knownChecks,
        openIssues: tc.openIssues,
        nightlyStops: "release",
        nowUtc: tc.nowUtc ?? NOW,
      });
      expect(verdict.release, tc.name).toBe("block");
      expect(verdict.watcher, tc.name).toBe("alert");
    }
  });

  test("replay 51322623906 (missing coverage), red+unreported tip, and ordinary merge stays open under nightlyStops=release", () => {
    const missing = evaluateNightlyVerdict({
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
    expect(missing.ordinaryMerge).toBe("allow");
    expect(missing.release).toBe("block");
    expect(missing.watcher).toBe("alert");
    expect(missing.recoveryState).toBe("missing_coverage");
    expect(missing.missingUnits).toEqual(["matrix:check", "carousel-fluid:check"]);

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
  });
});

describe("Item 5b: review round controls", () => {
  test("requires real run ids, non-blank units, and every failed check in plan and execution before green or recovery", () => {
    const green = (
      overrides: Partial<NightlyRunRecord>,
    ) =>
      evaluateNightlyVerdict({
        history: [{ sha: SHA_TIP, state: "success", createdAt: "2026-12-23T12:00:00Z" }],
        run: { ...GREEN_RUN(SHA_TIP), ...overrides },
        policy: EMPTY_POLICY,
        knownChecks: KNOWN_CHECKS,
        nightlyStops: "release",
        nowUtc: NOW,
      });

    const greenWithoutRunId = green({ runId: "" });
    expect(greenWithoutRunId.release).toBe("block");
    expect(greenWithoutRunId.watcher).toBe("alert");

    const greenWithBlankRunId = green({ runId: "   " });
    expect(greenWithBlankRunId.release).toBe("block");
    expect(greenWithBlankRunId.watcher).toBe("alert");

    const greenWithBlankUnits = green({
      expectedUnits: ["matrix:check", "  "],
      executedUnits: ["matrix:check", "  "],
    });
    expect(greenWithBlankUnits.release).toBe("block");
    expect(greenWithBlankUnits.watcher).toBe("alert");

    const red = (overrides: Partial<NightlyRunRecord>) =>
      evaluateNightlyVerdict({
        history: RED_HISTORY,
        run: { ...BASE_RUN, rerunEvidence: VALID_RERUN, ...overrides },
        policy: ACTIVE_POLICY,
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
        nightlyStops: "release",
        nowUtc: NOW,
      });

    const redWithoutRunId = red({ runId: "", rerunEvidence: { ...VALID_RERUN, runId: "" } });
    expect(redWithoutRunId.release).toBe("block");
    expect(redWithoutRunId.watcher).toBe("alert");

    const redWithBlankExtraUnit = red({
      expectedUnits: ["matrix:check", "  "],
      executedUnits: ["matrix:check", "  "],
    });
    expect(redWithBlankExtraUnit.release).toBe("block");
    expect(redWithBlankExtraUnit.watcher).toBe("alert");

    const failedCheckOutsidePlanAndExecution = red({
      expectedUnits: ["tooltip:check"],
      executedUnits: ["tooltip:check"],
    });
    expect(failedCheckOutsidePlanAndExecution.release).toBe("block");
    expect(failedCheckOutsidePlanAndExecution.watcher).toBe("alert");
    expect(failedCheckOutsidePlanAndExecution.recoveryState).toBe("missing_coverage");

    const failedCheckExecutedButNotPlanned = red({
      expectedUnits: ["tooltip:check"],
      executedUnits: ["tooltip:check", "matrix:check"],
    });
    expect(failedCheckExecutedButNotPlanned.release).toBe("block");
    expect(failedCheckExecutedButNotPlanned.watcher).toBe("alert");
    expect(failedCheckExecutedButNotPlanned.recoveryState).toBe("missing_coverage");

    const failedCheckPlannedButNotExecuted = red({
      expectedUnits: ["matrix:check", "tooltip:check"],
      executedUnits: ["tooltip:check"],
    });
    expect(failedCheckPlannedButNotExecuted.release).toBe("block");
    expect(failedCheckPlannedButNotExecuted.watcher).toBe("alert");
  });

  test("separates the at-or-below-cut certificate from the full-history newest status in both directions", () => {
    const newerRedHistory: NightlyCommitStatus[] = [
      { sha: SHA_TIP, state: "failure", createdAt: "2026-12-23T14:00:00Z" },
      { sha: SHA_CUT, state: "success", createdAt: "2026-12-23T12:00:00Z" },
    ];

    const newerRedOnMergeRules = evaluateNightlyVerdict({
      history: newerRedHistory,
      releaseCutSha: SHA_CUT,
      run: GREEN_RUN(SHA_CUT),
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "merge",
      nowUtc: NOW,
    });
    expect(newerRedOnMergeRules.release).toBe("block");
    expect(newerRedOnMergeRules.ordinaryMerge).toBe("block");
    expect(newerRedOnMergeRules.watcher).toBe("alert");

    const newerRedOnReleaseRules = evaluateNightlyVerdict({
      history: newerRedHistory,
      releaseCutSha: SHA_CUT,
      run: GREEN_RUN(SHA_CUT),
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(newerRedOnReleaseRules.release).toBe("block");
    expect(newerRedOnReleaseRules.ordinaryMerge).toBe("allow");
    expect(newerRedOnReleaseRules.watcher).toBe("alert");

    const redCutWithNewerGreen = evaluateNightlyVerdict({
      history: [
        { sha: SHA_TIP, state: "success", createdAt: "2026-12-23T14:00:00Z" },
        { sha: SHA_CUT, state: "failure", createdAt: "2026-12-23T06:00:00Z" },
      ],
      releaseCutSha: SHA_CUT,
      run: GREEN_RUN(SHA_TIP),
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(redCutWithNewerGreen.release).toBe("block");
    expect(redCutWithNewerGreen.ordinaryMerge).toBe("allow");
    expect(redCutWithNewerGreen.watcher).toBe("clear");
  });

  test("rejects a rerun that completed at or before the recorded failure time", () => {
    const rerunAt = (completedAt: string) =>
      evaluateNightlyVerdict({
        history: [{ sha: SHA_RED, state: "failure", createdAt: "2026-12-23T14:00:00Z" }],
        run: { ...BASE_RUN, rerunEvidence: { ...VALID_RERUN, completedAt } },
        policy: ACTIVE_POLICY,
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
        nightlyStops: "release",
        nowUtc: NOW,
      });

    const beforeFailure = rerunAt("2026-12-23T13:00:00Z");
    expect(beforeFailure.release).toBe("block");
    expect(beforeFailure.watcher).toBe("assigned");

    const atFailure = rerunAt("2026-12-23T14:00:00Z");
    expect(atFailure.release).toBe("block");
    expect(atFailure.watcher).toBe("assigned");

    const afterFailure = rerunAt("2026-12-23T14:30:00Z");
    expect(afterFailure.release).toBe("allow");
    expect(afterFailure.watcher).toBe("assigned");
  });

  test("two-green cut and tip with separate run records gives allow, allow and clear", () => {
    const history: NightlyCommitStatus[] = [
      { sha: SHA_TIP, state: "success", createdAt: "2026-12-23T14:00:00Z" },
      { sha: SHA_CUT, state: "success", createdAt: "2026-12-23T12:00:00Z" },
    ];
    const runs: Record<string, NightlyRunRecord> = {
      [SHA_TIP]: GREEN_RUN(SHA_TIP),
      [SHA_CUT]: GREEN_RUN(SHA_CUT),
    };
    for (const nightlyStops of ["release", "merge"] as const) {
      const verdict = evaluateNightlyVerdict({
        history,
        releaseCutSha: SHA_CUT,
        runs,
        policy: EMPTY_POLICY,
        knownChecks: KNOWN_CHECKS,
        nightlyStops,
        nowUtc: NOW,
      });
      expect(verdict.release, nightlyStops).toBe("allow");
      expect(verdict.ordinaryMerge, nightlyStops).toBe("allow");
      expect(verdict.watcher, nightlyStops).toBe("clear");
      expect(verdict.recoveryState, nightlyStops).toBe("green");
      expect(verdict.testedSha, nightlyStops).toBe(SHA_TIP);
      expect(verdict.liveSha, nightlyStops).toBe(SHA_TIP);
      expect(verdict.certificateSha, nightlyStops).toBe(SHA_CUT);
    }

    const onlyTipRecord = evaluateNightlyVerdict({
      history,
      releaseCutSha: SHA_CUT,
      runs: { [SHA_TIP]: GREEN_RUN(SHA_TIP) },
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "merge",
      nowUtc: NOW,
    });
    expect(onlyTipRecord.release).toBe("block");
    expect(onlyTipRecord.ordinaryMerge).toBe("allow");
    expect(onlyTipRecord.watcher).toBe("clear");
    expect(onlyTipRecord.liveSha).toBe(SHA_TIP);
    expect(onlyTipRecord.certificateSha).toBe(SHA_CUT);

    const onlyCutRecord = evaluateNightlyVerdict({
      history,
      releaseCutSha: SHA_CUT,
      runs: { [SHA_CUT]: GREEN_RUN(SHA_CUT) },
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "merge",
      nowUtc: NOW,
    });
    expect(onlyCutRecord.release).toBe("allow");
    expect(onlyCutRecord.ordinaryMerge).toBe("block");
    expect(onlyCutRecord.watcher).toBe("alert");
    expect(onlyCutRecord.liveSha).toBe(SHA_TIP);
    expect(onlyCutRecord.certificateSha).toBe(SHA_CUT);
  });

  test("a missing release cut blocks only release and keeps a healthy watcher clear", () => {
    const unknownCut = evaluateNightlyVerdict({
      history: [{ sha: SHA_TIP, state: "success", createdAt: "2026-12-23T14:00:00Z" }],
      releaseCutSha: SHA_CUT,
      runs: { [SHA_TIP]: GREEN_RUN(SHA_TIP) },
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(unknownCut.release).toBe("block");
    expect(unknownCut.ordinaryMerge).toBe("allow");
    expect(unknownCut.watcher).toBe("clear");
    expect(unknownCut.recoveryState).toBe("green");
    expect(unknownCut.testedSha).toBe(SHA_TIP);
    expect(unknownCut.liveSha).toBe(SHA_TIP);
    expect(unknownCut.certificateSha).toBeNull();

    const noStatusAtCut = evaluateNightlyVerdict({
      history: [
        { sha: SHA_TIP, state: "success", createdAt: "2026-12-23T14:00:00Z" },
        { sha: SHA_CUT, state: null },
      ],
      releaseCutSha: SHA_CUT,
      runs: { [SHA_TIP]: GREEN_RUN(SHA_TIP) },
      policy: EMPTY_POLICY,
      knownChecks: KNOWN_CHECKS,
      nightlyStops: "merge",
      nowUtc: NOW,
    });
    expect(noStatusAtCut.release).toBe("block");
    expect(noStatusAtCut.ordinaryMerge).toBe("allow");
    expect(noStatusAtCut.watcher).toBe("clear");
    expect(noStatusAtCut.certificateSha).toBeNull();
  });

  test("green tip over red cut reports live and certificate shas separately", () => {
    const verdict = evaluateNightlyVerdict({
      history: [
        { sha: SHA_TIP, state: "success", createdAt: "2026-12-23T14:00:00Z" },
        { sha: SHA_CUT, state: "failure", createdAt: "2026-12-23T06:00:00Z" },
      ],
      releaseCutSha: SHA_CUT,
      runs: {
        [SHA_TIP]: GREEN_RUN(SHA_TIP),
        [SHA_CUT]: { ...BASE_RUN, testedSha: SHA_CUT },
      },
      policy: ACTIVE_POLICY,
      knownChecks: KNOWN_CHECKS,
      openIssues: new Set([2049]),
      nightlyStops: "release",
      nowUtc: NOW,
    });
    expect(verdict.release).toBe("block");
    expect(verdict.ordinaryMerge).toBe("allow");
    expect(verdict.watcher).toBe("clear");
    expect(verdict.recoveryState).toBe("green");
    expect(verdict.testedSha).toBe(SHA_TIP);
    expect(verdict.liveSha).toBe(SHA_TIP);
    expect(verdict.certificateSha).toBe(SHA_CUT);
  });

  test("requires positive decimal run ids, positive integer attempts, and a non-blank policyRevision for quarantine", () => {
    const green = (overrides: Partial<NightlyRunRecord>) =>
      evaluateNightlyVerdict({
        history: [{ sha: SHA_TIP, state: "success", createdAt: "2026-12-23T12:00:00Z" }],
        run: { ...GREEN_RUN(SHA_TIP), ...overrides },
        policy: EMPTY_POLICY,
        knownChecks: KNOWN_CHECKS,
        nightlyStops: "release",
        nowUtc: NOW,
      });
    const greenBadRunId = green({ runId: "not-a-run" });
    expect(greenBadRunId.release).toBe("block");
    expect(greenBadRunId.watcher).toBe("alert");
    const greenZeroAttempt = green({ attempt: 0 });
    expect(greenZeroAttempt.release).toBe("block");
    expect(greenZeroAttempt.watcher).toBe("alert");

    const red = (overrides: Partial<NightlyRunRecord>) =>
      evaluateNightlyVerdict({
        history: RED_HISTORY,
        run: { ...BASE_RUN, rerunEvidence: VALID_RERUN, ...overrides },
        policy: ACTIVE_POLICY,
        knownChecks: KNOWN_CHECKS,
        openIssues: new Set([2049]),
        nightlyStops: "release",
        nowUtc: NOW,
      });
    const redBadRunId = red({ runId: "not-a-run", rerunEvidence: { ...VALID_RERUN, runId: "not-a-run" } });
    expect(redBadRunId.release).toBe("block");
    expect(redBadRunId.watcher).toBe("alert");
    const rerunBadRunId = red({ rerunEvidence: { ...VALID_RERUN, runId: "not-a-run" } });
    expect(rerunBadRunId.release).toBe("block");

    const attemptZeroToOne = red({ attempt: 0, rerunEvidence: { ...VALID_RERUN, attempt: 1 } });
    expect(attemptZeroToOne.release).toBe("block");
    expect(attemptZeroToOne.watcher).toBe("alert");
    const rerunAttemptZero = red({ rerunEvidence: { ...VALID_RERUN, attempt: 0 } });
    expect(rerunAttemptZero.release).toBe("block");

    const blankPolicyRevision = red({ policyRevision: "   " });
    expect(blankPolicyRevision.release).toBe("block");
    expect(blankPolicyRevision.watcher).toBe("alert");
  });
});
