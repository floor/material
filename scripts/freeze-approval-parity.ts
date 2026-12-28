/* eslint-disable @typescript-eslint/no-explicit-any */
// Freeze live GitHub inputs for the last-60 merged PR approval parity fixture,
// then regenerate the pre-move baseline with the base commit. Run on the server;
// reads go only through `gh api`, and writes only under
// test/scripts/fixtures/approval-rules.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { verifyEvidence, type Commit, type EvidenceInput, type MergeEvidenceRules, type Pull } from "./merge-evidence";

const root = resolve(import.meta.dir, "..");
const fixtureDir = join(root, "test/scripts/fixtures/approval-rules");
const fixturePath = join(fixtureDir, "merged-prs.json.gz");
const expectedPath = join(fixtureDir, "merged-prs-expected.json");
const rules = JSON.parse(readFileSync(join(root, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const repository = "floor/material";

export class GhApiError extends Error {
  constructor(
    public readonly path: string,
    public readonly status: number | null,
    message: string,
  ) {
    super(message);
    this.name = "GhApiError";
  }
}

async function spawnGhApi(args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
  const child = Bun.spawn(["gh", ...args], {
    stdout: "pipe",
    stderr: "pipe",
    signal: AbortSignal.timeout(30_000),
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, code };
}

/** Read one REST path through `gh api`; no auth or login data lives here. */
export async function ghApi<T = unknown>(path: string, options: { accept?: string; raw?: boolean } = {}): Promise<T> {
  const fullPath = `repos/${repository}/${path}`;
  const args = ["api", fullPath];
  if (options.accept) args.push("-H", `Accept: ${options.accept}`);
  const { stdout, stderr, code } = await spawnGhApi(args);
  if (code !== 0) {
    const detail = stderr.trim().replace(/\s+/g, " ").slice(0, 300) || `gh api exited ${code}`;
    const statusMatch = /HTTP (\d{3})/.exec(detail) ?? /\((\d{3})\)/.exec(detail);
    const status = statusMatch ? Number(statusMatch[1]) : null;
    throw new GhApiError(path, status, `GitHub ${path}: ${detail}`);
  }
  if (options.raw) return stdout as T;
  try {
    return JSON.parse(stdout) as T;
  } catch {
    throw new GhApiError(path, null, `GitHub ${path} returned invalid JSON`);
  }
}

async function ghApiMaybe<T = unknown>(path: string, options: { accept?: string; raw?: boolean } = {}): Promise<T | null> {
  try {
    return await ghApi<T>(path, options);
  } catch (error) {
    if (error instanceof GhApiError && (error.status === 404 || error.status === 410)) return null;
    throw error;
  }
}

function withPage(path: string, page: number): string {
  return `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`;
}

async function pages<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= 30; page++) {
    const data = await ghApi<T[]>(withPage(path, page));
    if (!Array.isArray(data)) throw new Error(`GitHub ${path} did not return an array`);
    out.push(...data);
    if (data.length < 100) return out;
  }
  throw new Error(`GitHub ${path} exceeded 30 pages`);
}

async function pageObjects<T>(path: string, rows: (page: any) => T[] | undefined): Promise<T[] | null> {
  const out: T[] = [];
  for (let page = 1; page <= 30; page++) {
    const data = await ghApi<any>(withPage(path, page));
    const items = rows(data);
    if (!Array.isArray(items)) return null;
    out.push(...items);
    if (typeof data?.total_count === "number" && out.length >= data.total_count) return out;
    if (items.length < 100) return out;
  }
  return null;
}

const emailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
function clean(value: unknown): unknown {
  if (typeof value === "string") return value.replace(emailPattern, "[redacted-email]");
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (key === "email" || key === "avatar_url" || key === "gravatar_id" || key === "node_id") continue;
      out[key] = clean(entry);
    }
    return out;
  }
  return value;
}

