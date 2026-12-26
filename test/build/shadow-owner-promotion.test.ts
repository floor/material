import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  OwnerPromotion,
  candidateId,
  type CertifiedPromotion,
  type MainMerge,
  type OwnerDispatch,
  type PromotionPorts,
  type StableReport,
} from "../../scripts/shadow-owner-promotion";

const sha = (n: number) => n.toString(16).padStart(40, "0");
const config = { repositoryId: 7, ownerUserId: 42 };
const bytes = Buffer.from("sealed minor package bytes");
const digest = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
const approvedAt = "2026-12-24T08:10:00Z";
const mergedAt = "2026-12-24T08:11:00Z";
const verifiedAt = "2026-12-24T08:12:00Z";
const certificate: CertifiedPromotion = {
  repositoryId: 7, version: "3.24.0", integrity: digest,
  previousLatest: { version: "3.23.1", integrity: "sha512-stable-fixture" },
  base: sha(1), head: sha(2), tree: sha(3), workflow: sha(4), evidence: sha(5),
};
const event: OwnerDispatch = {
  repositoryId: 7, originalActorId: 42, triggeringActorId: 42,
  id: "dispatch-1", attempt: 1, event: "workflow_dispatch", ref: "refs/heads/main",
  workflow: certificate.workflow, candidate: `${certificate.version}:${certificate.integrity}`, approvedAt,
};
const push: MainMerge = {
  repositoryId: 7, ref: "refs/heads/main", before: certificate.base, merge: sha(6),
  parents: [certificate.base, certificate.head], tree: certificate.tree, mergedAt,
};

function rehearsal(options: { loseTag?: boolean; loseReport?: boolean } = {}) {
  const scratch = mkdtempSync(join(tmpdir(), "material-owner-rehearsal-"));
  const file = join(scratch, "ledger.sqlite");
  let hostCertificate = certificate;
  const registry = new Map([[certificate.version, Buffer.from(bytes)]]);
  const next = { version: certificate.version, integrity: digest };
  let latest = certificate.previousLatest;
  let merges = 0;
  let moves = 0;
  let reports = 0;
  const records = new Map<string, StableReport>();
  const ports: PromotionPorts = {
    async reconcile() { return "unknown"; },
    host: {
      async verify() { return hostCertificate; },
      async merge(proof) {
        expect(proof).toEqual(certificate);
        merges++;
      },
    },
    registry: {
      async read() {
        const packageBytes = registry.get(certificate.version)!;
        return { next, latest, candidateIntegrity: `sha512-${createHash("sha512").update(packageBytes).digest("base64")}` };
      },
      async moveLatest(approved) {
        expect(latest).toEqual(approved.previousLatest);
        latest = { version: approved.version, integrity: approved.integrity };
        moves++;
        if (options.loseTag) throw new Error("Tag acknowledgement lost");
      },
    },
    deployment: {
      async read(id) { return records.get(id) ?? null; },
      async record(receipt) {
        expect(latest).toEqual({ version: receipt.version, integrity: receipt.integrity });
        records.set(receipt.id, receipt);
        reports++;
        if (options.loseReport) throw new Error("Report acknowledgement lost");
      },
    },
  };
  return {
    ports, records, latest: () => latest,
    make: () => new OwnerPromotion(new Database(file), config, ports),
    counts: () => ({ merges, moves, reports }),
    replaceLatest: (version: string) => { latest = { version, integrity: "sha512-changed" }; },
    replaceCertificate: (input: CertifiedPromotion) => { hostCertificate = input; },
    bytes: () => registry.get(certificate.version),
    close: () => rmSync(scratch, { recursive: true, force: true }),
  };
}

test("an admitted patch beats promotion, even before its CI or publish finishes", async () => {
  const f = rehearsal();
  const worker = f.make();
  const other = f.make();
  try {
    expect(worker.admitPatch("patch-1")).toBe(true);
    await expect(other.go(event, certificate)).rejects.toThrow(/patch/);
    expect(f.counts()).toEqual({ merges: 0, moves: 0, reports: 0 });
  } finally { worker.close(); other.close(); f.close(); }
});

test("a claimed promotion fences a later patch until latest is verified", async () => {
  const f = rehearsal();
  const worker = f.make();
  const other = f.make();
  try {
    expect(await worker.go(event, certificate)).toBe("claimed");
    expect(other.admitPatch("patch-2")).toBe(false);
    await expect(other.onMainPush(event.candidate, { ...push, parents: [...push.parents].reverse() }, verifiedAt))
      .rejects.toThrow(/parents/);
    expect(f.counts()).toEqual({ merges: 1, moves: 0, reports: 0 });
    expect(await worker.onMainPush(event.candidate, push, verifiedAt)).toMatchObject({ version: "3.24.0" });
    expect(other.admitPatch("patch-2")).toBe(true);
    expect(f.counts()).toEqual({ merges: 1, moves: 1, reports: 1 });
  } finally { worker.close(); other.close(); f.close(); }
});

