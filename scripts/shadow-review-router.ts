import { detectLab, RELEASE_BOT_LAB } from "./release-on-merge";

interface ReviewWork {
  head: string;
  scope: string;
  readyAt: number;
  component: string;
  authorLabs: readonly string[];
}

export interface PullReview extends ReviewWork {
  id: number;
  outside: boolean;
  conflict: boolean;
}

interface TrainReview extends ReviewWork {
  id: string;
  members: readonly { id: number; head: string }[];
}

export interface ReviewWorker {
  id: string;
  lab: string;
  host: string;
  heartbeatAt: number;
  idleSince: number;
  available: boolean;
  components: readonly string[];
}

export interface ReviewSnapshot {
  repositoryId: number;
  revision: number;
  now: number;
  connectedHosts: readonly string[];
  pulls: readonly PullReview[];
  trains: readonly TrainReview[];
  workers: readonly ReviewWorker[];
}

interface Target extends ReviewWork {
  subject: string;
  conflict: boolean;
  outside: boolean;
  valid: boolean;
  generation: number;
  members: readonly number[];
  fingerprint: string;
}

export interface Assignment {
  id: number;
  kind: "review" | "finish";
  subject: string;
  head: string;
  scope: string;
  workerId: string;
  lab: string;
  leaseUntil: number;
  startedAt?: number;
  generation: number;
}

interface ReviewIdentity {
  repositoryId: number;
  assignmentId: number;
  subject: string;
  head: string;
  scope: string;
  workerId: string;
  lab: string;
  now: number;
}

export interface ReviewReply extends ReviewIdentity {
  delivery: string;
  verdict: "approve" | "changes" | "withdraw";
}

interface Sign extends ReviewReply {
  generation: number;
}

interface Checkpoint {
  repositoryId: number;
  nextId: number;
  now: number;
  snapshot: ReviewSnapshot | null;
  targets: Target[];
  active: Assignment[];
  retired: RetiredAssignment[];
  signs: Sign[];
}

interface RetiredAssignment {
  assignment: Assignment;
  reconsiderAt: number;
  disconnectedAt?: number;
}

interface RouteResult {
  assignments: Assignment[];
  conflictingPulls: number[];
  pending: string[];
  alerts: string[];
  blocked: string[];
}

const HEARTBEAT_MS = 120_000;
const NOT_STARTED_MS = 120_000;
const STARTED_LEASE_MS = 300_000;
const ALERT_MS = 300_000;

function fresh(worker: ReviewWorker, snapshot: ReviewSnapshot, now: number): boolean {
  return snapshot.connectedHosts.includes(worker.host) && worker.heartbeatAt <= now &&
    now - worker.heartbeatAt < HEARTBEAT_MS;
}

const labKey = (lab: string): string => detectLab(lab) ?? "";
const authorLabKey = (lab: string): string => lab.trim().toLowerCase() === RELEASE_BOT_LAB ? RELEASE_BOT_LAB : labKey(lab);
const hasAuthorProof = (pull: PullReview): boolean =>
  (pull.outside || pull.authorLabs.length > 0) && pull.authorLabs.every((lab) => authorLabKey(lab) !== "");

function sameReviewer(first: ReviewIdentity, second: ReviewIdentity): boolean {
  return first.assignmentId === second.assignmentId && first.subject === second.subject &&
    first.head === second.head && first.scope === second.scope &&
    first.workerId === second.workerId && labKey(first.lab) === labKey(second.lab);
}

function identifies(assignment: Assignment, reply: ReviewIdentity): boolean {
  return assignment.id === reply.assignmentId &&
    assignment.subject === reply.subject && assignment.head === reply.head && assignment.scope === reply.scope &&
    assignment.workerId === reply.workerId && assignment.lab === labKey(reply.lab);
}

function targetKey(work: ReviewWork, authors: string[], fingerprint: string): string {
  return JSON.stringify([work.head, work.scope, work.component, authors, fingerprint]);
}

