import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  PatchOrchestrator,
  type MainPush,
  type PatchCandidate,
  type Registry,
  type SyncGate,
  type SyncPort,
} from "../../scripts/shadow-patch-orchestration";

const repositoryId = 31100067;
const packageName = "material-shadow-fixture";
const previousVersion = "3.23.0";
const version = "3.23.1";
const releaseBase = "69b445fa84848ffb0912c2edd489db29e3a27b98";
const release = "39759ab9772c51518e5391364c67c48fb5e94ed1";
const releaseHead = "6a5e1bc6c86cd60809de773442d159cf0712c816";
const releaseTree = "b20aa1c1186c429ecff2747b98b772f00d554191";

const push: MainPush = {
  repositoryId, ref: "refs/heads/main", before: releaseBase, after: release,
  parents: [releaseBase, releaseHead], tree: releaseTree,
};

const gate: SyncGate = {
  repositoryId, release, target: "refs/heads/next",
  base: "8e7b1d1d44be8158a709a8279a763d855ef5ca1f",
  head: "e205cfe48f7f15d1c74f43ab58c681be7c9083d3",
  tree: "105b4ac7dc5f256ebdfd1c04e73e1a47f31645c7",
  nextVersion: "3.24.0",
};

function integrity(bytes: Uint8Array): string {
  return `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
}

function rehearsal(loseAck: boolean, syncOutcome?: "lost-ack" | "wrong-parents") {
  const scratch = mkdtempSync(join(tmpdir(), "material-patch-rehearsal-"));
  const packageDir = join(scratch, "package");
  mkdirSync(packageDir);
  function pack(releaseVersion: string): Uint8Array {
    writeFileSync(join(packageDir, "package.json"), JSON.stringify({ name: packageName, version: releaseVersion }));
    execFileSync("tar", ["-czf", "package.tgz", "package"], { cwd: scratch });
    return new Uint8Array(readFileSync(join(scratch, "package.tgz")));
  }
  const previousIntegrity = integrity(pack(previousVersion));
  const tarball = pack(version);
  const dbPath = join(scratch, "rehearsal.sqlite");
  const candidate: PatchCandidate = {
    repositoryId, sourcePr: 2206, sourceHead: "ac1302bce9992150018c221f6382f02ec957aee5",
    integration: "7af72011d65cc4304b63dcf5e6228f7d25e440a3", sourceMergedAt: "2026-12-24T02:48:10Z",
    releasePr: 2208, base: releaseBase, head: releaseHead, tree: releaseTree, merge: release,
    packageName, version, previousVersion, previousIntegrity, integrity: integrity(tarball),
  };
  let uploads = 0;
  let latest = previousVersion;
  const versions = new Map([[previousVersion, previousIntegrity]]);
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      if (new URL(request.url).pathname !== `/${packageName}`) return new Response(null, { status: 404 });
      if (request.method === "GET") {
        return Response.json({ latest, integrity: versions.get(version) ?? null, latestIntegrity: versions.get(latest) });
      }
      if (request.method !== "PUT") return new Response(null, { status: 405 });
      uploads++;
      if (versions.has(version)) return new Response(null, { status: 409 });
      if (request.headers.get("if-match") !== previousIntegrity) return new Response(null, { status: 412 });
      versions.set(version, integrity(new Uint8Array(await request.arrayBuffer())));
      latest = version;
      return new Response(null, { status: loseAck ? 503 : 201 });
    },
  });
  const url = new URL(packageName, server.url);
  const registry: Registry = {
    async read() { return (await fetch(url)).json(); },
    async publish(intent) {
      const result = await fetch(url, {
        method: "PUT", headers: { "if-match": intent.previousIntegrity }, body: tarball,
      });
      if (!result.ok) throw new Error("Publish acknowledgement unavailable");
    },
  };
  let syncs = 0;
  let synced = false;
  const sync: SyncPort = {
    async observe() {
      return synced ? {
        ...gate, merged: "e37552fb36141d5bebd7cc38dd40d9c38361a21e",
        parents: syncOutcome === "wrong-parents" ? [gate.head, gate.base] : [gate.base, gate.head],
      } : null;
    },
    async merge(proof) {
      expect(proof).toEqual(gate);
      syncs++;
      synced = true;
      if (syncOutcome === "lost-ack") throw new Error("Sync acknowledgement unavailable");
    },
  };
  return {
    registry, sync, candidate, dbPath,
    uploads: () => uploads, syncs: () => syncs,
    breakPredecessor: () => versions.set(previousVersion, "sha512-changed"),
    breakPublishedDigest: () => versions.set(version, "sha512-wrong-bytes"),
    close() {
      server.stop(true);
      rmSync(scratch, { recursive: true, force: true });
    },
  };
}

test("rehearses #2206 → #2208 with a lost publish acknowledgement, durable recovery and one gated sync", async () => {
  const fixture = rehearsal(true);
  const open = () => new PatchOrchestrator(new Database(fixture.dbPath), fixture.registry, fixture.sync);
  const first = open();
  const second = open();
  try {
    first.reserve(fixture.candidate);
    const attempt = first.onPush(push);
    const duplicate = second.onPush(push);
    await expect(attempt).rejects.toThrow("acknowledgement unavailable");
    await duplicate;
    expect(fixture.uploads()).toBe(1);
    expect(fixture.syncs()).toBe(0);
    first.close();

    const resumed = open();
    try {
      resumed.reserve(fixture.candidate);
      expect(await resumed.onPush(push)).toBe("published");
      await expect(resumed.onPush(push, { ...gate, release: releaseHead })).rejects.toThrow(/sync gate/);
      expect(fixture.syncs()).toBe(0);
      await Promise.all([resumed.onPush(push, gate), resumed.onPush(push, gate)]);
      expect(await resumed.onPush(push, gate)).toBe("complete");
      await expect(resumed.onPush(push, { ...gate, tree: gate.head })).rejects.toThrow(/sync gate/);
      expect(fixture.uploads()).toBe(1);
      expect(fixture.syncs()).toBe(1);
      const observed = await fixture.registry.read(fixture.candidate);
      expect(observed.latest).toBe(version);
      expect(observed.latestIntegrity).toBe(fixture.candidate.integrity);
      const db = new Database(fixture.dbPath, { readonly: true });
      try {
        expect(db.query("SELECT syncMerge FROM shadow_patch").get()).toEqual({
          syncMerge: "e37552fb36141d5bebd7cc38dd40d9c38361a21e",
        });
      } finally {
        db.close();
      }
    } finally {
      resumed.close();
    }
  } finally {
    first.close();
    second.close();
    fixture.close();
  }
});

test("refuses a mismatched main push or changed registry predecessor before any write", async () => {
  const fixture = rehearsal(false);
  const orchestration = new PatchOrchestrator(new Database(fixture.dbPath), fixture.registry, fixture.sync);
  try {
    orchestration.reserve(fixture.candidate);
    await expect(orchestration.onPush({ ...push, parents: [releaseHead, releaseBase] }, gate)).rejects.toThrow(/main push/);
    fixture.breakPredecessor();
    await expect(orchestration.onPush(push)).rejects.toThrow(/predecessor/);
    expect(fixture.uploads()).toBe(0);
    expect(fixture.syncs()).toBe(0);
  } finally {
    orchestration.close();
    fixture.close();
  }
});

test("freezes the transaction when recovery observes different published bytes", async () => {
  const fixture = rehearsal(true);
  const orchestration = new PatchOrchestrator(new Database(fixture.dbPath), fixture.registry, fixture.sync);
  try {
    orchestration.reserve(fixture.candidate);
    await expect(orchestration.onPush(push)).rejects.toThrow(/acknowledgement unavailable/);
    fixture.breakPublishedDigest();
    await expect(orchestration.onPush(push, gate)).rejects.toThrow(/integrity/);
    expect(fixture.uploads()).toBe(1);
    expect(fixture.syncs()).toBe(0);
  } finally {
    orchestration.close();
    fixture.close();
  }
});

test("reconciles an accepted sync with a lost acknowledgement without a second merge", async () => {
  const fixture = rehearsal(false, "lost-ack");
  const orchestration = new PatchOrchestrator(new Database(fixture.dbPath), fixture.registry, fixture.sync);
  try {
    orchestration.reserve(fixture.candidate);
    await expect(orchestration.onPush(push, gate)).rejects.toThrow(/Sync acknowledgement unavailable/);
    expect(await orchestration.onPush(push)).toBe("complete");
    expect(fixture.uploads()).toBe(1);
    expect(fixture.syncs()).toBe(1);
  } finally {
    orchestration.close();
    fixture.close();
  }
});

test("rejects observed sync parents in reverse order and freezes the release", async () => {
  const fixture = rehearsal(false, "wrong-parents");
  const orchestration = new PatchOrchestrator(new Database(fixture.dbPath), fixture.registry, fixture.sync);
  try {
    orchestration.reserve(fixture.candidate);
    await expect(orchestration.onPush(push, gate)).rejects.toThrow(/ordered|parents and tree/);
    await expect(orchestration.onPush(push, gate)).rejects.toThrow(/frozen/);
    expect(fixture.syncs()).toBe(1);
  } finally {
    orchestration.close();
    fixture.close();
  }
});

test("resumes a failed read before sending any sync, even after every connection closes", async () => {
  const f = rehearsal(false);
  let fail = false;
  const registry: Registry = {
    ...f.registry,
    async read(candidate) {
      if (fail) {
        fail = false;
        throw new Error("One preflight read failed");
      }
      return f.registry.read(candidate);
    },
  };
  const open = () => new PatchOrchestrator(new Database(f.dbPath), registry, f.sync);
  const first = open();
  try {
    first.reserve(f.candidate);
    expect(await first.onPush(push)).toBe("published");
    fail = true;
    await expect(first.onPush(push, gate)).rejects.toThrow(/preflight read failed/);
    expect(f.syncs()).toBe(0);
    first.close();
    const second = open();
    try {
      expect(await second.onPush(push, gate)).toBe("complete");
      expect(f.uploads()).toBe(1);
      expect(f.syncs()).toBe(1);
    } finally { second.close(); }
  } finally { first.close(); f.close(); }
});

test("queues the next patch until the previous one can complete its gated sync", async () => {
  const f = rehearsal(false);
  const a = f.candidate;
  const b: PatchCandidate = {
    ...a, sourcePr: 2300, sourceHead: "a".repeat(40), integration: "b".repeat(40), releasePr: 2301,
    base: a.merge, head: "c".repeat(40), merge: "d".repeat(40), tree: "e".repeat(40), version: "3.23.2",
    previousVersion: a.version, previousIntegrity: a.integrity, integrity: "sha512-second",
  };
  const nextPush = { ...push, before: b.base, after: b.merge, tree: b.tree, parents: [b.base, b.head] };
  const versions = new Map([[a.previousVersion, a.previousIntegrity]]);
  let latest = a.previousVersion;
  const registry: Registry = {
    async read(candidate) {
      return { latest, latestIntegrity: versions.get(latest)!, integrity: versions.get(candidate.version) ?? null };
    },
    async publish(candidate) {
      expect(latest).toBe(candidate.previousVersion);
      versions.set(candidate.version, candidate.integrity);
      latest = candidate.version;
    },
  };
  const worker = new PatchOrchestrator(new Database(f.dbPath), registry, f.sync);
  try {
    worker.reserve(a);
    worker.reserve(b);
    expect(await worker.onPush(nextPush)).toBe("reserved");
    expect(latest).toBe(a.previousVersion);
    expect(await worker.onPush(push)).toBe("published");
    expect(await worker.onPush(nextPush)).toBe("reserved");
    expect(latest).toBe(a.version);
    expect(await worker.onPush(push, gate)).toBe("complete");
    expect(f.syncs()).toBe(1);
    expect(await worker.onPush(nextPush)).toBe("published");
    expect(latest).toBe(b.version);
  } finally { worker.close(); f.close(); }
});
