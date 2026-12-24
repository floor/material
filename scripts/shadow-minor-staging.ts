import type { Database } from "bun:sqlite";
import { compareStableVersion, parseStableVersion } from "./release-on-merge";

export interface WorkflowInputs {
  revision: string;
  dependencies: string;
}

interface PackageVersion {
  version: string;
  integrity: string;
}

interface Stable extends PackageVersion {
  head: string;
}

/** Verified manifest from the release gate, including CI, signs and rehearsal. */
export interface CertifiedMinor extends PackageVersion {
  repositoryId: number;
  head: string;
  tree: string;
  stable: Stable;
  workflow: WorkflowInputs;
  evidence: string;
}

export interface MinorRegistry {
  read(): Promise<{ latest: Stable; next: PackageVersion }>;
  /** Upload the certified bytes under next, with latest conditional on the sealed predecessor. */
  publishNext(candidate: CertifiedMinor): Promise<void>;
}

interface RefState {
  repositoryId: number;
  main: string;
  refHead: string | null;
  mainWorkflow: WorkflowInputs;
  candidate: WorkflowInputs;
}

interface DispatchIntent {
  candidate: string;
  generation: number;
}

type AcceptedDispatch = { status: "accepted"; runId: number };
type DispatchStatus = AcceptedDispatch | { status: "unsent" | "unknown" };

export interface StagingHost {
  observe(candidate: CertifiedMinor, ref: string): Promise<RefState>;
  createTag(ref: string, head: string): Promise<void>;
  dispatch(ref: string, candidate: CertifiedMinor, intent: DispatchIntent): Promise<AcceptedDispatch>;
  /** "unsent" requires a settled intent that definitely produced no accepted dispatch. */
  observeDispatch(intent: DispatchIntent): Promise<DispatchStatus>;
}

interface Invocation {
  repositoryId: number;
  ref: string;
  head: string;
  workflowId: string;
  evidence: string;
  runId: number;
}

type Phase = "sealed" | "dispatching" | "dispatched" | "publishing" | "verified" | "superseded";

interface Record {
  id: string;
  phase: Phase;
  candidate: CertifiedMinor;
  published: boolean;
  dispatch?: DispatchIntent & { runId?: number };
}

interface PatchRecord {
  stable: Stable;
  base: string;
  mergedAt: string;
}

interface Clock {
  startedAt: string;
  verifiedAt: string;
  minutes: number;
  outcome: "met" | "missed";
}

interface Ledger {
  readonly originalStartedAt: string;
  clocks: Clock[];
  stable: Stable | null;
  revalidationSince: string | null;
  current: string | null;
  candidates: Record[];
  patches: PatchRecord[];
}

function refFor(candidate: CertifiedMinor): string {
  return `refs/tags/rc/${candidate.version}-${candidate.head}`;
}

function matchesPackage(left: PackageVersion, right: PackageVersion): boolean {
  return left.version === right.version && left.integrity === right.integrity;
}

function matchesStable(left: Stable, right: Stable): boolean {
  return matchesPackage(left, right) && left.head === right.head;
}

function matchesWorkflow(left: WorkflowInputs, right: WorkflowInputs): boolean {
  return left.revision === right.revision && left.dependencies === right.dependencies;
}

function active(state: Ledger, id: string): Record {
  const record = state.candidates.find((entry) => entry.id === id);
  if (!record || record.phase === "superseded" || state.current !== id) {
    throw new Error("Minor candidate is missing or superseded");
  }
  return record;
}

function assertVersion(candidate: CertifiedMinor, state: Ledger): void {
  const stable = parseStableVersion(candidate.stable.version);
  const version = parseStableVersion(candidate.version);
  if (!stable || !version || version.major !== stable.major || version.minor !== stable.minor + 1) {
    throw new Error("Candidate is outside the successor minor line");
  }
  for (const previous of state.candidates) {
    const published = parseStableVersion(previous.candidate.version);
    if (previous.published && published && compareStableVersion(version, published) <= 0) {
      throw new Error("The successor requires a fresh version");
    }
  }
}

