/* eslint-disable @typescript-eslint/no-explicit-any */
// Freeze live GitHub inputs for the last-60 merged PR approval parity fixture,
// then regenerate the pre-move baseline with the base commit. Run on the server;
// reads go only through `gh api`, and writes only under
// test/scripts/fixtures/approval-rules.
//
// Strict recorder rule: every read either succeeds completely, or is a documented
// 404/410 recorded as "absent", or stops the whole capture with the path in the
// error. Errors are never turned into null and never cached.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  PR_COMMITS_CAP,
  PR_FILES_CAP,
  verifyEvidence,
  type Commit,
  type EvidenceInput,
  type MergeEvidenceRules,
  type Pull,
} from "./merge-evidence";

const root = resolve(import.meta.dir, "..");
const fixtureDir = join(root, "test/scripts/fixtures/approval-rules");
const fixturePath = join(fixtureDir, "merged-prs.json.gz");
const expectedPath = join(fixtureDir, "merged-prs-expected.json");
const notePath = join(fixtureDir, "merged-prs-note.md");
export const BASELINE_COMMIT = "37cd3db82fc6cf269536a1caea1ecebf21135c1d";
export const BASELINE_BRANCH = "ci/approval-rules-carry-binding";
const rules = JSON.parse(readFileSync(join(root, ".github/merge-evidence-rules.json"), "utf8")) as MergeEvidenceRules;
const repository = "floor/material";
const MAX_PAGES = 30;
const COMMIT_FILES_TRUNCATED_AT = 300;

export const ABSENT = "absent" as const;
export type Absent = typeof ABSENT;
export type ReadStatus = "complete" | "absent" | "truncated";
export type ReadResult<T> =
  | { status: "complete"; value: T }
  | { status: "absent" }
  | { status: "truncated"; value: T };
export type FrozenTruncated<T> = { truncated: true; value: T };
export type FrozenValue<T> = T | Absent | FrozenTruncated<T>;

export const isAbsent = (value: unknown): value is Absent => value === ABSENT;
export const isTruncatedFrozen = <T = unknown>(value: unknown): value is FrozenTruncated<T> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value) &&
  (value as any).truncated === true && "value" in (value as any) &&
  Object.keys(value as object).every(key => key === "truncated" || key === "value");

export function toFrozen<T>(result: ReadResult<T>): FrozenValue<T> {
  if (result.status === "absent") return ABSENT;
  if (result.status === "truncated") return { truncated: true, value: result.value };
  return result.value;
}

export function frozenEvidence<T>(value: FrozenValue<T>): T | null {
  if (isAbsent(value) || isTruncatedFrozen<T>(value)) return null;
  return value;
}

export class RecorderError extends Error {
  constructor(public readonly path: string, message: string) {
    super(message.includes(path) ? message : `${path}: ${message}`);
    this.name = "RecorderError";
  }
}

export class GhApiError extends Error {
  constructor(
    public readonly path: string,
    public readonly status: number | null,
    message: string,
  ) {
    super(message.includes(path) ? message : `GitHub ${path}: ${message}`);
    this.name = "GhApiError";
  }
}

export class CaptureCounts {
  private counts = new Map<string, Record<ReadStatus, number>>();

  reset(): void {
    this.counts.clear();
  }

  record(field: string, status: ReadStatus): void {
    let row = this.counts.get(field);
    if (!row) {
      row = { complete: 0, absent: 0, truncated: 0 };
      this.counts.set(field, row);
    }
    row[status]++;
  }

  summaryLines(): string[] {
    return [...this.counts.keys()].sort().map(field => {
      const row = this.counts.get(field)!;
      return `${field}: complete=${row.complete}, absent=${row.absent}, truncated=${row.truncated}`;
    });
  }
}

export class ReadCache<T> {
  private map = new Map<string, FrozenValue<T>>();

  constructor(private readonly field: string, private readonly counts: CaptureCounts) {}

  async get(key: string, read: () => Promise<ReadResult<T>>): Promise<FrozenValue<T>> {
    if (this.map.has(key)) return this.map.get(key)!;
    const result = await read(); // errors propagate; nothing about an error is cached
    const stored = toFrozen(result);
    this.counts.record(this.field, result.status);
    this.map.set(key, stored);
    return stored;
  }

  toRecord(): Record<string, FrozenValue<T>> {
    return Object.fromEntries(this.map.entries());
  }
}

export class CaptureErrorGuard {
  private firstError: unknown = null;

  get error(): unknown {
    return this.firstError;
  }

  async wrap<T>(read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (error) {
      if (this.firstError === null) this.firstError = error;
      throw error;
    }
  }

  throwIfFailed(): void {
    if (this.firstError !== null) throw this.firstError;
  }
}

export type GhSpawnResult = { stdout: string; stderr: string; code: number };
export type GhRunner = (args: string[]) => Promise<GhSpawnResult>;
export interface GhCallOptions {
  runner?: GhRunner;
  attempts?: number;
  retryDelayMs?: number;
}

async function spawnGhRaw(args: string[]): Promise<GhSpawnResult> {
  const child = Bun.spawnSync(["gh", ...args], {
    stdout: "pipe",
    stderr: "pipe",
    timeout: 30_000,
  });
  const timedOut = child.exitCode === null && Boolean(child.signalCode);
  if (timedOut) {
    const error = new Error("timed out");
    error.name = "TimeoutError";
    throw error;
  }
  return {
    stdout: child.stdout.toString(),
    stderr: child.stderr.toString(),
    code: child.exitCode ?? 1,
  };
}

const parseHttpStatus = (detail: string): number | null => {
  const match = /HTTP (\d{3})/.exec(detail) ?? /\((\d{3})\)/.exec(detail);
  return match ? Number(match[1]) : null;
};
const isRetryableStatus = (status: number | null): boolean =>
  status === 403 || status === 429 || status === 502 || status === 503 || status === 504;

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /^(TimeoutError|AbortError)$/.test(error.name) ||
    /timeout|timed out/i.test(error.message) ||
    ("code" in error && /^(ETIMEDOUT|ESOCKETTIMEDOUT)$/.test(String((error as any).code)));
}

