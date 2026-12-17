import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { browserShards, GROUPS } from "./ci-checks";
import { checkPublishJobs, ghEvidence, verifyNextMergeCi, type MergeProof } from "./main-ci-proof";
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
  head_branch: string;
  head_sha: string;
  status: string;
  conclusion: string | null;
}

interface WorkflowJob {
  name: string;
  run_id: number;
  head_sha: string;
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

export function fullNextPushGreen(sha: string, latest: WorkflowRun | undefined, jobs: WorkflowJob[]): boolean {
  if (!shaPattern.test(sha) || latest?.event !== "push" || latest.path !== ".github/workflows/ci.yml" ||
    latest.head_branch !== "next" || latest.head_sha !== sha || latest.status !== "completed" ||
    latest.conclusion !== "success") return false;

  return fullBrowserJobs(sha, latest.id, jobs);
}

function fullBrowserJobs(sha: string, runId: number, jobs: WorkflowJob[]): boolean {
  const expectedBrowsers = browserShards(GROUPS).map(({ group }) => `browser (${group})`);
  // A run on next can include browser shards main does not know yet. Require
  // every expected shard once, and let newer extra shards pass alongside them.
  return ["changes", "ci-ok", ...expectedBrowsers].every(name => {
    const matches = jobs.filter(job => job.name === name);
    const job = matches[0];
    return matches.length === 1 && job?.run_id === runId && job.head_sha === sha &&
      job.status === "completed" && job.conclusion === "success";
  });
}

export function fullNightlyGreen(sha: string, latest: WorkflowRun | undefined, statuses: CommitStatus[]): boolean {
  if (!shaPattern.test(sha) || latest?.event !== "schedule" || latest.path !== ".github/workflows/ci.yml" ||
    latest.head_branch !== "main" || latest.status !== "completed" || latest.conclusion !== "success") return false;
  const status = statuses.find(item => item.context === "nightly");
  return status?.sha === sha && status.state === "success" && status.creator?.login === "github-actions[bot]" &&
    status.target_url === `https://github.com/floor/material/actions/runs/${latest.id}`;
}

interface PreviewPrEvidence {
  api<T>(path: string): Promise<T>;
  receipt(runId: number): Promise<MergeProof>;
  sizeBase(before: string): Promise<{ tag: string; commit: string }>;
  attemptJobs(runId: number, attempt: number): Promise<WorkflowJob[]>;
}

const repository = "floor/material";
const root = `repos/${repository}`;

export async function verifyNextPrCi(sha: string, evidence: PreviewPrEvidence): Promise<boolean> {
  if (!shaPattern.test(sha)) return false;
  const [repo, commit] = await Promise.all([
    evidence.api<{ id: number; full_name: string }>(root),
    evidence.api<{ sha: string; parents: { sha: string }[] }>(`${root}/git/commits/${sha}`),
  ]);
  if (repo.full_name !== repository || commit.sha !== sha || commit.parents.length !== 2) return false;
  const proof = await verifyNextMergeCi({
    ref: "refs/heads/next", before: commit.parents[0]!.sha, after: sha, created: false, deleted: false,
    forced: false, repository: repo,
  }, evidence);
  if (!proof.covered || !("prHead" in proof) || !proof.prHead) return false;

  const verified = await evidence.api<WorkflowRun & { run_attempt: number }>(`${root}/actions/runs/${proof.run}`);
  if (verified.id !== proof.run || verified.event !== "pull_request" ||
    verified.path !== ".github/workflows/ci.yml" || verified.head_sha !== proof.prHead ||
    verified.status !== "completed" || verified.conclusion !== "success" ||
    !Number.isSafeInteger(verified.run_attempt) || verified.run_attempt < 1 ||
    !("prAttempt" in proof) || verified.run_attempt !== proof.prAttempt) return false;

  const jobs = await evidence.attemptJobs(proof.run, verified.run_attempt);
  return checkPublishJobs(jobs).length === 0 && fullBrowserJobs(proof.prHead, proof.run, jobs);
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
    const [sha, runsFile, jobsFile] = args as [string, string, string];
    const { workflow_runs } = await Bun.file(runsFile).json() as { workflow_runs: WorkflowRun[] };
    const { jobs } = await Bun.file(jobsFile).json() as { jobs: WorkflowJob[] };
    console.log(`green=${fullNextPushGreen(sha, workflow_runs[0], jobs)}`);
  } else if (command === "nightly-proof") {
    const [sha, runsFile, statusFile] = args as [string, string, string];
    const { workflow_runs } = await Bun.file(runsFile).json() as { workflow_runs: WorkflowRun[] };
    const receipt = await Bun.file(statusFile).json() as { sha: string; statuses: Omit<CommitStatus, "sha">[] };
    const statuses = receipt.statuses.map(status => ({ ...status, sha: receipt.sha }));
    console.log(`green=${fullNightlyGreen(sha, workflow_runs[0], statuses)}`);
  } else if (command === "pr-proof") {
    const [sha] = args as [string];
    const green = await verifyNextPrCi(sha, {
      ...ghEvidence(repository),
      async attemptJobs(runId, attempt) {
        const pages = JSON.parse(await run(["gh", "api", "--paginate", "--slurp",
          `${root}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`])) as { jobs: WorkflowJob[] }[];
        return pages.flatMap(page => page.jobs);
      },
    });
    console.log(`green=${green}`);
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
    throw new Error("Usage: next-preview.ts <proof|nightly-proof|pr-proof|plan|stamp|inspect|tags> ...");
  }
}

if (import.meta.main) await main();