function targets(snapshot: ReviewSnapshot, previous: readonly Target[]): Target[] {
  const pulls = new Map(snapshot.pulls.map((pull) => [pull.id, pull]));
  const membership = new Map<number, number>();
  for (const train of snapshot.trains) {
    for (const { id } of train.members) membership.set(id, (membership.get(id) ?? 0) + 1);
  }
  const old = new Map(previous.map((target) => [target.subject, target]));
  function make(
    work: ReviewWork, subject: string, conflict: boolean, outside: boolean, valid: boolean,
    members: readonly number[], authorLabs: readonly string[], memberBinding: string,
  ): Target {
    const authors = [...new Set(authorLabs.map(authorLabKey))].sort();
    const fingerprint = targetKey(work, authors, JSON.stringify([outside, memberBinding]));
    const prior = old.get(subject);
    const generation = prior?.fingerprint === fingerprint ? prior.generation : snapshot.revision;
    return { ...work, subject, conflict, outside, valid, members, authorLabs: authors, generation, fingerprint };
  }

  return [
    ...snapshot.pulls.map((pull) =>
      make(pull, `pr:${pull.id}`, pull.conflict, pull.outside, hasAuthorProof(pull), [pull.id], pull.authorLabs, "")),
    ...snapshot.trains.map((train) => {
      const members = train.members.map(({ id }) => pulls.get(id));
      const valid = members.length > 0 && train.authorLabs.every((lab) => authorLabKey(lab) !== "") && train.members.every(({ id, head }) => {
        const member = pulls.get(id);
        return membership.get(id) === 1 && member?.head === head && hasAuthorProof(member);
      });
      const authors = [...train.authorLabs, ...members.flatMap((member) => member?.authorLabs ?? [])];
      return make(
        train, `train:${train.id}`, members.some((member) => member?.conflict),
        members.some((member) => member?.outside), valid,
        train.members.map(({ id }) => id), authors,
        JSON.stringify(train.members.map(({ id, head }) => [id, head, pulls.get(id)?.scope])),
      );
    }),
  ];
}

/**
 * Shadow router. The protected caller serializes events, authenticates replies
 * and atomically saves the private checkpoint before delivering assignments.
 */
export class ReviewRouter {
  private readonly state: Checkpoint;

  constructor(repositoryId: number, checkpoint?: Checkpoint) {
    if (checkpoint && checkpoint.repositoryId !== repositoryId) throw new Error("Wrong review repository");
    this.state = checkpoint ? structuredClone(checkpoint) : {
      repositoryId, nextId: 1, now: 0, snapshot: null, targets: [], active: [], retired: [], signs: [],
    };
  }

  checkpoint(): Checkpoint {
    return structuredClone(this.state);
  }