test("refuses shared or mismatched actors, reruns, a stale digest or a moved stable predecessor", async () => {
  const f = rehearsal();
  const worker = f.make();
  try {
    expect(candidateId(certificate)).toBe(event.candidate);
    await expect(worker.go({ ...event, originalActorId: 77, triggeringActorId: 77 }, certificate)).rejects.toThrow(/owner/);
    await expect(worker.go({ ...event, triggeringActorId: 77 }, certificate)).rejects.toThrow(/owner/);
    await expect(worker.go({ ...event, attempt: 2 }, certificate)).rejects.toThrow(/rerun/);
    await expect(worker.go({ ...event, candidate: "3.24.0:sha512-stale" }, certificate)).rejects.toThrow(/candidate/);
    f.replaceCertificate({ ...certificate, workflow: sha(99) });
    await expect(worker.go({ ...event, id: "drift" }, certificate)).rejects.toThrow(/certified/);
    f.replaceCertificate(certificate);
    f.replaceLatest("3.23.2");
    await expect(worker.go({ ...event, id: "moved" }, certificate)).rejects.toThrow(/predecessor/);
    expect(f.counts()).toEqual({ merges: 0, moves: 0, reports: 0 });
  } finally { worker.close(); f.close(); }
});

test("one owner go promotes identical bytes and recovers tag and report acknowledgements across restarts", async () => {
  const f = rehearsal({ loseTag: true, loseReport: true });
  const first = f.make();
  try {
    await first.go(event, certificate);
    await expect(first.go(event, certificate)).rejects.toThrow(/replay/);
    await expect(first.go({ ...event, id: "another-go" }, certificate)).rejects.toThrow(/consumed/);
    await expect(first.onMainPush(event.candidate, push, verifiedAt)).rejects.toThrow(/Tag acknowledgement lost/);
    expect(f.counts()).toEqual({ merges: 1, moves: 1, reports: 0 });
    first.close();
    const second = f.make();
    try {
      await expect(second.onMainPush(event.candidate, push, verifiedAt)).rejects.toThrow(/Report acknowledgement lost/);
    } finally { second.close(); }
    const third = f.make();
    try {
      const completed = await third.onMainPush(event.candidate, push, verifiedAt);
      expect(completed).toMatchObject({
        version: "3.24.0", integrity: digest, approvedAt, mergedAt, verifiedAt, merge: push.merge,
      });
      expect(await third.onMainPush(event.candidate, push, "2026-12-24T09:00:00Z")).toEqual(completed);
      expect(f.counts()).toEqual({ merges: 1, moves: 1, reports: 1 });
      expect(f.records.size).toBe(1);
      expect(f.bytes()).toEqual(bytes);
    } finally { third.close(); }
  } finally { first.close(); f.close(); }
});

test("the promotion rechecks the patch reservation after awaiting preflight", async () => {
  const f = rehearsal();
  const worker = f.make();
  const other = f.make();
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const verify = f.ports.host.verify;
  f.ports.host.verify = async (candidate) => {
    entered.resolve();
    await resume.promise;
    return verify(candidate);
  };
  try {
    const promotion = worker.go(event, certificate).catch((error: unknown) => error);
    await entered.promise;
    expect(other.admitPatch("patch-during-preflight")).toBe(true);
    resume.resolve();
    expect(await promotion).toBeInstanceOf(Error);
    expect(String(await promotion)).toContain("patch");
    expect(f.counts()).toEqual({ merges: 0, moves: 0, reports: 0 });
  } finally { worker.close(); other.close(); f.close(); }
});

test("latest drift after the merge freezes the reservation without moving tags or reporting", async () => {
  const f = rehearsal();
  const worker = f.make();
  try {
    await worker.go(event, certificate);
    f.replaceLatest("3.23.2");
    await expect(worker.onMainPush(event.candidate, push, verifiedAt)).rejects.toThrow(/predecessor changed/);
    expect(worker.admitPatch("patch-after-drift")).toBe(false);
    expect(f.counts()).toEqual({ merges: 1, moves: 0, reports: 0 });
  } finally { worker.close(); f.close(); }
});