function normalizeCommit(c: any): Commit {
  const commit: Commit = {
    sha: c.sha,
    parents: (c.parents ?? []).map((p: any) => ({ sha: p.sha })),
    commit: { message: c.commit?.message ?? "" },
  };
  if (c.author?.login) commit.author = { login: c.author.login, type: c.author.type };
  if (c.committer?.login) commit.committer = { login: c.committer.login, type: c.committer.type };
  const v = c.commit?.verification;
  if (v && typeof v === "object") {
    commit.commit.verification = {
      verified: Boolean(v.verified),
      reason: v.reason,
      signature: v.signature ?? null,
    };
  }
  return commit;
}

function normalizePull(p: any): Pull {
  return {
    number: p.number,
    state: p.state,
    draft: Boolean(p.draft),
    author_association: p.author_association,
    updated_at: p.updated_at,
    base: { ref: p.base?.ref, sha: p.base?.sha, repo: p.base?.repo ? { full_name: p.base.repo.full_name } : null } as any,
    head: {
      sha: p.head?.sha,
      ref: p.head?.ref,
      repo: p.head?.repo ? { full_name: p.head.repo.full_name, fork: p.head.repo.fork } : null,
    },
    commits: p.commits,
    changed_files: p.changed_files,
    title: p.title ?? null,
    body: p.body ?? null,
    labels: (p.labels ?? []).map((label: any) => ({ name: label.name })),
    user: p.user?.login ? { login: p.user.login, type: p.user.type } : undefined,
  };
}

function normalizeReleasePull(p: any) {
  return {
    number: p.number,
    merged: p.merged,
    merged_at: p.merged_at ?? null,
    merge_commit_sha: p.merge_commit_sha ?? null,
    commits: p.commits,
    base: { sha: p.base?.sha, ref: p.base?.ref, repo: p.base?.repo ? { full_name: p.base.repo.full_name } : null },
    head: { sha: p.head?.sha, ref: p.head?.ref },
    author_association: p.author_association,
    user: p.user?.login ? { login: p.user.login, type: p.user.type } : undefined,
    labels: Array.isArray(p.labels) ? p.labels.map((label: any) => ({ name: label.name })) : undefined,
  };
}

function normalizeComment(comment: any) {
  return {
    id: comment.id,
    user: comment.user?.login ? { login: comment.user.login, type: comment.user.type } : undefined,
    author_association: comment.author_association,
    created_at: comment.created_at,
    body: comment.body ?? "",
    ...(comment.isMinimized ? { isMinimized: true } : {}),
  };
}

function normalizeReview(review: any) {
  return {
    id: review.id,
    user: review.user?.login ? { login: review.user.login, type: review.user.type } : undefined,
    author_association: review.author_association,
    body: review.body ?? "",
    state: review.state ?? "",
    commit_id: review.commit_id,
    submitted_at: review.submitted_at,
    ...(review.isMinimized ? { isMinimized: true } : {}),
  };
}

function normalizeFile(file: any) {
  return {
    filename: file.filename,
    ...(file.previous_filename ? { previous_filename: file.previous_filename } : {}),
    status: file.status,
    ...(typeof file.sha === "string" ? { sha: file.sha } : {}),
    additions: file.additions,
    deletions: file.deletions,
    ...(typeof file.patch === "string" ? { patch: file.patch } : {}),
  };
}

export type CommitPageGetter = (path: string) => Promise<any>;

/**
 * Read every page of a commit's file list. A page that is malformed or has the
 * wrong sha marks the whole list unreadable (return null) instead of silently
 * returning a partial or always-null value. A 404/410 first page is null.
 */