  route(input: ReviewSnapshot): RouteResult {
    const snapshot = structuredClone(input);
    snapshot.workers = snapshot.workers.map((worker) => ({ ...worker, lab: labKey(worker.lab) }));
    this.requireTime(snapshot.repositoryId, snapshot.now);
    const previous = this.state.snapshot;
    if (!Number.isSafeInteger(snapshot.revision) || snapshot.revision <= (previous?.revision ?? 0)) {
      throw new Error("Stale review snapshot revision");
    }
    const proposed = targets(snapshot, this.state.targets);
    if (new Set(proposed.map(({ subject }) => subject)).size !== proposed.length ||
        new Set(snapshot.workers.map(({ id }) => id)).size !== snapshot.workers.length) {
      throw new Error("Duplicate review target or worker");
    }
    this.state.now = snapshot.now;
    this.state.snapshot = snapshot;
    this.state.targets = proposed;
    const targetMap = new Map(proposed.map((target) => [target.subject, target]));
    const workers = new Map(snapshot.workers.map((worker) => [worker.id, worker]));
    const current = (assignment: Assignment) => targetMap.get(assignment.subject)?.generation === assignment.generation;
    this.state.retired = this.state.retired.filter(({ assignment, reconsiderAt, disconnectedAt }) => {
      const worker = workers.get(assignment.workerId);
      const reconnected = disconnectedAt !== undefined && worker &&
        worker.heartbeatAt > disconnectedAt && fresh(worker, snapshot, snapshot.now);
      return current(assignment) && reconsiderAt > snapshot.now && !reconnected;
    });
    this.state.active = this.state.active.filter((assignment) => {
      if (!current(assignment)) return false;
      const target = targetMap.get(assignment.subject)!;
      if (!target.valid || (assignment.kind === "review" && (target.conflict || this.blocked(target))) ||
          (assignment.kind === "finish" && !target.conflict)) return false;
      const worker = workers.get(assignment.workerId);
      const reachable = worker && worker.lab === assignment.lab && fresh(worker, snapshot, snapshot.now);
      if (reachable && assignment.leaseUntil > snapshot.now) return true;
      this.state.retired.push({
        assignment,
        reconsiderAt: snapshot.now + NOT_STARTED_MS,
        ...(!reachable ? { disconnectedAt: snapshot.now } : {}),
      });
      return false;
    });

    const result: RouteResult = {
      assignments: [], pending: [], alerts: [], blocked: [],
      conflictingPulls: snapshot.pulls.filter(({ conflict }) => conflict).map(({ id }) => id),
    };
    const teams = snapshot.workers.filter((worker) => worker.available && fresh(worker, snapshot, snapshot.now))
      .sort((a, b) => a.idleSince - b.idleSince || a.id.localeCompare(b.id));
    const ordered = [...proposed].sort((a, b) =>
      Number(b.outside) - Number(a.outside) ||
      Number(b.subject.startsWith("train:")) - Number(a.subject.startsWith("train:")) ||
      a.readyAt - b.readyAt || a.subject.localeCompare(b.subject),
    );

    for (const target of ordered) {
      if (target.readyAt > snapshot.now) continue;
      if (!target.valid) {
        result.blocked.push(target.subject);
        continue;
      }
      if (target.conflict) continue;
      const signed = this.signsFor(target);
      if (this.blocked(target)) {
        result.blocked.push(target.subject);
        continue;
      }
      const required = target.outside ? 3 : 2;
      const active = this.state.active.filter(({ subject }) => subject === target.subject);
      const occupiedLabs = new Set([...target.authorLabs, ...signed.map(({ lab }) => lab), ...active.map(({ lab }) => lab)]);
      const needed = required - signed.length - active.length;
      const choices: ReviewWorker[] = [];
      for (const candidate of this.available(teams, target)) {
        if (occupiedLabs.has(candidate.lab)) continue;
        occupiedLabs.add(candidate.lab);
        choices.push(candidate);
      }
      if (needed > 0 && choices.length >= needed) {
        for (const candidate of choices.slice(0, needed)) result.assignments.push(this.assign(target, candidate, "review"));
      }
      if (needed > 0 && choices.length < needed) result.pending.push(target.subject);
      const started = signed.length + active.filter(({ startedAt }) => startedAt !== undefined).length;
      if (started < required && snapshot.now - target.readyAt >= ALERT_MS) result.alerts.push(target.subject);
    }

    const covered = new Set(ordered.filter((target) => target.valid && target.subject.startsWith("train:"))
      .flatMap(({ members }) => [...members]));
    for (const target of ordered) {
      if (!target.valid || !target.conflict || target.readyAt > snapshot.now ||
          (target.subject.startsWith("pr:") && covered.has(target.members[0]!))) continue;
      const overlap = this.state.active.some(({ kind, subject }) =>
        kind === "finish" && targetMap.get(subject)?.members.some((id) => target.members.includes(id)));
      if (overlap) continue;
      const candidate = this.available(teams, target)[0];
      if (candidate) result.assignments.push(this.assign(target, candidate, "finish"));
    }
    return structuredClone(result);
  }

  private available(workers: readonly ReviewWorker[], target: Target): ReviewWorker[] {
    const busy = new Set(this.state.active.map(({ workerId }) => workerId));
    const retired = new Set(this.state.retired.filter(({ assignment }) => assignment.subject === target.subject)
      .map(({ assignment }) => assignment.workerId));
    return workers.filter((worker) => worker.lab.trim() && worker.components.includes(target.component) &&
      !busy.has(worker.id) && !retired.has(worker.id));
  }