function clock(startedAt: string, verifiedAt: string): Clock {
  const minutes = (Date.parse(verifiedAt) - Date.parse(startedAt)) / 60_000;
  if (!Number.isFinite(minutes) || minutes < 0) throw new Error("Invalid minor clock timestamps");
  return { startedAt, verifiedAt, minutes, outcome: minutes < 180 ? "met" : "missed" };
}

/**
 * Shadow staging ledger. The protected queue supplies certifications, registry
 * observations and tag writes. Promotion and use of production adapters are
 * deliberately outside this module.
 */
export class MinorStaging {
  constructor(
    private readonly db: Database,
    private readonly registry: MinorRegistry,
    private readonly host: StagingHost,
    private readonly repositoryId: number,
    originalStartedAt: string,
  ) {
    clock(originalStartedAt, originalStartedAt);
    db.exec(`CREATE TABLE IF NOT EXISTS shadow_minor (
      repository INTEGER PRIMARY KEY,
      state TEXT NOT NULL
    )`);
    const initial: Ledger = {
      originalStartedAt, stable: null, revalidationSince: null, current: null, clocks: [], candidates: [], patches: [],
    };
    db.query("INSERT OR IGNORE INTO shadow_minor VALUES (?, ?)").run(repositoryId, JSON.stringify(initial));
  }

  ledger(): Ledger {
    const row = this.db.query<{ state: string }, [number]>("SELECT state FROM shadow_minor WHERE repository = ?")
      .get(this.repositoryId);
    if (!row) throw new Error("Missing minor ledger");
    return JSON.parse(row.state);
  }

  private update<T>(change: (state: Ledger) => T): T {
    // Bun's pinned SQLite types declare immediate() as returning void.
    const outcome: { result?: { value: T } } = {};
    this.db.transaction(() => {
      const state = this.ledger();
      const result = change(state);
      this.db.query("UPDATE shadow_minor SET state = ? WHERE repository = ?").run(JSON.stringify(state), this.repositoryId);
      outcome.result = { value: result };
    }).immediate();
    if (!outcome.result) throw new Error("Missing minor transaction result");
    return outcome.result.value;
  }

  seal(candidate: CertifiedMinor): string {
    if (candidate.repositoryId !== this.repositoryId) throw new Error("Minor certificate has the wrong repository");
    const id = `${candidate.version}:${candidate.head}:${candidate.integrity}`;
    return this.update((state) => {
      if (state.current === id) {
        const previous = active(state, id).candidate;
        if (previous.tree !== candidate.tree || previous.evidence !== candidate.evidence ||
            !matchesStable(previous.stable, candidate.stable) || !matchesWorkflow(previous.workflow, candidate.workflow)) {
          throw new Error("Minor certificate differs from the sealed candidate");
        }
        return id;
      }
      if (state.current) throw new Error("A minor already owns next");
      this.addCandidate(state, id, candidate);
      return id;
    });
  }

  private addCandidate(state: Ledger, id: string, candidate: CertifiedMinor): void {
    if (candidate.repositoryId !== this.repositoryId ||
        (state.stable && !matchesStable(state.stable, candidate.stable))) {
      throw new Error("Candidate does not contain the new stable predecessor in this repository");
    }
    assertVersion(candidate, state);
    if (state.candidates.some(({ candidate: previous }) =>
      previous.evidence === candidate.evidence || previous.head === candidate.head)) {
      throw new Error("A regenerated candidate requires a fresh head and fresh evidence");
    }
    state.stable = candidate.stable;
    state.candidates.push({ id, candidate, phase: "sealed", published: false });
    state.current = id;
  }