const sleep = (ms: number): Promise<void> => new Promise(resolveTimeout => setTimeout(resolveTimeout, ms));

/** Run gh with bounded retries for 403/429/502/503/504 and timeouts; then stop. */
async function runGh(args: string[], label: string, options: GhCallOptions = {}): Promise<string> {
  const runner = options.runner ?? spawnGhRaw;
  const attempts = Math.max(1, options.attempts ?? 3);
  const retryDelayMs = options.retryDelayMs ?? 500;
  let lastStatus: number | null = null;
  let lastDetail = "no attempt";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let result: GhSpawnResult;
    try {
      result = await runner(args);
    } catch (error) {
      lastStatus = null;
      lastDetail = error instanceof Error ? error.message : String(error);
      if (isTimeoutError(error) && attempt < attempts) {
        await sleep(retryDelayMs * attempt);
        continue;
      }
      throw new GhApiError(label, null, isTimeoutError(error)
        ? `timeout after ${attempt} attempt(s): ${lastDetail}`
        : `gh failed after ${attempt} attempt(s): ${lastDetail}`);
    }
    if (result.code === 0) return result.stdout;
    lastDetail = result.stderr.trim().replace(/\s+/g, " ").slice(0, 300) || `gh exited ${result.code}`;
    lastStatus = parseHttpStatus(lastDetail);
    if (lastStatus === 404 || lastStatus === 410 || !isRetryableStatus(lastStatus)) {
      throw new GhApiError(label, lastStatus, lastDetail);
    }
    if (attempt < attempts) await sleep(retryDelayMs * attempt);
  }
  throw new GhApiError(label, lastStatus, `failed after ${attempts} attempt(s): ${lastDetail}`);
}

/** Read one REST path through `gh api`; no auth or login data lives here. */
export async function ghApi<T = unknown>(
  path: string,
  options: GhCallOptions & { accept?: string; raw?: boolean } = {},
): Promise<T> {
  const fullPath = `repos/${repository}/${path}`;
  const args = ["api", fullPath];
  if (options.accept) args.push("-H", `Accept: ${options.accept}`);
  const stdout = await runGh(args, path, options);
  if (options.raw) return stdout as T;
  try {
    return JSON.parse(stdout) as T;
  } catch {
    throw new RecorderError(path, "returned invalid JSON");
  }
}

/** Convert a documented 404/410 into absent; every other error stops the capture. */
export async function ghRead<T = unknown>(
  path: string,
  options: GhCallOptions & { accept?: string; raw?: boolean } = {},
): Promise<ReadResult<T>> {
  try {
    return { status: "complete", value: await ghApi<T>(path, options) };
  } catch (error) {
    if (error instanceof GhApiError && (error.status === 404 || error.status === 410)) return { status: "absent" };
    throw error;
  }
}

export function normalizeComment(comment: any) {
  return {
    id: comment.id,
    user: comment.user?.login ? { login: comment.user.login, type: comment.user.type } : undefined,
    author_association: comment.author_association,
    created_at: comment.created_at,
    body: comment.body ?? "",
    ...(comment.isMinimized ? { isMinimized: true } : {}),
  };
}

