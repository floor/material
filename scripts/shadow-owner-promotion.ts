import type { Database } from "bun:sqlite";
import { parseStableVersion } from "./release-on-merge";

interface Version {
  version: string;
  integrity: string;
}

export interface CertifiedPromotion extends Version {
  repositoryId: number;
  previousLatest: Version;
  base: string;
  head: string;
  tree: string;
  workflow: string;
  evidence: string;
}

/** Verified dispatch envelope from the protected workflow. */
export interface OwnerDispatch {
  repositoryId: number;
  originalActorId: number;
  triggeringActorId: number;
  id: string;
  attempt: number;
  event: string;
  ref: string;
  workflow: string;
  candidate: string;
  approvedAt: string;
}

export interface MainMerge {
  repositoryId: number;
  ref: string;
  before: string;
  merge: string;
  parents: readonly string[];
  tree: string;
  mergedAt: string;
}

export interface StableReport extends Version {
  id: string;
  repositoryId: number;
  dispatch: string;
  base: string;
  head: string;
  tree: string;
  merge: string;
  approvedAt: string;
  mergedAt: string;
  verifiedAt: string;
}

interface RegistryState {
  latest: Version;
  next: Version;
  candidateIntegrity: string;
}

export interface PromotionPorts {
  host: {
    /** Return the live held certificate only while its ref, workflow, CI and signs still match. */
    verify(candidate: CertifiedPromotion): Promise<CertifiedPromotion>;
    /** Request a merge conditional on the sealed head and live base. */
    merge(candidate: CertifiedPromotion): Promise<void>;
  };
  registry: {
    read(candidate: CertifiedPromotion): Promise<RegistryState>;
    /** Move latest conditional on the preceding version and digest. No upload. */
    moveLatest(candidate: CertifiedPromotion): Promise<void>;
  };
  deployment: {
    read(id: string): Promise<StableReport | null>;
    record(report: StableReport): Promise<void>;
  };
}

interface Config {
  repositoryId: number;
  ownerUserId: number;
}

type Phase = "claimed" | "tagging" | "reporting" | "complete" | "frozen";
interface Promotion {
  id: string;
  approved: OwnerDispatch;
  candidate: CertifiedPromotion;
  phase: Phase;
  possiblyReported: boolean;
  frozenReason?: string;
  report?: StableReport;
  merge?: MainMerge;
}

interface Ledger {
  patch: string | null;
  dispatches: string[];
  promotions: Promotion[];
}

export function candidateId(candidate: Version): string {
  return `${candidate.version}:${candidate.integrity}`;
}

function sameVersion(first: Version, second: Version): boolean {
  return first.version === second.version && first.integrity === second.integrity;
}

function certificateKey(input: CertifiedPromotion): string {
  return JSON.stringify([
    input.repositoryId, input.base, input.head, input.tree, input.workflow, input.evidence,
    candidateId(input), candidateId(input.previousLatest),
  ]);
}

function holdsCandidate(candidate: CertifiedPromotion, registry: RegistryState): boolean {
  return sameVersion(registry.next, candidate) && registry.candidateIntegrity === candidate.integrity;
}

function freeze(record: Promotion, reason: string): void {
  record.phase = "frozen";
  record.frozenReason = reason;
}

function matchesPush(push: MainMerge, candidate: CertifiedPromotion): boolean {
  return push.repositoryId === candidate.repositoryId && push.ref === "refs/heads/main" &&
    push.before === candidate.base && push.tree === candidate.tree &&
    push.parents.length === 2 && push.parents[0] === candidate.base && push.parents[1] === candidate.head &&
    /^[0-9a-f]{40}$/.test(push.merge) && !push.parents.includes(push.merge);
}

function activeMutation(state: Ledger): boolean {
  return state.promotions.some(({ phase }) => phase === "claimed" || phase === "tagging" || phase === "frozen");
}

function lookup(state: Ledger, id: string): Promotion {
  const record = state.promotions.find((entry) => entry.id === id);
  if (!record) throw new Error("No owner dispatch was accepted for this candidate");
  if (record.phase === "frozen") throw new Error(`Promotion is frozen: ${record.frozenReason}`);
  return record;
}