  async replace(id: string, replacement: CertifiedMinor): Promise<string> {
    const { candidate, phase } = active(this.ledger(), id);
    const prior = await this.host.observe(candidate, refFor(candidate));
    if (prior.repositoryId !== this.repositoryId || prior.main !== candidate.stable.head) {
      throw new Error("Reconcile live main before replacing a stale candidate");
    }
    if (matchesWorkflow(candidate.workflow, prior.mainWorkflow) &&
        matchesWorkflow(candidate.workflow, prior.candidate) &&
        (prior.refHead === candidate.head || (phase === "sealed" && prior.refHead === null))) {
      throw new Error("The current certificate is still valid");
    }
    const refreshed = await this.host.observe(replacement, refFor(replacement));
    this.checkRef(replacement, refreshed, true);
    const observed = await this.registry.read();
    this.requirePredecessor(replacement.stable, observed.latest);
    const next = `${replacement.version}:${replacement.head}:${replacement.integrity}`;
    return this.update((state) => {
      const current = active(state, id);
      if (current.phase === "publishing") throw new Error("Pending minor publish must be reconciled");
      this.addCandidate(state, next, replacement);
      current.phase = "superseded";
      return next;
    });
  }

  /** Consult inside the shared mutation queue before any legacy next-tag write. */
  legacyNextAllowed(): boolean {
    const state = this.ledger();
    return state.current === null && state.revalidationSince === null && state.clocks.length === 0;
  }

  async prepare(id: string): Promise<void> {
    const { candidate, phase, dispatch } = active(this.ledger(), id);
    if (phase !== "sealed" && phase !== "dispatching") return;
    const ref = refFor(candidate);
    const head = await this.verifyRef(id, phase === "sealed");
    if (head === null) await this.host.createTag(ref, candidate.head);
    if (dispatch) {
      const observed = await this.host.observeDispatch(dispatch);
      if (observed.status === "accepted") this.acceptDispatch(id, dispatch, observed);
      if (observed.status !== "unsent") return;
    }

    await this.verifyRef(id, false);
    const sent = this.update((state) => {
      const record = active(state, id);
      if (record.phase !== phase || record.dispatch?.generation !== dispatch?.generation) return null;
      const intent = { candidate: id, generation: (dispatch?.generation ?? 0) + 1 };
      record.dispatch = intent;
      record.phase = "dispatching";
      return intent;
    });
    if (sent) this.acceptDispatch(id, sent, await this.host.dispatch(ref, candidate, sent));
  }

  private acceptDispatch(id: string, intent: DispatchIntent, observed: AcceptedDispatch): void {
    if (observed.status !== "accepted" || !Number.isSafeInteger(observed.runId) || observed.runId < 1) {
      throw new Error("Invalid accepted dispatch receipt");
    }
    this.update((state) => {
      const record = active(state, id);
      if (record.dispatch?.generation !== intent.generation) throw new Error("Dispatch receipt is superseded");
      if (record.dispatch.runId !== undefined && record.dispatch.runId !== observed.runId) {
        throw new Error("Conflicting accepted dispatch receipts");
      }
      if (record.phase !== "dispatching") return;
      record.dispatch.runId = observed.runId;
      record.phase = "dispatched";
    });
  }

  async publish(id: string, event: Invocation, verifiedAt: string): Promise<void> {
    const { candidate, dispatch, phase } = active(this.ledger(), id);
    if (event.repositoryId !== this.repositoryId || event.ref !== refFor(candidate) || event.head !== candidate.head ||
        event.workflowId !== candidate.workflow.revision || event.evidence !== candidate.evidence) {
      throw new Error("Publisher ref, workflow or evidence differs from the certified candidate");
    }
    await this.verifyRef(id, false);
    if (phase === "dispatching" && dispatch) {
      const receipt = await this.host.observeDispatch(dispatch);
      if (receipt.status === "accepted") this.acceptDispatch(id, dispatch, receipt);
    }
    if (!Number.isSafeInteger(event.runId) || active(this.ledger(), id).dispatch?.runId !== event.runId) {
      throw new Error("Publisher invocation does not match an accepted dispatch");
    }
    const observed = await this.registry.read();
    this.requirePredecessor(candidate.stable, observed.latest);
    const attempt = this.update((state) => {
      const record = active(state, id);
      if (record.phase === "verified" || record.phase === "publishing") return false;
      if (record.phase !== "dispatched") throw new Error("No verified candidate dispatch");
      if (observed.next.version === candidate.version) throw new Error("Candidate version is already present before upload");
      clock(state.revalidationSince ?? state.originalStartedAt, verifiedAt);
      record.phase = "publishing";
      return true;
    });
    if (attempt) await this.registry.publishNext(candidate);

    const written = await this.registry.read();
    this.requirePredecessor(candidate.stable, written.latest);
    if (!matchesPackage(written.next, candidate)) throw new Error("Published next version or integrity does not match");
    await this.verifyRef(id, false);
    this.update((state) => {
      const record = active(state, id);
      if (record.phase === "verified") return;
      if (record.phase !== "publishing") throw new Error("No recorded minor publish intent");
      if (state.revalidationSince !== null || state.clocks.length === 0) {
        state.clocks.push(clock(state.revalidationSince ?? state.originalStartedAt, verifiedAt));
      }
      record.published = true;
      record.phase = "verified";
      state.revalidationSince = null;
    });
  }