export function normalizeReview(review: any) {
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

function withPage(path: string, page: number): string {
  return `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`;
}

export type PageGetter<T> = (url: string) => Promise<ReadResult<T>>;

async function pageResult(getPage: PageGetter<unknown>, url: string): Promise<ReadResult<unknown>> {
  try {
    return await getPage(url);
  } catch (error) {
    if (error instanceof GhApiError && (error.status === 404 || error.status === 410)) return { status: "absent" };
    throw error;
  }
}

export async function readArrayPages<T>(
  path: string,
  getPage: PageGetter<unknown> = url => ghRead<unknown>(url),
  options: { maxPages?: number; truncatedAt?: number } = {},
): Promise<ReadResult<T[]>> {
  const maxPages = options.maxPages ?? MAX_PAGES;
  const out: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const url = withPage(path, page);
    const result = await pageResult(getPage, url);
    if (result.status === "absent") {
      if (page === 1) return { status: "absent" };
      throw new RecorderError(url, "returned 404/410 after an earlier page was present");
    }
    if (result.status === "truncated") throw new RecorderError(url, "returned an unexpected truncated page");
    const data = result.value;
    if (!Array.isArray(data)) throw new RecorderError(url, "did not return an array");
    out.push(...(data as T[]));
    if (options.truncatedAt !== undefined && out.length >= options.truncatedAt) {
      return { status: "truncated", value: out };
    }
    if (data.length < 100) return { status: "complete", value: out };
  }
  throw new RecorderError(path, `exceeded ${maxPages} pages`);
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

export function normalizeReleasePull(p: any) {
  return {
    number: p.number,
    merged: p.merged,
    merged_at: p.merged_at ?? null,
    merge_commit_sha: p.merge_commit_sha ?? null,
    commits: p.commits,
    base: {
      sha: p.base?.sha,
      ref: p.base?.ref,
      repo: p.base?.repo ? { full_name: p.base.repo.full_name, fork: p.base.repo.fork } : null,
    },
    head: {
      sha: p.head?.sha,
      ref: p.head?.ref,
      repo: p.head?.repo ? { full_name: p.head.repo.full_name, fork: p.head.repo.fork } : null,
    },
    author_association: p.author_association,
    user: p.user?.login ? { login: p.user.login, type: p.user.type } : undefined,
    labels: Array.isArray(p.labels) ? p.labels.map((label: any) => ({ name: label.name })) : undefined,
  };
}

export function stripAbsentReviewFlags(reviews: any[]): any[] {
  return reviews.map(review => {
    if (review && typeof review === "object" && review.isMinimized === ABSENT) {
      const copy = { ...review };
      delete copy.isMinimized;
      return copy;
    }
    return review;
  });
}

export function normalizeCarriedPull(p: any) {
  return {
    number: p.number,
    head: p.head ? {
      sha: p.head.sha,
      ref: p.head.ref,
      repo: p.head.repo ? { full_name: p.head.repo.full_name, fork: p.head.repo.fork } : null,
    } : null,
    user: p.user?.login ? { login: p.user.login, type: p.user.type } : undefined,
    author_association: p.author_association,
    base: p.base ? {
      ref: p.base.ref,
      sha: p.base.sha,
      repo: p.base.repo ? { full_name: p.base.repo.full_name } : null,
    } : null,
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

function mapCommitFiles(path: string, rawFiles: any[]): ReturnType<typeof normalizeFile>[] {
  return rawFiles.map(file => {
    if (typeof file?.filename !== "string" || file.filename.length === 0) {
      throw new RecorderError(path, "file list contains an entry without a filename");
    }
    return normalizeFile(file);
  });
}

/**
 * Read every page of a commit's file list. 404/410 on the first page is absent;
 * a malformed page stops the capture; 300 or more files is truncated.
 */
export async function readReleaseFiles(
  sha: string,
  getPage: PageGetter<unknown> = url => ghRead<unknown>(url),
): Promise<ReadResult<ReturnType<typeof normalizeFile>[]>> {
  const path = `commits/${sha}`;
  const rawFiles: any[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `commits/${sha}?per_page=100&page=${page}`;
    const result = await pageResult(getPage, url);
    if (result.status === "absent") {
      if (page === 1) return { status: "absent" };
      throw new RecorderError(url, "returned 404/410 after an earlier page was present");
    }
    if (result.status === "truncated") throw new RecorderError(url, "returned an unexpected truncated page");
    const data = result.value;
    if (!data || typeof data !== "object" || (data as any).sha !== sha || !Array.isArray((data as any).files)) {
      throw new RecorderError(url, `did not return sha ${sha} and a files array`);
    }
    rawFiles.push(...(data as any).files);
    if (rawFiles.length >= COMMIT_FILES_TRUNCATED_AT) {
      return { status: "truncated", value: mapCommitFiles(url, rawFiles) };
    }
    if ((data as any).files.length < 100) {
      return { status: "complete", value: mapCommitFiles(url, rawFiles) };
    }
  }
  throw new RecorderError(path, `exceeded ${MAX_PAGES} pages`);
}

export interface CompareValue {
  status: string;
  ahead_by: number;
  behind_by: number;
  total_commits: number;
  commits: Commit[];
  commitsTruncated?: true;
}

export async function readComparePages(
  base: string,
  head: string,
  getPage: PageGetter<unknown> = url => ghRead<unknown>(url),
  options: { maxPages?: number } = {},
): Promise<ReadResult<CompareValue>> {
  const path = `compare/${base}...${head}`;
  const maxPages = options.maxPages ?? MAX_PAGES;
  const commits: Commit[] = [];
  let meta: { status: string; ahead_by: number; behind_by: number; total_commits: number } | null = null;
  const finish = (commitsTruncated: boolean): ReadResult<CompareValue> => ({
    status: "complete",
    value: { ...meta!, commits, ...(commitsTruncated ? { commitsTruncated: true as const } : {}) },
  });
  for (let page = 1; page <= maxPages; page++) {
    const url = withPage(path, page);
    const result = await pageResult(getPage, url);
    if (result.status === "absent") {
      if (page === 1) return { status: "absent" };
      throw new RecorderError(url, "returned 404/410 after an earlier page was present");
    }
    if (result.status === "truncated") throw new RecorderError(url, "returned an unexpected truncated page");
    const data = result.value as any;
    if (!data || typeof data !== "object" || typeof data.total_commits !== "number" ||
        !Number.isSafeInteger(data.total_commits) || !Array.isArray(data.commits)) {
      throw new RecorderError(url, "did not return total_commits and a commits array");
    }
    if (!meta) {
      meta = {
        status: data.status,
        ahead_by: data.ahead_by,
        behind_by: data.behind_by,
        total_commits: data.total_commits,
      };
    } else if (data.total_commits !== meta.total_commits) {
      throw new RecorderError(url, `total_commits changed from ${meta.total_commits} to ${data.total_commits}`);
    }
    commits.push(...data.commits.map(normalizeCommit));
    if (meta.total_commits >= PR_COMMITS_CAP && commits.length >= PR_COMMITS_CAP) return finish(true);
    if (commits.length >= meta.total_commits) return finish(false);
    if (data.commits.length < 100) {
      throw new RecorderError(url, `read ${commits.length} commits before total_commits ${meta.total_commits}`);
    }
  }
  throw new RecorderError(path, `exceeded ${maxPages} pages`);
}

export async function readObjectArrayPages<T>(
  path: string,
  selectRows: (page: any) => T[] | undefined,
  getPage: PageGetter<unknown> = url => ghRead<unknown>(url),
  options: { maxPages?: number } = {},
): Promise<ReadResult<T[]>> {
  const maxPages = options.maxPages ?? MAX_PAGES;
  const out: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const url = withPage(path, page);
    const result = await pageResult(getPage, url);
    if (result.status === "absent") {
      if (page === 1) return { status: "absent" };
      throw new RecorderError(url, "returned 404/410 after an earlier page was present");
    }
    if (result.status === "truncated") throw new RecorderError(url, "returned an unexpected truncated page");
    const data = result.value as any;
    if (!data || typeof data !== "object") throw new RecorderError(url, "did not return an object");
    const rows = selectRows(data);
    if (!Array.isArray(rows)) throw new RecorderError(url, "did not return the expected array");
    out.push(...rows);
    if (typeof data.total_count === "number") {
      if (out.length > data.total_count) {
        throw new RecorderError(url, `read ${out.length} items but total_count is ${data.total_count}`);
      }
      if (out.length >= data.total_count) return { status: "complete", value: out };
      if (rows.length < 100) {
        throw new RecorderError(url, `read ${out.length} items before total_count ${data.total_count}`);
      }
    } else if (rows.length < 100) {
      return { status: "complete", value: out };
    }
  }
  throw new RecorderError(path, `exceeded ${maxPages} pages`);
}

export function reconcilePullCount(kind: "commits" | "files", path: string, expected: number, read: number): "complete" | "truncated" {
  const cap = kind === "commits" ? PR_COMMITS_CAP : PR_FILES_CAP;
  if (expected >= cap) return "truncated";
  if (read !== expected) {
    throw new RecorderError(path, `read ${read} ${kind} but GitHub reports ${expected}`);
  }
  return "complete";
}

async function readPullCommits(pr: number, expected: number): Promise<ReadResult<any[]>> {
  const path = `pulls/${pr}/commits`;
  const result = expected >= PR_COMMITS_CAP
    ? await readArrayPages<any>(path, undefined, { truncatedAt: PR_COMMITS_CAP })
    : await readArrayPages<any>(path);
  if (result.status === "absent") return result;
  const status = reconcilePullCount("commits", path, expected, result.value.length);
  if (result.status === "truncated" || status === "truncated") {
    return { status: "truncated", value: result.value.map(normalizeCommit) };
  }
  return { status: "complete", value: result.value.map(normalizeCommit) };
}

async function readPullFiles(pr: number, expected: number): Promise<ReadResult<any[]>> {
  const path = `pulls/${pr}/files`;
  const result = expected >= PR_FILES_CAP
    ? await readArrayPages<any>(path, undefined, { truncatedAt: PR_FILES_CAP })
    : await readArrayPages<any>(path);
  if (result.status === "absent") return result;
  const status = reconcilePullCount("files", path, expected, result.value.length);
  if (result.status === "truncated" || status === "truncated") return { status: "truncated", value: result.value };
  return { status: "complete", value: result.value };
}

function changedFileLists(files: any[]): { changedFiles: string[]; removedFiles: string[] } {
  const changedFiles: string[] = [];
  const removedFiles: string[] = [];
  for (const file of files) {
    if (typeof file?.filename !== "string") continue;
    if (!changedFiles.includes(file.filename)) changedFiles.push(file.filename);
    if (file.previous_filename && !removedFiles.includes(file.previous_filename)) removedFiles.push(file.previous_filename);
    if (file.status === "removed" && !removedFiles.includes(file.filename)) removedFiles.push(file.filename);
  }
  return { changedFiles, removedFiles };
}

const cleanEmailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
function clean(value: unknown): unknown {
  if (typeof value === "string") return value.replace(cleanEmailPattern, "[redacted-email]");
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

export class Recorder {
  readonly counts = new CaptureCounts();
  readonly comments = new ReadCache<any[]>("comments", this.counts);
  readonly reviews = new ReadCache<any[]>("reviews", this.counts);
  readonly compares = new ReadCache<any>("compares", this.counts);
  readonly packages = new ReadCache<any>("packages", this.counts);
  readonly runs = new ReadCache<any>("runs", this.counts);
  readonly runJobsCache = new ReadCache<any>("runJobs", this.counts);
  readonly releasePulls = new ReadCache<any>("releasePulls", this.counts);
  readonly releaseAssociations = new ReadCache<any>("releaseAssociations", this.counts);
  readonly releaseFiles = new ReadCache<any>("releaseFiles", this.counts);
  readonly releaseHistoryCache = new ReadCache<any>("releaseHistory", this.counts);
  readonly carriedPulls = new ReadCache<any>("carriedPulls", this.counts);

  async pullComments(pr: number, options: GhCallOptions = {}): Promise<FrozenValue<any[]>> {
    return await this.comments.get(String(pr), () => readPullComments(pr, options));
  }

  async pullReviews(pr: number): Promise<FrozenValue<any[]>> {
    return await this.reviews.get(String(pr), () => readPullReviews(pr));
  }

  async compare(base: string, head: string): Promise<FrozenValue<any>> {
    const key = `${base}...${head}`;
    const stored = await this.compares.get(key, () => readComparePages(base, head));
    if (stored && typeof stored === "object" && !Array.isArray(stored) &&
        (stored as any).commitsTruncated === true) {
      this.counts.record("compareCommits", "truncated");
    }
    return stored;
  }

  async packageJson(ref: string): Promise<FrozenValue<any>> {
    return await this.packages.get(ref, () => readPackageJsonStrict(ref));
  }

  async run(id: string): Promise<FrozenValue<any>> {
    return await this.runs.get(id, () => readRunStrict(id));
  }

  async runJobs(id: string): Promise<FrozenValue<any>> {
    return await this.runJobsCache.get(id, async () => {
      const runStored = await this.run(id);
      if (isAbsent(runStored)) return { status: "absent" };
      const run = frozenEvidence(runStored);
      if (!run || !Number.isSafeInteger(run.run_attempt)) {
        throw new RecorderError(`actions/runs/${id}`, "run has no numeric run_attempt");
      }
      const path = `actions/runs/${id}/attempts/${run.run_attempt}/jobs`;
      const result = await readObjectArrayPages<any>(path, page => page?.jobs);
      if (result.status !== "complete") return result;
      return {
        status: "complete" as const,
        value: result.value.map(job => ({
          name: job.name,
          run_id: job.run_id,
          run_attempt: job.run_attempt,
          head_sha: job.head_sha,
          status: job.status,
          conclusion: job.conclusion,
        })),
      };
    });
  }

  async releasePull(number: number): Promise<FrozenValue<any>> {
    const key = String(number);
    return await this.releasePulls.get(key, async () => {
      const metadata = await ghRead<any>(`pulls/${number}`);
      if (metadata.status === "absent") return metadata;
      const pull = metadata.value;
      if (!pull?.head || !pull?.base || typeof pull.commits !== "number" || typeof pull.changed_files !== "number") {
        throw new RecorderError(`pulls/${number}`, "returned no head, base, commits and changed_files");
      }
      const commits = await readPullCommits(number, pull.commits);
      if (commits.status === "absent") return commits;
      const comments = await this.pullComments(number);
      if (isAbsent(comments)) throw new RecorderError(`issues/${number}/comments`, "returned absent");
      const files = await readPullFiles(number, pull.changed_files);
      if (files.status === "absent") return files;
      const truncated = commits.status === "truncated" || files.status === "truncated";
      const value = {
        pull: normalizeReleasePull(pull),
        commits: commits.value,
        comments: frozenEvidence(comments) ?? [],
        files: files.value.filter((file: any) => typeof file?.filename === "string").map(normalizeFile),
      };
      return truncated ? { status: "truncated" as const, value } : { status: "complete" as const, value };
    });
  }

  async associations(sha: string): Promise<FrozenValue<any>> {
    return await this.releaseAssociations.get(sha, async () => {
      const result = await readArrayPages<any>(`commits/${sha}/pulls`);
      if (result.status !== "complete") return result;
      return { status: "complete" as const, value: result.value.map(normalizeReleasePull) };
    });
  }

  async releaseFilesFor(sha: string): Promise<FrozenValue<any>> {
    return await this.releaseFiles.get(sha, () => readReleaseFiles(sha));
  }

  async releaseHistory(base: string, head: string): Promise<FrozenValue<any>> {
    const key = `${base}...${head}`;
    return await this.releaseHistoryCache.get(key, async () => {
      const result = await readComparePages(base, head);
      if (result.status === "absent") return result;
      if (result.status !== "complete" || result.value.commitsTruncated) {
        return { status: "truncated" as const, value: result.status === "complete" ? result.value.commits : [] };
      }
      const value = result.value;
      if (value.commits.length !== value.total_commits ||
          !value.commits.some(commit => commit.sha === head) ||
          new Set(value.commits.map(commit => commit.sha)).size !== value.commits.length ||
          value.commits.some(commit => !/^[0-9a-f]{40}$/.test(commit.sha) || typeof commit.commit?.message !== "string")) {
        throw new RecorderError(`compare/${key}`, "release history is incomplete or mismatched");
      }
      return { status: "complete" as const, value: value.commits };
    });
  }

  async carriedPull(number: number): Promise<FrozenValue<any>> {
    const key = String(number);
    return await this.carriedPulls.get(key, async () => {
      const metadata = await ghRead<any>(`pulls/${number}`);
      if (metadata.status === "absent") return metadata;
      const pull = metadata.value;
      if (!pull?.head || typeof pull.commits !== "number" || typeof pull.changed_files !== "number") {
        throw new RecorderError(`pulls/${number}`, "returned no head, commits and changed_files");
      }
      const commits = await readPullCommits(number, pull.commits);
      if (commits.status === "absent") return commits;
      const comments = await this.pullComments(number);
      if (isAbsent(comments)) throw new RecorderError(`issues/${number}/comments`, "returned absent");
      const files = await readPullFiles(number, pull.changed_files);
      if (files.status === "absent") return files;
      const lists = changedFileLists(files.value);
      const truncated = commits.status === "truncated" || files.status === "truncated";
      const value = {
        pull: normalizeCarriedPull(pull),
        commits: commits.value.map(commit => ({ sha: commit.sha })),
        comments: frozenEvidence(comments) ?? [],
        files: files.value.filter((file: any) => typeof file?.filename === "string").map(normalizeFile),
        changedFiles: lists.changedFiles,
        ...(lists.removedFiles.length ? { removedFiles: lists.removedFiles } : {}),
      };
      return truncated ? { status: "truncated" as const, value } : { status: "complete" as const, value };
    });
  }
}

function issueCommentId(url: unknown): number | null {
  if (typeof url !== "string") return null;
  const match = /#issuecomment-(\d+)$/.exec(url);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) ? id : null;
}

/** Join REST comment ids with the minimized flags from `gh pr view`; ids must match. */
export function joinCommentFlags(comments: any[], viewComments: any[], label: string): any[] {
  const flagById = new Map<number, boolean>();
  for (const viewComment of viewComments) {
    const id = issueCommentId(viewComment?.url);
    if (id === null) {
      throw new RecorderError(label, `comment url does not end in an issue comment id: ${JSON.stringify(viewComment?.url)}`);
    }
    if (flagById.has(id)) throw new RecorderError(label, `duplicate gh pr view comment id ${id}`);
    flagById.set(id, viewComment?.isMinimized === true);
  }
  const restIds = new Set<number>();
  const joined = comments.map(comment => {
    const id = Number(comment?.id);
    if (!Number.isSafeInteger(id)) throw new RecorderError(label, "REST comment has no numeric id");
    if (restIds.has(id)) throw new RecorderError(label, `duplicate REST comment id ${id}`);
    restIds.add(id);
    if (!flagById.has(id)) throw new RecorderError(label, `comment ${id} is missing from gh pr view`);
    const normalized = normalizeComment(comment);
    return flagById.get(id) ? { ...normalized, isMinimized: true } : normalized;
  });
  if (flagById.size !== restIds.size) {
    const extra = [...flagById.keys()].filter(id => !restIds.has(id));
    throw new RecorderError(label, `comment ids differ; gh pr view only: ${extra.join(", ")}`);
  }
  return joined;
}

async function readPullComments(pr: number, options: GhCallOptions = {}): Promise<ReadResult<any[]>> {
  const path = `issues/${pr}/comments`;
  const rest = await readArrayPages<any>(path);
  if (rest.status !== "complete") return rest;
  const label = `pr view PR #${pr}`;
  const stdout = await runGh(["pr", "view", String(pr), "--repo", repository, "--json", "comments,reviews"], label, options);
  let payload: { comments?: unknown };
  try {
    payload = JSON.parse(stdout) as { comments?: unknown };
  } catch {
    throw new RecorderError(label, "returned invalid JSON");
  }
  if (!Array.isArray(payload?.comments)) throw new RecorderError(label, "returned no comments array");
  return { status: "complete", value: joinCommentFlags(rest.value, payload.comments, label) };
}

async function readPullReviews(pr: number): Promise<ReadResult<any[]>> {
  const path = `pulls/${pr}/reviews`;
  const rest = await readArrayPages<any>(path);
  if (rest.status !== "complete") return rest;
  return {
    status: "complete",
    value: rest.value.map(review => ({ ...normalizeReview(review), isMinimized: ABSENT })),
  };
}

async function readPackageJsonStrict(ref: string): Promise<ReadResult<any>> {
  const path = `contents/package.json?ref=${ref}`;
  const result = await ghRead<string>(path, { accept: "application/vnd.github.raw+json", raw: true });
  if (result.status === "absent") return result;
  let value: any;
  try {
    value = JSON.parse(result.value);
  } catch {
    throw new RecorderError(path, "returned invalid JSON");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new RecorderError(path, "did not return a JSON object");
  }
  return { status: "complete", value };
}

async function readRunStrict(id: string): Promise<ReadResult<any>> {
  const path = `actions/runs/${id}`;
  const result = await ghRead<any>(path);
  if (result.status === "absent") return result;
  const run = result.value;
  if (!run || typeof run !== "object") throw new RecorderError(path, "did not return an object");
  return {
    status: "complete",
    value: {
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
    },
  };
}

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
  const labels = Array.isArray(pull?.labels) ? pull.labels.map((label: any) => label?.name) : [];
  if (!labels.includes("release")) return;
  const asList = (value: unknown): unknown[] => {
    if (Array.isArray(value)) return value;
    if (isTruncatedFrozen(value)) {
      const inner = (value as FrozenTruncated<unknown>).value;
      if (Array.isArray(inner)) return inner;
      if (inner && typeof inner === "object" && Array.isArray((inner as any).commits)) return (inner as any).commits;
    }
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
    throw new RecorderError(`release #${number}`, "has every list empty");
  }
}

export function formatCaptureNote(input: {
  capturedAt: string;
  oldArchiveSha256: string;
  oldExpectedSha256: string;
  newArchiveSha256: string;
  newExpectedSha256: string;
  counts: CaptureCounts;
}): string {
  return [
    "# Approval parity capture note",
    "",
    `Captured at ${input.capturedAt}.`,
    "",
    "## sha256 sums",
    "",
    `- old merged-prs.json.gz: ${input.oldArchiveSha256}`,
    `- old merged-prs-expected.json: ${input.oldExpectedSha256}`,
    `- new merged-prs.json.gz: ${input.newArchiveSha256}`,
    `- new merged-prs-expected.json: ${input.newExpectedSha256}`,
    "",
    "## Read counts per field (complete, absent, truncated)",
    "",
    ...input.counts.summaryLines().map(line => `- ${line}`),
    "",
  ].join("\n");
}

async function freezeEntry(number: number, recorder: Recorder) {
  const pullPath = `pulls/${number}`;
  const rawPullResult = await ghRead<any>(pullPath);
  if (rawPullResult.status === "absent") throw new RecorderError(pullPath, "returned 404/410 for a frozen entry");
  const rawPull = rawPullResult.value;
  if (!rawPull || typeof rawPull !== "object" || typeof rawPull.commits !== "number" ||
      typeof rawPull.changed_files !== "number") {
    throw new RecorderError(pullPath, "returned no commits and changed_files counts");
  }
  recorder.counts.record("pull", "complete");
  const pull = normalizePull(rawPull);

  const commentsStored = await recorder.pullComments(number);
  if (isAbsent(commentsStored)) throw new RecorderError(`issues/${number}/comments`, "returned absent");
  const reviewsStored = await recorder.pullReviews(number);
  if (isAbsent(reviewsStored)) throw new RecorderError(`pulls/${number}/reviews`, "returned absent");
  const storedReviews = frozenEvidence(reviewsStored) ?? [];
  const commitsResult = await readPullCommits(number, rawPull.commits);
  if (commitsResult.status === "absent") throw new RecorderError(`pulls/${number}/commits`, "returned 404/410 for required pull commits");
  const filesResult = await readPullFiles(number, rawPull.changed_files);
  if (filesResult.status === "absent") throw new RecorderError(`pulls/${number}/files`, "returned 404/410 for required pull files");
  recorder.counts.record("commits", commitsResult.status);
  recorder.counts.record("files", filesResult.status);
  const lists = changedFileLists(filesResult.value);
  const entryTruncated = commitsResult.status === "truncated" || filesResult.status === "truncated";

  const local: {
    compares: Record<string, FrozenValue<any>>;
    packages: Record<string, FrozenValue<any>>;
    runs: Record<string, FrozenValue<any>>;
    runJobs: Record<string, FrozenValue<any>>;
    releasePulls: Record<string, FrozenValue<any>>;
    releaseAssociations: Record<string, FrozenValue<any>>;
    releaseFiles: Record<string, FrozenValue<any>>;
    releaseHistory: Record<string, FrozenValue<any>>;
    carriedPulls: Record<string, FrozenValue<any>>;
  } = {
    compares: {}, packages: {}, runs: {}, runJobs: {}, releasePulls: {},
    releaseAssociations: {}, releaseFiles: {}, releaseHistory: {}, carriedPulls: {},
  };

  const guard = new CaptureErrorGuard();
  const guarded = <T>(read: () => Promise<T>): Promise<T> => guard.wrap(read);
  const input: EvidenceInput = {
    rules,
    head: pull.head.sha,
    pull,
    branchTip: pull.base.sha,
    changedFiles: lists.changedFiles,
    ...(lists.removedFiles.length ? { removedFiles: lists.removedFiles } : {}),
    commits: commitsResult.value,
    comments: frozenEvidence(commentsStored) ?? [],
    reviews: stripAbsentReviewFlags(storedReviews),
    compare: async (base, head) => guarded(async () => {
      const key = `${base}...${head}`;
      const stored = await recorder.compare(base, head);
      local.compares[key] = stored;
      return frozenEvidence(stored);
    }),
    run: async id => guarded(async () => {
      const stored = await recorder.run(id);
      local.runs[id] = stored;
      return frozenEvidence(stored);
    }),
    runJobs: async id => guarded(async () => {
      const stored = await recorder.runJobs(id);
      local.runJobs[id] = stored;
      return frozenEvidence(stored);
    }),
    readPackageJson: async ref => guarded(async () => {
      const stored = await recorder.packageJson(ref);
      local.packages[ref] = stored;
      return frozenEvidence(stored);
    }),
    readReleasePull: async sourceNumber => guarded(async () => {
      const key = String(sourceNumber);
      const stored = await recorder.releasePull(sourceNumber);
      local.releasePulls[key] = stored;
      return frozenEvidence(stored);
    }),
    readReleaseAssociations: async sha => guarded(async () => {
      const stored = await recorder.associations(sha);
      local.releaseAssociations[sha] = stored;
      return frozenEvidence(stored);
    }),
    readReleaseFiles: async sha => guarded(async () => {
      const stored = await recorder.releaseFilesFor(sha);
      local.releaseFiles[sha] = stored;
      return frozenEvidence(stored);
    }),
    readReleaseHistory: async (base, head) => guarded(async () => {
      const key = `${base}...${head}`;
      const stored = await recorder.releaseHistory(base, head);
      local.releaseHistory[key] = stored;
      return frozenEvidence(stored);
    }),
    readCarriedPull: async carriedNumber => guarded(async () => {
      const key = String(carriedNumber);
      const stored = await recorder.carriedPull(carriedNumber);
      local.carriedPulls[key] = stored;
      return frozenEvidence(stored);
    }),
  };
  await verifyEvidence(input);
  guard.throwIfFailed();
  for (const key of Object.keys(local.releasePulls)) {
    if (!(key in local.carriedPulls)) local.carriedPulls[key] = await recorder.carriedPull(Number(key));
    const unwrap = (value: FrozenValue<any>): any => {
      if (isAbsent(value)) return null;
      if (isTruncatedFrozen(value)) return value.value;
      return value;
    };
    const source = unwrap(local.releasePulls[key]);
    const carried = unwrap(local.carriedPulls[key]);
    const sourceHead = source?.pull?.head?.sha;
    const carriedHead = carried?.pull?.head?.sha;
    if (sourceHead && carriedHead !== sourceHead) {
      throw new RecorderError(`carriedPulls #${key}`, `head ${carriedHead ?? "missing"} does not match release source head ${sourceHead}`);
    }
  }
  assertReleaseListsNotEmpty(number, pull, {
    releaseFiles: local.releaseFiles,
    releaseAssociations: local.releaseAssociations,
    releasePulls: local.releasePulls,
    releaseHistory: local.releaseHistory,
    carriedPulls: local.carriedPulls,
  });
  return clean({
    number,
    pull,
    comments: frozenEvidence(commentsStored) ?? [],
    reviews: storedReviews,
    commits: commitsResult.value,
    changedFiles: lists.changedFiles,
    ...(lists.removedFiles.length ? { removedFiles: lists.removedFiles } : {}),
    ...(entryTruncated ? { truncated: true } : {}),
    compares: local.compares,
    packages: local.packages,
    runs: local.runs,
    runJobs: local.runJobs,
    releasePulls: local.releasePulls,
    releaseAssociations: local.releaseAssociations,
    releaseFiles: local.releaseFiles,
    releaseHistory: local.releaseHistory,
    carriedPulls: local.carriedPulls,
  }) as any;
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function gitHeadSha(relativePath: string): string {
  try {
    const bytes = execFileSync("git", ["-C", root, "show", `HEAD:${relativePath}`], {
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024,
    });
    return createHash("sha256").update(bytes).digest("hex");
  } catch {
    return "unavailable";
  }
}

function ensureBaselineCommit(baselineRef: string): void {
  const hasCommit = (): boolean => {
    try {
      execFileSync("git", ["-C", root, "cat-file", "-e", `${baselineRef}^{commit}`], { stdio: "pipe" });
      return true;
    } catch {
      return false;
    }
  };
  if (hasCommit()) return;
  try {
    execFileSync("git", ["-C", root, "fetch", "origin", BASELINE_BRANCH], { stdio: "pipe" });
  } catch {
    // fall through to the clear error below
  }
  if (hasCommit()) return;
  throw new RecorderError(`baseline ${baselineRef}`, `commit is not available; fetch ${BASELINE_BRANCH} (or another origin branch containing it)`);
}

function regenerateBaseline(archivePath = fixturePath, baselineRef = BASELINE_COMMIT, expectedOut = expectedPath) {
  ensureBaselineCommit(baselineRef);
  const baselineRoot = mkdtempSync(join(tmpdir(), "approval-rules-baseline-"));
  try {
    execFileSync("git", ["-C", root, "worktree", "add", "--detach", baselineRoot, baselineRef], { stdio: "pipe" });
    const runner = join(baselineRoot, "baseline-runner.ts");
    const rulesPath = join(root, ".github/merge-evidence-rules.json");
    const replayPath = join(root, "test/scripts/fixtures/approval-rules/replay.ts");
    writeFileSync(runner, `import { readFileSync, writeFileSync } from "node:fs";
import { verifyEvidence } from "./scripts/merge-evidence";
import { replayInput } from ${JSON.stringify(replayPath)};
const rules = JSON.parse(readFileSync(${JSON.stringify(rulesPath)}, "utf8"));
const frozen = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(readFileSync(${JSON.stringify(archivePath)}))));
const results = [];
for (const entry of frozen.entries) results.push({ number: entry.number, result: await verifyEvidence(replayInput(entry, rules)) });
writeFileSync(${JSON.stringify(expectedOut)}, JSON.stringify({ format: "approval-rules-baseline-v1", results }, null, 1) + "\\n");
console.log("baseline results", results.length);
`);
    execFileSync("bun", [runner], { cwd: baselineRoot, stdio: "inherit" });
  } finally {
    try { execFileSync("git", ["-C", root, "worktree", "remove", "--force", baselineRoot], { stdio: "pipe" }); }
    catch { rmSync(baselineRoot, { recursive: true, force: true }); }
  }
}

function classifyFrozen(value: unknown): ReadStatus {
  if (value === ABSENT || value === null || value === undefined) return "absent";
  if (isTruncatedFrozen(value)) return "truncated";
  return "complete";
}

export function countsFromArchive(frozen: { entries?: any[] }): CaptureCounts {
  const counts = new CaptureCounts();
  const entries = Array.isArray(frozen?.entries) ? frozen.entries : [];
  const mapFields = [
    "compares", "packages", "runs", "runJobs", "releasePulls",
    "releaseAssociations", "releaseFiles", "releaseHistory", "carriedPulls",
  ];
  const unique = new Map<string, Map<string, unknown>>();
  for (const entry of entries) {
    counts.record("pull", classifyFrozen(entry?.pull));
    counts.record("comments", classifyFrozen(entry?.comments));
    counts.record("reviews", classifyFrozen(entry?.reviews));
    const truncated = entry?.truncated === true;
    counts.record("commits", truncated ? "truncated" : "complete");
    counts.record("files", truncated ? "truncated" : "complete");
    for (const field of mapFields) {
      const map = entry?.[field];
      if (!map || typeof map !== "object") continue;
      let seen = unique.get(field);
      if (!seen) {
        seen = new Map();
        unique.set(field, seen);
      }
      for (const [key, value] of Object.entries(map)) {
        if (!seen.has(key)) seen.set(key, value);
      }
    }
  }
  for (const [field, seen] of unique) {
    for (const value of seen.values()) {
      counts.record(field, classifyFrozen(value));
      if (field === "compares") {
        const inner = isTruncatedFrozen(value) ? (value as FrozenTruncated<any>).value : value;
        if (inner && typeof inner === "object" && (inner as any).commitsTruncated === true) {
          counts.record("compareCommits", "truncated");
        }
      }
    }
  }
  return counts;
}

export interface FreezeArgs {
  archive: string | null;
  baselineRef: string;
}

export function parseFreezeArgs(args: string[]): FreezeArgs {
  let archive: string | null = null;
  let baselineRef = BASELINE_COMMIT;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "--archive" || arg === "--existing-archive" || arg === "--from-archive") {
      const value = args[++index];
      if (!value) throw new RecorderError(arg, "requires an archive path");
      archive = value;
    } else if (arg === "--baseline") {
      const value = args[++index];
      if (!value) throw new RecorderError(arg, "requires a git commit or ref");
      baselineRef = value;
    } else {
      throw new RecorderError(arg, "unknown argument");
    }
  }
  return { archive, baselineRef };
}

export async function rebuildFromExistingArchive(options: {
  archivePath: string;
  baselineRef?: string;
  expectedPath?: string;
  notePath?: string;
  capturedAt?: string;
  oldArchiveSha256?: string;
  oldExpectedSha256?: string;
  baselineRunner?: (archivePath: string, baselineRef: string, expectedOut: string) => void;
}): Promise<{ expectedPath: string; notePath: string; counts: CaptureCounts }> {
  const archivePath = resolve(options.archivePath);
  const expectedOut = resolve(options.expectedPath ?? expectedPath);
  const noteOut = resolve(options.notePath ?? notePath);
  const baselineRef = options.baselineRef ?? BASELINE_COMMIT;
  const frozen = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(readFileSync(archivePath)))) as { format?: string; entries?: any[] };
  if (frozen?.format !== "approval-rules-frozen-prs-v1" || !Array.isArray(frozen.entries)) {
    throw new RecorderError(archivePath, "archive is not approval-rules-frozen-prs-v1");
  }
  const counts = countsFromArchive(frozen);
  const baselineRunner = options.baselineRunner ?? regenerateBaseline;
  baselineRunner(archivePath, baselineRef, expectedOut);
  const note = formatCaptureNote({
    capturedAt: options.capturedAt ?? new Date().toISOString(),
    oldArchiveSha256: options.oldArchiveSha256 ?? gitHeadSha("test/scripts/fixtures/approval-rules/merged-prs.json.gz"),
    oldExpectedSha256: options.oldExpectedSha256 ?? gitHeadSha("test/scripts/fixtures/approval-rules/merged-prs-expected.json"),
    newArchiveSha256: sha256File(archivePath),
    newExpectedSha256: sha256File(expectedOut),
    counts,
  });
  writeFileSync(noteOut, note);
  return { expectedPath: expectedOut, notePath: noteOut, counts };
}

