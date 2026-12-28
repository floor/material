import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { browserShards, GROUPS } from "./ci-checks";
import { checkPublishJobs, ghEvidence, verifyNextMergeCi, type MergeProof } from "./main-ci-proof";
import { run } from "./package-fixture";

const materialRepositoryId = 31100067;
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
  time?: Record<string, string>;
}

interface WorkflowRun {
  id: number;
  run_attempt?: number;
  repository?: { id: number };
  head_repository?: { id: number } | null;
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
  run_attempt?: number;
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

export function latestPreviewEntry(
  versions: Record<string, { gitHead?: string }>,
): { version: string; gitHead?: string } | undefined {
  let best: { version: string; major: bigint; minor: bigint; seq: bigint; gitHead?: string } | undefined;
  for (const [version, meta] of Object.entries(versions)) {
    const match = previewPattern.exec(version);
    if (!match) continue;
    const major = BigInt(match[1]!);
    const minor = BigInt(match[2]!);
    const seq = BigInt(match[3]!);
    if (
      !best ||
      major > best.major ||
      (major === best.major && minor > best.minor) ||
      (major === best.major && minor === best.minor && seq > best.seq)
    ) {
      best = { version, major, minor, seq, gitHead: meta?.gitHead };
    }
  }
  return best ? { version: best.version, gitHead: best.gitHead } : undefined;
}

export function previewHasNoNewMerge(
  sha: string,
  versions: Record<string, { gitHead?: string }>,
  nextTag: string | undefined,
): { skip: boolean; lastPreview?: string } {
  assert.match(sha, shaPattern);
  const previous = nextTag === undefined ? undefined : versions[nextTag];
  assert(nextTag === undefined || previous, "npm next points to missing metadata");
  if (previewIsCurrent(sha, previous)) {
    return { skip: true, lastPreview: nextTag };
  }
  const latestPreview = latestPreviewEntry(versions);
  if (latestPreview && previewIsCurrent(sha, latestPreview)) {
    return { skip: true, lastPreview: latestPreview.version };
  }
  return { skip: false, lastPreview: latestPreview?.version };
}

export function previewPublishedToday(
  nextTag: string | undefined,
  times: Record<string, string> | undefined,
  todayUtc: string,
): boolean {
  if (!nextTag || !previewPattern.test(nextTag)) return false;
  const publishedAt = times?.[nextTag];
  return typeof publishedAt === "string" && publishedAt.slice(0, 10) === todayUtc;
}

export function fullNextPushGreen(sha: string, latest: WorkflowRun | undefined, jobs: WorkflowJob[]): boolean {
  if (!shaPattern.test(sha) || (latest?.event !== "push" && latest?.event !== "workflow_dispatch") ||
    latest.path !== ".github/workflows/ci.yml" ||
    latest.repository?.id !== materialRepositoryId || latest.head_repository?.id !== materialRepositoryId ||
    !Number.isSafeInteger(latest.run_attempt) || (latest.run_attempt ?? 0) < 1 ||
    latest.head_branch !== "next" || latest.head_sha !== sha || latest.status !== "completed" ||
    latest.conclusion !== "success") return false;

  // Conditional jobs may be skipped. Every executed job must finish successfully.
  return jobs.every(job => job.run_id === latest.id && job.run_attempt === latest.run_attempt &&
    job.head_sha === sha && job.status === "completed" &&
    (job.conclusion === "success" || job.conclusion === "skipped")) && fullBrowserJobs(sha, latest.id, jobs);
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

const semverPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function comparePreviewSemver(left: string, right: string): number {
  const a = semverPattern.exec(left.trim());
  const b = semverPattern.exec(right.trim());
  assert(a, `Invalid semver version: ${left}`);
  assert(b, `Invalid semver version: ${right}`);
  for (let i = 1; i <= 3; i += 1) {
    const ai = BigInt(a[i]!);
    const bi = BigInt(b[i]!);
    if (ai !== bi) return ai < bi ? -1 : 1;
  }
  const aPre = a[4] ? a[4].split(".") : [];
  const bPre = b[4] ? b[4].split(".") : [];
  if (aPre.length === 0) return bPre.length === 0 ? 0 : 1;
  if (bPre.length === 0) return -1;
  const numeric = /^\d+$/;
  for (let i = 0; i < Math.min(aPre.length, bPre.length); i += 1) {
    const ai = aPre[i]!;
    const bi = bPre[i]!;
    if (numeric.test(ai) && numeric.test(bi)) {
      const an = BigInt(ai);
      const bn = BigInt(bi);
      if (an !== bn) return an < bn ? -1 : 1;
    } else if (numeric.test(ai)) {
      return -1;
    } else if (numeric.test(bi)) {
      return 1;
    } else if (ai !== bi) {
      return ai < bi ? -1 : 1;
    }
  }
  return aPre.length === bPre.length ? 0 : (aPre.length < bPre.length ? -1 : 1);
}

export function planPreviewVersion(
  base: string,
  versions: string[],
  nextTag: string | undefined,
  latest: string,
): string {
  assert(latest && /^\d+\.\d+\.\d+$/.test(latest), "Invalid stable npm latest tag");
  const allocated = nextVersion(base, versions, nextTag);
  assert(
    comparePreviewSemver(allocated, latest) > 0,
    `Planned npm next preview ${allocated} must be strictly greater than npm latest ${latest}`,
  );
  return allocated;
}

export function verifyPreviewTags(tags: Tags, version: string, latest: string): void {
  assert.match(version, previewPattern);
  assert(latest, "Missing baseline npm latest tag");
  assert(
    comparePreviewSemver(version, latest) > 0,
    `npm next preview ${version} must be strictly greater than npm latest ${latest}`,
  );
  assert.equal(tags.latest, latest,
    `npm latest drifted during preview publication: expected ${latest}, observed ${tags.latest ?? "(missing)"}`);
  assert.equal(tags.next, version,
    `npm next did not reach the verified preview: expected ${version}, observed ${tags.next ?? "(missing)"}`);
}

export const PREVIEW_TAGS_URL = "https://registry.npmjs.org/-/package/material/dist-tags";
export const PREVIEW_TAGS_POLL_BUDGET_MS = 600_000;
export const PREVIEW_TAGS_POLL_BACKOFF_MS = [5_000, 10_000, 15_000, 30_000] as const;

export async function readPreviewTags(url = PREVIEW_TAGS_URL, fetchImpl: typeof fetch = fetch): Promise<Tags> {
  const response = await fetchImpl(url, { headers: { "Cache-Control": "no-cache" } });
  if (!response.ok) throw new Error(`npm dist-tags request failed: HTTP ${response.status} for ${url}`);
  return await response.json() as Tags;
}

export interface PollPreviewTagsOptions {
  version: string;
  latest: string;
  fetchTags: () => Promise<Tags>;
  sleep: (ms: number) => Promise<void>;
  now?: () => number;
  budgetMs?: number;
  backoffMs?: readonly number[];
}

export async function pollPreviewTags(options: PollPreviewTagsOptions): Promise<Tags> {
  const { version, latest, fetchTags, sleep } = options;
  assert.match(version, previewPattern);
  assert(latest, "Missing baseline npm latest tag");
  assert(
    comparePreviewSemver(version, latest) > 0,
    `npm next preview ${version} must be strictly greater than npm latest ${latest}`,
  );
  const now = options.now ?? Date.now;
  const budgetMs = options.budgetMs ?? PREVIEW_TAGS_POLL_BUDGET_MS;
  const backoffMs = options.backoffMs ?? PREVIEW_TAGS_POLL_BACKOFF_MS;
  assert(budgetMs > 0 && backoffMs.length > 0, "Poll budget and backoff must be positive");
  const started = now();
  let lastRead: Tags | undefined;
  let lastError: string | undefined;
  let attempt = 0;
  for (;;) {
    let read: Tags | undefined;
    try {
      read = await fetchTags();
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    if (read) {
      lastRead = read;
      lastError = undefined;
      if (read.latest !== latest) {
        throw new Error(`npm latest drifted during preview publication: expected ${latest}, observed ${read.latest ?? "(missing)"} (next=${read.next ?? "(missing)"})`);
      }
      if (read.next === version) return read;
    }
    const elapsed = now() - started;
    if (elapsed >= budgetMs) break;
    const delay = backoffMs[Math.min(attempt, backoffMs.length - 1)]!;
    await sleep(Math.min(delay, budgetMs - elapsed));
    attempt += 1;
  }
  const observed = lastRead
    ? `last read next=${lastRead.next ?? "(missing)"}, latest=${lastRead.latest ?? "(missing)"}`
    : "no dist-tags response";
  const detail = lastRead && lastError ? `${observed}; last error: ${lastError}` : lastRead ? observed : lastError ?? observed;
  throw new Error(`npm preview ${version} not confirmed within ${Math.round(budgetMs / 1000)}s: ${detail}`);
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
    const [sha, registryFile, manifestFile, todayUtc] = args as [string, string, string, string | undefined];
    const data = await Bun.file(registryFile).json() as Registry;
    const tags = data["dist-tags"];
    const unchanged = previewHasNoNewMerge(sha, data.versions, tags.next);
    if (unchanged.skip) {
      console.log(`publish=false\nskip_reason=up-to-date\nlast_preview=${unchanged.lastPreview ?? ""}`);
      return;
    }
    if (todayUtc && previewPublishedToday(tags.next, data.time, todayUtc)) {
      console.log("publish=false\nskip_reason=already-published-today");
      return;
    }
    const { name, version } = await Bun.file(manifestFile).json();
    assert.equal(name, "material");
    const planned = planPreviewVersion(version, Object.keys(data.versions), tags.next, tags.latest ?? "");
    console.log(`publish=true\nversion=${planned}\nlatest=${tags.latest}\nprevious_next=${tags.next ?? ""}`);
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
  } else if (command === "poll-tags") {
    const [version, latest] = args as [string, string];
    await pollPreviewTags({
      version,
      latest,
      fetchTags: () => readPreviewTags(),
      sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    });
    console.log(`Verified npm next at ${version} and latest at ${latest}.`);
  } else if (command === "tags") {
    const [file, version, latest] = args as [string, string, string];
    verifyPreviewTags(await Bun.file(file).json(), version, latest);
  } else {
    throw new Error("Usage: next-preview.ts <proof|nightly-proof|pr-proof|plan|stamp|inspect|poll-tags|tags> ...");
  }
}

if (import.meta.main) await main();