  /** The optional lineage is the consecutive, verified range from the patch ledger. */
  async observePatch(patch: Stable, mergedAt: string, lineage?: readonly PatchRecord[]): Promise<void> {
    const seen = (state: Ledger) => state.patches.some((entry) =>
      matchesStable(entry.stable, patch) && entry.mergedAt === mergedAt);
    if (seen(this.ledger())) return;
    const observed = await this.registry.read();
    this.requirePredecessor(patch, observed.latest);
    this.update((state) => {
      if (seen(state) || !state.stable || matchesStable(state.stable, patch)) return;
      const range = lineage ?? [{ stable: patch, base: state.stable.head, mergedAt }];
      let prior = state.stable;
      let priorAt = state.patches.at(-1)?.mergedAt ?? state.originalStartedAt;
      for (const entry of range) {
        const before = parseStableVersion(prior.version);
        const after = parseStableVersion(entry.stable.version);
        if (!before || !after || before.major !== after.major || before.minor !== after.minor ||
            after.patch !== before.patch + 1 || entry.base !== prior.head) {
          throw new Error("Reconcile the patch ledger gap before advancing the staged minor");
        }
        clock(priorAt, entry.mergedAt);
        prior = entry.stable;
        priorAt = entry.mergedAt;
      }
      if (range.length === 0 || !matchesStable(prior, patch) || priorAt !== mergedAt) {
        throw new Error("Patch ledger range does not end at the observed stable release");
      }
      if (state.current) {
        const record = active(state, state.current);
        if (record.phase === "publishing") throw new Error("Pending minor publish must be reconciled");
        record.phase = "superseded";
      }
      if (state.clocks.length > 0) state.revalidationSince ??= range[0]!.mergedAt;
      state.patches.push(...range);
      state.stable = patch;
      state.current = null;
    });
  }

  async verifyHeld(id: string): Promise<void> {
    const { candidate, phase } = active(this.ledger(), id);
    if (phase !== "verified") throw new Error("Minor is not verified on next");
    await this.verifyRef(id, false);
    const observed = await this.registry.read();
    this.requirePredecessor(candidate.stable, observed.latest);
    if (!matchesPackage(observed.next, candidate)) throw new Error("Held next version or integrity changed");
    active(this.ledger(), id);
  }

  private requirePredecessor(stable: Stable, latest: Stable): void {
    if (!matchesStable(stable, latest)) throw new Error("Stable predecessor changed");
  }

  private async verifyRef(id: string, allowAbsent: boolean): Promise<string | null> {
    const { candidate } = active(this.ledger(), id);
    const observed = await this.host.observe(candidate, refFor(candidate));
    active(this.ledger(), id);
    this.checkRef(candidate, observed, allowAbsent);
    return observed.refHead;
  }

  private checkRef(candidate: CertifiedMinor, observed: RefState, allowAbsent: boolean): void {
    if (observed.repositoryId !== candidate.repositoryId || observed.main !== candidate.stable.head) {
      throw new Error("Repository or live main differs from the certified base");
    }
    if (!matchesWorkflow(candidate.workflow, observed.mainWorkflow) ||
        !matchesWorkflow(candidate.workflow, observed.candidate)) {
      throw new Error("Publisher workflow or privileged dependencies changed");
    }
    if (observed.refHead !== candidate.head && !(allowAbsent && observed.refHead === null)) {
      throw new Error("Release ref does not point at the sealed candidate");
    }
  }
}
