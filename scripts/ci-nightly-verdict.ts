// scripts/ci-nightly-verdict.ts
//
// Shared nightly verdict reader and quarantine policy validator (Item 5b).
// Pure TypeScript with zero `node_modules` dependencies so GitHub workflows,
// local tooling, and TeamCLI's lane/watcher share the same contract and inputs.

export type NightlyStopsRule = "release" | "merge";
export type NightlyEngine = "chromium" | "firefox" | "webkit";
export type NightlyFailureStage = "setup" | "browser" | "conformance" | "test";
export type NightlyFailureClassification = "flake" | "infrastructure" | "product";

export interface FailureIdentity {
  job: string;
  check: string;
  engine: NightlyEngine;
  caseName: string;
}

export interface QuarantineEntry extends FailureIdentity {
  id: string;
  stage: NightlyFailureStage;
  signature: string;
  evidenceUrl: string;
  issue: number;
  owner: string;
  startedAt: string;
  expiresAt: string;
}

export interface QuarantinePolicy {
  version: 1;
  entries: QuarantineEntry[];
}

export interface NightlyFailure extends FailureIdentity {
  stage: NightlyFailureStage;
  signature: string;
  classification: NightlyFailureClassification;
}

export interface NightlyRerunEvidence {
  sha: string;
  runId: string;
  attempt: number;
  completedAt: string;
  passedCases: readonly FailureIdentity[];
  unaffectedJobsGreen: boolean;
}

export interface NightlyCommitStatus {
  sha: string;
  state: "success" | "failure" | "error" | "pending" | null;
  createdAt?: string;
}

export interface NightlyRunRecord {
  testedSha: string;
  runId: string;
  attempt: number;
  policyRevision: string;
  expectedUnits: readonly string[];
  executedUnits: readonly string[];
  rawFailures: readonly NightlyFailure[];
  /** Number of consecutive red nightlies for the same incident (>= 2 triggers repeat-failure escalation). */
  consecutiveFailures?: number;
  /** Explicit repeat-failure escalation flag (denies quarantine exemption when true). */
  escalationTriggered?: boolean;
  rerunEvidence?: NightlyRerunEvidence | null;
}

export interface NightlyVerdictInput {
  /** First-parent commits on `next` from newest tip backwards, each with its newest `nightly` status. */
  history: readonly NightlyCommitStatus[];
  /** Pinned release cut SHA on first-parent `next`; a green strictly above this cut never certifies the release. */
  releaseCutSha?: string;
  /** Latest nightly run record for the evaluated commit (required to prove complete coverage on both green and recovered paths). */
  run?: NightlyRunRecord | null;
  /** Trusted run records keyed by tested commit SHA, for separate live and certificate evaluations. */
  runs?: Readonly<Record<string, NightlyRunRecord>>;
  /** Reviewed quarantine policy read from the trusted branch (never the PR under evaluation). */
  policy: QuarantinePolicy;
  /** Known valid check names from `GROUPS` (mandatory when policy has entries). */
  knownChecks?: ReadonlySet<string>;
  /** Currently open issue numbers in the repository (mandatory when policy has entries). */
  openIssues?: ReadonlySet<number>;
  /** Owner rule from fast-lane-rules.json (`redNext.nightly.nightlyStops`). Defaults to `"release"`. */
  nightlyStops?: NightlyStopsRule;
  /** Current decision timestamp in strict UTC ISO-8601 (`...Z`). */
  nowUtc: string;
  /** Freshness window in hours for a green or recovered nightly on `next`. Defaults to 36. */
  maxAgeHours?: number;
}

export interface NightlyVerdict {
  release: "allow" | "block";
  ordinaryMerge: "allow" | "block";
  watcher: "clear" | "assigned" | "alert";
  recoveryState: "green" | "recovered" | "unrecovered" | "missing_coverage" | "stale";
  /** Live full-history tested SHA; pairs with watcher, ordinaryMerge, and recoveryState (same as liveSha). */
  testedSha: string | null;
  /** Live full-history tested SHA (same value as testedSha). */
  liveSha: string | null;
  /** At-or-below-cut certificate SHA for release, or null when the cut has no usable status. */
  certificateSha: string | null;
  policyRevision: string | null;
  matchedEntryIds: string[];
  unmatchedFailures: NightlyFailure[];
  missingUnits: string[];
  reasons: string[];
}

