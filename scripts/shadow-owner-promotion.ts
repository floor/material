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

type Mutation = "merge" | "tag" | "report";
interface Intent {
  id: string;
  kind: Mutation;
  attempt: number;
}

export interface PromotionPorts {
  /** "unsent" is a settled, authoritative absence, not missing readback. */
  reconcile(intent: Intent): Promise<"unsent" | "accepted" | "unknown">;
  host: {
    /** Return the live held certificate only while its ref, workflow, CI and signs still match. */
    verify(candidate: CertifiedPromotion): Promise<CertifiedPromotion>;
    /** Request a merge conditional on the sealed head and live base. */
    merge(candidate: CertifiedPromotion, intent: Intent): Promise<void>;
  };
  registry: {
    read(candidate: CertifiedPromotion): Promise<RegistryState>;
    /** Move latest conditional on the preceding version and digest. No upload. */
    moveLatest(candidate: CertifiedPromotion, intent: Intent): Promise<void>;
  };
  deployment: {
    read(id: string): Promise<StableReport | null>;
    record(report: StableReport, intent: Intent): Promise<void>;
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
  seal: string;
  attempts: Record<Mutation, number>;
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
  if (candidateId(record.candidate) !== id || record.approved.candidate !== id ||
      certificateKey(record.candidate) !== record.seal) throw new Error("Stored promotion differs from the owner go");
  if (record.phase === "frozen") throw new Error(`Promotion is frozen: ${record.frozenReason}`);
  return record;
}

/** Shadow owner gate with injected ports and a durable, repository-scoped ledger. */
export class OwnerPromotion {
  private readonly config: Config;

