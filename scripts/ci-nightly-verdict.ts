// scripts/ci-nightly-verdict.ts
//
// Shared nightly verdict reader and quarantine policy validator (Item 5b).
// Pure TypeScript with zero `node_modules` dependencies so GitHub workflows,
// local tooling, and TeamCLI's lane/watcher share the same contract and inputs.

export type NightlyStopsRule = "release" | "merge";
export type NightlyEngine = "chromium" | "firefox" | "webkit";
export type NightlyFailureStage = "setup" | "browser" | "conformance" | "test";

export interface QuarantineEntry {
  id: string;
  check: string;
  engine: NightlyEngine;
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

export interface NightlyFailure {
  job: string;
  check: string;
  engine: NightlyEngine;
  stage: NightlyFailureStage;
  caseName?: string;
  signature: string;
}

export interface NightlyRerunEvidence {
  sha: string;
  runId: string;
  attempt: number;
  passedUnits: readonly string[];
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
  rerunEvidence?: NightlyRerunEvidence | null;
}

export interface NightlyVerdictInput {
  /** First-parent commits on `next` from newest tip backwards, each with its newest `nightly` status. */
  history: readonly NightlyCommitStatus[];
  /** Latest nightly run record (when a red or recovered run is under assessment). */
  run?: NightlyRunRecord | null;
  /** Reviewed quarantine policy read from the trusted branch (never the PR under evaluation). */
  policy: QuarantinePolicy;
  /** Known valid check names from `GROUPS` (used to reject unknown checks). */
  knownChecks?: ReadonlySet<string>;
  /** Currently open issue numbers in the repository (closed issues invalidate a quarantine entry). */
  openIssues?: ReadonlySet<number>;
  /** Owner rule from fast-lane-rules.json (`redNext.nightly.nightlyStops`). Defaults to `"release"`. */
  nightlyStops?: NightlyStopsRule;
  /** Current decision timestamp in UTC ISO-8601. */
  nowUtc: string;
  /** Freshness window in hours for a green nightly on `next`. Defaults to 36. */
  maxAgeHours?: number;
}

export interface NightlyVerdict {
  release: "allow" | "block";
  ordinaryMerge: "allow" | "block";
  watcher: "clear" | "assigned" | "alert";
  recoveryState: "green" | "recovered" | "unrecovered" | "missing_coverage" | "stale";
  testedSha: string | null;
  policyRevision: string | null;
  matchedEntryIds: string[];
  unmatchedFailures: NightlyFailure[];
  missingUnits: string[];
  reasons: string[];
}

const VALID_ENGINES = new Set<string>(["chromium", "firefox", "webkit"]);
const VALID_STAGES = new Set<string>(["setup", "browser", "conformance", "test"]);
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const EVIDENCE_URL_RE = /^https:\/\/github\.com\/floor\/material\/actions\/runs\/\d+/;
const WILDCARD_RE = /[*?[\]]/;
const MAX_QUARANTINE_MS = 14 * 24 * 60 * 60 * 1000;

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
    const check = typeof item.check === "string" ? item.check.trim() : "";
    const engine = typeof item.engine === "string" ? item.engine.trim() : "";
    const stage = typeof item.stage === "string" ? item.stage.trim() : "";
    const signature = typeof item.signature === "string" ? item.signature.trim() : "";
    const evidenceUrl = typeof item.evidenceUrl === "string" ? item.evidenceUrl.trim() : "";
    const owner = typeof item.owner === "string" ? item.owner.trim() : "";
    const startedAt = typeof item.startedAt === "string" ? item.startedAt.trim() : "";
    const expiresAt = typeof item.expiresAt === "string" ? item.expiresAt.trim() : "";
    const issue = typeof item.issue === "number" && Number.isInteger(item.issue) && item.issue > 0 ? item.issue : 0;

    if (!id) errors.push(`${prefix}: missing id`);
    else if (seenIds.has(id)) errors.push(`${prefix}: duplicate id ${JSON.stringify(id)}`);
    else seenIds.add(id);

    if (!check) errors.push(`${prefix}: missing check`);
    else if (WILDCARD_RE.test(check)) errors.push(`${prefix}: wildcard not allowed in check ${JSON.stringify(check)}`);
    else if (knownChecks && !knownChecks.has(check)) errors.push(`${prefix}: unknown check ${JSON.stringify(check)}`);

