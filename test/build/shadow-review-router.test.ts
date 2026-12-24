import { expect, test } from "bun:test";
import {
  ReviewRouter,
  type Assignment,
  type PullReview,
  type ReviewReply,
  type ReviewSnapshot,
  type ReviewWorker,
} from "../../scripts/shadow-review-router";

const now = Date.parse("2026-12-24T08:00:00Z");
const head = (id: number) => id.toString(16).padStart(40, "0");

function pull(id: number, patch: Partial<PullReview> = {}): PullReview {
  return {
    id, head: head(id), scope: `scope-${id}`, readyAt: now - 60_000 + id,
    component: "layout", authorLabs: ["gpt"], outside: false, conflict: false, ...patch,
  };
}

function worker(id: string, lab: string, patch: Partial<ReviewWorker> = {}): ReviewWorker {
  return {
    id, lab, host: "online", heartbeatAt: now, idleSince: now - 360_000, available: true,
    components: ["layout"], ...patch,
  };
}

function snapshot(partial: Partial<ReviewSnapshot> = {}): ReviewSnapshot {
  return {
    repositoryId: 7, revision: 1, now, connectedHosts: ["online"], pulls: [], trains: [], workers: [],
    ...partial,
  };
}

function reply(assignment: Assignment, fields: Partial<ReviewReply> = {}): ReviewReply {
  return {
    delivery: `delivery-${assignment.id}`, assignmentId: assignment.id,
    repositoryId: 7, subject: assignment.subject, head: assignment.head, scope: assignment.scope,
    workerId: assignment.workerId, lab: assignment.lab, verdict: "approve", now: now + 1_000,
    ...fields,
  };
}

test("rehearses the 22-PR queue and routes 13 conflicts to six finishers without signing conflicting work", () => {
  const pulls = Array.from({ length: 22 }, (_, index) => pull(index + 1, {
    conflict: [1, 2, 3, 5, 6, 9, 10, 13, 14, 17, 18, 21, 22].includes(index + 1),
    outside: index === 3,
  }));
  const trains = [4, 4, 4, 4, 4, 2].map((size, index) => ({
    id: `batch-${index}`, head: head(100 + index), scope: `batch-scope-${index}`,
    readyAt: now - 50_000, component: "layout", authorLabs: [],
    members: pulls.slice(index * 4, index * 4 + size).map(({ id, head }) => ({ id, head })),
  }));
  const workers = Array.from({ length: 30 }, (_, index) =>
    worker(`w${index}`, ["gpt", "google", "anthropic", "mistral"][index % 4]!));
  const result = new ReviewRouter(7).route(snapshot({ pulls, trains, workers }));
  const reviews = result.assignments.filter(({ kind }) => kind === "review");
  const finishes = result.assignments.filter(({ kind }) => kind === "finish");
  expect(result.conflictingPulls).toEqual(pulls.filter((entry) => entry.conflict).map(({ id }) => id));
  expect(result.conflictingPulls).toHaveLength(13);
  expect(finishes).toHaveLength(6);
  expect(new Set(finishes.map(({ subject }) => subject)).size).toBe(6);
  expect(reviews).toHaveLength(19);
  expect(reviews.slice(0, 3).map(({ subject }) => subject)).toEqual(["pr:4", "pr:4", "pr:4"]);
  expect(reviews.every(({ subject, lab }) => lab !== "openai" && !pulls.find(({ id }) => subject === `pr:${id}`)?.conflict)).toBe(true);
  expect(new Set(result.assignments.map(({ workerId }) => workerId)).size).toBe(result.assignments.length);
});

test("a train excludes its own and every member author lab, including one introduced by a finisher", () => {
  const pulls = [pull(1, { authorLabs: ["gpt", "mistral"] }), pull(2, { authorLabs: ["google"] })];
  const train = {
    id: "pair", head: head(90), scope: "batch-scope", readyAt: now - 360_000, component: "layout",
    authorLabs: ["deepseek"], members: pulls.map(({ id, head }) => ({ id, head })),
  };
  const workers = ["gpt", "mistral", "google", "deepseek", "anthropic", "xai"].map((lab) => worker(lab, lab));
  const router = new ReviewRouter(7);
  const result = router.route(snapshot({ pulls, trains: [train], workers }));
  const pair = result.assignments.filter(({ subject }) => subject === "train:pair");
  expect(pair.map(({ lab }) => lab).sort()).toEqual(["anthropic", "xai"]);
  expect(() => router.record(reply(pair[0]!, { lab: "mistral" }))).toThrow(/assignment/);
  const stale = { ...train, members: [{ id: 1, head: head(300) }, train.members[1]!] };
  const replaced = router.route(snapshot({ pulls, trains: [stale], workers, revision: 2, now: now + 2_000 }));
  expect(replaced.assignments.some(({ subject }) => subject === "train:pair")).toBe(false);
  expect(() => router.record(reply(pair[0]!, { now: now + 3_000 }))).toThrow(/assignment/);
});