  constructor(
    private readonly db: Database,
    config: Config,
    private readonly ports: PromotionPorts,
  ) {
    if (!Number.isSafeInteger(config.ownerUserId) || config.ownerUserId < 1) {
      throw new Error("An explicit owner user ID is required");
    }
    this.config = { ...config };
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
    // Bun's pinned SQLite types declare immediate() as returning void.
    const outcome: { result?: { value: T } } = {};
    this.db.transaction(() => {
      const ledger = this.ledger();
      const result = mutate(ledger);
      this.db.query("UPDATE shadow_promotion SET ledger = ? WHERE repository = ?")
        .run(JSON.stringify(ledger), this.config.repositoryId);
      outcome.result = { value: result };
    }).immediate();
    if (!outcome.result) throw new Error("Missing promotion transaction result");
    return outcome.result.value;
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

  async go(input: OwnerDispatch, certificate: CertifiedPromotion): Promise<"claimed"> {
    const dispatch = structuredClone(input);
    const candidate = structuredClone(certificate);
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
    await this.verifyLive(candidate);
    this.write((state) => {
      this.requireAvailable(state, id);
      state.promotions.push({
        id, candidate, approved: dispatch, seal: certificateKey(candidate),
        phase: "claimed", attempts: { merge: 1, tag: 0, report: 0 },
      });
    });
    await this.sendMerge(id);
    return "claimed";
  }

  private async verifyLive(candidate: CertifiedPromotion): Promise<void> {
    if (certificateKey(await this.ports.host.verify(structuredClone(candidate))) !== certificateKey(candidate)) {
      throw new Error("Live promotion does not match the certified candidate");
    }
    const registry = await this.ports.registry.read(structuredClone(candidate));
    if (!sameVersion(registry.latest, candidate.previousLatest)) throw new Error("Stable predecessor changed");
    if (!holdsCandidate(candidate, registry)) throw new Error("Staged next integrity differs from the certified candidate");
  }

  private intent(record: Promotion, kind: Mutation): Intent {
    const attempt = record.attempts[kind];
    return { id: `${this.config.repositoryId}:${record.id}:${kind}:${attempt}`, kind, attempt };
  }

  private async retryable(intent: Intent): Promise<boolean> {
    return intent.attempt === 1 && await this.ports.reconcile(structuredClone(intent)) === "unsent";
  }

  private async sendMerge(id: string): Promise<void> {
    const entry = lookup(this.ledger(), id);
    if (entry.phase !== "claimed" || entry.merge) return;
    await this.ports.host.merge(structuredClone(entry.candidate), this.intent(entry, "merge"));
  }

  async resumeMerge(id: string): Promise<void> {
    const entry = lookup(this.ledger(), id);
    if (entry.phase !== "claimed" || entry.merge || !await this.retryable(this.intent(entry, "merge"))) return;
    await this.verifyLive(entry.candidate);
    const retry = this.write((state) => {
      const current = lookup(state, id);
      if (current.phase !== "claimed" || current.merge || current.attempts.merge !== entry.attempts.merge) return false;
      current.attempts.merge++;
      return true;
    });
    if (retry) await this.sendMerge(id);
  }

  private requireAvailable(state: Ledger, id: string): void {
    if (state.promotions.some((entry) => entry.id === id)) throw new Error("Candidate go is already consumed");
    if (state.patch !== null) throw new Error("An admitted patch takes precedence");
    if (activeMutation(state)) throw new Error("A promotion already holds the mutation reservation");
  }

  async onMainPush(id: string, event: MainMerge, verifiedAt: string): Promise<StableReport | null> {
    const push = structuredClone(event);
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

    const current = lookup(this.ledger(), id);
    if (current.phase === "claimed" || current.phase === "tagging") await this.moveTag(current, verifiedAt);
    if (lookup(this.ledger(), id).phase === "tagging") return null;
    return this.report(id);
  }

  private async moveTag(entry: Promotion, verifiedAt: string): Promise<void> {
    const { id, candidate } = entry;
    let observed = await this.ports.registry.read(structuredClone(candidate));
    const retry = entry.phase === "tagging" && holdsCandidate(candidate, observed) &&
      sameVersion(observed.latest, candidate.previousLatest) && await this.retryable(this.intent(entry, "tag"));
    if (retry) observed = await this.ports.registry.read(structuredClone(candidate));

    const intent = this.write((state) => {
      const record = lookup(state, id);
      if (record.phase !== entry.phase || record.attempts.tag !== entry.attempts.tag) return null;
      if (!holdsCandidate(candidate, observed)) {
        freeze(record, "Staged next integrity differs from the certified candidate");
        return null;
      }
      if (!sameVersion(observed.latest, candidate.previousLatest)) {
        if (record.phase === "claimed" || !sameVersion(observed.latest, candidate)) {
          freeze(record, "Stable predecessor changed before tag move");
        }
        return null;
      }
      if (record.phase === "tagging" && !retry) return null;
      record.phase = "tagging";
      record.attempts.tag++;
      return this.intent(record, "tag");
    });
    if (intent) {
      const sealed = lookup(this.ledger(), id);
      await this.ports.registry.moveLatest(structuredClone(sealed.candidate), intent);
      observed = await this.ports.registry.read(structuredClone(candidate));
    }
    this.write((state) => {
      const record = lookup(state, id);
      if (record.phase !== "tagging") return;
      if (!holdsCandidate(candidate, observed) ||
          (!sameVersion(observed.latest, candidate) && !sameVersion(observed.latest, candidate.previousLatest))) {
        freeze(record, "Registry integrity or latest differs from the promotion intent");
        return;
      }
      if (sameVersion(observed.latest, candidate.previousLatest)) return;
      const merge = record.merge!;
      record.phase = "reporting";
      record.report = {
        id: `${candidate.repositoryId}:${id}`, repositoryId: candidate.repositoryId, dispatch: record.approved.id,
        version: candidate.version, integrity: candidate.integrity, base: candidate.base,
        head: candidate.head, tree: candidate.tree, merge: merge.merge, approvedAt: record.approved.approvedAt,
        mergedAt: merge.mergedAt, verifiedAt,
      };
    });
  }

  private async report(id: string): Promise<StableReport> {
    const record = lookup(this.ledger(), id);
    const report = record.report!;
    if (record.phase === "complete") return report;
    let observed = await this.ports.deployment.read(report.id);
    if (!observed) {
      const retry = await this.retryable(this.intent(record, "report"));
      const send = this.write((state) => {
        const current = lookup(state, id);
        if (current.phase !== "reporting" || current.attempts.report !== record.attempts.report ||
            (current.attempts.report !== 0 && !retry)) return null;
        current.attempts.report++;
        return this.intent(current, "report");
      });
      if (send) {
        const sealed = lookup(this.ledger(), id).report!;
        await this.ports.deployment.record(structuredClone(sealed), send);
      }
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