/** Shadow owner gate with injected ports and a durable, repository-scoped ledger. */
export class OwnerPromotion {
  constructor(
    private readonly db: Database,
    private readonly config: Config,
    private readonly ports: PromotionPorts,
  ) {
    if (!Number.isSafeInteger(config.ownerUserId) || config.ownerUserId < 1) {
      throw new Error("An explicit owner user ID is required");
    }
    const empty: Ledger = { patch: null, dispatches: [], promotions: [] };
    db.exec(`PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS shadow_promotion (repository INTEGER PRIMARY KEY, ledger TEXT NOT NULL)`);
    db.query("INSERT OR IGNORE INTO shadow_promotion VALUES (?, ?)").run(config.repositoryId, JSON.stringify(empty));
  }

  close(): void {
    this.db.close();
  }

  private ledger(): Ledger {
    const row = this.db.query<{ ledger: string }, [number]>("SELECT ledger FROM shadow_promotion WHERE repository = ?")
      .get(this.config.repositoryId);
    if (!row) throw new Error("Missing promotion ledger");
    return JSON.parse(row.ledger);
  }

  private write<T>(mutate: (state: Ledger) => T): T {
    return this.db.transaction(() => {
      const ledger = this.ledger();
      const result = mutate(ledger);
      this.db.query("UPDATE shadow_promotion SET ledger = ? WHERE repository = ?")
        .run(JSON.stringify(ledger), this.config.repositoryId);
      return result;
    }).immediate();
  }

  admitPatch(id: string): boolean {
    if (!id) throw new Error("A patch ID is required");
    return this.write((state) => {
      if (activeMutation(state) || (state.patch !== null && state.patch !== id)) return false;
      state.patch = id;
      return true;
    });
  }

  /** Called after the queue proves the patch is closed or reconciled. */
  finishPatch(id: string): void {
    this.write((state) => {
      if (state.patch !== id) throw new Error("Patch does not hold the reservation");
      state.patch = null;
    });
  }

  async go(dispatch: OwnerDispatch, candidate: CertifiedPromotion): Promise<"claimed"> {
    if (dispatch.originalActorId !== this.config.ownerUserId || dispatch.triggeringActorId !== this.config.ownerUserId) {
      throw new Error("Both dispatch actors must match the configured owner");
    }
    if (dispatch.attempt !== 1) throw new Error("A rerun cannot authorize promotion");
    const id = candidateId(candidate);
    const previous = parseStableVersion(candidate.previousLatest.version);
    const stage = parseStableVersion(candidate.version);
    if (dispatch.repositoryId !== this.config.repositoryId || dispatch.event !== "workflow_dispatch" ||
        dispatch.ref !== "refs/heads/main" || dispatch.workflow !== candidate.workflow ||
        candidate.repositoryId !== this.config.repositoryId || dispatch.candidate !== id ||
        !previous || !stage || stage.major !== previous.major || stage.minor !== previous.minor + 1 ||
        !dispatch.id || !Number.isFinite(Date.parse(dispatch.approvedAt))) {
      throw new Error("Dispatch does not bind the exact next minor candidate");
    }

    this.write((state) => {
      if (state.dispatches.includes(dispatch.id)) throw new Error("Owner dispatch replay");
      state.dispatches.push(dispatch.id);
    });
    this.requireAvailable(this.ledger(), id);
    if (certificateKey(await this.ports.host.verify(candidate)) !== certificateKey(candidate)) {
      throw new Error("Live promotion does not match the certified candidate");
    }
    const registry = await this.ports.registry.read(candidate);
    if (!sameVersion(registry.latest, candidate.previousLatest)) throw new Error("Stable predecessor changed");
    if (!holdsCandidate(candidate, registry)) throw new Error("Staged next integrity differs from the certified candidate");
    this.write((state) => {
      this.requireAvailable(state, id);
      state.promotions.push({ id, candidate, approved: dispatch, phase: "claimed", possiblyReported: false });
    });
    await this.ports.host.merge(candidate);
    return "claimed";
  }