export async function readReleaseFiles(
  sha: string,
  getPage: CommitPageGetter = path => ghApiMaybe<any>(path),
): Promise<ReturnType<typeof normalizeFile>[] | null> {
  let pageUnreadable = false;
  const rawFiles: any[] = [];
  let page = 1;
  for (; page <= 30; page++) {
    let data: any;
    try {
      data = await getPage(`commits/${sha}?per_page=100&page=${page}`);
    } catch (error) {
      if (error instanceof GhApiError && (error.status === 404 || error.status === 410)) return null;
      throw error;
    }
    if (data === null) {
      if (page === 1) return null;
      pageUnreadable = true;
      break;
    }
    if (data?.sha !== sha || !Array.isArray(data?.files)) {
      pageUnreadable = true;
      break;
    }
    rawFiles.push(...data.files);
    if (data.files.length < 100) break;
  }
  if (page > 30) pageUnreadable = true;
  if (pageUnreadable) return null;
  const files = rawFiles
    .filter(file => typeof file?.filename === "string" && file.filename.length > 0)
    .map(normalizeFile);
  return files.length === rawFiles.length ? files : null;
}

function isReleaseEntry(pull: any): boolean {
  return Array.isArray(pull?.labels) && pull.labels.some((label: any) => label?.name === "release");
}

/**
 * Refuse to freeze a release whose captured lists are all empty (or whose file
 * lists are all unreadable). Guard against a silent recorder regression.
 */
export function assertReleaseListsNotEmpty(
  number: number,
  pull: any,
  lists: {
    releaseFiles: Record<string, unknown>;
    releaseAssociations?: Record<string, unknown>;
    releasePulls?: Record<string, unknown>;
    releaseHistory?: Record<string, unknown>;
    carriedPulls?: Record<string, unknown>;
  },
): void {
  if (!isReleaseEntry(pull)) return;
  const asList = (value: unknown): unknown[] => {
    if (Array.isArray(value)) return value;
    if (value && typeof value === "object" && Array.isArray((value as any).commits)) return (value as any).commits;
    return [];
  };
  const fileLists = Object.values(lists.releaseFiles).map(asList);
  const allLists = [
    ...fileLists,
    ...Object.values(lists.releaseAssociations ?? {}).map(asList),
    ...Object.values(lists.releasePulls ?? {}).map(asList),
    ...Object.values(lists.releaseHistory ?? {}).map(asList),
    ...Object.values(lists.carriedPulls ?? {}).map(asList),
  ];
  if (!fileLists.length || !fileLists.some(list => list.length > 0) || !allLists.some(list => list.length > 0)) {
    throw new Error(`recorder: release #${number} has every list empty`);
  }
}

const commitFilesCache = new Map<string, any>();
async function releaseFiles(sha: string) {
  if (commitFilesCache.has(sha)) return commitFilesCache.get(sha);
  const value = await readReleaseFiles(sha);
  commitFilesCache.set(sha, value);
  return value;
}

const sourcePullCache = new Map<number, any>();
async function releasePull(number: number) {
  if (sourcePullCache.has(number)) return sourcePullCache.get(number);
  const pull = await ghApiMaybe<any>(`pulls/${number}`);
  if (!pull?.head || !pull?.base) {
    sourcePullCache.set(number, null);
    return null;
  }
  const commits = (await pages<any>(`pulls/${number}/commits`)).map(normalizeCommit);
  const comments = (await pages<any>(`issues/${number}/comments`)).map(normalizeComment);
  const files = (await pages<any>(`pulls/${number}/files`)).filter((file: any) => typeof file?.filename === "string").map(normalizeFile);
  const value = { pull: normalizeReleasePull(pull), commits, comments, files };
  sourcePullCache.set(number, value);
  return value;
}

const associationCache = new Map<string, any>();
async function associations(sha: string) {
  if (associationCache.has(sha)) return associationCache.get(sha);
  let value: any = null;
  const list: any[] = [];
  try {
    for (let page = 1; page <= 30; page++) {
      const data = await ghApiMaybe<any>(`commits/${sha}/pulls?per_page=100&page=${page}`);
      if (data === null) { value = null; break; }
      if (!Array.isArray(data)) { value = null; break; }
      list.push(...data.map(normalizeReleasePull));
      if (data.length < 100) { value = list; break; }
      if (page === 30) value = null;
    }
  } catch {
    value = null;
  }
  associationCache.set(sha, value);
  return value;
}