test("ignores stale heartbeats, replaces a disconnected reviewer, and counts each authenticated sign once", () => {
  const router = new ReviewRouter(7);
  const stale = worker("stale", "mistral", { heartbeatAt: now - 600_000, idleSince: now - 900_000 });
  const a = worker("a", "anthropic", { host: "second" });
  const b = worker("b", "google");
  const c = worker("c", "deepseek", { idleSince: now - 200_000 });
  const D = worker("d", "xai", { idleSince: now - 100_000 });
  const first = router.route(snapshot({ pulls: [pull(1)], workers: [stale, a, b, c, D], connectedHosts: ["online", "second"] }));
  const [disconnected, signed] = first.assignments;
  expect(first.assignments.map(({ workerId }) => workerId)).toEqual(["a", "b"]);
  router.record(reply(signed!));
  const tick = router.route(snapshot({ revision: 2, now: now + 1_500, pulls: [pull(1)], workers: [stale, a, b, c, D] }));
  expect(tick.assignments.map(({ workerId }) => workerId)).toEqual(["c"]);
  expect(() => router.record(reply(disconnected!, { now: now + 2_000 }))).toThrow(/assignment/);
  const finalReply = reply(tick.assignments[0]!, { now: now + 2_000 });
  expect(router.record(finalReply).verdict).toBe("approve");
  expect(router.record(finalReply)).toEqual(router.record(finalReply));
  expect(() => router.record({ ...finalReply, verdict: "changes" })).toThrow(/delivery/);
  expect(router.approvals("pr:1").map(({ lab }) => lab).sort()).toEqual(["deepseek", "google"]);
  const reset = router.route(snapshot({
    revision: 3, now: now + 3_000, pulls: [pull(1, { head: head(93) })], workers: [a, b, c, D],
  }));
  expect(router.approvals("pr:1")).toHaveLength(0);
  expect(reset.assignments).toHaveLength(2);
  expect(() => router.record({ ...finalReply, delivery: "late-fresh-delivery", now: now + 4_000 })).toThrow(/assignment/);
});

test("expires unacknowledged leases at two minutes and alerts at five when no independent pair is available", () => {
  const router = new ReviewRouter(7);
  const available = [worker("a", "anthropic"), worker("b", "google"), worker("c", "deepseek")];
  const first = router.route(snapshot({ pulls: [pull(1)], workers: available }));
  expect(first.assignments).toHaveLength(2);
  const nextAt = now + 120_000;
  const second = router.route(snapshot({
    revision: 2, now: nextAt, pulls: [pull(1)], workers: available.map((entry) => ({ ...entry, heartbeatAt: nextAt })),
  }));
  expect(second.assignments.map(({ workerId }) => workerId)).toEqual([]);
  expect(second.pending).toEqual(["pr:1"]);
  expect(() => router.record(reply(first.assignments[0]!, { now: nextAt }))).toThrow(/assignment/);
  const alertAt = now + 300_000;
  const final = router.route(snapshot({
    revision: 3, now: alertAt, pulls: [pull(1)],
    workers: [worker("d", "anthropic", { heartbeatAt: alertAt }), worker("e", "anthropic", { heartbeatAt: alertAt })],
  }));
  expect(final.alerts).toEqual(["pr:1"]);
});

test("changes and withdrawn consent block more routing at the same head", () => {
  const router = new ReviewRouter(7);
  const workers = [worker("a", "anthropic"), worker("b", "google"), worker("c", "mistral")];
  const initial = router.route(snapshot({ pulls: [pull(1)], workers }));
  const approved = reply(initial.assignments[0]!);
  router.record(approved);
  router.record({ ...approved, delivery: "withdrawal", verdict: "withdraw", now: now + 2_000 });
  expect(router.approvals("pr:1")).toEqual([]);
  expect(() => router.record(reply(initial.assignments[1]!, { now: now + 3_000 }))).toThrow(/assignment/);
  const result = router.route(snapshot({ revision: 2, now: now + 3_000, pulls: [pull(1)], workers }));
  expect(result.blocked).toEqual(["pr:1"]);
  expect(result.assignments).toEqual([]);
});