  private requireAvailable(state: Ledger, id: string): void {
    if (state.promotions.some((entry) => entry.id === id)) throw new Error("Candidate go is already consumed");
    if (state.patch !== null) throw new Error("An admitted patch takes precedence");
    if (activeMutation(state)) throw new Error("A promotion already holds the mutation reservation");
  }

  async onMainPush(id: string, push: MainMerge, verifiedAt: string): Promise<StableReport | null> {
    const { candidate, approved } = lookup(this.ledger(), id);
    if (!matchesPush(push, candidate)) throw new Error("Main merge parents and tree do not match the owner go");
    const approvedMs = Date.parse(approved.approvedAt);
    const mergedMs = Date.parse(push.mergedAt);
    const verifiedMs = Date.parse(verifiedAt);
    if (!Number.isFinite(mergedMs) || !Number.isFinite(verifiedMs) || mergedMs < approvedMs || verifiedMs < mergedMs) {
      throw new Error("Invalid merge or verification timestamps");
    }
    this.write((state) => {
      const record = lookup(state, id);
      if (record.merge && (record.merge.merge !== push.merge || record.merge.mergedAt !== push.mergedAt)) {
        throw new Error("Conflicting main push after the promotion merge was sealed");
      }
      record.merge ??= push;
    });

    let phase = lookup(this.ledger(), id).phase;
    if (phase === "claimed" || phase === "tagging") {
      const observed = await this.ports.registry.read(candidate);
      const send = this.write((state) => {
        const record = lookup(state, id);
        if (record.phase !== "claimed") return false;
        if (!holdsCandidate(candidate, observed)) {
          freeze(record, "Staged next integrity differs from the certified candidate");
          return false;
        }
        if (!sameVersion(observed.latest, candidate.previousLatest)) {
          freeze(record, "Stable predecessor changed before tag move");
          return false;
        }
        record.phase = "tagging";
        return true;
      });
      if (send) await this.ports.registry.moveLatest(candidate);
      const written = send ? await this.ports.registry.read(candidate) : observed;
      this.write((state) => {
        const record = lookup(state, id);
        if (record.phase !== "tagging") return;
        if (!holdsCandidate(candidate, written) ||
            (!sameVersion(written.latest, candidate) && !sameVersion(written.latest, candidate.previousLatest))) {
          freeze(record, "Registry integrity or latest differs from the promotion intent");
          return;
        }
        if (sameVersion(written.latest, candidate.previousLatest)) return;
        record.phase = "reporting";
        record.report = {
          id: `${candidate.repositoryId}:${id}`, repositoryId: candidate.repositoryId, dispatch: approved.id,
          version: candidate.version, integrity: candidate.integrity, base: candidate.base,
          head: candidate.head, tree: candidate.tree, merge: push.merge, approvedAt: approved.approvedAt,
          mergedAt: push.mergedAt, verifiedAt,
        };
      });
      phase = lookup(this.ledger(), id).phase;
    }
    if (phase === "tagging") return null;
    return this.report(id);
  }

  private async report(id: string): Promise<StableReport> {
    const record = lookup(this.ledger(), id);
    const report = record.report!;
    if (record.phase === "complete") return report;
    let observed = await this.ports.deployment.read(report.id);
    if (!observed) {
      const send = this.write((state) => {
        const entry = lookup(state, id);
        if (entry.possiblyReported) return false;
        entry.possiblyReported = true;
        return true;
      });
      if (send) await this.ports.deployment.record(report);
      observed = await this.ports.deployment.read(report.id);
    }
    if (!observed) throw new Error("Deployment acknowledgement is still pending");
    if (Object.entries(report).some(([field, value]) => observed[field as keyof StableReport] !== value)) {
      throw new Error("Deployment receipt does not match the verified stable release");
    }
    this.write((state) => { lookup(state, id).phase = "complete"; });
    return report;
  }
}
