#!/usr/bin/env bun
import assert from "node:assert/strict";
import { Database } from "bun:sqlite";
import { releaseClocks, type CiRole, type ReleaseEvent, type ReleaseKey } from "./release-clocks";

export interface LedgerBatch {
  readonly release: ReleaseKey;
  /** Omit for a reread of authoritative state. Event IDs are shared with deliveries. */
  readonly deliveryId?: string;
  readonly events: readonly ReleaseEvent[];
}

function object(value: unknown): Record<string, unknown> {
  assert(value && typeof value === "object" && !Array.isArray(value), "Expected an object");
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string): string {
  assert(typeof value === "string" && value.trim() !== "", `Invalid ${field}`);
  return value;
}

function integer(value: unknown, field: string, minimum = 1): number {
  assert(typeof value === "number" && Number.isSafeInteger(value) && value >= minimum, `Invalid ${field}`);
  return value;
}

function utc(value: unknown, field: string): string {
  const instant = text(value, field).replace(/\.000Z$/, "Z");
  const parsed = Date.parse(instant);
  assert(Number.isFinite(parsed) && new Date(parsed).toISOString().replace(/\.000Z$/, "Z") === instant,
    `Invalid UTC timestamp for ${field}`);
  return instant;
}

function sha(value: unknown, field: string): string {
  const hash = text(value, field);
  assert(/^[0-9a-f]{40}$/.test(hash), `Invalid ${field} SHA`);
  return hash;
}

function boolean(value: unknown, field: string): boolean {
  assert(typeof value === "boolean", `Invalid ${field}`);
  return value;
}

const milestoneNames = ["head-changed", "queued", "assigned", "acknowledged", "reviewed", "prepared", "frozen",
  "rehearsed", "job-completed", "retried", "deployed", "confirmed"] as const;

function oneOf<const T extends string>(value: unknown, choices: readonly T[], field: string): T {
  const chosen = choices.find(item => item === value);
  assert(chosen !== undefined, `Invalid ${field}`);
  return chosen;
}

function eventOf(value: unknown): ReleaseEvent {
  const event = object(value);
  const context = {
    id: text(event.id, "event ID"),
    pr: integer(event.pr, "PR number"),
    at: utc(event.at, "event time"),
    evidence: event.evidence === undefined ? undefined : text(event.evidence, "evidence"),
    head: event.head === undefined ? undefined : sha(event.head, "head"),
    base: event.base === undefined ? undefined : sha(event.base, "base"),
    tree: event.tree === undefined ? undefined : sha(event.tree, "tree"),
  };
  const kind = event.kind;
  switch (kind) {
    case "pull-opened":
    case "train-ready":
      return { ...context, kind };
    case "source-merged":
    case "train-merged":
    case "release-merged":
    case "stable-patch-merged":
      return { ...context, kind, branch: oneOf(event.branch, ["next", "main"], "branch"),
        integrationSha: sha(event.integrationSha, "integration") };
    case "ci-completed": {
      const startedAt = utc(event.startedAt, "CI start");
      assert(Date.parse(startedAt) <= Date.parse(context.at), "CI completion precedes its start");
      return { ...context, kind, head: sha(event.head, "head"), startedAt,
        runId: integer(event.runId, "CI run ID"), attempt: integer(event.attempt, "CI attempt"),
        result: oneOf(event.result, ["success", "failure", "cancelled", "skipped"], "CI result"),
        role: event.role === undefined ? undefined : oneOf(event.role, ["source", "train", "release"], "CI role") };
    }
    case "registry-published":
    case "registry-observed": {
      const channel = oneOf(event.channel, ["latest", "next"], "registry channel");
      const version = text(event.version, "version");
      return kind === "registry-published" ? { ...context, kind, channel, version }
        : { ...context, kind, channel, version, verified: boolean(event.verified, "registry verification") };
    }
    case "owner-go":
      return { ...context, kind, version: text(event.version, "version") };
    case "review-ready":
      return { ...context, kind, head: sha(event.head, "head"), review: text(event.review, "review ID") };
    case "review-started":
      return { ...context, kind, head: sha(event.head, "head"), review: text(event.review, "review ID"), lab: text(event.lab, "lab"),
        eligible: boolean(event.eligible, "review eligibility") };
    case "milestone":
      return { ...context, kind, name: oneOf(event.name, milestoneNames, "milestone"),
        result: event.result === undefined ? undefined : text(event.result, "result"),
        reason: event.reason === undefined ? undefined : text(event.reason, "reason"),
        attempt: event.attempt === undefined ? undefined : integer(event.attempt, "attempt"),
        durationMs: event.durationMs === undefined ? undefined : integer(event.durationMs, "duration", 0) };
    default:
      throw new Error("Unknown release event kind");
  }
}

