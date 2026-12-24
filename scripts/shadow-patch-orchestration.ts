import type { Database } from "bun:sqlite";
import { parseStableVersion } from "./release-on-merge";

/** Admission, CI, review and rehearsal have already been verified by the caller. */
export interface PatchCandidate {
  repositoryId: number;
  sourcePr: number;
  sourceHead: string;
  integration: string;
  sourceMergedAt: string;
  releasePr: number;
  base: string;
  head: string;
  tree: string;
  merge: string;
  packageName: string;
  version: string;
  previousVersion: string;
  previousIntegrity: string;
  integrity: string;
}

export interface MainPush {
  repositoryId: number;
  ref: string;
  before: string;
  after: string;
  parents: readonly string[];
  tree: string;
}

interface RegistryState {
  latest: string;
  latestIntegrity: string;
  integrity: string | null;
}

export interface Registry {
  read(candidate: PatchCandidate): Promise<RegistryState>;
  /** Upload the sealed bytes to latest only, conditional on the sealed predecessor. */
  publish(candidate: PatchCandidate): Promise<void>;
}

/** Exact sync evidence from the verifier, including a proof of release ancestry. */
export interface SyncGate {
  repositoryId: number;
  release: string;
  target: "refs/heads/next";
  base: string;
  head: string;
  tree: string;
  nextVersion: string;
}

export interface SyncResult extends SyncGate {
  merged: string;
  parents: readonly string[];
}

export interface SyncPort {
  observe(gate: SyncGate): Promise<SyncResult | null>;
  /** Require the live target and proposed head to match the certified pair. */
  merge(gate: SyncGate): Promise<void>;
}

type Phase = "reserved" | "publishing" | "published" | "syncing" | "complete" | "frozen";
interface Row {
  candidate: string;
  phase: Phase;
  syncGate: string | null;
}

function encode(input: PatchCandidate | SyncGate): string {
  return JSON.stringify(input, Object.keys(input).sort());
}

function matchesPush(push: MainPush, candidate: PatchCandidate): boolean {
  return push.repositoryId === candidate.repositoryId && push.ref === "refs/heads/main" &&
    push.before === candidate.base && push.after === candidate.merge && push.tree === candidate.tree &&
    push.parents.length === 2 && push.parents[0] === candidate.base && push.parents[1] === candidate.head;
}

function matchesSync(observed: SyncResult, gate: SyncGate): boolean {
  return observed.repositoryId === gate.repositoryId && observed.release === gate.release &&
    observed.target === gate.target && observed.base === gate.base && observed.head === gate.head &&
    observed.tree === gate.tree && observed.nextVersion === gate.nextVersion &&
    /^[0-9a-f]{40}$/.test(observed.merged) && observed.merged !== gate.base && observed.merged !== gate.head &&
    observed.parents.length === 2 && observed.parents[0] === gate.base && observed.parents[1] === gate.head;
}

/**
 * Shadow transaction for one fix per release. The ports are injected, with no
 * workflow or network defaults. An unresolved intent can resume from readback.
 * An absent remote result alone never permits a second mutation.
 */
