import {
  matchQuarantineEntry,
  parseStrictUtcMs,
  validateQuarantinePolicy,
  type FailureIdentity,
  type NightlyFailure,
  type QuarantinePolicy,
} from "./ci-nightly-verdict";

type Unit = Pick<FailureIdentity, "job" | "check" | "engine">;

interface Binding {
  sha: string;
  planDigest: string;
  policyRevision: string;
}

interface OriginalReceipt extends Binding {
  id: string;
  completedAt: string;
  firstFailureAt?: string;
  units: readonly (Unit & { result: "pass" | "fail" | "cancelled" | "skipped" })[];
  failures: readonly NightlyFailure[];
}

interface RetryIntent extends Binding {
  id: string;
  originalId: string;
  startedAt: string;
  cleanWorker: boolean;
  cases: readonly FailureIdentity[];
}

export type CandidateRetryReceipt = RetryIntent & (
  | { result: "pending" }
  | { result: "fail"; completedAt: string }
  | { result: "pass"; completedAt: string; passedCases: readonly FailureIdentity[] }
);

export interface CandidateQuarantine extends Binding {
  nowUtc: string;
  requiredUnits: readonly Unit[];
  original: OriginalReceipt;
  /** All claimed retries from the trusted candidate ledger, across replacement runs. */
  retries: readonly CandidateRetryReceipt[];
  policy: QuarantinePolicy;
  knownChecks: ReadonlySet<string>;
  openIssues: ReadonlySet<number>;
}

interface CandidateDecision {
  outcome: "pass" | "red" | "retry";
  attemptsRemaining: 0 | 1;
  requiredUnits: readonly Unit[];
  missingUnits: readonly Unit[];
  reason: string;
  cases?: readonly FailureIdentity[];
  issues?: readonly number[];
  deadline?: string;
}

const ONE_HOUR_MS = 60 * 60 * 1000;

const unitKey = (unit: Unit): string => JSON.stringify([unit.job, unit.check, unit.engine]);
const caseKey = (test: FailureIdentity): string => JSON.stringify([test.job, test.check, test.engine, test.caseName]);

function sameBinding(first: Binding, second: Binding): boolean {
  return first.sha === second.sha && first.planDigest === second.planDigest && first.policyRevision === second.policyRevision;
}

function exactCases(cases: readonly FailureIdentity[], keys: ReadonlySet<string>): boolean {
  const actual = new Set(cases.map(caseKey));
  return cases.length === keys.size && actual.size === keys.size && [...actual].every((key) => keys.has(key));
}

/** Shadow decision over authenticated policy and receipts. The protected queue
 * must reserve its one retry against the original receipt before dispatch. */
export function evaluateCandidateQuarantine(input: CandidateQuarantine): CandidateDecision {
  const { original, retries, requiredUnits } = input;
  const planned = new Set(requiredUnits.map(unitKey));
  const results = new Map(original.units.map((unit) => [unitKey(unit), unit.result]));
  const missingUnits = requiredUnits.filter((unit) => {
    const result = results.get(unitKey(unit));
    return result !== "pass" && result !== "fail";
  });
  const base = { requiredUnits, missingUnits, attemptsRemaining: 0 as const };
  const red = (reason: string): CandidateDecision => ({ ...base, outcome: "red", reason });

  const now = parseStrictUtcMs(input.nowUtc);
  const completed = parseStrictUtcMs(original.completedAt);
  if (!input.sha.trim() || !input.planDigest.trim() || !input.policyRevision.trim() ||
      !original.id.trim() || !sameBinding(input, original) || now === null || completed === null || completed > now) {
    return red("Invalid candidate or original receipt binding");
  }
  if (planned.size === 0 || planned.size !== requiredUnits.length ||
      results.size !== original.units.length || missingUnits.length > 0) {
    return red("Missing or ambiguous required coverage");
  }

  const failedUnits = new Set(original.units.filter((unit) => unit.result === "fail").map(unitKey));
  const describedUnits = new Set(original.failures.map(unitKey));
  if (describedUnits.size !== failedUnits.size ||
      [...failedUnits].some((key) => !planned.has(key) || !describedUnits.has(key))) {
    return red("Original failure evidence disagrees with the required check results");
  }
  if (failedUnits.size === 0) {
    return retries.length === 0
      ? { ...base, outcome: "pass", reason: "Original candidate has full passing coverage" }
      : red("An original pass cannot be replaced by a retry");
  }

  const validation = validateQuarantinePolicy(input.policy, input.knownChecks);
  if (!validation.ok || !validation.policy) return red("Invalid reviewed quarantine policy");

  const firstFailure = parseStrictUtcMs(original.firstFailureAt);
  if (firstFailure === null || firstFailure > completed) return red("Missing valid first failure timestamp");
  let deadline = firstFailure + ONE_HOUR_MS;
  let eligibleFrom = completed;
  const issues = new Set<number>();
  const cases: FailureIdentity[] = [];
  const keys = new Set<string>();
  for (const failure of original.failures) {
    const entry = matchQuarantineEntry(validation.policy.entries, failure);
    if (failure.classification !== "flake" || !entry || !input.openIssues.has(entry.issue)) {
      return red("Failure does not match an open filed flake");
    }
    const start = parseStrictUtcMs(entry.startedAt);
    const expires = parseStrictUtcMs(entry.expiresAt);
    if (start === null || expires === null || now < start) return red("Quarantine is inactive");
    deadline = Math.min(deadline, expires);
    eligibleFrom = Math.max(eligibleFrom, start);
    const { job, check, engine, caseName } = failure;
    const test = { job, check, engine, caseName };
    if (keys.has(caseKey(test))) return red("Ambiguous failing case identity");
    keys.add(caseKey(test));
    cases.push(test);
    issues.add(entry.issue);
  }
  if (now >= deadline) return red("Quarantine expired");

  if (retries.length === 0) {
    return {
      ...base, outcome: "retry", attemptsRemaining: 1, cases,
      issues: [...issues].sort((a, b) => a - b), deadline: new Date(deadline).toISOString(),
      reason: "One clean retry of the filed cases is permitted",
    };
  }
  if (retries.length !== 1) return red("Retry budget exhausted");

  const retry = retries[0]!;
  const started = parseStrictUtcMs(retry.startedAt);
  if (!retry.id.trim() || retry.id === original.id || retry.originalId !== original.id ||
      !sameBinding(retry, input) || retry.cleanWorker !== true || !exactCases(retry.cases, keys) ||
      started === null || started < eligibleFrom || started > now || started >= deadline) {
    return red("Retry does not match the clean worker, exact cases or candidate receipt");
  }
  if (retry.result !== "pass") return red("Retry has not passed");
  const finished = parseStrictUtcMs(retry.completedAt);
  if (finished === null || finished <= started || finished > now || finished >= deadline ||
      !exactCases(retry.passedCases, keys)) {
    return red("Missing exact passing retry evidence within the quarantine window");
  }
  return { ...base, outcome: "pass", reason: "The targeted retry passed and required coverage is complete" };
}
