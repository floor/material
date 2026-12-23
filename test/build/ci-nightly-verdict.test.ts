import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { GROUPS } from "../../scripts/ci-checks";
import {
  evaluateNightlyVerdict,
  validateQuarantinePolicy,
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

const VALID_ENTRY: QuarantineEntry = {
  id: "q-2049-timepicker-webkit",
  check: "matrix:check",
  engine: "webkit",
  stage: "conformance",
  signature: "timepicker period-am pressed marker did not settle",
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
      job: "browser (conformance-matrix)",
      check: "matrix:check",
      engine: "webkit",
      stage: "conformance",
      caseName: "timepicker period-am pressed",
      signature: "timepicker period-am pressed marker did not settle after 5000ms",
    },
  ],
};

describe("Item 5b: quarantine policy validation", () => {
  test("repository .github/ci-quarantine.json validates cleanly", () => {
    const raw = JSON.parse(readFileSync(join(ROOT, ".github/ci-quarantine.json"), "utf8")) as unknown;
    const res = validateQuarantinePolicy(raw, KNOWN_CHECKS);
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  test("rejects wildcards, unknown checks, duplicates, missing owner/evidence, closed/inverted expiry, and product regressions", () => {
    const cases: Array<{ name: string; entry: Record<string, unknown>; expectedError: string }> = [
      { name: "wildcard check", entry: { ...VALID_ENTRY, check: "matrix:*" }, expectedError: "wildcard" },
      { name: "wildcard signature", entry: { ...VALID_ENTRY, signature: "timepicker *" }, expectedError: "wildcard" },
      { name: "unknown check", entry: { ...VALID_ENTRY, check: "nonexistent:check" }, expectedError: "unknown check" },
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

  test("listed WebKit failure: assigned in watcher, release blocked until same-SHA passing rerun, allowed once recovered", () => {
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
      run: {
        ...BASE_RUN,
        rerunEvidence: {
          sha: SHA_RED,
          runId: "51328158049",
          attempt: 2,
          passedUnits: ["matrix:check"],
          unaffectedJobsGreen: true,
        },
      },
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

  test("negative controls: changed signature, second unlisted failure, expiry, closed issue, and stale rerun all block release", () => {
    const cases: Array<{ name: string; run: NightlyRunRecord; openIssues: Set<number>; nowUtc: string }> = [
      {
        name: "different assertion in same case",
        run: {
          ...BASE_RUN,
          rawFailures: [{ ...BASE_RUN.rawFailures[0]!, signature: "completely different assertion failure" }],
          rerunEvidence: { sha: SHA_RED, runId: "51328158049", attempt: 2, passedUnits: ["matrix:check"], unaffectedJobsGreen: true },
        },
        openIssues: new Set([2049]),
        nowUtc: NOW,
      },
      {
        name: "unlisted second failure in same job",
        run: {
          ...BASE_RUN,
          rawFailures: [
            BASE_RUN.rawFailures[0]!,
            { job: "browser (conformance-matrix)", check: "tooltip:check", engine: "webkit", stage: "browser", signature: "tooltip offset mismatch" },
          ],
          rerunEvidence: { sha: SHA_RED, runId: "51328158049", attempt: 2, passedUnits: ["matrix:check", "tooltip:check"], unaffectedJobsGreen: true },
        },
        openIssues: new Set([2049]),
        nowUtc: NOW,
      },
      {
        name: "expiry between approval and push",
        run: {
          ...BASE_RUN,
          rerunEvidence: { sha: SHA_RED, runId: "51328158049", attempt: 2, passedUnits: ["matrix:check"], unaffectedJobsGreen: true },
        },
        openIssues: new Set([2049]),
        nowUtc: "2026-12-26T00:00:00Z",
      },
      {
        name: "closed issue invalidates quarantine",
        run: {
          ...BASE_RUN,
          rerunEvidence: { sha: SHA_RED, runId: "51328158049", attempt: 2, passedUnits: ["matrix:check"], unaffectedJobsGreen: true },
        },
        openIssues: new Set(),
        nowUtc: NOW,
      },
      {
        name: "stale rerun on a different SHA",
        run: {
          ...BASE_RUN,
          rerunEvidence: { sha: SHA_OTHER, runId: "51328158049", attempt: 2, passedUnits: ["matrix:check"], unaffectedJobsGreen: true },
        },
        openIssues: new Set([2049]),
        nowUtc: NOW,
      },
    ];

    for (const tc of cases) {
      const verdict = evaluateNightlyVerdict({
        history: RED_HISTORY,
        run: tc.run,
        policy: ACTIVE_POLICY,
        knownChecks: KNOWN_CHECKS,
        openIssues: tc.openIssues,
        nightlyStops: "release",
        nowUtc: tc.nowUtc,
      });
      expect(verdict.release, tc.name).toBe("block");
      if (tc.name !== "stale rerun on a different SHA") {
        expect(verdict.watcher, tc.name).toBe("alert");
      }
    }
  });

  test("red followed by unreported tip preserves unresolved red; newer green clears; stale green (>36h) blocks release", () => {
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