const VALID_ENGINES = new Set<string>(["chromium", "firefox", "webkit"]);
const VALID_STAGES = new Set<string>(["setup", "browser", "conformance", "test"]);
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const EVIDENCE_URL_RE = /^https:\/\/github\.com\/floor\/material\/actions\/runs\/\d+(?:\/attempts\/\d+)?$/;
const WILDCARD_RE = /[*?[\]]/;
const MAX_QUARANTINE_MS = 14 * 24 * 60 * 60 * 1000;

export const parseStrictUtcMs = (value: string | undefined): number | null => {
  if (typeof value !== "string" || !ISO_UTC_RE.test(value)) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const canonical = value.replace(/(?:\.(\d{1,3}))?Z$/, (_, fraction?: string) =>
    `.${(fraction ?? "").padEnd(3, "0")}Z`,
  );
  return new Date(ms).toISOString() === canonical ? ms : null;
};

const normalizeSignature = (value: string): string => value.trim().replace(/\s+/g, " ");

const identityKey = (id: FailureIdentity): string =>
  `${id.job}\0${id.check}\0${id.engine}\0${id.caseName}`;

export function matchQuarantineEntry(
  entries: readonly QuarantineEntry[],
  failure: NightlyFailure,
): QuarantineEntry | undefined {
  const signature = normalizeSignature(failure.signature);
  return entries.find((entry) =>
    entry.job === failure.job &&
    entry.check === failure.check &&
    entry.engine === failure.engine &&
    entry.caseName === failure.caseName &&
    entry.stage === failure.stage &&
    entry.signature === signature,
  );
}

