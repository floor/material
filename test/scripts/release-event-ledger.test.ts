import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openReleaseLedger, type LedgerBatch } from "../../scripts/release/event-ledger";
import type { CiRole, ReleaseEvent, ReleaseKey } from "../../scripts/release/release-clocks";

const repositoryId = 31100067;
const patch = (sourcePr: number): ReleaseKey => ({ repositoryId, sourcePr, kind: "patch" });
const minor: ReleaseKey = { repositoryId, sourcePr: 2202, kind: "minor" };
const prLink = (pr: number): string => `https://github.com/floor/material/pull/${pr}`;
const opened = (pr: number, at: string): ReleaseEvent =>
  ({ id: `pr/${pr}/open`, at, pr, kind: "pull-opened", evidence: prLink(pr) });
const merged = (kind: "source-merged" | "train-merged" | "release-merged" | "stable-patch-merged",
  pr: number, at: string, branch: "next" | "main", integrationSha: string): ReleaseEvent =>
  ({ id: `pr/${pr}/merge`, at, pr, kind, branch, integrationSha, evidence: prLink(pr) });
const ci = (pr: number, runId: number, attempt: number, head: string, startedAt: string, at: string,
  result: "success" | "failure" = "success", role: CiRole = "release"): Extract<ReleaseEvent, { kind: "ci-completed" }> =>
  ({ id: `run/${runId}/${attempt}`, at, pr, kind: "ci-completed", head, runId, attempt, startedAt, result, role,
    evidence: `https://github.com/floor/material/actions/runs/${runId}/attempts/${attempt}` });
const published = (pr: number, version: string, at: string): ReleaseEvent =>
  ({ id: `npm/${version}/created`, at, pr, kind: "registry-published", version, channel: "latest",
    evidence: "https://registry.npmjs.org/material" });

const histories = [
  {
    key: patch(2178), version: "3.22.1", original: "2026-12-23T14:50:48Z", anchor: "source-merged",
    events: [
      opened(2088, "2026-12-22T07:53:21Z"),
      ci(2088, 51075125182, 1, "b047055e6a736816979edcbe4f8e9d935a60056f", "2026-12-22T13:55:03Z", "2026-12-22T14:14:03Z"),
      merged("source-merged", 2178, "2026-12-23T14:50:48Z", "next", "6581bcf5e76f93e16b207f4c269b609417502a2a"),
      ci(2088, 51408597516, 1, "efd979dead3dec9949489728a7cbfad35ee022cd", "2026-12-23T18:36:27Z", "2026-12-23T18:54:54Z"),
      merged("release-merged", 2088, "2026-12-23T19:29:36Z", "main", "fa0ffd9aa18fdd5923c92ff92e474fc52489a90a"),
      published(2088, "3.22.1", "2026-12-23T19:33:36.688Z"),
    ],
  },
  {
    key: minor, version: "3.23.0", original: "2026-12-23T19:44:18Z", anchor: "pull-opened",
    events: [
      opened(2202, "2026-12-23T19:44:18Z"),
      ci(2202, 51470431423, 1, "0c20adb7acc1a90d7b5edcd691e419ead7332ea5", "2026-12-24T00:10:28Z", "2026-12-24T00:25:18Z", "success", "train"),
      merged("train-merged", 2202, "2026-12-24T01:09:47Z", "next", "1a82e478f2f457213fb5745293495a535f606234"),
      opened(2205, "2026-12-24T01:18:14Z"),
      ci(2205, 51481119842, 1, "b9efd8a7976a3fae1bb3bf5872a6737e022df017", "2026-12-24T01:18:17Z", "2026-12-24T01:33:16Z", "failure"),
      ci(2205, 51481119842, 2, "b9efd8a7976a3fae1bb3bf5872a6737e022df017", "2026-12-24T01:34:51Z", "2026-12-24T01:48:43Z"),
      merged("release-merged", 2205, "2026-12-24T02:32:19Z", "main", "69b445fa84848ffb0912c2edd489db29e3a27b98"),
      published(2205, "3.23.0", "2026-12-24T02:39:47.392Z"),
    ],
  },
  {
    key: patch(2206), version: "3.23.1", original: "2026-12-24T02:48:10Z", anchor: "source-merged",
    events: [
      merged("source-merged", 2206, "2026-12-24T02:48:10Z", "next", "7af72011d65cc4304b63dcf5e6228f7d25e440a3"),
      opened(2208, "2026-12-24T03:08:43Z"),
      ci(2208, 51498261215, 1, "6a5e1bc6c86cd60809de773442d159cf0712c816", "2026-12-24T03:12:23Z", "2026-12-24T03:27:25Z"),
      merged("release-merged", 2208, "2026-12-24T03:42:28Z", "main", "39759ab9772c51518e5391364c67c48fb5e94ed1"),
      published(2208, "3.23.1", "2026-12-24T03:46:35.581Z"),
    ],
  },
] as const;