test("keeps a private checkpoint across reopens and deduplicates a delayed delivery", () => {
  const first = new ReviewRouter(7);
  const workers = [worker("a", "anthropic"), worker("b", "google")];
  const initial = first.route(snapshot({ pulls: [pull(1)], workers }));
  const signed = reply(initial.assignments[0]!);
  const receipt = first.record(signed);
  const reopened = new ReviewRouter(7, first.checkpoint());
  expect(reopened.record({ ...signed, now: now + 5_000 })).toEqual(receipt);
  expect(reopened.approvals("pr:1")).toHaveLength(1);
  const outstanding = initial.assignments[1]!;
  reopened.acknowledge({ ...reply(outstanding), now: now + 5_000 });
  const heartbeat = now + 125_000;
  const refreshed = workers.map((entry) => ({ ...entry, heartbeatAt: heartbeat }));
  expect(reopened.route(snapshot({ pulls: [pull(1)], revision: 2, now: heartbeat, workers: refreshed })).assignments)
    .toEqual([]);
  expect(reopened.record(reply(outstanding, { now: heartbeat + 1_000 })).lab).toBe("google");
  expect(reopened.approvals("pr:1")).toHaveLength(2);
});

test("rejects unknown author proof and treats lab spelling case as immaterial", () => {
  const workers = [worker("0-author", "GPT"), worker("a", "anthropic"), worker("b", "google")];
  const result = new ReviewRouter(7).route(snapshot({
    pulls: [pull(1), pull(2, { authorLabs: [] })], workers,
  }));
  expect(result.assignments.map(({ workerId }) => workerId)).toEqual(["a", "b"]);
  expect(result.blocked).toEqual(["pr:2"]);
});

test("temporary conflicts cannot erase a current changes verdict or withdrawal across a restart", () => {
  const workers = ["anthropic", "google", "deepseek", "mistral"].map((lab) => worker(lab, lab));
  for (const verdict of ["changes", "withdraw"] as const) {
    const router = new ReviewRouter(7);
    const [assigned] = router.route(snapshot({ pulls: [pull(1)], workers })).assignments;
    if (verdict === "withdraw") router.record(reply(assigned!));
    router.record(reply(assigned!, { verdict, delivery: verdict, now: now + 2_000 }));
    router.route(snapshot({ pulls: [pull(1, { conflict: true })], workers, revision: 2, now: now + 3_000 }));
    const reopened = new ReviewRouter(7, router.checkpoint());
    const settled = reopened.route(snapshot({ pulls: [pull(1)], workers, revision: 3, now: now + 4_000 }));
    expect(settled.blocked).toEqual(["pr:1"]);
    expect(settled.assignments).toEqual([]);
  }
});

test("reserves each conflicted member once when a train is formed around an active finisher", () => {
  const router = new ReviewRouter(7);
  const pulls = [pull(1, { conflict: true })];
  const workers = [worker("a", "anthropic"), worker("b", "google")];
  const [finisher] = router.route(snapshot({ pulls, workers })).assignments;
  router.acknowledge(reply(finisher!));
  const train = {
    id: "pair", head: head(90), scope: "batch-scope", readyAt: now - 60_000, component: "layout",
    authorLabs: [], members: [{ id: 1, head: head(1) }],
  };
  const joined = router.route(snapshot({ pulls, workers, trains: [train], revision: 2, now: now + 2_000 }));
  expect(joined.assignments).toEqual([]);
  expect(router.checkpoint().active.filter(({ kind }) => kind === "finish")).toHaveLength(1);
});