export function validateQuarantinePolicy(
  raw: unknown,
  knownChecks?: ReadonlySet<string>,
): { ok: boolean; errors: string[]; policy: QuarantinePolicy | null } {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["quarantine policy must be a JSON object"], policy: null };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) errors.push(`unsupported quarantine policy version: ${String(obj.version)}`);
  if (!Array.isArray(obj.entries)) {
    errors.push("quarantine policy entries must be an array");
    return { ok: false, errors, policy: null };
  }
  if (obj.entries.length > 0 && (!knownChecks || knownChecks.size === 0)) {
    errors.push("knownChecks is required to validate a non-empty quarantine policy");
  }

  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const entries: QuarantineEntry[] = [];

  for (let i = 0; i < obj.entries.length; i++) {
    const item = obj.entries[i] as Record<string, unknown> | null;
    const prefix = `entries[${i}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push(`${prefix}: must be an object`);
      continue;
    }
    if (item.productRegression === true) {
      errors.push(`${prefix}: product regressions cannot enter quarantine`);
    }
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const job = typeof item.job === "string" ? item.job.trim() : "";
    const check = typeof item.check === "string" ? item.check.trim() : "";
    const engine = typeof item.engine === "string" ? item.engine.trim() : "";
    const caseName = typeof item.caseName === "string" ? item.caseName.trim() : "";
    const stage = typeof item.stage === "string" ? item.stage.trim() : "";
    const signature = typeof item.signature === "string" ? normalizeSignature(item.signature) : "";
    const evidenceUrl = typeof item.evidenceUrl === "string" ? item.evidenceUrl.trim() : "";
    const owner = typeof item.owner === "string" ? item.owner.trim() : "";
    const startedAt = typeof item.startedAt === "string" ? item.startedAt.trim() : "";
    const expiresAt = typeof item.expiresAt === "string" ? item.expiresAt.trim() : "";
    const issue = typeof item.issue === "number" && Number.isInteger(item.issue) && item.issue > 0 ? item.issue : 0;

    if (!id) errors.push(`${prefix}: missing id`);
    else if (seenIds.has(id)) errors.push(`${prefix}: duplicate id ${JSON.stringify(id)}`);
    else seenIds.add(id);

    if (!job) errors.push(`${prefix}: missing job`);
    else if (WILDCARD_RE.test(job)) errors.push(`${prefix}: wildcard not allowed in job ${JSON.stringify(job)}`);

    if (!check) errors.push(`${prefix}: missing check`);
    else if (WILDCARD_RE.test(check)) errors.push(`${prefix}: wildcard not allowed in check ${JSON.stringify(check)}`);
    else if (knownChecks && knownChecks.size > 0 && !knownChecks.has(check)) {
      errors.push(`${prefix}: unknown check ${JSON.stringify(check)}`);
    }

    if (!VALID_ENGINES.has(engine)) errors.push(`${prefix}: invalid engine ${JSON.stringify(engine)}`);

    if (!caseName) errors.push(`${prefix}: missing caseName`);
    else if (WILDCARD_RE.test(caseName)) errors.push(`${prefix}: wildcard not allowed in caseName ${JSON.stringify(caseName)}`);

    if (!VALID_STAGES.has(stage)) errors.push(`${prefix}: invalid stage ${JSON.stringify(stage)}`);

    if (!signature) errors.push(`${prefix}: missing signature`);
    else if (WILDCARD_RE.test(signature)) errors.push(`${prefix}: wildcard not allowed in signature`);

    if (!EVIDENCE_URL_RE.test(evidenceUrl)) errors.push(`${prefix}: missing or invalid evidenceUrl`);
    if (!issue) errors.push(`${prefix}: missing positive integer issue`);
    if (!owner) errors.push(`${prefix}: missing owner`);

    const startMs = parseStrictUtcMs(startedAt);
    const endMs = parseStrictUtcMs(expiresAt);
    if (startMs === null) errors.push(`${prefix}: invalid startedAt UTC timestamp`);
    if (endMs === null) errors.push(`${prefix}: invalid finite expiresAt UTC timestamp`);
    if (startMs !== null && endMs !== null) {
      if (endMs <= startMs) errors.push(`${prefix}: expiresAt must be after startedAt`);
      if (endMs - startMs > MAX_QUARANTINE_MS) errors.push(`${prefix}: quarantine duration exceeds 14 days`);
    }

    const dedupeKey = `${job}\0${check}\0${engine}\0${caseName}\0${stage}\0${signature}`;
    if (seenKeys.has(dedupeKey)) {
      errors.push(`${prefix}: duplicate quarantine key for ${job}/${check}/${engine}/${caseName}/${stage}`);
    } else {
      seenKeys.add(dedupeKey);
    }

    entries.push({
      id,
      job,
      check,
      engine: engine as NightlyEngine,
      caseName,
      stage: stage as NightlyFailureStage,
      signature,
      evidenceUrl,
      issue,
      owner,
      startedAt,
      expiresAt,
    });
  }

  return {
    ok: errors.length === 0,
    errors,
    policy: errors.length === 0 ? { version: 1, entries } : null,
  };
}

function isActiveEntry(
  entry: QuarantineEntry,
  nowMs: number,
  openIssues: ReadonlySet<number>,
): { active: boolean; reason?: string } {
  const startMs = parseStrictUtcMs(entry.startedAt);
  const endMs = parseStrictUtcMs(entry.expiresAt);
  if (startMs === null || endMs === null || nowMs < startMs) {
    return { active: false, reason: `entry ${entry.id} not yet active` };
  }
  if (nowMs >= endMs) {
    return { active: false, reason: `entry ${entry.id} expired at ${entry.expiresAt}` };
  }
  if (!openIssues.has(entry.issue)) {
    return { active: false, reason: `entry ${entry.id} issue #${entry.issue} is closed` };
  }
  return { active: true };
}

function checkFreshUtc(timestamp: string | undefined, nowMs: number, maxAgeMs: number, label: string): string | null {
  const ms = parseStrictUtcMs(timestamp);
  if (ms === null) return `${label} is missing or not a valid UTC timestamp`;
  if (ms > nowMs) return `${label} (${timestamp}) is in the future relative to decision time`;
  if (nowMs - ms > maxAgeMs) return `${label} (${timestamp}) exceeds freshness window`;
  return null;
}

/**
 * Compute separate assessments for the release gate, ordinary merges, and the
 * watcher from the same recorded nightly history, run record, and trusted
 * quarantine policy.
 */