  private assign(target: Target, worker: ReviewWorker, kind: Assignment["kind"]): Assignment {
    const assignment: Assignment = {
      id: this.state.nextId++, kind, subject: target.subject, head: target.head, scope: target.scope,
      generation: target.generation, workerId: worker.id, lab: worker.lab, leaseUntil: this.state.now + NOT_STARTED_MS,
    };
    this.state.active.push(assignment);
    return assignment;
  }

  acknowledge(reply: ReviewIdentity): Assignment {
    this.requireTime(reply.repositoryId, reply.now);
    const assignment = this.liveAssignment(reply);
    if (!assignment) throw new Error("No live assignment matches this acknowledgement");
    if (assignment.startedAt === undefined) {
      assignment.startedAt = reply.now;
      assignment.leaseUntil = reply.now + STARTED_LEASE_MS;
    }
    this.state.now = reply.now;
    return structuredClone(assignment);
  }

  record(input: ReviewReply): Sign {
    const reply = { ...input, lab: labKey(input.lab) };
    if (reply.repositoryId !== this.state.repositoryId || !reply.delivery.trim() ||
        !["approve", "changes", "withdraw"].includes(reply.verdict)) {
      throw new Error("Invalid authenticated review delivery");
    }
    const replay = this.state.signs.find(({ delivery }) => delivery === reply.delivery);
    if (replay) {
      if (!sameReviewer(replay, reply) || replay.verdict !== reply.verdict) {
        throw new Error("Conflicting review delivery");
      }
      return structuredClone(replay);
    }
    this.requireTime(reply.repositoryId, reply.now);
    const target = this.state.targets.find(({ subject }) => subject === reply.subject);
    const prior = target && this.signsFor(target).find(({ lab }) => lab === reply.lab);
    const withdrawal = reply.verdict !== "approve" && prior?.verdict === "approve" &&
      prior.assignmentId === reply.assignmentId && prior.workerId === reply.workerId &&
      prior.head === reply.head && prior.scope === reply.scope;
    const assignment = this.liveAssignment(reply);
    if (!reply.lab || !target || target.conflict || !target.valid || target.authorLabs.includes(reply.lab) ||
        (!withdrawal && (this.blocked(target) || assignment?.kind !== "review" || prior || reply.verdict === "withdraw"))) {
      throw new Error("Reply does not match an eligible review assignment");
    }
    const sign = { ...reply, generation: target.generation };
    this.state.signs.push(sign);
    this.state.active = this.state.active.filter((entry) =>
      entry.id !== reply.assignmentId && (entry.subject !== reply.subject || reply.verdict === "approve"));
    this.state.now = reply.now;
    return structuredClone(sign);
  }

  approvals(subject: string): Sign[] {
    const target = this.state.targets.find((entry) => entry.subject === subject);
    if (!target || !target.valid || target.conflict || this.blocked(target)) return [];
    return structuredClone(this.signsFor(target).filter(({ verdict }) => verdict === "approve"));
  }

  private blocked(target: Target): boolean {
    const veto = (entry: Target) => this.signsFor(entry).some(({ verdict }) => verdict !== "approve");
    return veto(target) || (target.subject.startsWith("train:") && this.state.targets.some((entry) =>
      entry.subject.startsWith("pr:") && target.members.includes(entry.members[0]!) && veto(entry)));
  }

  private signsFor(target: Target): Sign[] {
    const labs = new Map<string, Sign>();
    for (const sign of this.state.signs) {
      if (sign.subject === target.subject && sign.generation === target.generation) labs.set(sign.lab, sign);
    }
    return [...labs.values()];
  }

  private liveAssignment(reply: ReviewIdentity): Assignment | undefined {
    const assignment = this.state.active.find((entry) => identifies(entry, reply));
    const snapshot = this.state.snapshot;
    const worker = snapshot?.workers.find(({ id }) => id === reply.workerId);
    return assignment && worker && snapshot && worker.lab === reply.lab && fresh(worker, snapshot, reply.now) &&
      assignment.leaseUntil > reply.now ? assignment : undefined;
  }

  private requireTime(repositoryId: number, now: number): void {
    if (repositoryId !== this.state.repositoryId || !Number.isSafeInteger(now) || now < this.state.now) {
      throw new Error("Wrong repository or stale review timestamp");
    }
  }
}