test("cannot swap an approved candidate or actor while the host verifier waits", async () => {
  const f = rehearsal();
  const worker = f.make();
  const input = structuredClone(certificate);
  const authorization = { ...event };
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const replacement = { ...certificate, version: "3.24.1", integrity: "sha512-other", head: sha(12), tree: sha(13) };
  f.ports.host.verify = async () => {
    entered.resolve();
    await resume.promise;
    return replacement;
  };
  f.ports.registry.read = async () => ({
    latest: certificate.previousLatest, next: replacement, candidateIntegrity: replacement.integrity,
  });
  const unapproved: string[] = [];
  f.ports.host.merge = async (proof) => { unapproved.push(proof.version); };

  try {
    const promotion = worker.go(authorization, input).catch((error: unknown) => error);
    await entered.promise;
    Object.assign(input, replacement);
    authorization.originalActorId = 77;
    authorization.id = "changed";
    resume.resolve();
    expect(String(await promotion)).toContain("certified candidate");
    expect(unapproved).toEqual([]);
    expect(f.counts()).toEqual({ merges: 0, moves: 0, reports: 0 });
  } finally { worker.close(); f.close(); }
});

test("copies the sealed tree, predecessor, main event and arguments given to every port", async () => {
  const f = rehearsal();
  const worker = f.make();
  const input = structuredClone(certificate);
  const authorization = { ...event };
  const mainEvent = { ...push, parents: [...push.parents] };
  const read = f.ports.registry.read;
  f.ports.registry.read = async (argument) => {
    if (f.counts().merges === 0) {
      input.tree = sha(52);
      input.previousLatest.integrity = "sha512-caller-swap";
      authorization.id = "changed";
      argument.evidence = sha(53);
    } else {
      mainEvent.merge = sha(54);
      mainEvent.parents.reverse();
      argument.tree = sha(55);
    }
    return read(certificate);
  };
  try {
    await worker.go(authorization, input);
    const report = await worker.onMainPush(event.candidate, mainEvent, verifiedAt);
    expect(report).toMatchObject({ dispatch: event.id, tree: certificate.tree, merge: push.merge });
    expect(f.counts()).toEqual({ merges: 1, moves: 1, reports: 1 });
  } finally { worker.close(); f.close(); }
});

test("restarts merge, tag and report only after the writer confirms they were not sent", async () => {
  const f = rehearsal();
  const written = { merge: f.ports.host.merge, tag: f.ports.registry.moveLatest, report: f.ports.deployment.record };
  const knownUnsent = new Set<string>();
  let failure: "merge" | "tag" | "report" | null = "merge";
  function check(kind: NonNullable<typeof failure>, intent?: { id: string }) {
    if (failure === kind) {
      if (intent) knownUnsent.add(intent.id);
      failure = null;
      throw new Error(`${kind} not sent`);
    }
  }
  f.ports.host.merge = async (approved, intent) => { check("merge", intent); await written.merge(approved, intent); };
  f.ports.registry.moveLatest = async (approved, intent) => { check("tag", intent); await written.tag(approved, intent); };
  f.ports.deployment.record = async (approved, intent) => { check("report", intent); await written.report(approved, intent); };
  f.ports.reconcile = async (intent) => knownUnsent.has(intent.id) ? "unsent" : "unknown";
  let worker = f.make();
  try {
    await expect(worker.go(event, certificate)).rejects.toThrow(/merge not sent/);
    expect(f.counts().merges).toBe(0);
    worker.close();
    worker = f.make();
    await worker.resumeMerge(event.candidate);
    expect(f.counts().merges).toBe(1);

    failure = "tag";
    await expect(worker.onMainPush(event.candidate, push, verifiedAt)).rejects.toThrow(/tag not sent/);
    expect(f.counts().moves).toBe(0);
    worker.close();
    worker = f.make();
    failure = "report";
    await expect(worker.onMainPush(event.candidate, push, verifiedAt)).rejects.toThrow(/report not sent/);
    expect(f.counts()).toEqual({ merges: 1, moves: 1, reports: 0 });
    worker.close();
    worker = f.make();
    expect(await worker.onMainPush(event.candidate, push, verifiedAt)).toMatchObject({ integrity: digest });
    expect(f.counts()).toEqual({ merges: 1, moves: 1, reports: 1 });
  } finally { worker.close(); f.close(); }
});

test("missing readback alone never retries a merge with unknown delivery", async () => {
  const f = rehearsal();
  let requests = 0;
  f.ports.host.merge = async () => {
    requests++;
    throw new Error("Merge delivery unknown");
  };
  let worker = f.make();
  try {
    await expect(worker.go(event, certificate)).rejects.toThrow(/delivery unknown/);
    worker.close();
    worker = f.make();
    await worker.resumeMerge(event.candidate);
    await worker.resumeMerge(event.candidate);
    expect(requests).toBe(1);
    expect(worker.admitPatch("patch-after-unresolved-merge")).toBe(false);
  } finally { worker.close(); f.close(); }
});