export function evaluateNightlyVerdict(input: NightlyVerdictInput): NightlyVerdict {
  const nightlyStops: NightlyStopsRule = input.nightlyStops ?? "release";
  const ordinaryMergeOnRed: "allow" | "block" = nightlyStops === "merge" ? "block" : "allow";
  const maxAgeMs = (input.maxAgeHours ?? 36) * 60 * 60 * 1000;
  const reasons: string[] = [];

  // Fail closed on missing, malformed, or non-finite decision timestamps.
  const nowMs = parseStrictUtcMs(input.nowUtc);
  if (nowMs === null) {
    return {
      release: "block",
      ordinaryMerge: ordinaryMergeOnRed,
      watcher: "alert",
      recoveryState: "stale",
      testedSha: input.run?.testedSha ?? null,
      liveSha: null,
      certificateSha: null,
      policyRevision: input.run?.policyRevision ?? null,
      matchedEntryIds: [],
      unmatchedFailures: [],
      missingUnits: [],
      reasons: [`invalid or non-finite decision timestamp nowUtc: ${JSON.stringify(input.nowUtc)}`],
    };
  }

  const validation = validateQuarantinePolicy(input.policy, input.knownChecks);
  if (!validation.ok) {
    reasons.push(...validation.errors.map((e) => `invalid quarantine policy: ${e}`));
  }
  const hasEntries = Array.isArray(input.policy?.entries) && input.policy.entries.length > 0;
  if (hasEntries && !input.openIssues) {
    reasons.push("openIssues is required to verify a non-empty quarantine policy");
  }

  const isTerminal = (c: NightlyCommitStatus): boolean =>
    c.state === "success" || c.state === "failure" || c.state === "error";
  const RUN_ID_RE = /^[1-9][0-9]*$/;
  const positiveRunId = (value: unknown): value is string =>
    typeof value === "string" && RUN_ID_RE.test(value);
  const positiveAttempt = (value: unknown): boolean =>
    typeof value === "number" && Number.isInteger(value) && value >= 1;
  const nonBlankString = (value: unknown): value is string =>
    typeof value === "string" && value.trim().length > 0;
  const nonBlankUnits = (units: readonly string[]): boolean =>
    Array.isArray(units) && units.every((unit) => typeof unit === "string" && unit.trim().length > 0);

  // The pinned release cut bounds only the release certificate. The merge and
  // watcher assessments always read the full first-parent history.
  let cutIndex: number | null = null;
  let cutNotFound = false;
  if (input.releaseCutSha !== undefined) {
    cutIndex = input.history.findIndex((c) => c.sha === input.releaseCutSha);
    if (cutIndex === -1) {
      cutIndex = null;
      cutNotFound = true;
      reasons.push(`pinned release cut ${input.releaseCutSha} not found in first-parent next history`);
    }
  }

  const cutHistory = cutIndex === null ? input.history : input.history.slice(cutIndex);
  const aboveCutHistory = cutIndex === null ? [] : input.history.slice(0, cutIndex);
  const newestFull = input.history.find(isTerminal);
  const newestCut = cutIndex !== null ? cutHistory.find(isTerminal) : undefined;
  const newestAboveCut = aboveCutHistory.find(isTerminal);

  if (!newestFull) {
    return {
      release: "block",
      ordinaryMerge: ordinaryMergeOnRed,
      watcher: "alert",
      recoveryState: "stale",
      testedSha: null,
      liveSha: null,
      certificateSha: null,
      policyRevision: input.run?.policyRevision ?? null,
      matchedEntryIds: [],
      unmatchedFailures: [],
      missingUnits: [],
      reasons: [
        ...reasons,
        ...(cutNotFound
          ? []
          : [
              input.releaseCutSha === undefined
                ? "no nightly status on next within 36h"
                : "no nightly status on next at or below the release cut within 36h",
            ]),
      ],
    };
  }

  const recordFor = (sha: string): NightlyRunRecord | null | undefined => {
    if (input.runs && Object.prototype.hasOwnProperty.call(input.runs, sha)) return input.runs[sha];
    return input.run;
  };

  interface StatusAssessment {
    greenValid: boolean;
    recovered: boolean;
    watcher: "clear" | "assigned" | "alert";
    ordinaryMerge: "allow" | "block";
    recoveryState: NightlyVerdict["recoveryState"];
    testedSha: string;
    policyRevision: string | null;
    matchedEntryIds: string[];
    unmatchedFailures: NightlyFailure[];
    missingUnits: string[];
  }

  const assessGreen = (status: NightlyCommitStatus): StatusAssessment => {
    const testedSha = status.sha;
    const run = recordFor(testedSha);
    const base = (): StatusAssessment => ({
      greenValid: false,
      recovered: false,
      watcher: "alert",
      ordinaryMerge: ordinaryMergeOnRed,
      recoveryState: "missing_coverage",
      testedSha,
      policyRevision: run?.policyRevision ?? null,
      matchedEntryIds: [],
      unmatchedFailures: [],
      missingUnits: [],
    });

    const freshnessErr = checkFreshUtc(status.createdAt, nowMs, maxAgeMs, `green nightly on ${testedSha.slice(0, 9)}`);
    if (freshnessErr) {
      reasons.push(freshnessErr);
      return { ...base(), recoveryState: "stale" };
    }
    if (!run || run.testedSha !== testedSha) {
      reasons.push(`green nightly on ${testedSha.slice(0, 9)} has no matching coverage run record`);
      return base();
    }
    if (!positiveRunId(run.runId)) {
      reasons.push("green nightly has missing or invalid runId");
      return base();
    }
    if (!positiveAttempt(run.attempt)) {
      reasons.push("green nightly has invalid attempt");
      return base();
    }
    if (run.expectedUnits.length === 0 || run.executedUnits.length === 0) {
      reasons.push("green nightly has empty expectedUnits or executedUnits");
      return base();
    }
    if (!nonBlankUnits(run.expectedUnits) || !nonBlankUnits(run.executedUnits)) {
      reasons.push("green nightly has blank expectedUnits or executedUnits entries");
      return base();
    }
    const executed = new Set(run.executedUnits);
    const missingUnits = run.expectedUnits.filter((unit) => !executed.has(unit));
    if (missingUnits.length > 0 || run.rawFailures.length > 0) {
      if (missingUnits.length > 0) reasons.push(`green nightly missing expected unit(s): ${missingUnits.join(", ")}`);
      if (run.rawFailures.length > 0) reasons.push("green nightly still records raw failures");
      return {
        ...base(),
        policyRevision: run.policyRevision,
        missingUnits,
        unmatchedFailures: [...run.rawFailures],
      };
    }
    return {
      greenValid: true,
      recovered: false,
      watcher: "clear",
      ordinaryMerge: "allow",
      recoveryState: "green",
      testedSha,
      policyRevision: run.policyRevision,
      matchedEntryIds: [],
      unmatchedFailures: [],
      missingUnits: [],
    };
  };

  const assessRed = (status: NightlyCommitStatus): StatusAssessment => {
    const testedSha = status.sha;
    const run = recordFor(testedSha);
    if (!run || run.testedSha !== testedSha) {
      reasons.push(`nightly red on ${testedSha.slice(0, 9)} with no matching run record`);
      return {
        greenValid: false,
        recovered: false,
        watcher: "alert",
        ordinaryMerge: ordinaryMergeOnRed,
        recoveryState: "unrecovered",
        testedSha,
        policyRevision: run?.policyRevision ?? null,
        matchedEntryIds: [],
        unmatchedFailures: [],
        missingUnits: [],
      };
    }

    const runIdValid = positiveRunId(run.runId);
    if (!runIdValid) {
      reasons.push("nightly run record has missing or invalid runId");
    }
    const attemptValid = positiveAttempt(run.attempt);
    if (!attemptValid) {
      reasons.push("nightly run record has invalid attempt");
    }
    const policyRevisionValid = nonBlankString(run.policyRevision);
    if (!policyRevisionValid) {
      reasons.push("quarantine evidence requires a non-blank policyRevision");
    }
    const emptyPlan = run.expectedUnits.length === 0 || run.executedUnits.length === 0;
    if (emptyPlan) {
      reasons.push("empty expectedUnits or executedUnits in nightly run record");
    }
    const expectedValid = nonBlankUnits(run.expectedUnits);
    const executedValid = nonBlankUnits(run.executedUnits);
    if (!expectedValid || !executedValid) {
      reasons.push("nightly run record has blank expectedUnits or executedUnits entries");
    }
    const executed = new Set(run.executedUnits);
    const planned = new Set(run.expectedUnits);
    const missingUnits = run.expectedUnits.filter((unit) => !executed.has(unit));
    if (missingUnits.length > 0) {
      reasons.push(`missing expected nightly unit(s): ${missingUnits.join(", ")}`);
    }
    const uncoveredFailedChecks = [
      ...new Set(
        run.rawFailures
          .map((failure) => failure.check)
          .filter((check) => !planned.has(check) || !executed.has(check)),
      ),
    ];
    if (uncoveredFailedChecks.length > 0) {
      reasons.push(
        `failed check(s) absent from planned and executed units: ${uncoveredFailedChecks.map((c) => String(c)).join(", ")}`,
      );
    }
    const coverageInvalid =
      emptyPlan ||
      !expectedValid ||
      !executedValid ||
      !runIdValid ||
      !attemptValid ||
      !policyRevisionValid ||
      missingUnits.length > 0 ||
      uncoveredFailedChecks.length > 0;

    const escalated =
      run.escalationTriggered === true ||
      (typeof run.consecutiveFailures === "number" && run.consecutiveFailures >= 2);
    if (escalated) {
      reasons.push("repeat-failure escalation active; quarantine exemption denied");
    }

    const matchedEntryIds: string[] = [];
    const unmatchedFailures: NightlyFailure[] = [];
    const trustedOpenIssues = input.openIssues;

    for (const failure of run.rawFailures) {
      if (failure.classification !== "flake" && failure.classification !== "infrastructure") {
        unmatchedFailures.push(failure);
        reasons.push(
          `failure classification (${String(failure.classification ?? "missing")}) cannot be quarantined: ${failure.job}/${failure.check} (${failure.engine}/${failure.caseName})`,
        );
        continue;
      }
      if (!validation.ok || !trustedOpenIssues || escalated) {
        unmatchedFailures.push(failure);
        continue;
      }
      const candidate = matchQuarantineEntry(validation.policy?.entries ?? [], failure);
      if (!candidate) {
        unmatchedFailures.push(failure);
        reasons.push(
          `unlisted failure: ${failure.job}/${failure.check} (${failure.engine}/${failure.caseName}/${failure.stage}): ${failure.signature}`,
        );
        continue;
      }
      const statusOfEntry = isActiveEntry(candidate, nowMs, trustedOpenIssues);
      if (!statusOfEntry.active) {
        unmatchedFailures.push(failure);
        reasons.push(
          `inactive quarantine for ${failure.check} (${failure.engine}/${failure.caseName}): ${statusOfEntry.reason}`,
        );
        continue;
      }
      if (!matchedEntryIds.includes(candidate.id)) matchedEntryIds.push(candidate.id);
    }

    const allFailuresQuarantined =
      validation.ok &&
      !escalated &&
      !coverageInvalid &&
      Boolean(!hasEntries || trustedOpenIssues) &&
      run.rawFailures.length > 0 &&
      unmatchedFailures.length === 0;

    // Verify fresh, dated passing replacement evidence on the SAME SHA, SAME runId,
    // strictly newer attempt, covering EVERY exact failed (job, check, engine, caseName),
    // completed after the recorded failure and within the 36h freshness window.
    let recovered = false;
    let staleRecovery = false;
    if (allFailuresQuarantined && run.rerunEvidence) {
      const rerun = run.rerunEvidence;
      const passedKeys = new Set(rerun.passedCases.map(identityKey));
      const sameSha = rerun.sha === testedSha;
      const rerunRunIdValid = positiveRunId(rerun.runId);
      const sameRun = rerunRunIdValid && rerun.runId === run.runId;
      const newerAttempt = positiveAttempt(rerun.attempt) && rerun.attempt > run.attempt;
      const missingPassed = run.rawFailures.filter((f) => !passedKeys.has(identityKey(f)));
      const rerunFreshnessErr = checkFreshUtc(rerun.completedAt, nowMs, maxAgeMs, "rerun completedAt");
      const statusFreshnessErr = checkFreshUtc(
        status.createdAt,
        nowMs,
        maxAgeMs,
        `red nightly on ${testedSha.slice(0, 9)}`,
      );
      const statusMs = parseStrictUtcMs(status.createdAt);
      const rerunMs = parseStrictUtcMs(rerun.completedAt);

      if (!sameSha) {
        reasons.push(`stale rerun evidence: rerun SHA ${rerun.sha.slice(0, 9)} != tested SHA ${testedSha.slice(0, 9)}`);
      } else if (!sameRun) {
        reasons.push(`mismatched rerun runId: ${rerun.runId} != ${run.runId}`);
      } else if (!newerAttempt) {
        reasons.push(`rerun attempt ${rerun.attempt} is not newer than failed attempt ${run.attempt}`);
      } else if (statusFreshnessErr) {
        staleRecovery = true;
        reasons.push(statusFreshnessErr);
      } else if (rerunFreshnessErr) {
        staleRecovery = true;
        reasons.push(rerunFreshnessErr);
      } else if (statusMs !== null && rerunMs !== null && rerunMs <= statusMs) {
        reasons.push(
          `rerun completedAt (${rerun.completedAt}) is not after the recorded failure (${status.createdAt})`,
        );
      } else if (!rerun.unaffectedJobsGreen) {
        reasons.push("unaffected nightly jobs are not all green");
      } else if (missingPassed.length > 0) {
        const names = missingPassed.map((f) => `${f.job}/${f.check}/${f.engine}/${f.caseName}`);
        reasons.push(`rerun missing passing evidence for: ${names.join(", ")}`);
      } else {
        recovered = true;
      }
    } else if (allFailuresQuarantined) {
      reasons.push("quarantined failure still requires verified fresh passing rerun evidence on the same run and SHA before release");
    }

    const watcher: "clear" | "assigned" | "alert" = allFailuresQuarantined ? "assigned" : "alert";
    const recoveryState: NightlyVerdict["recoveryState"] = coverageInvalid
      ? "missing_coverage"
      : staleRecovery
        ? "stale"
        : recovered
          ? "recovered"
          : "unrecovered";

    return {
      greenValid: false,
      recovered,
      watcher,
      ordinaryMerge: ordinaryMergeOnRed,
      recoveryState,
      testedSha,
      policyRevision: run.policyRevision,
      matchedEntryIds,
      unmatchedFailures,
      missingUnits,
    };
  };

  const liveStatus = newestFull;
  const live = liveStatus.state === "success" ? assessGreen(liveStatus) : assessRed(liveStatus);

  const certificateStatus: NightlyCommitStatus | undefined =
    input.releaseCutSha === undefined
      ? newestFull
      : cutIndex !== null
        ? newestCut
        : undefined;
  let certificate: StatusAssessment | null = null;
  if (certificateStatus) {
    if (certificateStatus.sha === liveStatus.sha) {
      certificate = live;
    } else {
      certificate = certificateStatus.state === "success"
        ? assessGreen(certificateStatus)
        : assessRed(certificateStatus);
    }
  } else if (!cutNotFound) {
    reasons.push("no nightly status on next at or below the release cut within 36h");
  }

  const newerRedAboveCut =
    cutIndex !== null &&
    newestAboveCut !== undefined &&
    (newestAboveCut.state === "failure" || newestAboveCut.state === "error");
  if (newerRedAboveCut && newestAboveCut) {
    reasons.push(`nightly red above the release cut on ${newestAboveCut.sha.slice(0, 9)}`);
  }

  const certificateOk = certificate !== null && (certificate.greenValid || certificate.recovered);
  const release: "allow" | "block" = certificateOk && !newerRedAboveCut ? "allow" : "block";

  return {
    release,
    ordinaryMerge: live.ordinaryMerge,
    watcher: live.watcher,
    recoveryState: live.recoveryState,
    testedSha: liveStatus.sha,
    liveSha: liveStatus.sha,
    certificateSha: certificateStatus?.sha ?? null,
    policyRevision: live.policyRevision,
    matchedEntryIds: live.matchedEntryIds,
    unmatchedFailures: live.unmatchedFailures,
    missingUnits: live.missingUnits,
    reasons,
  };
}