const asOf = "2026-12-24T04:40:00Z";
const delivery = (release: ReleaseKey, event: ReleaseEvent): LedgerBatch =>
  ({ release, deliveryId: `delivery/${event.id}`, events: [event] });

describe("release ledger historical replay", () => {
  for (const history of histories) {
    test(`${history.version} recovers one timeline after missing, reversed and repeated deliveries`, () => {
      const expected = openReleaseLedger(":memory:");
      const dir = mkdtempSync(join(tmpdir(), "release-ledger-"));
      const path = join(dir, "shadow.sqlite");
      try {
        expected.record({ release: history.key, events: history.events });
        const complete = expected.timelines(asOf);
        expect(complete).toHaveLength(1);
        expect(complete[0]!.events).toEqual([...history.events]);
        expect(complete[0]!.clocks.release.startAt).toBe(history.key.kind === "patch" ? history.original : null);
        expect(complete[0]!.clocks.release.endAt).toBeNull();
        expect(complete[0]!.clocks.openToPublicationMs).toBe(
          Date.parse(history.events.at(-1)!.at) - Date.parse(history.events.find(event => event.kind === "pull-opened")!.at));
        const first = openReleaseLedger(path);
        try {
          // Lose a delivery other than the original start and process all others backwards.
          for (const event of [...history.events].reverse().filter((event, index) => index !== 1)) {
            const batch = delivery(history.key, event);
            first.record(batch);
            first.record(batch);
          }
          expect(first.timelines(asOf)[0]!.events.find(event => event.kind === history.anchor)?.at).toBe(history.original);
        } finally {
          first.close();
        }

        const resumed = openReleaseLedger(path);
        try {
          expect(resumed.timelines(asOf)[0]!.events.find(event => event.kind === history.anchor)?.at).toBe(history.original);
          resumed.record({ release: history.key, events: history.events });
          expect(resumed.timelines(asOf)).toEqual(complete);
        } finally {
          resumed.close();
        }
      } finally {
        expected.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});

test("reconciliation restores an original start whose delivery never arrived", () => {
  const history = histories[2];
  const ledger = openReleaseLedger(":memory:");
  try {
    ledger.record({ release: history.key, events: history.events.slice(1) });
    expect(ledger.timelines(asOf)[0]!.clocks.release.state).toBe("unknown");
    ledger.record({ release: history.key, events: history.events });
    expect(ledger.timelines(asOf)[0]!.clocks.release.startAt).toBe(history.original);
  } finally {
    ledger.close();
  }
});

test("conflicting IDs roll back the batch and leave its delivery available for retry", () => {
  const history = histories[0];
  const ledger = openReleaseLedger(":memory:");
  try {
    const [opening, green] = history.events;
    ledger.record(delivery(history.key, opening));
    const retry = { release: history.key, deliveryId: "batch", events: [green, opening] };
    expect(() => ledger.record({ ...retry, events: [green, { ...opening, at: asOf }] }))
      .toThrow("Conflicting release event");
    expect(ledger.timelines(asOf)[0]!.events).toEqual([opening]);
    ledger.record(retry);
    ledger.record({ ...retry, events: [opening, green] });
    expect(() => ledger.record({ ...retry, events: [green] })).toThrow("Conflicting delivery");
    expect(ledger.timelines(asOf)[0]!.events).toEqual([opening, green]);
  } finally {
    ledger.close();
  }
});

const observation = (pr: number, version: string, channel: "latest" | "next", at: string,
  verified = true): ReleaseEvent =>
  ({ id: `npm/${version}/${channel}/${at}`, pr, at, kind: "registry-observed", version, channel, verified });

test("patch uses the first integration time and a verified latest observation, including at the deadline", () => {
  const history = histories[2];
  const ledger = openReleaseLedger(":memory:");
  try {
    ledger.record({ release: history.key, events: [
      ...history.events,
      observation(2208, "3.23.1", "next", "2026-12-24T03:47:00Z"),
      observation(2208, "3.23.1", "latest", "2026-12-24T03:48:00Z", false),
      observation(2208, "3.23.1", "latest", "2026-12-24T03:48:10Z"),
    ] });
    expect(ledger.timelines("2026-12-24T03:48:01Z")[0]!.clocks.release.state).toBe("running");
    expect(ledger.timelines(asOf)[0]!.clocks.release).toMatchObject({
      startAt: history.original, endAt: "2026-12-24T03:48:10Z", elapsedMs: 60 * 60_000, state: "met",
    });
  } finally {
    ledger.close();
  }
});

test("minor keeps its first result and groups post-publication patches into a separate successor clock", () => {
  const ready: ReleaseEvent = { kind: "train-ready", id: "sealed", at: "2026-12-23T20:00:00Z", pr: 2202 };
  const predecessor = observation(2205, "3.23.0", "next", "2026-12-23T22:00:00Z");
  const target = "2026-12-24T00:00:00Z";
  const successorAt = "2026-12-24T02:01:00Z";
  const ledger = openReleaseLedger(":memory:");
  try {
    ledger.record({ release: minor, events: [
      ready,
      merged("stable-patch-merged", 2088, "2026-12-23T21:59:00Z", "main", "fa0ffd9aa18fdd5923c92ff92e474fc52489a90a"),
      predecessor,
      merged("stable-patch-merged", 2210, "2026-12-23T23:01:00Z", "main", "39759ab9772c51518e5391364c67c48fb5e94ed1"),
      merged("stable-patch-merged", 2211, target, "main", "69b445fa84848ffb0912c2edd489db29e3a27b98"),
      observation(2205, "3.23.0", "next", "2026-12-24T01:00:00Z"),
      observation(2212, "3.23.2", "next", successorAt),
      { kind: "owner-go", id: "go", pr: 2212, version: "3.23.2", at: "2026-12-24T02:11:00Z" },
      observation(2212, "3.23.2", "latest", "2026-12-24T02:12:00Z"),
      merged("stable-patch-merged", 2213, "2026-12-24T02:13:00Z", "main", "6581bcf5e76f93e16b207f4c269b609417502a2a"),
    ] });
    expect(ledger.timelines(target)[0]!.clocks.successors).toMatchObject([
      { startAt: "2026-12-23T23:01:00Z", endAt: null, state: "running" },
    ]);
    const result = ledger.timelines(asOf)[0]!.clocks;
    expect(result.release).toMatchObject({ startAt: ready.at, endAt: predecessor.at, state: "met" });
    expect(result.successors).toMatchObject([
      { startAt: "2026-12-23T23:01:00Z", endAt: successorAt, state: "missed", elapsedMs: 180 * 60_000 },
    ]);
    expect(result.ownerWaitMs).toBe(10 * 60_000);
    expect(result.goToLatestMs).toBe(60_000);
  } finally {
    ledger.close();
  }
});

test("the review clock waits for two eligible labs on the ready head", () => {
  const head = "0c20adb7acc1a90d7b5edcd691e419ead7332ea5";
  const otherHead = "6a5e1bc6c86cd60809de773442d159cf0712c816";
  const started = (id: string, candidate: string, lab: string, minute: number, eligible = true): ReleaseEvent =>
    ({ id, kind: "review-started", review: "train", pr: 2202, head: candidate, lab, eligible, at: `2026-12-24T01:0${minute}:00Z` });
  const ledger = openReleaseLedger(":memory:");
  try {
    ledger.record({ release: minor, events: [
      { id: "ready", kind: "review-ready", review: "train", head, pr: 2202, at: "2026-12-24T01:00:00Z" },
      started("other", otherHead, "lab-b", 1),
      started("first", head, "lab-a", 1),
      started("duplicate", head, "lab-a", 2),
      started("ineligible", head, "lab-c", 3, false),
      started("second", head, "lab-b", 4),
      { id: "rebuilt", kind: "review-ready", review: "train", head: otherHead, pr: 2202, at: "2026-12-24T01:05:00Z" },
      started("replacement-first", otherHead, "lab-a", 6),
      started("replacement-second", otherHead, "lab-b", 7),
    ] });
    expect(ledger.timelines("2026-12-24T01:03:00Z")[0]!.clocks.review).toMatchObject([{ endAt: null }]);
    expect(ledger.timelines("2026-12-24T01:04:00Z")[0]!.clocks.review).toMatchObject([
      { head, elapsedMs: 4 * 60_000, state: "met" },
    ]);
    expect(ledger.timelines(asOf)[0]!.clocks.review).toMatchObject([
      { head: otherHead, startAt: "2026-12-24T01:00:00Z", elapsedMs: 7 * 60_000, state: "missed" },
    ]);
  } finally {
    ledger.close();
  }
});

test("the first release green starts the patch publication clock before merge and survives a replacement PR", () => {
  const key = patch(2206);
  const oldHead = "6a5e1bc6c86cd60809de773442d159cf0712c816";
  const newHead = "b9efd8a7976a3fae1bb3bf5872a6737e022df017";
  const first = "2026-12-24T01:20:00Z";
  const facts = [
    ci(2206, 1, 1, oldHead, "2026-12-24T01:00:00Z", "2026-12-24T01:10:00Z", "success", "source"),
    ci(2208, 2, 1, oldHead, "2026-12-24T01:10:00Z", first),
    ci(2210, 3, 1, newHead, "2026-12-24T01:50:00Z", "2026-12-24T02:05:00Z"),
    merged("release-merged", 2210, "2026-12-24T02:15:00Z", "main", "39759ab9772c51518e5391364c67c48fb5e94ed1"),
    published(2210, "3.23.1", "2026-12-24T02:25:00Z"),
  ];
  const ledger = openReleaseLedger(":memory:");
  try {
    ledger.record({ release: key, events: facts });
    expect(ledger.timelines("2026-12-24T01:30:00Z")[0]!.clocks.patchGreenToPublication).toMatchObject({
      startAt: first, endAt: null, state: "running",
    });
    expect(ledger.timelines(asOf)[0]!.clocks.patchGreenToPublication).toMatchObject({
      startAt: first, endAt: "2026-12-24T02:25:00Z", elapsedMs: 65 * 60_000, state: "missed",
    });
  } finally {
    ledger.close();
  }
});

test("patch source readiness is measured through its next merge", () => {
  const head = "ac1302bce9992150018c221f6382f02ec957aee5";
  const ledger = openReleaseLedger(":memory:");
  try {
    ledger.record({ release: patch(2206), events: [
      { id: "current", kind: "review-ready", review: "source", pr: 2206, head, at: "2026-12-24T02:38:10Z" },
      histories[2].events[0],
    ] });
    expect(ledger.timelines(asOf)[0]!.clocks.readyToNextMs).toBe(10 * 60_000);
  } finally {
    ledger.close();
  }
});

test("ready and a reviewer start can tie regardless of event ID ordering", () => {
  const head = "0c20adb7acc1a90d7b5edcd691e419ead7332ea5";
  const at = "2026-12-24T01:00:00Z";
  for (const id of ["0-ready", "z-ready"]) {
    const ledger = openReleaseLedger(":memory:");
    try {
      ledger.record({ release: minor, events: [
        { id, kind: "review-ready", review: "train", pr: 2202, head, at },
        { id: "a-start", kind: "review-started", review: "train", pr: 2202, head, at, lab: "lab-a", eligible: true },
        { id: "b-start", kind: "review-started", review: "train", pr: 2202, head,
          at: "2026-12-24T01:01:00Z", lab: "lab-b", eligible: true },
      ] });
      expect(ledger.timelines(asOf)[0]!.clocks.review).toMatchObject([{ elapsedMs: 60_000, state: "met" }]);
    } finally {
      ledger.close();
    }
  }
});

test("a head-change fact expires matches for the old head before the new ready fact", () => {
  const head = "0c20adb7acc1a90d7b5edcd691e419ead7332ea5";
  const newHead = "6a5e1bc6c86cd60809de773442d159cf0712c816";
  const start = "2026-12-24T01:00:00Z";
  const ledger = openReleaseLedger(":memory:");
  try {
    ledger.record({ release: minor, events: [
      { id: "ready", kind: "review-ready", review: "train", pr: 2202, head, at: start },
      { id: "a-start", kind: "review-started", review: "train", pr: 2202, head,
        at: "2026-12-24T01:01:00Z", lab: "lab-a", eligible: true },
      { id: "changed", kind: "milestone", name: "head-changed", pr: 2202, head: newHead,
        at: "2026-12-24T01:02:00Z" },
      { id: "b-stale", kind: "review-started", review: "train", pr: 2202, head,
        at: "2026-12-24T01:03:00Z", lab: "lab-b", eligible: true },
    ] });
    expect(ledger.timelines(asOf)[0]!.clocks.review).toMatchObject([
      { startAt: start, endAt: null, state: "overdue" },
    ]);
  } finally {
    ledger.close();
  }
});

test("classification enriches one existing CI attempt across duplicate deliveries and restart", () => {
  const key = patch(2206);
  const completed = ci(2208, 51498261215, 1, "6a5e1bc6c86cd60809de773442d159cf0712c816",
    "2026-12-24T03:12:23Z", "2026-12-24T03:27:25Z");
  const original = delivery(key, { ...completed, role: undefined });
  const dir = mkdtempSync(join(tmpdir(), "release-ledger-"));
  const path = join(dir, "shadow.sqlite");
  try {
    const before = openReleaseLedger(path);
    try {
      before.record(original);
      expect(before.timelines(asOf)[0]!.clocks.patchGreenToPublication?.state).toBe("unknown");
    } finally {
      before.close();
    }
    const after = openReleaseLedger(path);
    try {
      after.record(delivery(key, completed));
      after.record(original);
      expect(() => after.record(delivery(key, { ...completed, role: "source" }))).toThrow("Conflicting CI role");
      expect(after.timelines(asOf)[0]!.events).toEqual([completed]);
      expect(after.timelines(asOf)[0]!.clocks.patchGreenToPublication).toMatchObject({
        startAt: completed.at, state: "overdue",
      });
    } finally {
      after.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
