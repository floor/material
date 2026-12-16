import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { run } from "./package-fixture";

const shaPattern = /^[0-9a-f]{40}$/;
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-next\.(0|[1-9]\d*))?$/;
const previewPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.0-next\.(0|[1-9]\d*)$/;

interface Tags {
  latest?: string;
  next?: string;
}

interface Registry {
  "dist-tags": Tags;
  versions: Record<string, { gitHead?: string }>;
}

interface WorkflowRun {
  id: number;
  event: string;
  path: string;
  status: string;
  conclusion: string | null;
}

interface CommitStatus {
  sha: string;
  context: string;
  state: string;
  creator?: { login: string };
  target_url: string;
}

export function nextVersion(base: string, versions: string[], nextTag: string | undefined): string {
  const match = versionPattern.exec(base);
  assert(match, `Invalid next branch version: ${base}`);
  const [, major, minor] = match;
  const tag = nextTag === undefined ? undefined : versionPattern.exec(nextTag);
  assert(nextTag === undefined || (tag && (tag[4] === undefined || previewPattern.test(nextTag))),
    `Invalid npm next tag: ${nextTag}`);
  if (tag) {
    assert(BigInt(tag[1]!) < BigInt(major!) ||
      (tag[1] === major && BigInt(tag[2]!) <= BigInt(minor!)), `npm next already targets a newer minor: ${nextTag}`);
  }
  const prefix = `${major}.${minor}.0-next.`;
  let highest = -1n;
  for (const version of nextTag === undefined ? versions : [...versions, nextTag]) {
    if (!version.startsWith(prefix)) continue;
    const existing = previewPattern.exec(version);
    assert(existing, `Invalid preview version: ${version}`);
    const sequence = BigInt(existing[3]!);
    if (sequence > highest) highest = sequence;
  }
  return `${prefix}${highest + 1n}`;
}

export function previewIsCurrent(sha: string, preview: { gitHead?: string } | undefined): boolean {
  assert.match(sha, shaPattern);
  if (preview?.gitHead === undefined) return false;
  assert.match(preview.gitHead, shaPattern, "Invalid registry gitHead");
  return preview.gitHead === sha;
}

export function fullNightlyGreen(sha: string, latest: WorkflowRun | undefined, statuses: CommitStatus[]): boolean {
  if (!shaPattern.test(sha) || latest?.event !== "schedule" || latest.path !== ".github/workflows/ci.yml" ||
    latest.status !== "completed" || latest.conclusion !== "success") return false;
  const status = statuses.find(item => item.context === "nightly");
  return status?.sha === sha && status.state === "success" && status.creator?.login === "github-actions[bot]" &&
    status.target_url === `https://github.com/floor/material/actions/runs/${latest.id}`;
}

export async function stampPreviewManifest(directory: string, version: string, sha: string): Promise<void> {
  assert.match(version, previewPattern);
  assert.match(sha, shaPattern);
  const file = Bun.file(join(directory, "package.json"));
  const manifest = await file.json();
  assert.equal(manifest.name, "material");
  const base = versionPattern.exec(manifest.version);
  assert(base && version.startsWith(`${base[1]}.${base[2]}.0-next.`), "Preview version must match the checkout minor");
  await Bun.write(file, JSON.stringify({ ...manifest, version, gitHead: sha }, null, 2) + "\n");
}

export function verifyPreviewTags(tags: Tags, version: string, latest: string): void {
  assert.match(version, previewPattern);
  assert(latest, "Missing baseline npm latest tag");
  assert.equal(tags.next, version, "npm next did not move to the verified preview");
  assert.equal(tags.latest, latest, "npm latest changed during preview publication");
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "proof") {
    const [sha, runsFile, statusFile] = args as [string, string, string];
    const { workflow_runs } = await Bun.file(runsFile).json() as { workflow_runs: WorkflowRun[] };
    const receipt = await Bun.file(statusFile).json() as { sha: string; statuses: Omit<CommitStatus, "sha">[] };
    const statuses = receipt.statuses.map(status => ({ ...status, sha: receipt.sha }));
    console.log(`green=${fullNightlyGreen(sha, workflow_runs[0], statuses)}`);
  } else if (command === "plan") {
    const [sha, registryFile, manifestFile] = args as [string, string, string];
    const data = await Bun.file(registryFile).json() as Registry;
    const tags = data["dist-tags"];
    const previous = tags.next === undefined ? undefined : data.versions[tags.next];
    assert(tags.next === undefined || previous, "npm next points to missing metadata");
    if (previewIsCurrent(sha, previous)) {
      console.log("publish=false");
      return;
    }
    const { name, version } = await Bun.file(manifestFile).json();
    assert.equal(name, "material");
    assert(tags.latest && /^\d+\.\d+\.\d+$/.test(tags.latest), "Invalid stable npm latest tag");
    console.log(`publish=true\nversion=${nextVersion(version, Object.keys(data.versions), tags.next)}\nlatest=${tags.latest}\nprevious_next=${tags.next ?? ""}`);
  } else if (command === "stamp") {
    await stampPreviewManifest(...args as [string, string, string]);
  } else if (command === "inspect") {
    const [tarball, version, sha] = args as [string, string, string];
    const manifest = JSON.parse(await run(["tar", "-xzOf", tarball, "package/package.json"]));
    assert.equal(manifest.name, "material");
    assert.equal(manifest.version, version);
    assert.equal(manifest.gitHead, sha);
    const digest = createHash("sha512").update(Buffer.from(await Bun.file(tarball).arrayBuffer())).digest("hex");
    console.log(`sha512=${digest}`);
  } else if (command === "tags") {
    const [file, version, latest] = args as [string, string, string];
    verifyPreviewTags(await Bun.file(file).json(), version, latest);
  } else {
    throw new Error("Usage: next-preview.ts <proof|plan|stamp|inspect|tags> ...");
  }
}

if (import.meta.main) await main();