test("fresh heartbeats restore a previously disconnected pair without reviving old leases", () => {
  const router = new ReviewRouter(7);
  const workers = [worker("a", "anthropic"), worker("b", "google")];
  const pulls = [pull(1)];
  const first = router.route(snapshot({ pulls, workers }));
  router.route(snapshot({ pulls, workers, revision: 2, now: now + 10_000, connectedHosts: [] }));
  const reconnect = now + 11_000;
  const again = router.route(snapshot({
    pulls, revision: 3, now: reconnect, workers: workers.map((peer) => ({ ...peer, heartbeatAt: reconnect })),
  }));
  expect(again.assignments.map(({ workerId }) => workerId)).toEqual(["a", "b"]);
  expect(() => router.record(reply(first.assignments[0]!, { now: reconnect + 1_000 }))).toThrow(/assignment/);
  expect(router.record(reply(again.assignments[0]!, { now: reconnect + 1_000 })).verdict).toBe("approve");
});

test("canonical lab aliases cannot fill two seats or review their own lab, and blank train authors block", () => {
  const aliases = [worker("1", "gpt"), worker("2", "openai")];
  const aliased = new ReviewRouter(7).route(snapshot({ workers: aliases, pulls: [pull(1, { authorLabs: ["google"] })] }));
  expect(aliased.assignments).toEqual([]);

  const others = [worker("a", "anthropic"), worker("b", "google")];
  const authors = new ReviewRouter(7).route(snapshot({
    workers: [...aliases, ...others], pulls: [pull(1, { authorLabs: ["openai"] })],
  }));
  expect(authors.assignments.map(({ lab }) => lab)).toEqual(["anthropic", "google"]);

  const train = {
    id: "pair", head: head(90), scope: "batch-scope", readyAt: now - 60_000, component: "layout",
    authorLabs: [" "], members: [{ id: 1, head: head(1) }],
  };
  const blank = new ReviewRouter(7).route(snapshot({
    pulls: [pull(1)], workers: [...others, worker("c", "mistral"), worker("d", "deepseek")], trains: [train],
  }));
  expect(blank.blocked).toEqual(["train:pair"]);
  expect(blank.assignments.every(({ subject }) => subject === "pr:1")).toBe(true);
});

test("a member withdrawal blocks its train and makes existing train approvals unavailable", () => {
  const router = new ReviewRouter(7);
  const workers = ["anthropic", "google", "deepseek", "mistral"].map((lab) => worker(lab, lab));
  const train = {
    id: "pair", head: head(90), scope: "batch-scope", readyAt: now - 60_000, component: "layout",
    authorLabs: [], members: [{ id: 1, head: head(1) }],
  };
  const pulls = [pull(1)];
  const first = router.route(snapshot({ pulls, trains: [train], workers }));
  for (const assignment of first.assignments) router.record(reply(assignment));
  expect(router.approvals("train:pair")).toHaveLength(2);
  const member = first.assignments.find(({ subject }) => subject === "pr:1")!;
  router.record(reply(member, { delivery: "member-withdrawal", verdict: "withdraw", now: now + 2_000 }));
  expect(router.approvals("train:pair")).toEqual([]);
  const after = router.route(snapshot({ pulls, trains: [train], workers, revision: 2, now: now + 3_000 }));
  expect(after.blocked).toEqual(["train:pair", "pr:1"]);
});

test("an original signer can revoke an approval during a conflict, across a restart", () => {
  const workers = ["anthropic", "google", "deepseek", "mistral"].map((lab) => worker(lab, lab));
  for (const verdict of ["withdraw", "changes"] as const) {
    const router = new ReviewRouter(7);
    const assigned = router.route(snapshot({ pulls: [pull(1)], workers })).assignments;
    for (const assignment of assigned) router.record(reply(assignment));
    expect(router.approvals("pr:1")).toHaveLength(2);
    router.route(snapshot({ pulls: [pull(1, { conflict: true })], workers, revision: 2, now: now + 2_000 }));
    const reopened = new ReviewRouter(7, router.checkpoint());
    const revoke = reply(assigned[0]!, { verdict, delivery: `revoke-${verdict}`, now: now + 3_000 });
    expect(() => reopened.record({ ...revoke, workerId: assigned[1]!.workerId })).toThrow(/assignment/);
    expect(() => reopened.record({ ...revoke, verdict: "approve" })).toThrow(/assignment/);
    expect(reopened.record(revoke).verdict).toBe(verdict);
    const cleared = reopened.route(snapshot({ pulls: [pull(1)], workers, revision: 3, now: now + 4_000 }));
    expect(cleared.blocked).toEqual(["pr:1"]);
    expect(cleared.assignments).toEqual([]);
    expect(reopened.approvals("pr:1")).toEqual([]);
  }
});
