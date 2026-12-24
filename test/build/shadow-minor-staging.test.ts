import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MinorStaging,
  type CertifiedMinor,
  type MinorRegistry,
  type StagingHost,
  type WorkflowInputs,
} from "../../scripts/shadow-minor-staging";

const sha = (n: number) => n.toString(16).padStart(40, "0");
const readyAt = "2026-12-24T05:30:00Z";
const firstVerifiedAt = "2026-12-24T07:15:00Z";
const patchAt = "2026-12-24T07:25:00Z";
const secondPatchAt = "2026-12-24T07:35:00Z";
const successorVerifiedAt = "2026-12-24T08:30:00Z";
const workflow: WorkflowInputs = { revision: sha(20), dependencies: sha(21) };
const previous = { version: "3.23.1", integrity: "sha512-stable-fixture", head: sha(1) };
const patch = { version: "3.23.2", integrity: "sha512-patch-fixture", head: sha(2) };
const secondPatch = { version: "3.23.3", integrity: "sha512-second-patch-fixture", head: sha(3) };

function packageBytes(version: string): Uint8Array {
  const scratch = mkdtempSync(join(tmpdir(), "material-minor-package-"));
  try {
    mkdirSync(join(scratch, "package"));
    writeFileSync(join(scratch, "package", "package.json"), JSON.stringify({
      name: "material-shadow-minor-fixture", version,
    }));
    execFileSync("tar", ["-czf", "package.tgz", "package"], { cwd: scratch });
    return new Uint8Array(readFileSync(join(scratch, "package.tgz")));
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

const builds = new Map([
  ["3.24.0", packageBytes("3.24.0")], ["3.24.1", packageBytes("3.24.1")],
]);
const digest = (body: Uint8Array) => `sha512-${createHash("sha512").update(body).digest("base64")}`;

const candidate: CertifiedMinor = {
  repositoryId: 7, head: sha(11), tree: sha(12), version: "3.24.0", stable: previous,
  integrity: digest(builds.get("3.24.0")!), workflow, evidence: sha(22),
};
const rc = (minor: CertifiedMinor) => `refs/tags/rc/${minor.version}-${minor.head}`;

function rehearsal() {
  let latest = previous;
  let next = { version: "3.24.0-next.2", integrity: "sha512-preview-fixture" };
  const published = new Set<string>();
  let uploads = 0;
  let readonlyDrift = { mainWorkflow: workflow, candidate: workflow };
  let main = previous.head;
  let dispatches = 0;
  let afterTag: (() => void) | undefined;
  const tags = new Map<string, string>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (request.method === "GET") return Response.json({ latest, next });
      if (request.method === "PUT" && url.pathname === "/package") {
        uploads++;
        const version = url.searchParams.get("version")!;
        if (url.searchParams.get("tag") !== "next" || published.has(version)) return new Response(null, { status: 409 });
        const integrity = digest(new Uint8Array(await request.arrayBuffer()));
        published.add(version);
        next = { version, integrity };
        return new Response(null, { status: 201 });
      }
      if (request.method === "PUT" && url.pathname === "/tag") {
        next = await request.json() as typeof next;
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    },
  });
  const registry: MinorRegistry = {
    async read() { return (await fetch(server.url)).json(); },
    async publishNext(minor) {
      const response = await fetch(new URL(`/package?version=${minor.version}&tag=next`, server.url), {
        method: "PUT", body: builds.get(minor.version),
      });
      if (!response.ok) throw new Error("Loopback registry rejected the upload");
    },
  };
  const host: StagingHost = {
    async observe(minor, ref) {
      return { repositoryId: minor.repositoryId, main, refHead: tags.get(ref) ?? null, ...readonlyDrift };
    },
    async createTag(ref, head) {
      if (tags.has(ref)) throw new Error("A candidate ref cannot be overwritten");
      tags.set(ref, head);
      afterTag?.();
    },
    async dispatch() { dispatches++; },
  };
  const db = new Database(":memory:");
  const staging = new MinorStaging(db, registry, host, candidate.repositoryId, readyAt);
  return {
    registry, staging, tags, uploads: () => uploads, dispatches: () => dispatches,
    worker: () => new MinorStaging(db, registry, host, candidate.repositoryId, readyAt),
    setMainWorkflow: (main: WorkflowInputs) => { readonlyDrift = { ...readonlyDrift, mainWorkflow: main }; },
    setCandidateWorkflow: (candidate: WorkflowInputs) => { readonlyDrift = { ...readonlyDrift, candidate }; },
    afterTag: (action?: () => void) => { afterTag = action; },
    applyPatch: (release: typeof patch) => { latest = release; main = release.head; },
    async competing(source: "preview" | "stable-tag", gated: boolean) {
      if (gated && !staging.legacyNextAllowed()) return false;
      const response = await fetch(new URL("/tag", server.url), {
        method: "PUT", body: JSON.stringify({ version: source, integrity: `sha512-${source}` }),
      });
      return response.ok;
    },
    close() {
      server.stop(true);
      db.close();
    },
  };
}

function invocation(minor: CertifiedMinor) {
  return {
    repositoryId: minor.repositoryId, ref: rc(minor), head: minor.head, workflowId: minor.workflow.revision,
    evidence: minor.evidence,
  };
}

