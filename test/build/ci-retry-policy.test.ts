import { expect, test } from "bun:test";
import { planRetry, type AttemptResult, type JobAttempt, type RetryTarget } from "../../scripts/ci-retry-policy";
import cache from "../fixtures/ci-retry-5a.json";

// The keys come from the pinned 5a key builder. Replay its structured package
// rejection and mirror outcomes without reading or mutating a real cache.
const target: RetryTarget = {
  candidate: "b".repeat(40),
  inputs: "a".repeat(64),
  image: `sha256:${"f".repeat(64)}`,
  job: "browser (container-04)",
  dependencies: ["build"],
  trustDomain: "trusted",
  packageCache: {
    trustDomain: "trusted",
    primary: cache.keys.packages,
    rotated: cache.keys.packagesRotated,
  },
};

const first = (result: AttemptResult): JobAttempt => ({
  id: "initial",
  candidate: target.candidate,
  inputs: target.inputs,
  job: target.job,
  image: target.image,
  trustDomain: target.trustDomain,
  runner: "worker-a",
  runId: "51408597516",
  attempt: 1,
  cache: "normal",
  retryOf: null,
  result,
});

const replacement = (result: AttemptResult): JobAttempt => ({
  ...first(result),
  id: "replacement",
  runner: "worker-b",
  runId: "51408597517",
  cache: "cold",
  retryOf: "initial",
});

const success = { status: "success" } as const;
const mirrorFailure = { status: "failure", failure: { kind: "mirror-http", status: 503 } } as const;

test.each([cache.keys.packages, cache.keys.packagesRotated])(
  "a rejected 5a archive key gets one cold retry on the pinned inputs",
  (key) => {
    const broken = first({ status: "failure", failure: { kind: "package-cache-rejected", key } });
    expect(planRetry(target, [broken])).toMatchObject({
      state: "retry",
      key: [target.candidate, target.job, "package-cache-rejected"],
      from: broken.id,
      jobs: [target.job, "build"],
      image: target.image,
      cache: "cold",
      avoidPackageCache: key,
    });
    expect(planRetry(target, [broken, replacement(success)])).toEqual({ state: "pass", result: "replacement" });
  },
);

test("a transient mirror failure exhausts the allowance across replacement runs", () => {
  const initial = first(mirrorFailure);
  expect(planRetry(target, [initial])).toMatchObject({ state: "retry", cache: "cold" });
  expect(planRetry(target, [initial, replacement(success)])).toEqual({ state: "pass", result: "replacement" });
  const second = replacement(mirrorFailure);
  const third = { ...replacement(success), id: "third", retryOf: second.id, runId: "51408597518" };
  expect(planRetry(target, [initial, second])).toMatchObject({ state: "incident", failingResult: second.id });
  expect(planRetry(target, [initial, second, third])).toMatchObject({ state: "incident", failingResult: second.id });
});

test("a nested runner retry consumes the same allowance as a workflow retry", () => {
  const initial = first(mirrorFailure);
  const nested = { ...initial, id: "nested", retryOf: initial.id };
  expect(planRetry(target, [initial, nested])).toMatchObject({ state: "incident", failingResult: nested.id });
  expect(planRetry(target, [initial, nested, replacement(success)])).toMatchObject({
    state: "incident", failingResult: nested.id,
  });
});

test.each(["mirror-http", "artifact-http"] as const)(
  "a %s 403 cannot schedule a retry or be replaced with green",
  kind => {
    const forbidden = { status: "failure", failure: { kind, status: 403 } } as const;
    const denied = first(forbidden);
    expect(planRetry(target, [denied])).toMatchObject({ state: "blocked", failingResult: denied.id });
    expect(planRetry(target, [denied, replacement(success)])).toMatchObject({ state: "blocked", failingResult: denied.id });

    const second = replacement(forbidden);
    expect(planRetry(target, [first(mirrorFailure), second])).toMatchObject({ state: "incident", failingResult: second.id });
  },
);

test("unplanned cache scopes and replacement input changes fail closed", () => {
  const wrongKey = first({ status: "failure", failure: { kind: "package-cache-rejected", key: cache.keys.browsers } });
  expect(planRetry(target, [wrongKey])).toMatchObject({ state: "blocked" });
  const fork = { ...target, trustDomain: "fork" as const };
  expect(planRetry(fork, [first(mirrorFailure)])).toMatchObject({ state: "blocked" });
  expect(planRetry(target, [{ ...first(mirrorFailure), trustDomain: "fork" }])).toMatchObject({ state: "blocked" });
  const badInputs = { ...replacement(success), inputs: "c".repeat(64) };
  expect(planRetry(target, [first(mirrorFailure), badInputs])).toMatchObject({ state: "blocked" });
  const staleImage = { ...replacement(success), image: `sha256:${"a".repeat(64)}` };
  expect(planRetry(target, [first(mirrorFailure), staleImage])).toMatchObject({ state: "blocked" });
});

test("only a linked cold retry on a new runner can recover a failed job", () => {
  const initial = first(mirrorFailure);
  for (const change of [{ retryOf: "another-job" }, { cache: "normal" as const }, { runner: initial.runner }]) {
    expect(planRetry(target, [initial, { ...replacement(success), ...change }])).toMatchObject({ state: "blocked" });
  }
  expect(planRetry(target, [first(success)])).toEqual({ state: "pass", result: "initial" });
  expect(planRetry(target, [])).toEqual({ state: "pending" });
});

test.each([
  "mcr.microsoft.com/playwright:latest",
  "ubuntu-latest",
  "sha256:abc",
  "UNKNOWN",
  "host:Linux:X64:ubuntu24:latest",
])("image %s cannot earn a retry or a passing result", image => {
  const planned = { ...target, image };
  const failed = { ...first(mirrorFailure), image };
  const cold = { ...replacement(success), image };
  expect(planRetry(planned, [failed, cold])).toMatchObject({ state: "blocked" });
  expect(planRetry(planned, [failed])).toMatchObject({ state: "blocked" });
});

test.each([
  { primary: cache.keys.packagesRejected, rotated: cache.keys.packagesRotated, rejected: cache.keys.packagesRejected },
  { primary: cache.keys.packages, rotated: cache.keys.packagesRotatedRejected, rejected: cache.keys.packagesRotatedRejected },
  {
    primary: cache.keys.packagesRejected, rotated: cache.keys.packagesRotatedRejected,
    rejected: cache.keys.packagesRejected,
  },
  {
    primary: cache.keys.packages, rotated: cache.keys.packagesRotated.replace("a".repeat(64), "c".repeat(64)),
    rejected: cache.keys.packagesRotated.replace("a".repeat(64), "c".repeat(64)),
  },
])("rejects markers and archives from a different 5a scope before retry", ({ primary, rotated, rejected }) => {
  const planned: RetryTarget = { ...target, packageCache: { trustDomain: "trusted", primary, rotated } };
  const failed = first({ status: "failure", failure: { kind: "package-cache-rejected", key: rejected } });
  expect(planRetry(planned, [failed, replacement(success)])).toMatchObject({ state: "blocked" });
  expect(planRetry(planned, [failed])).toMatchObject({ state: "blocked" });
});

test.each([
  `mcr.microsoft.com/playwright@sha256:${"f".repeat(64)}`,
  "host:Linux:X64:ubuntu24:20261223.1",
])("accepts a pinned image identity %s across the cold retry", image => {
  const planned = { ...target, image };
  const failed = { ...first(mirrorFailure), image };
  const cold = { ...replacement(success), image };
  expect(planRetry(planned, [failed, cold])).toEqual({ state: "pass", result: "replacement" });
});