export class PatchOrchestrator {
  constructor(
    private readonly db: Database,
    private readonly registry: Registry,
    private readonly sync: SyncPort,
  ) {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS shadow_patch (
        repository INTEGER NOT NULL,
        sourcePr INTEGER NOT NULL,
        integration TEXT NOT NULL,
        packageName TEXT NOT NULL,
        version TEXT NOT NULL,
        mergeSha TEXT NOT NULL,
        candidate TEXT NOT NULL,
        phase TEXT NOT NULL DEFAULT 'reserved',
        syncGate TEXT,
        syncMerge TEXT,
        PRIMARY KEY (repository, mergeSha),
        UNIQUE (repository, sourcePr, integration),
        UNIQUE (packageName, version)
      );
    `);
  }

  close(): void {
    this.db.close();
  }

  reserve(candidate: PatchCandidate): void {
    const next = parseStableVersion(candidate.version);
    const previous = parseStableVersion(candidate.previousVersion);
    if (!next || !previous || next.major !== previous.major || next.minor !== previous.minor ||
        next.patch !== previous.patch + 1) {
      throw new Error("Patch version does not advance exactly once from the stable anchor");
    }

    const record = encode(candidate);
    this.db.query(`
      INSERT INTO shadow_patch
        (repository, sourcePr, integration, packageName, version, mergeSha, candidate)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (repository, mergeSha) DO NOTHING
    `).run(
      candidate.repositoryId, candidate.sourcePr, candidate.integration, candidate.packageName,
      candidate.version, candidate.merge, record,
    );
    if (this.row(candidate.repositoryId, candidate.merge)?.candidate !== record) {
      throw new Error("Patch reservation is already sealed to different evidence");
    }
  }

  private row(repository: number, merge: string): Row | null {
    return this.db.query<Row, [number, string]>(`
      SELECT candidate, phase, syncGate FROM shadow_patch WHERE repository = ? AND mergeSha = ?
    `).get(repository, merge);
  }

  private current(candidate: PatchCandidate): Row {
    const row = this.row(candidate.repositoryId, candidate.merge);
    if (!row) throw new Error("Patch reservation disappeared");
    if (row.phase === "frozen") throw new Error("Patch transaction is frozen");
    return row;
  }

  private predecessorPending(candidate: PatchCandidate): boolean {
    return this.db.query(`
      SELECT 1 FROM shadow_patch
      WHERE packageName = ? AND version = ? AND phase <> 'complete'
    `).get(candidate.packageName, candidate.previousVersion) !== null;
  }

  private transition(
    candidate: PatchCandidate, from: Phase, to: Phase, gate?: SyncGate, syncMerge?: string,
  ): boolean {
    const claim = to === "publishing" || to === "syncing";
    return this.db.query(`
      UPDATE shadow_patch
      SET phase = ?, syncGate = COALESCE(?, syncGate), syncMerge = COALESCE(?, syncMerge)
      WHERE repository = ? AND mergeSha = ? AND phase = ?
      AND (? = 0 OR NOT EXISTS (
        SELECT 1 FROM shadow_patch WHERE phase IN ('publishing', 'syncing', 'frozen')
      ))
      AND (? = 0 OR NOT EXISTS (
        SELECT 1 FROM shadow_patch
        WHERE packageName = ? AND (phase = 'published' OR (version = ? AND phase <> 'complete'))
      ))
    `).run(
      to, gate ? encode(gate) : null, syncMerge ?? null,
      candidate.repositoryId, candidate.merge, from, Number(claim),
      Number(to === "publishing"), candidate.packageName, candidate.previousVersion,
    ).changes === 1;
  }

  async onPush(push: MainPush, gate?: SyncGate): Promise<Phase> {
    const initial = this.row(push.repositoryId, push.after);
    if (!initial) throw new Error("No patch reservation matches the main push");
    const candidate: PatchCandidate = JSON.parse(initial.candidate);
    if (!matchesPush(push, candidate)) throw new Error("Certified parents and tree do not match the main push");
    const current = this.current(candidate);
    this.assertSyncGate(candidate, current, gate);
    if (current.phase === "complete") return current.phase;

    if (current.phase === "reserved" && this.predecessorPending(candidate)) return "reserved";
    if (current.phase === "reserved" || current.phase === "publishing") {
      const observed = await this.registry.read(candidate);
      const phase = this.current(candidate).phase;
      if (phase === "reserved") {
        if (this.predecessorPending(candidate)) return "reserved";
        if (observed.integrity !== null || observed.latest !== candidate.previousVersion ||
            observed.latestIntegrity !== candidate.previousIntegrity) {
          this.transition(candidate, "reserved", "frozen");
          throw new Error("Registry predecessor differs from the sealed patch");
        }
        if (this.transition(candidate, "reserved", "publishing")) {
          await this.registry.publish(candidate);
          this.verifyPublication(candidate, await this.registry.read(candidate));
        }
      } else if (current.phase === "publishing" && phase === "publishing") {
        this.verifyPublication(candidate, observed);
      }
    }

    let row = this.current(candidate);
    this.assertSyncGate(candidate, row, gate);
    if (row.phase === "published" && gate) {
      const observed = await this.registry.read(candidate);
      if (this.current(candidate).phase === "published") {
        if (observed.integrity !== candidate.integrity || observed.latest !== candidate.version ||
            observed.latestIntegrity !== candidate.integrity) {
          this.transition(candidate, "published", "frozen");
          throw new Error("Registry integrity or latest differs from the published patch");
        }
        if (this.transition(candidate, "published", "syncing", gate)) await this.sync.merge(gate);
      }
    }
    row = this.current(candidate);
    this.assertSyncGate(candidate, row, gate);
    if (row.phase === "syncing") {
      const sealed: SyncGate = JSON.parse(row.syncGate!);
      const observed = await this.sync.observe(sealed);
      if (observed && this.current(candidate).phase === "syncing") {
        if (!matchesSync(observed, sealed)) {
          this.transition(candidate, "syncing", "frozen");
          throw new Error("Observed forward sync does not match the certified parents and tree");
        }
        this.transition(candidate, "syncing", "complete", undefined, observed.merged);
      }
    }
    return this.current(candidate).phase;
  }

  private assertSyncGate(candidate: PatchCandidate, row: Row, gate?: SyncGate): void {
    if (gate && (gate.repositoryId !== candidate.repositoryId || gate.target !== "refs/heads/next" ||
        gate.release !== candidate.merge || (row.syncGate && row.syncGate !== encode(gate)))) {
      throw new Error("The sync gate does not match the sealed patch transaction");
    }
  }

  private verifyPublication(candidate: PatchCandidate, observed: RegistryState): void {
    if (this.current(candidate).phase !== "publishing") return;
    if (observed.integrity === candidate.integrity && observed.latest === candidate.version &&
        observed.latestIntegrity === candidate.integrity) {
      this.transition(candidate, "publishing", "published");
      return;
    }
    if ((observed.integrity === null || observed.integrity === candidate.integrity) &&
        observed.latest === candidate.previousVersion && observed.latestIntegrity === candidate.previousIntegrity) {
      return;
    }
    this.transition(candidate, "publishing", "frozen");
    throw new Error("Registry integrity or latest differs from the sealed patch");
  }
}