    if (!VALID_ENGINES.has(engine)) errors.push(`${prefix}: invalid engine ${JSON.stringify(engine)}`);
    if (!VALID_STAGES.has(stage)) errors.push(`${prefix}: invalid stage ${JSON.stringify(stage)}`);

    if (!signature) errors.push(`${prefix}: missing signature`);
    else if (WILDCARD_RE.test(signature)) errors.push(`${prefix}: wildcard not allowed in signature`);

    if (!EVIDENCE_URL_RE.test(evidenceUrl)) errors.push(`${prefix}: missing or invalid evidenceUrl`);
    if (!issue) errors.push(`${prefix}: missing positive integer issue`);
    if (!owner) errors.push(`${prefix}: missing owner`);

    if (!ISO_UTC_RE.test(startedAt) || Number.isNaN(Date.parse(startedAt))) {
      errors.push(`${prefix}: invalid startedAt UTC timestamp`);
    }
    if (!ISO_UTC_RE.test(expiresAt) || Number.isNaN(Date.parse(expiresAt))) {
      errors.push(`${prefix}: invalid finite expiresAt UTC timestamp`);
    }
    if (ISO_UTC_RE.test(startedAt) && ISO_UTC_RE.test(expiresAt)) {
      const startMs = Date.parse(startedAt);
      const endMs = Date.parse(expiresAt);
      if (endMs <= startMs) errors.push(`${prefix}: expiresAt must be after startedAt`);
      if (endMs - startMs > MAX_QUARANTINE_MS) errors.push(`${prefix}: quarantine duration exceeds 14 days`);
    }

    const dedupeKey = `${check}\0${engine}\0${stage}\0${signature}`;
    if (seenKeys.has(dedupeKey)) errors.push(`${prefix}: duplicate quarantine key for ${check}/${engine}/${stage}`);
    else seenKeys.add(dedupeKey);