test("unfenced preview and tag events move next, while a verified staged minor blocks both", async () => {
  const unfenced = rehearsal();
  try {
    const id = unfenced.staging.seal(candidate);
    await unfenced.staging.prepare(id);
    await unfenced.staging.publish(id, invocation(candidate), firstVerifiedAt);
    expect((await unfenced.registry.read()).next.version).toBe("3.24.0");
    expect(await unfenced.competing("preview", false)).toBe(true);
    expect((await unfenced.registry.read()).next.version).toBe("preview");
    expect(await unfenced.competing("stable-tag", false)).toBe(true);
    expect((await unfenced.registry.read()).next.version).toBe("stable-tag");
  } finally { unfenced.close(); }

  const f = rehearsal();
  try {
    const id = f.staging.seal(candidate);
    await f.staging.prepare(id);
    await f.staging.publish(id, invocation(candidate), firstVerifiedAt);
    await f.staging.publish(id, invocation(candidate), firstVerifiedAt);
    expect(f.uploads()).toBe(1);
    expect((await f.registry.read()).next).toEqual({ version: candidate.version, integrity: candidate.integrity });
    expect((await f.registry.read()).latest).toEqual(previous);
    expect(await f.competing("preview", true)).toBe(false);
    expect(await f.competing("stable-tag", true)).toBe(false);
    expect((await f.registry.read()).next.version).toBe("3.24.0");
    await f.staging.verifyHeld(id);
  } finally { f.close(); }
});

test("rejects workflow, dependency and ref drift at tag creation, dispatch, entry and held verification", async () => {
  const f = rehearsal();
  try {
    const id = f.staging.seal(candidate);
    f.setMainWorkflow({ ...workflow, dependencies: sha(999) });
    await expect(f.staging.prepare(id)).rejects.toThrow(/workflow/);
    expect(f.tags.size).toBe(0);
    f.setMainWorkflow(workflow);
    f.tags.set(rc(candidate), sha(999));
    await expect(f.staging.prepare(id)).rejects.toThrow(/ref/);
    expect(f.dispatches()).toBe(0);
    f.tags.delete(rc(candidate));
    f.afterTag(() => f.setMainWorkflow({ ...workflow, dependencies: sha(998) }));
    await expect(f.staging.prepare(id)).rejects.toThrow(/workflow/);
    expect(f.dispatches()).toBe(0);
    f.afterTag();
    f.setMainWorkflow(workflow);
    await f.staging.prepare(id);
    const wrongRef = { ...invocation(candidate), ref: "refs/heads/main" };
    await expect(f.staging.publish(id, wrongRef, firstVerifiedAt)).rejects.toThrow(/ref/);
    f.setCandidateWorkflow({ ...workflow, dependencies: sha(999) });
    await expect(f.staging.publish(id, invocation(candidate), firstVerifiedAt)).rejects.toThrow(/workflow/);
    expect(f.uploads()).toBe(0);
    f.setCandidateWorkflow(workflow);
    await f.staging.publish(id, invocation(candidate), firstVerifiedAt);
    f.setMainWorkflow({ ...workflow, revision: sha(998) });
    await expect(f.staging.verifyHeld(id)).rejects.toThrow(/workflow/);
  } finally { f.close(); }
});

test("a stable patch supersedes the held minor and coalesces successor timing without changing the original result", async () => {
  const f = rehearsal();
  try {
    const first = f.staging.seal(candidate);
    await f.staging.prepare(first);
    await f.staging.publish(first, invocation(candidate), firstVerifiedAt);
    const original = f.staging.ledger().clocks[0];
    f.applyPatch(patch);
    await expect(f.staging.verifyHeld(first)).rejects.toThrow(/live main/);
    await f.staging.observePatch(patch, patchAt);
    expect((await f.registry.read()).next.version).toBe("3.24.0");
    expect(await f.competing("stable-tag", true)).toBe(false);
    await expect(f.staging.verifyHeld(first)).rejects.toThrow(/superseded/);
    expect(() => f.staging.seal({ ...candidate, stable: patch, head: sha(31) })).toThrow(/fresh version/);
    f.applyPatch(secondPatch);
    await f.staging.observePatch(secondPatch, secondPatchAt);
    const worker = f.worker();
    const successor: CertifiedMinor = {
      ...candidate, stable: secondPatch, version: "3.24.1", head: sha(31), tree: sha(32),
      integrity: digest(builds.get("3.24.1")!), evidence: sha(33),
    };
    expect(() => worker.seal({ ...successor, evidence: candidate.evidence })).toThrow(/fresh evidence/);
    const next = worker.seal(successor);
    await worker.prepare(next);
    await worker.publish(next, invocation(successor), successorVerifiedAt);
    expect(worker.ledger().clocks).toEqual([
      original, { startedAt: patchAt, verifiedAt: successorVerifiedAt, minutes: 65, outcome: "met" },
    ]);
    expect(original).toEqual({ startedAt: readyAt, verifiedAt: firstVerifiedAt, minutes: 105, outcome: "met" });
    expect((await f.registry.read()).latest).toEqual(secondPatch);
    expect((await f.registry.read()).next.version).toBe("3.24.1");
    expect(f.uploads()).toBe(2);
  } finally { f.close(); }
});

test("a patch before first publication keeps the original clock and accepts a regenerated unpublished version", async () => {
  const f = rehearsal();
  try {
    const earlier = f.staging.seal(candidate);
    await f.staging.prepare(earlier);
    f.applyPatch(patch);
    await f.staging.observePatch(patch, patchAt);
    await expect(f.staging.publish(earlier, invocation(candidate), firstVerifiedAt)).rejects.toThrow(/superseded/);
    const refreshed = { ...candidate, stable: patch, head: sha(41), tree: sha(42), evidence: sha(43) };
    const id = f.staging.seal(refreshed);
    await f.staging.prepare(id);
    await f.staging.publish(id, invocation(refreshed), successorVerifiedAt);
    expect(f.staging.ledger().clocks).toEqual([
      { startedAt: readyAt, verifiedAt: successorVerifiedAt, minutes: 180, outcome: "missed" },
    ]);
    expect(f.uploads()).toBe(1);
  } finally { f.close(); }
});