const compareCache = new Map<string, any>();
async function compare(base: string, head: string) {
  const key = `${base}...${head}`;
  if (compareCache.has(key)) return compareCache.get(key);
  let value: any = null;
  let meta: any;
  const commits: any[] = [];
  try {
    for (let page = 1; page <= 30; page++) {
      const data = await ghApiMaybe<any>(`compare/${key}?per_page=100&page=${page}`);
      if (data === null) { value = null; break; }
      meta ??= data;
      const batch = Array.isArray(data?.commits) ? data.commits : [];
      commits.push(...batch.map(normalizeCommit));
      const total = typeof meta?.total_commits === "number" ? meta.total_commits : undefined;
      if (batch.length < 100 || (total !== undefined && commits.length >= total)) {
        if (!meta) value = null;
        else value = {
          status: meta.status,
          ahead_by: meta.ahead_by,
          behind_by: meta.behind_by,
          ...(typeof meta.total_commits === "number" ? { total_commits: meta.total_commits } : {}),
          commits,
        };
        break;
      }
      if (page === 30) value = null;
    }
  } catch {
    value = null;
  }
  compareCache.set(key, value);
  return value;
}

async function releaseHistory(base: string, head: string) {
  const value = await compare(base, head);
  if (!value || typeof value.total_commits !== "number" || value.commits.length !== value.total_commits ||
      !value.commits.some((commit: Commit) => commit.sha === head) ||
      new Set(value.commits.map((commit: Commit) => commit.sha)).size !== value.commits.length ||
      value.commits.some((commit: Commit) => !/^[0-9a-f]{40}$/.test(commit.sha) || typeof commit.commit?.message !== "string")) return null;
  return value.commits;
}

const packageCache = new Map<string, any>();
async function packageJson(ref: string) {
  if (packageCache.has(ref)) return packageCache.get(ref);
  const text = await ghApiMaybe<string>(`contents/package.json?ref=${ref}`, { accept: "application/vnd.github.raw+json", raw: true });
  let value: any = null;
  if (text !== null) {
    try { value = JSON.parse(text); } catch { value = null; }
  }
  packageCache.set(ref, value);
  return value;
}

const runCache = new Map<string, any>();
async function runInfo(id: string) {
  if (runCache.has(id)) return runCache.get(id);
  const run = await ghApiMaybe<any>(`actions/runs/${id}`);
  const value: any = run ? {
    id: run.id,
    name: run.name,
    path: run.path,
    display_title: run.display_title,
    event: run.event,
    status: run.status,
    conclusion: run.conclusion,
    head_sha: run.head_sha,
    head_branch: run.head_branch,
    head_repository: run.head_repository?.id ? { id: run.head_repository.id } : null,
    pull_requests: (run.pull_requests ?? []).map((pr: any) => ({ number: pr.number })),
    html_url: run.html_url,
    run_attempt: run.run_attempt,
  } : null;
  runCache.set(id, value);
  return value;
}

const jobsCache = new Map<string, any>();
async function runJobs(id: string) {
  if (jobsCache.has(id)) return jobsCache.get(id);
  const run = await runInfo(id);
  if (!run || !Number.isSafeInteger(run.run_attempt)) {
    jobsCache.set(id, null);
    return null;
  }
  const jobs = await pageObjects<any>(`actions/runs/${id}/attempts/${run.run_attempt}/jobs`, page => page?.jobs);
  const value = jobs?.map(job => ({
    name: job.name,
    run_id: job.run_id,
    run_attempt: job.run_attempt,
    head_sha: job.head_sha,
    status: job.status,
    conclusion: job.conclusion,
  })) ?? null;
  jobsCache.set(id, value);
  return value;
}