    entries.push({
      id,
      check,
      engine: engine as NightlyEngine,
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
  openIssues?: ReadonlySet<number>,
): { active: boolean; reason?: string } {
  const startMs = Date.parse(entry.startedAt);
  const endMs = Date.parse(entry.expiresAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || nowMs < startMs) {
    return { active: false, reason: `entry ${entry.id} not yet active` };
  }
  if (nowMs >= endMs) {
    return { active: false, reason: `entry ${entry.id} expired at ${entry.expiresAt}` };
  }
  if (openIssues && !openIssues.has(entry.issue)) {
    return { active: false, reason: `entry ${entry.id} issue #${entry.issue} is closed` };
  }
  return { active: true };
}

/**
 * Compute separate assessments for the release gate, ordinary merges, and the
 * watcher from the same recorded nightly history, run record, and trusted
 * quarantine policy.
 */
export function evaluateNightlyVerdict(input: NightlyVerdictInput): NightlyVerdict {
  const nightlyStops: NightlyStopsRule = input.nightlyStops ?? "release";
  const maxAgeMs = (input.maxAgeHours ?? 36) * 60 * 60 * 1000;
  const nowMs = Date.parse(input.nowUtc);
  const reasons: string[] = [];

  const validation = validateQuarantinePolicy(input.policy, input.knownChecks);
  if (!validation.ok) {
    reasons.push(...validation.errors.map((e) => `invalid quarantine policy: ${e}`));
  }

  // Find the newest commit on first-parent `next` that carries a terminal nightly status.
  // Never clear a red because a later tip has no status.
  const latestWithStatus = input.history.find((c) => c.state === "success" || c.state === "failure" || c.state === "error");
  if (!latestWithStatus) {
    return {
      release: "block",
      ordinaryMerge: nightlyStops === "merge" ? "block" : "allow",
      watcher: "alert",
      recoveryState: "stale",
      testedSha: null,
      policyRevision: input.run?.policyRevision ?? null,
      matchedEntryIds: [],
      unmatchedFailures: [],
      missingUnits: [],
      reasons: [...reasons, "no nightly status on next within 36h"],
    };
  }

  if (latestWithStatus.state === "success") {
    const statusMs = latestWithStatus.createdAt ? Date.parse(latestWithStatus.createdAt) : nowMs;
    const stale = Number.isNaN(statusMs) || nowMs - statusMs > maxAgeMs;
    if (stale) {
      return {
        release: "block",
        ordinaryMerge: nightlyStops === "merge" ? "block" : "allow",
        watcher: "alert",
        recoveryState: "stale",
        testedSha: latestWithStatus.sha,
        policyRevision: input.run?.policyRevision ?? null,
        matchedEntryIds: [],
        unmatchedFailures: [],
        missingUnits: [],
        reasons: [...reasons, `newest green nightly on ${latestWithStatus.sha.slice(0, 9)} is older than ${input.maxAgeHours ?? 36}h`],
      };
    }
    return {
      release: "allow",
      ordinaryMerge: "allow",
      watcher: "clear",
      recoveryState: "green",
      testedSha: latestWithStatus.sha,
      policyRevision: input.run?.policyRevision ?? null,
      matchedEntryIds: [],
      unmatchedFailures: [],
      missingUnits: [],
      reasons,
    };
  }

  // Terminal red nightly on `latestWithStatus.sha`.
  const run = input.run;
  const testedSha = latestWithStatus.sha;
  const ordinaryMerge: "allow" | "block" = nightlyStops === "merge" ? "block" : "allow";

  if (!run || run.testedSha !== testedSha) {
    reasons.push(`nightly red on ${testedSha.slice(0, 9)} with no matching run record`);
    return {
      release: "block",
      ordinaryMerge,
      watcher: "alert",
      recoveryState: "unrecovered",
      testedSha,
      policyRevision: run?.policyRevision ?? null,
      matchedEntryIds: [],
      unmatchedFailures: [],
      missingUnits: [],
      reasons,
    };
  }

  const executed = new Set(run.executedUnits);
  const missingUnits = run.expectedUnits.filter((unit) => !executed.has(unit));
  if (missingUnits.length > 0) {
    reasons.push(`missing expected nightly unit(s): ${missingUnits.join(", ")}`);
  }

  const matchedEntryIds: string[] = [];
  const unmatchedFailures: NightlyFailure[] = [];

  for (const failure of run.rawFailures) {
    const candidate = (validation.policy?.entries ?? []).find(
      (entry) =>
        entry.check === failure.check &&
        entry.engine === failure.engine &&
        entry.stage === failure.stage &&
        failure.signature.includes(entry.signature),
    );
    if (!candidate) {
      unmatchedFailures.push(failure);
      reasons.push(`unlisted failure: ${failure.check} (${failure.engine}/${failure.stage}): ${failure.signature}`);
      continue;
    }
    const status = isActiveEntry(candidate, nowMs, input.openIssues);
    if (!status.active) {
      unmatchedFailures.push(failure);
      reasons.push(`inactive quarantine for ${failure.check} (${failure.engine}): ${status.reason}`);
      continue;
    }
    if (!matchedEntryIds.includes(candidate.id)) matchedEntryIds.push(candidate.id);
  }

  const allFailuresQuarantined =
    validation.ok &&
    missingUnits.length === 0 &&
    run.rawFailures.length > 0 &&
    unmatchedFailures.length === 0;

  // Verify passing replacement evidence on the SAME SHA before allowing a release.
  let recovered = false;
  if (allFailuresQuarantined && run.rerunEvidence) {
    const rerun = run.rerunEvidence;
    const passed = new Set(rerun.passedUnits);
    const failedChecks = [...new Set(run.rawFailures.map((f) => f.check))];
    const sameSha = rerun.sha === testedSha;
    const allFailedChecksReranGreen = failedChecks.every((check) => passed.has(check));
    if (!sameSha) {
      reasons.push(`stale rerun evidence: rerun SHA ${rerun.sha.slice(0, 9)} != tested SHA ${testedSha.slice(0, 9)}`);
    } else if (!rerun.unaffectedJobsGreen) {
      reasons.push("unaffected nightly jobs are not all green");
    } else if (!allFailedChecksReranGreen) {
      const stillMissing = failedChecks.filter((check) => !passed.has(check));
      reasons.push(`rerun missing passing evidence for: ${stillMissing.join(", ")}`);
    } else {
      recovered = true;
    }
  } else if (allFailuresQuarantined) {
    reasons.push("quarantined failure still requires verified passing rerun evidence on the same SHA before release");
  }

  const watcher: "clear" | "assigned" | "alert" = allFailuresQuarantined ? "assigned" : "alert";
  const release: "allow" | "block" = recovered ? "allow" : "block";
  const recoveryState: NightlyVerdict["recoveryState"] = missingUnits.length > 0
    ? "missing_coverage"
    : recovered
      ? "recovered"
      : "unrecovered";

  return {
    release,
    ordinaryMerge,
    watcher,
    recoveryState,
    testedSha,
    policyRevision: run.policyRevision,
    matchedEntryIds,
    unmatchedFailures,
    missingUnits,
    reasons,
  };
}
