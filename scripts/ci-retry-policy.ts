type TrustDomain = "trusted" | "fork";

interface PackageCacheScope {
  trustDomain: TrustDomain;
  primary: string;
  rotated: string;
}

/** A trusted CI plan supplies the input digest, exact 5a cache keys and job dependencies. */
export interface RetryTarget {
  candidate: string;
  inputs: string;
  image: string;
  job: string;
  dependencies: readonly string[];
  trustDomain: TrustDomain;
  packageCache?: PackageCacheScope;
}

type Failure =
  | { kind: "package-cache-rejected"; key: string }
  | { kind: "artifact-http" | "mirror-http"; status: number }
  | { kind: "runner-lost" | "artifact-reset" | "mirror-timeout" }
  | { kind: "test" | "policy" | "permission" | "unclassified" };

export type AttemptResult =
  | { status: "success" }
  | { status: "failure"; failure: Failure }
  | { status: "cancelled" | "skipped" };

export interface JobAttempt {
  id: string;
  candidate: string;
  inputs: string;
  image: string;
  job: string;
  trustDomain: TrustDomain;
  runner: string;
  runId: string;
  attempt: number;
  cache: "normal" | "cold";
  /** The result that spent the allowance, including for a retry inside a job. */
  retryOf: string | null;
  result: AttemptResult;
}

type RetryCause = "package-cache-rejected" | "artifact-http" | "mirror-http" |
  "runner-lost" | "artifact-reset" | "mirror-timeout";
type RetryKey = readonly [candidate: string, job: string, cause: RetryCause];

type Decision =
  | { state: "pending" }
  | { state: "pass"; result: string }
  | { state: "blocked"; reason: string; failingResult?: string }
  | { state: "incident"; key: RetryKey; failingResult: string }
  | {
    state: "retry";
    key: RetryKey;
    from: string;
    jobs: readonly string[];
    image: string;
    cache: "cold";
    avoidPackageCache?: string;
  };

const singleLine = (value: string): boolean =>
  typeof value === "string" && value.length > 0 && value.trim() === value &&
  !/[\r\n\u2028\u2029]/.test(value) && !value.includes("\0") && value !== "unknown";

const identifier = (value: string): boolean => singleLine(value) && !/\s/.test(value);

function isPinnedImage(image: string): boolean {
  if (!identifier(image)) return false;
  if (/^(?:[a-z0-9][a-z0-9._:/-]*@)?sha256:[a-f0-9]{64}$/.test(image)) return true;
  // The host form carries the same image identity fields as the 5a cache key.
  const host = /^host:(?:Linux|Windows|macOS):(?:X64|ARM64|X86|ARM):([a-z0-9][a-z0-9.-]*):\d{8}(?:\.\d+)+$/i.exec(image);
  return !!host && !/^(?:latest|unknown)$/i.test(host[1]!);
}

function isArchivePair(cache: PackageCacheScope): boolean {
  const primaryPrefix = "v2-playwright-packages-";
  const rotatedPrefix = `${primaryPrefix}rotated-`;
  if (!identifier(cache.primary) || !identifier(cache.rotated) ||
      !cache.primary.startsWith(primaryPrefix) || cache.primary.startsWith(rotatedPrefix) ||
      cache.primary.startsWith(`${primaryPrefix}rejected-`) || cache.rotated.startsWith(`${rotatedPrefix}rejected-`)) {
    return false;
  }
  const scope = cache.primary.slice(primaryPrefix.length);
  return scope.length > 0 && cache.rotated === rotatedPrefix + scope;
}

function validTarget(target: RetryTarget): boolean {
  const cache = target?.packageCache;
  return !!target && typeof target.candidate === "string" && /^[a-f0-9]{40}$/.test(target.candidate) &&
    typeof target.inputs === "string" && /^[a-f0-9]{64}$/.test(target.inputs) &&
    isPinnedImage(target.image) && singleLine(target.job) &&
    Array.isArray(target.dependencies) && target.dependencies.every(singleLine) &&
    (target.trustDomain === "trusted" || target.trustDomain === "fork") &&
    (!cache || (cache.trustDomain === target.trustDomain && isArchivePair(cache)));
}