const carriedCache = new Map<number, any>();
async function carriedPull(number: number) {
  if (carriedCache.has(number)) return carriedCache.get(number);
  const pull = await ghApiMaybe<any>(`pulls/${number}`);
  if (!pull) { carriedCache.set(number, null); return null; }
  const commits = await pages<any>(`pulls/${number}/commits`);
  const comments = (await pages<any>(`issues/${number}/comments`)).map(normalizeComment);
  const files = await pages<any>(`pulls/${number}/files`);
  const changedFiles: string[] = [];
  const removedFiles: string[] = [];
  for (const file of files) {
    if (typeof file.filename !== "string") continue;
    if (!changedFiles.includes(file.filename)) changedFiles.push(file.filename);
    if (file.previous_filename && !removedFiles.includes(file.previous_filename)) removedFiles.push(file.previous_filename);
    if (file.status === "removed" && !removedFiles.includes(file.filename)) removedFiles.push(file.filename);
  }
  const value = {
    pull: {
      number: pull.number,
      head: pull.head ? { sha: pull.head.sha, ref: pull.head.ref } : null,
      user: pull.user?.login ? { login: pull.user.login, type: pull.user.type } : undefined,
      author_association: pull.author_association,
      base: pull.base?.repo ? { repo: { full_name: pull.base.repo.full_name } } : null,
    },
    commits: commits.map(commit => ({ sha: commit.sha })),
    comments,
    files: files.filter((file: any) => typeof file?.filename === "string").map(normalizeFile),
    changedFiles,
    ...(removedFiles.length ? { removedFiles } : {}),
  };
  carriedCache.set(number, value);
  return value;
}

async function freezeEntry(number: number) {
  const rawPull = await ghApi<any>(`pulls/${number}`);
  const pull = normalizePull(rawPull);
  const comments = (await pages<any>(`issues/${number}/comments`)).map(normalizeComment);
  const reviews = (await pages<any>(`pulls/${number}/reviews`)).map(normalizeReview);
  const commits = (await pages<any>(`pulls/${number}/commits`)).map(normalizeCommit);
  const files = await pages<any>(`pulls/${number}/files`);
  const changedFiles: string[] = [];
  const removedFiles: string[] = [];
  for (const file of files) {
    if (typeof file.filename !== "string") continue;
    if (!changedFiles.includes(file.filename)) changedFiles.push(file.filename);
    if (file.previous_filename && !removedFiles.includes(file.previous_filename)) removedFiles.push(file.previous_filename);
    if (file.status === "removed" && !removedFiles.includes(file.filename)) removedFiles.push(file.filename);
  }

  const compares: Record<string, any> = {};
  const packages: Record<string, any> = {};
  const runs: Record<string, any> = {};
  const runJobsMap: Record<string, any> = {};
  const releasePulls: Record<string, any> = {};
  const releaseAssociations: Record<string, any> = {};
  const releaseFilesMap: Record<string, any> = {};
  const releaseHistoryMap: Record<string, any> = {};
  const carriedPulls: Record<string, any> = {};
  const input: EvidenceInput = {
    rules,
    head: pull.head.sha,
    pull,
    branchTip: pull.base.sha,
    changedFiles,
    ...(removedFiles.length ? { removedFiles } : {}),
    commits,
    comments,
    reviews,
    compare: async (base, head) => {
      const key = `${base}...${head}`;
      if (!(key in compares)) compares[key] = await compare(base, head);
      return compares[key];
    },
    run: async id => {
      if (!(id in runs)) runs[id] = await runInfo(id);
      return runs[id];
    },
    runJobs: async id => {
      if (!(id in runJobsMap)) runJobsMap[id] = await runJobs(id);
      return runJobsMap[id];
    },
    readPackageJson: async ref => {
      if (!(ref in packages)) packages[ref] = await packageJson(ref);
      return packages[ref];
    },
    readReleasePull: async number => {
      const key = String(number);
      if (!(key in releasePulls)) releasePulls[key] = await releasePull(number);
      return releasePulls[key];
    },
    readReleaseAssociations: async sha => {
      if (!(sha in releaseAssociations)) releaseAssociations[sha] = await associations(sha);
      return releaseAssociations[sha];
    },
    readReleaseFiles: async sha => {
      if (!(sha in releaseFilesMap)) releaseFilesMap[sha] = await releaseFiles(sha);
      return releaseFilesMap[sha];
    },
    readReleaseHistory: async (base, head) => {
      const key = `${base}...${head}`;
      if (!(key in releaseHistoryMap)) releaseHistoryMap[key] = await releaseHistory(base, head);
      return releaseHistoryMap[key];
    },
    readCarriedPull: async number => {
      const key = String(number);
      if (!(key in carriedPulls)) carriedPulls[key] = await carriedPull(number);
      return carriedPulls[key];
    },
  };
  await verifyEvidence(input);
  for (const key of Object.keys(releasePulls)) {
    if (!(key in carriedPulls)) carriedPulls[key] = await carriedPull(Number(key));
    const sourceHead = releasePulls[key]?.pull?.head?.sha;
    const carriedHead = carriedPulls[key]?.pull?.head?.sha;
    if (sourceHead && carriedHead !== sourceHead) {
      throw new Error(`recorder: carried PR #${key} head ${carriedHead ?? "missing"} does not match release source head ${sourceHead}`);
    }
  }
  assertReleaseListsNotEmpty(number, pull, {
    releaseFiles: releaseFilesMap,
    releaseAssociations,
    releasePulls,
    releaseHistory: releaseHistoryMap,
    carriedPulls,
  });
  return clean({
    number,
    pull,
    comments,
    reviews,
    commits,
    changedFiles,
    ...(removedFiles.length ? { removedFiles } : {}),
    compares,
    packages,
    runs,
    runJobs: runJobsMap,
    releasePulls,
    releaseAssociations,
    releaseFiles: releaseFilesMap,
    releaseHistory: releaseHistoryMap,
    carriedPulls,
  }) as any;
}

