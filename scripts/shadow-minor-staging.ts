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

export interface StagingHost {
  observe(candidate: CertifiedMinor, ref: string): Promise<RefState>;
  createTag(ref: string, head: string): Promise<void>;
  dispatch(ref: string, candidate: CertifiedMinor): Promise<void>;
}

interface Invocation {
  repositoryId: number;
  ref: string;
  head: string;
  workflowId: string;
  evidence: string;
}

type Phase = "sealed" | "dispatched" | "publishing" | "verified" | "superseded";

interface Record {
  id: string;
  phase: Phase;
  candidate: CertifiedMinor;
  published: boolean;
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
      originalStartedAt, stable: null, revalidationSince: null, current: null, clocks: [], candidates: [],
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
    return this.db.transaction(() => {
      const state = this.ledger();
      const result = change(state);
      this.db.query("UPDATE shadow_minor SET state = ? WHERE repository = ?").run(JSON.stringify(state), this.repositoryId);
      return result;
    }).immediate();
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
      if (state.stable && !matchesStable(state.stable, candidate.stable)) {
        throw new Error("Candidate does not contain the new stable predecessor");
      }
      assertVersion(candidate, state);
      if (state.candidates.some(({ candidate: previous }) =>
        previous.evidence === candidate.evidence || previous.head === candidate.head)) {
        throw new Error("A regenerated candidate requires a fresh head and fresh evidence");
      }
      state.stable = candidate.stable;
      state.candidates.push({ id, candidate, phase: "sealed", published: false });
      state.current = id;
      return id;
    });
  }

  /** Consult inside the shared mutation queue before any legacy next-tag write. */
  legacyNextAllowed(): boolean {
    const state = this.ledger();
    return state.current === null && state.revalidationSince === null && state.clocks.length === 0;
  }

  async prepare(id: string): Promise<void> {
    const { candidate, phase } = active(this.ledger(), id);
    if (phase !== "sealed") return;
    const ref = refFor(candidate);
    const head = await this.verifyRef(id, true);
    if (head === null) await this.host.createTag(ref, candidate.head);
    await this.verifyRef(id, false);
    const dispatch = this.update((state) => {
      const record = active(state, id);
      if (record.phase !== "sealed") return false;
      record.phase = "dispatched";
      return true;
    });
    if (dispatch) await this.host.dispatch(ref, candidate);
  }

  async publish(id: string, event: Invocation, verifiedAt: string): Promise<void> {
    const { candidate } = active(this.ledger(), id);
    if (event.repositoryId !== this.repositoryId || event.ref !== refFor(candidate) || event.head !== candidate.head ||
        event.workflowId !== candidate.workflow.revision || event.evidence !== candidate.evidence) {
      throw new Error("Publisher ref, workflow or evidence differs from the certified candidate");
    }
    await this.verifyRef(id, false);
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
      const result = clock(state.revalidationSince ?? state.originalStartedAt, verifiedAt);
      record.published = true;
      record.phase = "verified";
      state.clocks.push(result);
      state.revalidationSince = null;
    });
  }

  async observePatch(patch: Stable, mergedAt: string): Promise<void> {
    const observed = await this.registry.read();
    this.requirePredecessor(patch, observed.latest);
    this.update((state) => {
      clock(state.originalStartedAt, mergedAt);
      if (!state.stable || matchesStable(state.stable, patch)) return;
      const before = parseStableVersion(state.stable.version);
      const after = parseStableVersion(patch.version);
      if (!before || !after || before.major !== after.major || before.minor !== after.minor ||
          after.patch <= before.patch) {
        throw new Error("Stable patch does not advance the admitted stable line");
      }
      if (state.current) {
        const record = active(state, state.current);
        if (record.phase === "publishing") throw new Error("Pending minor publish must be reconciled");
        record.phase = "superseded";
      }
      if (state.clocks.length > 0) {
        state.revalidationSince ??= mergedAt;
      }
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
    return observed.refHead;
  }
}