function matchesTarget(attempt: JobAttempt | undefined, target: RetryTarget): attempt is JobAttempt {
  return !!attempt && identifier(attempt.id) && identifier(attempt.runner) &&
    typeof attempt.runId === "string" && /^[1-9]\d*$/.test(attempt.runId) &&
    Number.isSafeInteger(attempt.attempt) && attempt.attempt > 0 &&
    attempt.candidate === target.candidate && attempt.inputs === target.inputs &&
    attempt.image === target.image && attempt.job === target.job &&
    attempt.trustDomain === target.trustDomain &&
    (attempt.cache === "cold" || attempt.cache === "normal") && !!attempt.result;
}

function classify(failure: Failure | undefined, cache: PackageCacheScope | undefined): RetryCause | undefined {
  switch (failure?.kind) {
    case "package-cache-rejected":
      return cache && (failure.key === cache.primary || failure.key === cache.rotated) ? failure.kind : undefined;
    case "artifact-http":
    case "mirror-http":
      return Number.isInteger(failure.status) && failure.status >= 500 && failure.status <= 599 ? failure.kind : undefined;
    case "runner-lost":
    case "artifact-reset":
    case "mirror-timeout":
      return failure.kind;
  }
}

/**
 * Replay authenticated job outcomes, including retries already performed inside
 * a runner. The caller preserves the ordered history across replacement runs.
 * This shadow decision issues no workflow, cache or incident writes.
 */
export function planRetry(target: RetryTarget, history: readonly JobAttempt[]): Decision {
  if (!validTarget(target) || !Array.isArray(history)) {
    return { state: "blocked", reason: "invalid retry target or history" };
  }
  if (history.length === 0) return { state: "pending" };
  const [initial, retry] = history;
  if (!matchesTarget(initial, target) || initial.retryOf !== null) {
    return { state: "blocked", reason: "initial result does not match the planned job" };
  }
  if (initial.result.status === "success" && history.length === 1) return { state: "pass", result: initial.id };
  if (initial.result.status !== "failure") {
    return { state: "blocked", reason: "unexpected result history", failingResult: initial.id };
  }
  const cause = classify(initial.result.failure, target.packageCache);
  if (!cause) {
    return { state: "blocked", reason: "failure is not eligible for retry", failingResult: initial.id };
  }

  const key: RetryKey = [target.candidate, target.job, cause];
  if (history.length === 1) {
    const failure = initial.result.failure;
    return {
      state: "retry",
      key,
      from: initial.id,
      jobs: [...new Set([target.job, ...target.dependencies])],
      image: target.image,
      cache: "cold",
      ...(failure.kind === "package-cache-rejected" ? { avoidPackageCache: failure.key } : {}),
    };
  }
  if (!matchesTarget(retry, target) || retry.retryOf !== initial.id || retry.id === initial.id ||
      (retry.runId === initial.runId && retry.attempt < initial.attempt)) {
    return { state: "blocked", reason: "retry result does not match its planned inputs and predecessor" };
  }
  // An unsuccessful retry spends the allowance even if it ran inside the
  // original workflow. A later replacement cannot clear that incident.
  if (retry.result.status !== "success") return { state: "incident", key, failingResult: retry.id };
  if (history.length !== 2 || retry.runner === initial.runner || retry.cache !== "cold") {
    return { state: "blocked", reason: "retry lacks a single cold result from a fresh runner", failingResult: retry.id };
  }
  return { state: "pass", result: retry.id };
}

if (import.meta.main) {
  try {
    const [file, ...extra] = process.argv.slice(2);
    if (!file || extra.length) throw new Error("Usage: bun scripts/ci-retry-policy.ts <replay.json>");
    const { target, attempts } = await Bun.file(file).json() as { target: RetryTarget; attempts: JobAttempt[] };
    console.log(JSON.stringify(planRetry(target, attempts), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