function regenerateBaseline() {
  const baselineRoot = mkdtempSync(join(tmpdir(), "approval-rules-baseline-"));
  try {
    execFileSync("git", ["-C", root, "worktree", "add", "--detach", baselineRoot, "189d326ce"], { stdio: "pipe" });
    const runner = join(baselineRoot, "baseline-runner.ts");
    const rulesPath = join(root, ".github/merge-evidence-rules.json");
    const replayPath = join(root, "test/scripts/fixtures/approval-rules/replay.ts");
    writeFileSync(runner, `import { readFileSync, writeFileSync } from "node:fs";
import { verifyEvidence } from "./scripts/merge-evidence";
import { replayInput } from ${JSON.stringify(replayPath)};
const rules = JSON.parse(readFileSync(${JSON.stringify(rulesPath)}, "utf8"));
const frozen = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(readFileSync(${JSON.stringify(fixturePath)}))));
const results = [];
for (const entry of frozen.entries) results.push({ number: entry.number, result: await verifyEvidence(replayInput(entry, rules)) });
writeFileSync(${JSON.stringify(expectedPath)}, JSON.stringify({ format: "approval-rules-baseline-v1", results }, null, 1) + "\\n");
console.log("baseline results", results.length);
`);
    execFileSync("bun", [runner], { cwd: baselineRoot, stdio: "inherit" });
  } finally {
    try { execFileSync("git", ["-C", root, "worktree", "remove", "--force", baselineRoot], { stdio: "pipe" }); }
    catch { rmSync(baselineRoot, { recursive: true, force: true }); }
  }
}

async function main() {
  const previous = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(readFileSync(fixturePath)))) as { entries: { number: number }[] };
  const numbers = previous.entries.map(entry => entry.number);
  const entries: any[] = [];
  for (const [index, number] of numbers.entries()) {
    entries.push(await freezeEntry(number));
    if ((index + 1) % 10 === 0) console.log(`frozen ${index + 1}/${numbers.length}`);
  }
  const frozen = { format: "approval-rules-frozen-prs-v1", entries };
  const text = JSON.stringify(frozen, null, 1) + "\n";
  writeFileSync(fixturePath, Bun.gzipSync(text));
  console.log(`wrote ${fixturePath} (${entries.length} pull requests)`);
  regenerateBaseline();
  execFileSync("bun", ["test", "test/scripts/approval-rules.test.ts"], { cwd: root, stdio: "inherit" });
}

if (import.meta.main) await main();