function batchOf(value: unknown): LedgerBatch {
  const batch = object(value);
  const release = object(batch.release);
  assert(Array.isArray(batch.events) && batch.events.length > 0, "Expected release events");
  return {
    release: {
      repositoryId: integer(release.repositoryId, "repository ID"),
      sourcePr: integer(release.sourcePr, "source PR number"),
      kind: oneOf(release.kind, ["patch", "minor"], "release kind"),
    },
    deliveryId: batch.deliveryId === undefined ? undefined : text(batch.deliveryId, "delivery ID"),
    events: batch.events.map(eventOf),
  };
}

export function openReleaseLedger(path: string) {
  const database = new Database(path, { strict: true });
  database.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS release (
      repository_id INTEGER NOT NULL,
      source_pr INTEGER NOT NULL,
      kind TEXT NOT NULL,
      PRIMARY KEY (repository_id, source_pr)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS event (
      repository_id INTEGER NOT NULL,
      source_pr INTEGER NOT NULL,
      id TEXT NOT NULL,
      at_ms INTEGER NOT NULL,
      fact TEXT NOT NULL,
      PRIMARY KEY (repository_id, source_pr, id),
      FOREIGN KEY (repository_id, source_pr) REFERENCES release
    ) STRICT;
    CREATE INDEX IF NOT EXISTS event_time ON event (repository_id, source_pr, at_ms, id);
    CREATE TABLE IF NOT EXISTS ci_role (
      repository_id INTEGER NOT NULL,
      source_pr INTEGER NOT NULL,
      id TEXT NOT NULL,
      role TEXT NOT NULL,
      PRIMARY KEY (repository_id, source_pr, id),
      FOREIGN KEY (repository_id, source_pr, id) REFERENCES event
    ) STRICT;
    CREATE TABLE IF NOT EXISTS delivery (
      repository_id INTEGER NOT NULL,
      source_pr INTEGER NOT NULL,
      id TEXT NOT NULL,
      facts TEXT NOT NULL,
      PRIMARY KEY (repository_id, source_pr, id),
      FOREIGN KEY (repository_id, source_pr) REFERENCES release
    ) STRICT;
  `);

  const addRelease = database.query("INSERT INTO release VALUES (?, ?, ?) ON CONFLICT DO NOTHING");
  const selectRelease = database.query<{ kind: ReleaseKey["kind"] }, [number, number]>(
    "SELECT kind FROM release WHERE repository_id = ? AND source_pr = ?");
  const addEvent = database.query("INSERT INTO event VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING");
  const selectEvent = database.query<{ fact: string }, [number, number, string]>(
    "SELECT fact FROM event WHERE repository_id = ? AND source_pr = ? AND id = ?");
  const addCiRole = database.query("INSERT INTO ci_role VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING");
  const selectCiRole = database.query<{ role: CiRole }, [number, number, string]>(
    "SELECT role FROM ci_role WHERE repository_id = ? AND source_pr = ? AND id = ?");
  const addDelivery = database.query("INSERT INTO delivery VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING");
  const selectDelivery = database.query<{ facts: string }, [number, number, string]>(
    "SELECT facts FROM delivery WHERE repository_id = ? AND source_pr = ? AND id = ?");

  const record = database.transaction(({ release, deliveryId, events }: LedgerBatch) => {
    const { repositoryId, sourcePr, kind } = release;
    addRelease.run(repositoryId, sourcePr, kind);
    assert(selectRelease.get(repositoryId, sourcePr)?.kind === kind, "Release kind changed");
    // A reconciler can classify an already recorded attempt. Preserve the
    // immutable event and delivery payloads when that role becomes known.
    const facts = events.map(event => JSON.stringify(event.kind === "ci-completed" ? { ...event, role: undefined } : event));
    if (deliveryId !== undefined) {
      // A repeated delivery may serialize its events in a different order.
      const payload = JSON.stringify([...new Set(facts)].sort());
      addDelivery.run(repositoryId, sourcePr, deliveryId, payload);
      assert(selectDelivery.get(repositoryId, sourcePr, deliveryId)?.facts === payload,
        `Conflicting delivery ${deliveryId}`);
    }
    for (const [index, event] of events.entries()) {
      const fact = facts[index]!;
      addEvent.run(repositoryId, sourcePr, event.id, Date.parse(event.at), fact);
      assert(selectEvent.get(repositoryId, sourcePr, event.id)?.fact === fact,
        `Conflicting release event ${event.id}`);
      if (event.kind === "ci-completed" && event.role !== undefined) {
        addCiRole.run(repositoryId, sourcePr, event.id, event.role);
        assert(selectCiRole.get(repositoryId, sourcePr, event.id)?.role === event.role,
          `Conflicting CI role for ${event.id}`);
      }
    }
  });

  const selectTimelines = database.query<ReleaseKey & { fact: string; role: CiRole | null }, [number]>(`
    SELECT repository_id AS repositoryId, source_pr AS sourcePr, kind, fact, role
    FROM release JOIN event USING (repository_id, source_pr)
    LEFT JOIN ci_role USING (repository_id, source_pr, id)
    WHERE at_ms <= ?
    ORDER BY repository_id, source_pr, at_ms, event.id
  `);

  return {
    record(batch: LedgerBatch): void {
      record.immediate(batchOf(batch));
    },
    timelines(asOf: string) {
      const instant = utc(asOf, "as-of time");
      const timelines: { release: ReleaseKey; events: ReleaseEvent[] }[] = [];
      for (const row of selectTimelines.all(Date.parse(instant))) {
        let timeline = timelines.at(-1);
        if (!timeline || timeline.release.repositoryId !== row.repositoryId || timeline.release.sourcePr !== row.sourcePr) {
          timeline = { release: { repositoryId: row.repositoryId, sourcePr: row.sourcePr, kind: row.kind }, events: [] };
          timelines.push(timeline);
        }
        const fact = JSON.parse(row.fact) as ReleaseEvent;
        timeline.events.push(fact.kind === "ci-completed" && row.role ? { ...fact, role: row.role } : fact);
      }
      return timelines.map(timeline => ({ ...timeline, clocks: releaseClocks(timeline.release, timeline.events, instant) }));
    },
    close(): void {
      database.close();
    },
  };
}

if (import.meta.main) {
  const [path, input, asOf, ...extra] = Bun.argv.slice(2);
  if (!path || !input || !asOf || extra.length > 0) {
    console.error("Usage: bun scripts/release/event-ledger.ts <database.sqlite> <batches.json | -> <as-of-utc>");
    process.exitCode = 2;
  } else {
    try {
      const instant = utc(asOf, "as-of time");
      const data: unknown = input === "-" ? JSON.parse(await Bun.stdin.text()) : await Bun.file(input).json();
      assert(Array.isArray(data), "Expected an array of release batches");
      const batches = data.map(batchOf);
      const ledger = openReleaseLedger(path);
      try {
        for (const batch of batches) ledger.record(batch);
        console.log(JSON.stringify(ledger.timelines(instant), null, 2));
      } finally {
        ledger.close();
      }
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    }
  }
}