async function main(args = process.argv.slice(2)) {
  const parsed = parseFreezeArgs(args);
  if (parsed.archive) {
    const result = await rebuildFromExistingArchive({ archivePath: parsed.archive, baselineRef: parsed.baselineRef });
    console.log(`rebuilt baseline ${result.expectedPath} and wrote ${result.notePath}`);
    console.log(result.counts.summaryLines().join("\n"));
    return;
  }
  const oldArchiveSha256 = sha256File(fixturePath);
  const oldExpectedSha256 = sha256File(expectedPath);
  const previous = JSON.parse(new TextDecoder().decode(Bun.gunzipSync(readFileSync(fixturePath)))) as { entries: { number: number }[] };
  const numbers = previous.entries.map(entry => entry.number);
  const recorder = new Recorder();
  const entries: any[] = [];
  for (const [index, number] of numbers.entries()) {
    entries.push(await freezeEntry(number, recorder));
    if ((index + 1) % 10 === 0) console.log(`frozen ${index + 1}/${numbers.length}`);
  }
  const frozen = { format: "approval-rules-frozen-prs-v1", entries };
  const text = JSON.stringify(frozen, null, 1) + "\n";
  writeFileSync(fixturePath, Bun.gzipSync(text));
  console.log(`wrote ${fixturePath} (${entries.length} pull requests)`);
  regenerateBaseline(fixturePath, parsed.baselineRef, expectedPath);
  const note = formatCaptureNote({
    capturedAt: new Date().toISOString(),
    oldArchiveSha256,
    oldExpectedSha256,
    newArchiveSha256: sha256File(fixturePath),
    newExpectedSha256: sha256File(expectedPath),
    counts: recorder.counts,
  });
  writeFileSync(notePath, note);
  console.log(note);
  execFileSync("bun", ["test", "test/scripts/approval-rules.test.ts"], { cwd: root, stdio: "inherit" });
}

if (import.meta.main) await main();
