#!/usr/bin/env bun
// scripts/release/release-check.ts
//
// Read-only release preflight done by hand beside the release gate. It reads
// GitHub only, prints one line per condition (`ok`, `NOT OK` or `UNKNOWN` with
// the evidence), and exits 0 only when every condition is `ok`. It decides
// nothing and publishes nothing: failed reads, missing runs and lists cut off
// by a page limit are `UNKNOWN`, never `ok`. `--summary` (or `--dry-run`) adds
// the final line `N ok, N not ok, N unknown` and changes nothing else.
//
//   bun scripts/release/release-check.ts --pr <n> --head <full sha> --ci-run <id> [--summary]
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  PR_COMMITS_CAP,
  PR_FILES_CAP,
  labOf,
  packageScripts,
  parseGateLog,
  signatureEvents,
  trustedAuthor,
  verifyParsedGateLogCoverage,
  isVerifiedReleaseBotCommit,
  type Comment,
  type Commit,
  type CompareInfo,
  type GateLogRow,
  type GuardJob,
  type MergeEvidenceRules,
  type Pull,
  type ReleaseCommitFile,
  type ReleasePullSource,
  type ReleaseSourceEvidence,
  type Review,
  type RunInfo,
} from "../approval-rules";
import { checkRequiredJobs, readCommitAgentTrailer, type JobSummary } from "../main-ci-proof";
import { expectedCoverageJobs, releaseSourceLabs, type ReleaseSourceInput } from "../merge-evidence";
import { MissingSelectionContextError } from "../ci-checks";
import { classifyReleasePr, isPackageJsonVersionOnly, parseSemver } from "../release-scope";
import { apiSurfaceChanges } from "../api-surface";
import { releaseNotes } from "../release-notes";
import { internalIdRefs } from "../internal-ids";
import { publicNameRefs } from "../public-names";

const SHA_RE = /^[0-9a-f]{40}$/;
const CI_WORKFLOW_NAME = "CI";
const CI_WORKFLOW_PATH = ".github/workflows/ci.yml";
const DEFAULT_REPOSITORY = "floor/material";
const FULL_CI_NA_RE = /^n\/a:\s*covered by Full CI (\d{8,})$/;
const HOST_NAME_RE = /\b(?:host|container)-\d+\b|\b[a-z0-9][a-z0-9.-]*\.(?:internal|local)\b/gi;

const COMMENTS_QUERY = `
query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      comments(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          databaseId
          author { login }
          authorAssociation
          createdAt
          body
          isMinimized
        }
      }
    }
  }
}`;

const REVIEWS_QUERY = `
query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviews(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          databaseId
          author { login }
          authorAssociation
          submittedAt
          body
          state
          isMinimized
          commit { oid }
        }
      }
    }
  }
}`;

interface GraphqlPageInfo {
  hasNextPage?: boolean;
  endCursor?: string | null;
}

interface GraphqlCommentNode {
  databaseId?: number;
  author?: { login?: string } | null;
  authorAssociation?: string;
  createdAt?: string;
  body?: string | null;
  isMinimized?: boolean;
}

interface GraphqlReviewNode {
  databaseId?: number;
  author?: { login?: string } | null;
  authorAssociation?: string;
  submittedAt?: string;
  body?: string | null;
  state?: string;
  isMinimized?: boolean;
  commit?: { oid?: string } | null;
}

export class GithubReadError extends Error {
  constructor(
    public readonly path: string,
    public readonly status: number | null,
    message: string,
  ) {
    super(message);
    this.name = "GithubReadError";
  }
}

export interface GraphqlResponse<T> {
  data?: T;
  errors?: { message?: string }[];
}

export interface GithubReader {
  get<T>(path: string): Promise<T>;
  graphql<T>(query: string, variables: Record<string, unknown>): Promise<GraphqlResponse<T>>;
}

export interface ReleaseCheckInput {
  repository?: string;
  pr: number;
  head: string;
  ciRun: string;
  teamLogins?: readonly string[];
  rules?: MergeEvidenceRules;
  root?: string;
}

export type CheckStatus = "ok" | "NOT OK" | "UNKNOWN";

export interface ReleaseCheckCondition {
  number: number;
  status: CheckStatus;
  evidence: string;
}

export interface ReleaseCheckResult {
  ok: boolean;
  conditions: ReleaseCheckCondition[];
}

interface StatusEntry {
  id?: number;
  context?: string;
  state?: string;
  description?: string | null;
  created_at?: string;
  updated_at?: string;
}

interface RestFile {
  filename?: string;
  previous_filename?: string;
  status?: string;
}

interface RestStatusPull extends Pull {
  mergeable?: boolean | null;
  mergeable_state?: string;
  changed_files?: number;
}

interface ContentsFile {
  encoding?: string;
  content?: string;
}

interface Paged<T> {
  items: T[];
  truncated: boolean;
  pages: number;
}

const enum ConditionNumber {
  OpenMergeable = 1,
  UpToDate = 2,
  FullCiRun = 3,
  GateLog = 4,
  MergeEvidenceStatus = 5,
  Reviewers = 6,
  Authors = 7,
  VersionAndApi = 8,
  HoldLabel = 9,
  MainInNext = 10,
  PublicText = 11,
}

const condition = (number: ConditionNumber, status: CheckStatus, evidence: string): ReleaseCheckCondition => ({
  number, status, evidence,
});

const errorText = (error: unknown): string => error instanceof Error ? error.message : String(error);

function makeReader(reader: GithubReader) {
  const cache = new Map<string, Promise<unknown>>();
  return <T>(path: string): Promise<T> => {
    let pending = cache.get(path);
    if (!pending) {
      pending = reader.get<T>(path);
      cache.set(path, pending);
    }
    return pending as Promise<T>;
  };
}

async function readRefSha(
  read: <T>(path: string) => Promise<T>,
  api: (path: string) => string,
  branch: string,
): Promise<string> {
  const path = api(`git/ref/heads/${branch}`);
  const ref = await read<{ ref?: string; object?: { sha?: string } }>(path);
  const sha = ref?.object?.sha;
  if (!ref || ref.ref !== `refs/heads/${branch}` || typeof sha !== "string" || !SHA_RE.test(sha)) {
    throw new GithubReadError(path, null, `branch ${branch} ref returned no valid SHA`);
  }
  return sha;
}

async function readPages<T>(
  read: <U>(path: string) => Promise<U>,
  path: string,
  options: { perPage?: number; maxPages: number; cap: number },
): Promise<Paged<T>> {
  const perPage = options.perPage ?? 100;
  const items: T[] = [];
  for (let page = 1; page <= options.maxPages; page++) {
    const batch = await read<T[]>(`${path}?per_page=${perPage}&page=${page}`);
    if (!Array.isArray(batch)) throw new GithubReadError(path, null, `${path} did not return a JSON array`);
    items.push(...batch);
    if (items.length >= options.cap) return { items, truncated: true, pages: page };
    if (batch.length < perPage) return { items, truncated: false, pages: page };
  }
  return { items, truncated: true, pages: options.maxPages };
}

async function readCommentsGraphQL(
  graphql: <T>(query: string, variables: Record<string, unknown>) => Promise<GraphqlResponse<T>>,
  repository: string,
  pr: number,
): Promise<Paged<Comment>> {
  const [owner, name] = repository.split("/");
  if (!owner || !name) throw new GithubReadError(`graphql comments PR #${pr}`, null, `invalid repository ${repository}`);
  const items: Comment[] = [];
  let after: string | null = null;
  for (let page = 1; page <= 30; page++) {
    const variables: Record<string, unknown> = { owner, name, number: pr };
    if (after !== null) variables.after = after;
    const payload = await graphql<{
      repository?: { pullRequest?: { comments?: { pageInfo?: GraphqlPageInfo; nodes?: GraphqlCommentNode[] | null } } };
    }>(COMMENTS_QUERY, variables);
    if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
      throw new GithubReadError(`graphql comments PR #${pr}`, null, `graphql comments PR #${pr} failed: ${payload.errors.map(error => error.message ?? "error").join("; ")}`);
    }
    const connection = payload?.data?.repository?.pullRequest?.comments;
    if (!connection || !Array.isArray(connection.nodes)) {
      throw new GithubReadError(`graphql comments PR #${pr}`, null, `graphql comments PR #${pr} page ${page} returned no comments connection`);
    }
    for (const node of connection.nodes) {
      items.push({
        id: node.databaseId,
        user: node.author ? { login: node.author.login } : undefined,
        author_association: node.authorAssociation,
        created_at: node.createdAt ?? "",
        body: node.body ?? null,
        isMinimized: Boolean(node.isMinimized),
      });
    }
    if (!connection.pageInfo?.hasNextPage) return { items, truncated: false, pages: page };
    if (items.length >= 3000 || page === 30) return { items, truncated: true, pages: page };
    after = connection.pageInfo.endCursor ?? null;
    if (after === null) throw new GithubReadError(`graphql comments PR #${pr}`, null, `graphql comments PR #${pr} page ${page} is missing endCursor`);
  }
  return { items, truncated: true, pages: 30 };
}

async function readReviewsGraphQL(
  graphql: <T>(query: string, variables: Record<string, unknown>) => Promise<GraphqlResponse<T>>,
  repository: string,
  pr: number,
): Promise<Paged<Review>> {
  const [owner, name] = repository.split("/");
  if (!owner || !name) throw new GithubReadError(`graphql reviews PR #${pr}`, null, `invalid repository ${repository}`);
  const items: Review[] = [];
  let after: string | null = null;
  for (let page = 1; page <= 30; page++) {
    const variables: Record<string, unknown> = { owner, name, number: pr };
    if (after !== null) variables.after = after;
    const payload = await graphql<{
      repository?: { pullRequest?: { reviews?: { pageInfo?: GraphqlPageInfo; nodes?: GraphqlReviewNode[] | null } } };
    }>(REVIEWS_QUERY, variables);
    if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
      throw new GithubReadError(`graphql reviews PR #${pr}`, null, `graphql reviews PR #${pr} failed: ${payload.errors.map(error => error.message ?? "error").join("; ")}`);
    }
    const connection = payload?.data?.repository?.pullRequest?.reviews;
    if (!connection || !Array.isArray(connection.nodes)) {
      throw new GithubReadError(`graphql reviews PR #${pr}`, null, `graphql reviews PR #${pr} page ${page} returned no reviews connection`);
    }
    for (const node of connection.nodes) {
      items.push({
        id: node.databaseId,
        user: node.author ? { login: node.author.login } : undefined,
        author_association: node.authorAssociation,
        body: node.body ?? null,
        state: node.state ?? "",
        commit_id: node.commit?.oid,
        submitted_at: node.submittedAt ?? "",
        isMinimized: Boolean(node.isMinimized),
      });
    }
    if (!connection.pageInfo?.hasNextPage) return { items, truncated: false, pages: page };
    if (items.length >= 3000 || page === 30) return { items, truncated: true, pages: page };
    after = connection.pageInfo.endCursor ?? null;
    if (after === null) throw new GithubReadError(`graphql reviews PR #${pr}`, null, `graphql reviews PR #${pr} page ${page} is missing endCursor`);
  }
  return { items, truncated: true, pages: 30 };
}

async function readRunJobs(
  read: <T>(path: string) => Promise<T>,
  api: (path: string) => string,
  ciRun: string,
): Promise<{ jobs: JobSummary[]; truncated: boolean }> {
  const jobs: JobSummary[] = [];
  let total: number | undefined;
  for (let page = 1; page <= 20; page++) {
    const path = api(`actions/runs/${ciRun}/jobs?per_page=100&page=${page}`);
    const data = await read<{ total_count?: number; jobs?: { name?: unknown; conclusion?: unknown }[] }>(path);
    if (!data || !Array.isArray(data.jobs)) throw new GithubReadError(path, null, `run ${ciRun} jobs page ${page} returned no jobs array`);
    if (typeof data.total_count === "number" && Number.isSafeInteger(data.total_count)) total = data.total_count;
    for (const job of data.jobs) {
      jobs.push({ name: typeof job.name === "string" ? job.name : "", conclusion: typeof job.conclusion === "string" ? job.conclusion : null });
    }
    if (typeof total === "number" && jobs.length >= total) return { jobs, truncated: false };
    if (data.jobs.length < 100) return { jobs, truncated: false };
    if (jobs.length >= 2000 || page === 20) return { jobs, truncated: true };
  }
  return { jobs, truncated: true };
}

async function readCompareHistory(
  read: <T>(path: string) => Promise<T>,
  api: (path: string) => string,
  base: string,
  head: string,
): Promise<Commit[] | null> {
  const commits: Commit[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  for (let page = 1; page <= 30; page++) {
    const path = api(`compare/${base}...${head}?per_page=100&page=${page}`);
    let data: (CompareInfo & { commits?: Commit[] }) | null;
    try {
      data = await read<CompareInfo & { commits?: Commit[] }>(path);
    } catch {
      return null;
    }
    if (!data || typeof data.total_commits !== "number" || !Number.isSafeInteger(data.total_commits) || !Array.isArray(data.commits)) return null;
    if (total !== undefined && data.total_commits !== total) return null;
    total = data.total_commits;
    for (const commit of data.commits) {
      if (!commit || typeof commit.sha !== "string" || !SHA_RE.test(commit.sha) ||
          typeof commit.commit?.message !== "string" || seen.has(commit.sha)) continue;
      seen.add(commit.sha);
      commits.push(commit);
    }
    if (total > PR_COMMITS_CAP) return null;
    if (commits.length === total) {
      return commits.some(commit => commit.sha === head) ? commits : null;
    }
    if (data.commits.length < 100 || commits.length > total) return null;
  }
  return null;
}

export async function readCompareHistoryForCheck(
  reader: GithubReader,
  repository: string,
  base: string,
  head: string,
): Promise<Commit[] | null> {
  const read = makeReader(reader);
  const api = (path: string): string => `repos/${repository}/${path}`;
  return await readCompareHistory(read, api, base, head);
}

async function readText(
  read: <T>(path: string) => Promise<T>,
  api: (path: string) => string,
  filePath: string,
  ref: string,
): Promise<string> {
  const path = api(`contents/${filePath.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`);
  const payload = await read<ContentsFile>(path);
  if (!payload || payload.encoding !== "base64" || typeof payload.content !== "string") {
    throw new GithubReadError(path, null, `${filePath} at ${ref.slice(0, 12)} is missing base64 contents`);
  }
  const encoded = payload.content.replace(/\s+/g, "");
  const decoded = Buffer.from(encoded, "base64");
  if (decoded.toString("base64") !== encoded) {
    throw new GithubReadError(path, null, `${filePath} at ${ref.slice(0, 12)} has invalid base64 contents`);
  }
  return decoded.toString("utf8");
}

function addedLines(before: string, after: string): string[] {
  const remaining = new Map<string, number>();
  for (const line of before.split("\n")) remaining.set(line, (remaining.get(line) ?? 0) + 1);
  const added: string[] = [];
  for (const line of after.split("\n")) {
    const count = remaining.get(line) ?? 0;
    if (count > 0) remaining.set(line, count - 1);
    else added.push(line);
  }
  return added;
}

function publicTextFindings(text: string): { kind: string; match: string; line: string }[] {
  const findings: { kind: string; match: string; line: string }[] = [];
  for (const line of text.split("\n")) {
    const matches: { kind: string; match: string }[] = [
      ...publicNameRefs(line).map(match => ({ kind: "private name", match })),
      ...internalIdRefs(line).map(match => ({ kind: "tracker id", match })),
      ...[...(line.matchAll(HOST_NAME_RE) ?? [])].map(match => ({ kind: "host name", match: match[0] })),
    ];
    const seen = new Set<string>();
    for (const { kind, match } of matches) {
      const key = `${kind}\0${match.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({ kind, match, line: line.trim().slice(0, 140) });
    }
  }
  return findings;
}

function summarizeProblems(problems: readonly string[], limit = 6): string {
  if (problems.length === 0) return "none";
  const shown = problems.slice(0, limit).join("; ");
  return problems.length > limit ? `${shown}; and ${problems.length - limit} more` : shown;
}

export async function checkRelease(
  input: ReleaseCheckInput,
  reader: GithubReader,
  rulesOverride?: MergeEvidenceRules,
  rootOverride?: string,
): Promise<ReleaseCheckResult> {
  const repository = input.repository ?? DEFAULT_REPOSITORY;
  const root = rootOverride ?? input.root ?? resolve(import.meta.dir, "../..");
  const rules = rulesOverride ?? input.rules ?? JSON.parse(
    readFileSync(resolve(root, ".github/merge-evidence-rules.json"), "utf8"),
  ) as MergeEvidenceRules;
  const head = input.head;
  const pr = input.pr;
  const ciRun = String(input.ciRun);
  const api = (path: string): string => `repos/${repository}/${path}`;
  const read = makeReader(reader);
  const graphqlCache = new Map<string, Promise<unknown>>();
  const graphql = <T>(query: string, variables: Record<string, unknown>): Promise<GraphqlResponse<T>> => {
    const key = `${query}\0${JSON.stringify(variables)}`;
    let pending = graphqlCache.get(key);
    if (!pending) {
      pending = reader.graphql<T>(query, variables);
      graphqlCache.set(key, pending);
    }
    return pending as Promise<GraphqlResponse<T>>;
  };
  const conditions: ReleaseCheckCondition[] = [];

  let pull: RestStatusPull | null = null;
  let pullError: string | null = null;
  try {
    pull = await read<RestStatusPull>(api(`pulls/${pr}`));
  } catch (error) {
    pullError = errorText(error);
  }

  // (1) open, mergeable, into main, head = the one named
  if (!pull) {
    conditions.push(condition(ConditionNumber.OpenMergeable, "UNKNOWN", `pull #${pr} could not be read: ${pullError}`));
  } else {
    const definite: string[] = [];
    if (pull.state !== "open") definite.push(`state is ${pull.state ?? "missing"}`);
    if (pull.base?.ref !== "main") definite.push(`base is ${pull.base?.ref ?? "missing"}, not main`);
    if (pull.head?.sha !== head) definite.push(`head is ${pull.head?.sha ?? "missing"}, not ${head}`);
    if (definite.length > 0) {
      conditions.push(condition(ConditionNumber.OpenMergeable, "NOT OK", `PR #${pr}: ${definite.join("; ")}`));
    } else if (pull.mergeable === true) {
      conditions.push(condition(
        ConditionNumber.OpenMergeable, "ok",
        `PR #${pr} is open, mergeable (${pull.mergeable_state ?? "state unknown"}), into main at ${pull.base?.sha ?? "missing"}, head ${head}`,
      ));
    } else if (pull.mergeable === false) {
      conditions.push(condition(
        ConditionNumber.OpenMergeable, "NOT OK",
        `PR #${pr} is open into main at ${head}, but mergeable is false (mergeable_state ${pull.mergeable_state ?? "unknown"})`,
      ));
    } else {
      conditions.push(condition(
        ConditionNumber.OpenMergeable, "UNKNOWN",
        `PR #${pr} is open into main at ${head}, but mergeable is ${pull.mergeable === null ? "null" : "missing"} (GitHub has not reported a mergeability answer)`,
      ));
    }
  }

  // (2) 0 behind main
  try {
    const mainSha = await readRefSha(read, api, "main");
    const compare = await read<CompareInfo>(api(`compare/main...${head}`));
    if (typeof compare?.behind_by !== "number" || !Number.isSafeInteger(compare.behind_by)) {
      conditions.push(condition(ConditionNumber.UpToDate, "UNKNOWN", `compare main ${mainSha}...${head} returned no behind_by count`));
    } else if (compare.behind_by > 0) {
      conditions.push(condition(
        ConditionNumber.UpToDate, "NOT OK",
        `head ${head} is ${compare.behind_by} commit(s) behind main ${mainSha} (status ${compare.status ?? "missing"})`,
      ));
    } else if (compare.behind_by === 0 && (compare.status === "ahead" || compare.status === "identical")) {
      conditions.push(condition(
        ConditionNumber.UpToDate, "ok",
        `0 behind main ${mainSha} at head ${head} (status ${compare.status})`,
      ));
    } else {
      conditions.push(condition(
        ConditionNumber.UpToDate, "UNKNOWN",
        `compare main ${mainSha}...${head} returned behind_by ${compare.behind_by} with status ${compare.status ?? "missing"}`,
      ));
    }
  } catch (error) {
    conditions.push(condition(ConditionNumber.UpToDate, "UNKNOWN", `compare main...${head} or main ref could not be read: ${errorText(error)}`));
  }

  // (3) named Full CI run succeeded at that head
  try {
    const run = await read<RunInfo & { run_attempt?: number }>(api(`actions/runs/${ciRun}`));
    if (!run || String(run.id ?? "") !== ciRun) {
      conditions.push(condition(ConditionNumber.FullCiRun, "NOT OK", `run ${ciRun} response has id ${String(run?.id ?? "missing")}`));
    } else {
      const problems: string[] = [];
      if (run.name !== CI_WORKFLOW_NAME) problems.push(`workflow name ${JSON.stringify(run.name ?? "missing")} is not ${CI_WORKFLOW_NAME}`);
      if (run.path !== CI_WORKFLOW_PATH) problems.push(`workflow path ${JSON.stringify(run.path ?? "missing")} is not ${CI_WORKFLOW_PATH}`);
      if (run.head_sha !== head) problems.push(`head_sha is ${run.head_sha ?? "missing"}, not ${head}`);
      if (run.status !== "completed") problems.push(`status is ${run.status ?? "missing"}`);
      if (run.conclusion !== "success") problems.push(`conclusion is ${run.conclusion ?? "none"}`);
      if (problems.length > 0) {
        conditions.push(condition(ConditionNumber.FullCiRun, "NOT OK", `run ${ciRun}: ${problems.join("; ")}`));
      } else {
        const jobs = await readRunJobs(read, api, ciRun);
        if (jobs.truncated) {
          conditions.push(condition(ConditionNumber.FullCiRun, "UNKNOWN", `run ${ciRun} job list was cut off after ${jobs.jobs.length} item(s)`));
        } else {
          const missingFamilies = checkRequiredJobs(jobs.jobs);
          if (missingFamilies.length > 0) {
            conditions.push(condition(
              ConditionNumber.FullCiRun, "NOT OK",
              `run ${ciRun} is not a full CI run: required job families ${missingFamilies.join("; ")} (${jobs.jobs.length} job(s))`,
            ));
          } else {
            conditions.push(condition(
              ConditionNumber.FullCiRun, "ok",
              `run ${ciRun} (${CI_WORKFLOW_NAME}, ${CI_WORKFLOW_PATH}, attempt ${run.run_attempt ?? "unknown"}, conclusion ${run.conclusion}) succeeded at head ${head}; required job families present (${jobs.jobs.length} job(s))`,
            ));
          }
        }
      }
    }
  } catch (error) {
    conditions.push(condition(ConditionNumber.FullCiRun, "UNKNOWN", `named Full CI run ${ciRun} could not be read: ${errorText(error)}`));
  }

  // Shared data for conditions 4, 6, 7, 8 and 11.
  let commentsPage: Paged<Comment> | null = null;
  let commentsError: string | null = null;
  try {
    commentsPage = await readCommentsGraphQL(graphql, repository, pr);
  } catch (error) {
    commentsError = errorText(error);
  }
  let reviewsPage: Paged<Review> | null = null;
  let reviewsError: string | null = null;
  try {
    reviewsPage = await readReviewsGraphQL(graphql, repository, pr);
  } catch (error) {
    reviewsError = errorText(error);
  }
  let filesPage: Paged<RestFile> | null = null;
  let filesError: string | null = null;
  try {
    filesPage = await readPages<RestFile>(read, api(`pulls/${pr}/files`), { perPage: 100, maxPages: 30, cap: PR_FILES_CAP });
    if (!filesPage.truncated && pull && typeof pull.changed_files === "number" && filesPage.items.length !== pull.changed_files) {
      filesPage.truncated = true;
    }
  } catch (error) {
    filesError = errorText(error);
  }
  let commitsPage: Paged<Commit> | null = null;
  let commitsError: string | null = null;
  try {
    commitsPage = await readPages<Commit>(read, api(`pulls/${pr}/commits`), { perPage: 100, maxPages: 3, cap: PR_COMMITS_CAP });
    if (!commitsPage.truncated && pull && typeof pull.commits === "number" && commitsPage.items.length !== pull.commits) {
      commitsPage.truncated = true;
    }
  } catch (error) {
    commitsError = errorText(error);
  }

  const baseRef = pull?.base?.sha ?? null;
  type PackageRead =
    | { ok: true; text: string; value: Record<string, unknown> }
    | { ok: false; error: string };
  const isPackageOk = (pkg: PackageRead): pkg is Extract<PackageRead, { ok: true }> => "value" in pkg;
  const packageReadError = (pkg: PackageRead): string => "error" in pkg ? pkg.error : "unknown package read error";
  const packageReads = new Map<string, Promise<PackageRead>>();
  const readPackageAt = (ref: string): Promise<PackageRead> => {
    let pending = packageReads.get(ref);
    if (!pending) {
      pending = (async () => {
        try {
          const text = await readText(read, api, "package.json", ref);
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            return { ok: false as const, error: `package.json at ${ref.slice(0, 12)} is not valid JSON` };
          }
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return { ok: false as const, error: `package.json at ${ref.slice(0, 12)} is not a JSON object` };
          }
          return { ok: true as const, text, value: parsed as Record<string, unknown> };
        } catch (error) {
          return { ok: false as const, error: errorText(error) };
        }
      })();
      packageReads.set(ref, pending);
    }
    return pending;
  };

  const labels = Array.isArray(pull?.labels) ? pull.labels.map(label => label.name ?? "").filter(Boolean) : [];
  const headPackage = baseRef !== null ? await readPackageAt(head) : null;
  const basePackage = baseRef !== null ? await readPackageAt(baseRef) : null;

  // (4) exactly one v1 gate log, by our account, names the head, 0 failed rows;
  // browser rows may be n/a for exactly the named Full CI run; every selected check is listed.
  if (!pull) {
    conditions.push(condition(ConditionNumber.GateLog, "UNKNOWN", `pull #${pr} could not be read: ${pullError}`));
  } else if (commentsPage === null) {
    conditions.push(condition(ConditionNumber.GateLog, "UNKNOWN", `comments could not be read: ${commentsError}`));
  } else if (commentsPage.truncated) {
    conditions.push(condition(ConditionNumber.GateLog, "UNKNOWN", `comment list was cut off after ${commentsPage.items.length} item(s)`));
  } else {
    const marker = String(rules.gateLog.marker ?? "");
    const gateLogs = commentsPage.items
      .filter(comment => !comment.isMinimized && trustedAuthor(comment) && typeof comment.body === "string" && comment.body.includes(marker))
      .map(comment => ({ comment, body: comment.body ?? "", parsed: parseGateLog(comment.body ?? "", rules) }));
    const atHead = gateLogs.filter(entry => entry.parsed.head === head);
    if (atHead.length !== 1) {
      const evidence = atHead.length === 0
        ? `no trusted v1 gate log by our account names head ${head} (found ${gateLogs.length} trusted v1 gate log(s) in total${gateLogs.length ? `: comment ids ${gateLogs.map(entry => entry.comment.id).join(", ")}` : ""})`
        : `${atHead.length} trusted v1 gate logs name head ${head} (comment ids ${atHead.map(entry => `${entry.comment.id} by ${entry.comment.user?.login ?? "unknown"}`).join(", ")})`;
      conditions.push(condition(ConditionNumber.GateLog, "NOT OK", evidence));
    } else if (filesPage === null) {
      conditions.push(condition(ConditionNumber.GateLog, "UNKNOWN", `pull files could not be read: ${filesError}`));
    } else if (filesPage.truncated) {
      conditions.push(condition(
        ConditionNumber.GateLog, "UNKNOWN",
        `pull file list is incomplete (${filesPage.items.length} listed${pull.changed_files !== undefined ? `, ${pull.changed_files} reported` : ""}); cannot verify every selected check`,
      ));
    } else if (headPackage === null || basePackage === null) {
      conditions.push(condition(ConditionNumber.GateLog, "UNKNOWN", "pull base or head package.json could not be requested"));
    } else if (!isPackageOk(headPackage) || !isPackageOk(basePackage)) {
      conditions.push(condition(
        ConditionNumber.GateLog, "UNKNOWN",
        `package.json could not be read: ${!isPackageOk(headPackage) ? packageReadError(headPackage) : packageReadError(basePackage)}`,
      ));
    } else {
      const gate = atHead[0]!;
      const failedRows = gate.parsed.rows.filter((row: GateLogRow) => row.result === "fail");
      const browserNaProblems: string[] = [];
      for (const row of gate.parsed.rows) {
        if (row.gate !== "browser") continue;
        const match = FULL_CI_NA_RE.exec(row.result);
        if (match && match[1] !== ciRun) {
          browserNaProblems.push(`browser row ${row.command} is n/a for Full CI ${match[1]}, not named run ${ciRun}`);
        }
      }
      const baseScripts = packageScripts(basePackage.value);
      const headScripts = packageScripts(headPackage.value);
      if (!baseScripts || !headScripts) {
        conditions.push(condition(ConditionNumber.GateLog, "NOT OK", "package.json scripts are missing or invalid at base or head"));
      } else {
        const removedFiles = filesPage.items.flatMap(file => {
          const out: string[] = [];
          if (file.status === "removed" && file.filename) out.push(file.filename);
          if (file.previous_filename) out.push(file.previous_filename);
          return out;
        });
        const changedFiles = filesPage.items.flatMap(file => {
          if (!file.filename) return [];
          return file.previous_filename ? [file.filename, file.previous_filename] : [file.filename];
        });
        const scope = classifyReleasePr({
          files: changedFiles,
          oldVersion: typeof basePackage.value.version === "string" ? basePackage.value.version : null,
          newVersion: typeof headPackage.value.version === "string" ? headPackage.value.version : null,
          packageJsonVersionOnly: isPackageJsonVersionOnly(basePackage.value, headPackage.value),
          labels,
        });
        const requireFullGroups = scope.releaseType === "minor" || scope.releaseType === "patch";
        const comparison = { base: gate.parsed.next ?? baseRef ?? "", branch: pull.base.ref, head };
        let expectedJobs: GuardJob[] | null = null;
        let selectionError: string | null = null;
        try {
          expectedJobs = expectedCoverageJobs(changedFiles, comparison, {
            removedFiles, labels, baseScripts, headScripts, contextRoot: root,
          });
        } catch (error) {
          selectionError = error instanceof MissingSelectionContextError ? error.message : errorText(error);
        }
        if (selectionError !== null) {
          conditions.push(condition(ConditionNumber.GateLog, "UNKNOWN", `selected checks could not be derived: ${selectionError}`));
        } else if (expectedJobs !== null) {
          let problems: string[] = [];
          try {
            const coverage = verifyParsedGateLogCoverage(gate.parsed, gate.body, expectedJobs, rules, {
              requireFullGroups,
              comparison,
              headScripts,
              changedFiles,
              fullCiCheck: (id, runHead) => id === ciRun && runHead === head
                ? { ok: true }
                : { ok: false, reason: `Full CI ${id} at ${runHead.slice(0, 12)} is not named run ${ciRun} at ${head.slice(0, 12)}` },
            });
            problems = [...coverage.gaps, ...browserNaProblems];
          } catch (error) {
            conditions.push(condition(ConditionNumber.GateLog, "UNKNOWN", `gate log coverage could not be verified: ${errorText(error)}`));
          }
          if (problems.length > 0 || failedRows.length > 0) {
            const extra = failedRows.length > 0 ? [`${failedRows.length} failed row(s)`] : [];
            conditions.push(condition(
              ConditionNumber.GateLog, "NOT OK",
              `gate log comment ${gate.comment.id} by ${gate.comment.user?.login ?? "unknown"} at head ${head} (${gate.parsed.rows.length} rows, Full CI ${gate.parsed.fullCi.join(", ") || "none"}): ${summarizeProblems([...extra, ...problems])}`,
            ));
          } else if (!conditions.some(entry => entry.number === ConditionNumber.GateLog)) {
            conditions.push(condition(
              ConditionNumber.GateLog, "ok",
              `gate log comment ${gate.comment.id} by ${gate.comment.user?.login ?? "unknown"} names head ${head}; ${gate.parsed.rows.length} rows, 0 failed; expected ${expectedJobs.length} selected job(s)${requireFullGroups ? " + full groups" : ""} all listed; browser n/a only Full CI ${ciRun}`,
            ));
          }
        }
      }
    }
  }

  // (5) merge-evidence success at the head
  try {
    const statuses = await readPages<StatusEntry>(read, api(`commits/${head}/statuses`), { maxPages: 20, cap: 2000 });
    if (statuses.truncated) {
      conditions.push(condition(ConditionNumber.MergeEvidenceStatus, "UNKNOWN", `commit status list was cut off after ${statuses.items.length} item(s)`));
    } else {
      const relevant = statuses.items.filter(status => status.context === "merge-evidence");
      if (relevant.length === 0) {
        conditions.push(condition(ConditionNumber.MergeEvidenceStatus, "NOT OK", `no merge-evidence status at head ${head}`));
      } else {
        const latest = relevant.slice().sort((a, b) => {
          const at = (a.updated_at ?? a.created_at ?? "").localeCompare(b.updated_at ?? b.created_at ?? "");
          return at !== 0 ? at : (a.id ?? 0) - (b.id ?? 0);
        }).at(-1)!;
        if (latest.state === "success") {
          conditions.push(condition(
            ConditionNumber.MergeEvidenceStatus, "ok",
            `merge-evidence status ${latest.id ?? "?"} at head ${head} is success: ${latest.description ?? "no description"}`,
          ));
        } else {
          conditions.push(condition(
            ConditionNumber.MergeEvidenceStatus, "NOT OK",
            `latest merge-evidence status ${latest.id ?? "?"} at head ${head} is ${latest.state ?? "missing"}: ${latest.description ?? "no description"}`,
          ));
        }
      }
    }
  } catch (error) {
    conditions.push(condition(ConditionNumber.MergeEvidenceStatus, "UNKNOWN", `commit statuses could not be read: ${errorText(error)}`));
  }

  // Shared author labs for conditions 6 and 7.
  let authorLabsForReviewers: string[] | null = null;
  let authorsFailure: string | null = null;
  let authorsCondition: ReleaseCheckCondition;
  if (!pull) {
    authorsCondition = condition(ConditionNumber.Authors, "UNKNOWN", `pull #${pr} could not be read: ${pullError}`);
  } else if (commitsPage === null) {
    authorsCondition = condition(ConditionNumber.Authors, "UNKNOWN", `pull commits could not be read: ${commitsError}`);
  } else if (commitsPage.truncated) {
    authorsCondition = condition(
      ConditionNumber.Authors, "UNKNOWN",
      `pull commit list is cut off or incomplete (${commitsPage.items.length} listed${pull.commits !== undefined ? `, ${pull.commits} reported` : ""})`,
    );
  } else if (commitsPage.items.length === 0) {
    authorsCondition = condition(ConditionNumber.Authors, "NOT OK", "release pull request lists no commits");
  } else {
    const commits = commitsPage.items;
    const missing: string[] = [];
    const sourceByNumber = new Map<number, ReleaseSourceEvidence | null>();
    const sourceInput: ReleaseSourceInput = {
      rules,
      pull,
      head,
      commits,
      readReleasePull: async (number: number) => {
        try {
          const metadataPath = api(`pulls/${number}`);
          const metaRead = await read<ReleasePullSource>(metadataPath);
          if (!metaRead?.head || !metaRead.base) {
            sourceByNumber.set(number, null);
            return null;
          }
          const sourceCommits = await readPages<Commit>(read, api(`pulls/${number}/commits`), {
            perPage: 100, maxPages: 3, cap: PR_COMMITS_CAP + 1,
          });
          if (sourceCommits.truncated) {
            sourceByNumber.set(number, null);
            return null;
          }
          const evidence = { pull: metaRead, commits: sourceCommits.items };
          sourceByNumber.set(number, evidence);
          return evidence;
        } catch {
          sourceByNumber.set(number, null);
          return null;
        }
      },
      readReleaseAssociations: async (sha: string) => {
        try {
          const pages = await readPages<ReleasePullSource>(read, api(`commits/${sha}/pulls`), { maxPages: 20, cap: 2000 });
          return pages.truncated ? null : pages.items;
        } catch {
          return null;
        }
      },
      readReleaseFiles: async (sha: string) => {
        try {
          const page = await read<{ sha?: string; files?: ReleaseCommitFile[] }>(api(`commits/${sha}?per_page=100&page=1`));
          if (!page || page.sha !== sha || !Array.isArray(page.files)) return null;
          // The commit endpoint stops at 300 files without a next-page link; a
          // full first page may be cut off by that API page limit.
          if (page.files.length >= 300 || page.files.length >= PR_FILES_CAP) return null;
          return page.files.every(file => typeof file?.filename === "string" && file.filename.length > 0)
            ? page.files
            : null;
        } catch {
          return null;
        }
      },
      readReleaseHistory: async (base: string, compareHead: string) =>
        await readCompareHistory(read, api, base, compareHead),
      readPackageJson: async (ref: string) => {
        const pkg = await readPackageAt(ref);
        return isPackageOk(pkg) ? pkg.value : null;
      },
    };
    const directLabs = new Set<string>();
    const authorRefused: string[] = [];
    const sourceRefused: string[] = [];
    const checkTrailers = (list: readonly Commit[], headRef: string | undefined, label: string): void => {
      for (const commit of list) {
        if ((commit.parents?.length ?? 0) > 1) continue;
        if (isVerifiedReleaseBotCommit(commit, headRef)) continue;
        const short = commit.sha.slice(0, 12);
        const model = readCommitAgentTrailer(commit.commit?.message);
        if (model === null) {
          authorRefused.push(`${label} commit ${short} has no terminal Agent trailer`);
          continue;
        }
        const lab = labOf(model, rules);
        if (!lab) {
          authorRefused.push(`${label} commit ${short} has unrecognized Agent trailer ${JSON.stringify(model)}`);
          continue;
        }
        directLabs.add(lab);
      }
    };
    checkTrailers(commits, pull.head.ref, "release");
    let labs = new Set(directLabs);
    // Always consult releaseSourceLabs: a carried pull request can arrive
    // without a Release-Carry/cherry-pick line and still contribute authors.
    try {
      const carriedLabs = await releaseSourceLabs(sourceInput, commits, missing, sourceRefused);
      labs = new Set([...labs, ...carriedLabs]);
    } catch (error) {
      missing.push(`release source author labs could not be read: ${errorText(error)}`);
    }
    for (const source of sourceByNumber.values()) {
      if (!source) continue;
      checkTrailers(source.commits, source.pull.head?.ref, `carried PR #${source.pull.number}`);
    }
    const sortedLabs = [...labs].sort();
    const commitByShort = new Map(commits.map(commit => [commit.sha.slice(0, 12), commit.sha]));
    const sourceProblems = [...missing, ...sourceRefused].map(message => {
      const matched = /release commit ([0-9a-f]{7,40})/.exec(message);
      const sha = matched ? (commitByShort.get(matched[1]!.slice(0, 12)) ?? matched[1]!) : head;
      const detail = message.replace(/^release commit [0-9a-f]+:?\s*/, "");
      return `commit ${sha}: ${detail}`;
    });
    const carriedDetails = [...sourceByNumber.entries()]
      .flatMap(([number, source]) => source ? [`#${number} head ${source.pull.head?.sha ?? "unknown"}`] : [])
      .sort();
    if (authorRefused.length > 0) {
      authorsFailure = `author evidence refused at head ${head}: ${summarizeProblems(authorRefused)}`;
      authorsCondition = condition(ConditionNumber.Authors, "NOT OK", authorsFailure);
    } else if (sourceProblems.length > 0) {
      authorsFailure = `author source cannot be named for ${sourceProblems.length} problem(s) at head ${head}`;
      authorsCondition = condition(
        ConditionNumber.Authors, "UNKNOWN",
        `author source cannot be named: ${summarizeProblems(sourceProblems)} (labs so far: ${sortedLabs.join(", ") || "none"})`,
      );
    } else if (sortedLabs.length === 0) {
      authorsCondition = condition(ConditionNumber.Authors, "NOT OK", `no known Agent trailer author lab was found in the release commits at head ${head}`);
    } else {
      authorLabsForReviewers = sortedLabs;
      authorsCondition = condition(
        ConditionNumber.Authors, "ok",
        `author labs from Agent trailers for ${commits.length} release commit(s) at head ${head}: ${sortedLabs.join(", ")}${carriedDetails.length ? `; carried PRs ${carriedDetails.join(", ")}` : ""}`,
      );
    }
  }

  // (7) commit authors from the Agent trailers, also of carried pull requests
  conditions.push(authorsCondition);

  // (6) two 'Approve at <head>' ending in '· reviewer' from two labs without a commit in the release
  if (commentsPage === null) {
    conditions.push(condition(ConditionNumber.Reviewers, "UNKNOWN", `comments could not be read: ${commentsError}`));
  } else if (commentsPage.truncated) {
    conditions.push(condition(ConditionNumber.Reviewers, "UNKNOWN", `comment list was cut off after ${commentsPage.items.length} item(s)`));
  } else if (reviewsPage === null) {
    conditions.push(condition(ConditionNumber.Reviewers, "UNKNOWN", `reviews could not be read: ${reviewsError}`));
  } else if (reviewsPage.truncated) {
    conditions.push(condition(ConditionNumber.Reviewers, "UNKNOWN", `review list was cut off after ${reviewsPage.items.length} item(s)`));
  } else {
    const scan = signatureEvents(commentsPage.items, reviewsPage.items, rules, head);
    const sorted = scan.events.slice().sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
    const latest = new Map<string, (typeof sorted)[number]>();
    for (const event of sorted) latest.set(event.lab, event);
    const eventDetail = (event: (typeof sorted)[number]): string =>
      `${event.lab} (${event.id === undefined ? "id missing" : `comment ${event.id}`})`;
    const changesRequested = [...latest.values()]
      .filter(event => event.verdict === "changes")
      .sort((a, b) => a.lab.localeCompare(b.lab))
      .map(eventDetail);
    if (authorLabsForReviewers === null) {
      const rawApprovedEvents = [...latest.values()]
        .filter(event => event.verdict === "approve")
        .sort((a, b) => a.lab.localeCompare(b.lab));
      if (rawApprovedEvents.length < 2) {
        const problems = [
          `need 2 distinct Approve at ${head} ending in '· reviewer' from labs without a release commit; have ${rawApprovedEvents.length} (${rawApprovedEvents.map(eventDetail).join(", ") || "none"})`,
          `author labs unresolved: ${authorsFailure ?? authorsCondition.evidence}`,
        ];
        conditions.push(condition(ConditionNumber.Reviewers, "NOT OK", summarizeProblems(problems)));
      } else {
        conditions.push(condition(
          ConditionNumber.Reviewers, "UNKNOWN",
          `cannot exclude author labs until condition 7 is ok (${authorsFailure ?? authorsCondition.evidence}); approvals seen: ${rawApprovedEvents.map(eventDetail).join(", ")}`,
        ));
      }
    } else {
      const approvedEvents = [...latest.values()]
        .filter(event => event.verdict === "approve" && !authorLabsForReviewers.includes(event.lab))
        .sort((a, b) => a.lab.localeCompare(b.lab));
      const approved = approvedEvents.map(event => event.lab);
      const authorApprovalEvents = [...latest.values()]
        .filter(event => event.verdict === "approve" && authorLabsForReviewers.includes(event.lab))
        .sort((a, b) => a.lab.localeCompare(b.lab));
      const problems: string[] = [];
      if (changesRequested.length > 0) problems.push(`changes requested at head from ${changesRequested.join(", ")}`);
      if (approved.length < 2) {
        problems.push(`need 2 distinct Approve at ${head} ending in '· reviewer' from labs without a release commit; have ${approved.length} (${approvedEvents.map(eventDetail).join(", ") || "none"})`);
      }
      if (authorApprovalEvents.length > 0) problems.push(`approval(s) from release author lab ${authorApprovalEvents.map(eventDetail).join(", ")} excluded`);
      if (problems.length > 0) {
        conditions.push(condition(ConditionNumber.Reviewers, "NOT OK", summarizeProblems(problems)));
      } else {
        conditions.push(condition(
          ConditionNumber.Reviewers, "ok",
          `reviewer-lab approvals at head ${head}: ${approvedEvents.map(eventDetail).join(", ")} (not in author labs ${authorLabsForReviewers.join(", ") || "none"})`,
        ));
      }
    }
  }

  // (8) patch or minor by version, never major; a patch has no new API
  if (!pull) {
    conditions.push(condition(ConditionNumber.VersionAndApi, "UNKNOWN", `pull #${pr} could not be read: ${pullError}`));
  } else if (headPackage === null || basePackage === null) {
    conditions.push(condition(ConditionNumber.VersionAndApi, "UNKNOWN", "pull base or head package.json could not be requested"));
  } else if (!isPackageOk(headPackage) || !isPackageOk(basePackage)) {
    conditions.push(condition(
      ConditionNumber.VersionAndApi, "UNKNOWN",
      `package.json could not be read: ${!isPackageOk(headPackage) ? packageReadError(headPackage) : packageReadError(basePackage)}`,
    ));
  } else {
    const oldVersion = typeof basePackage.value.version === "string" ? basePackage.value.version : null;
    const newVersion = typeof headPackage.value.version === "string" ? headPackage.value.version : null;
    const prev = parseSemver(oldVersion);
    const next = parseSemver(newVersion);
    const stable = (value: string | null): boolean => value !== null && /^\d+\.\d+\.\d+$/.test(value.trim());
    if (!prev || !next || !stable(oldVersion) || !stable(newVersion)) {
      conditions.push(condition(
        ConditionNumber.VersionAndApi, "NOT OK",
        `versions must be stable X.Y.Z at head ${head}: base ${JSON.stringify(oldVersion)} -> head ${JSON.stringify(newVersion)}`,
      ));
    } else if (next.major !== prev.major) {
      conditions.push(condition(
        ConditionNumber.VersionAndApi, "NOT OK",
        `version change ${oldVersion} -> ${newVersion} at head ${head} is ${next.major > prev.major ? "major" : "not a patch or minor"}; major releases are refused`,
      ));
    } else {
      const isMinor = next.minor === prev.minor + 1 && next.patch === 0;
      const isPatch = next.minor === prev.minor && next.patch === prev.patch + 1;
      if (!isMinor && !isPatch) {
        conditions.push(condition(
          ConditionNumber.VersionAndApi, "NOT OK",
          `version change ${oldVersion} -> ${newVersion} at head ${head} is not +1 patch or +1 minor`,
        ));
      } else if (isMinor) {
        conditions.push(condition(
          ConditionNumber.VersionAndApi, "ok",
          `minor release ${oldVersion} -> ${newVersion} at head ${head}; API additions are allowed on a minor`,
        ));
      } else if (filesPage === null) {
        conditions.push(condition(ConditionNumber.VersionAndApi, "UNKNOWN", `pull files could not be read: ${filesError}`));
      } else if (filesPage.truncated) {
        conditions.push(condition(
          ConditionNumber.VersionAndApi, "UNKNOWN",
          `pull file list is incomplete (${filesPage.items.length} listed${pull.changed_files !== undefined ? `, ${pull.changed_files} reported` : ""}); cannot check API surface`,
        ));
      } else {
        try {
          const comparePath = api(`compare/${baseRef}...${head}?per_page=1`);
          const compared = await read<CompareInfo & { merge_base_commit?: { sha?: string } }>(comparePath);
          const mergeBaseSha = compared?.merge_base_commit?.sha ?? "";
          if (!SHA_RE.test(mergeBaseSha)) {
            conditions.push(condition(
              ConditionNumber.VersionAndApi, "UNKNOWN",
              `compare ${baseRef}...${head.slice(0, 12)} returned no merge base commit`,
            ));
          } else {
            const mergeBasePackage = await readPackageAt(mergeBaseSha);
            if (!isPackageOk(mergeBasePackage)) {
              conditions.push(condition(ConditionNumber.VersionAndApi, "UNKNOWN", `package.json at merge base could not be read: ${packageReadError(mergeBasePackage)}`));
            } else {
              const changedFiles = filesPage.items.map(file => file.filename ?? "").filter(Boolean);
              const surfaceChanges = apiSurfaceChanges(changedFiles, mergeBasePackage.text, headPackage.text);
              if (surfaceChanges.length > 0) {
                conditions.push(condition(
                  ConditionNumber.VersionAndApi, "NOT OK",
                  `patch release ${oldVersion} -> ${newVersion} at head ${head} (merge base ${mergeBaseSha}) changes the public API surface: ${surfaceChanges.join(", ")}`,
                ));
              } else {
                conditions.push(condition(
                  ConditionNumber.VersionAndApi, "ok",
                  `patch release ${oldVersion} -> ${newVersion} at head ${head} (merge base ${mergeBaseSha}), no public API surface change (api-surface check)`,
                ));
              }
            }
          }
        } catch (error) {
          conditions.push(condition(ConditionNumber.VersionAndApi, "UNKNOWN", `API surface evidence could not be read: ${errorText(error)}`));
        }
      }
    }
  }

  // (9) no release/hold label
  if (!pull) {
    conditions.push(condition(ConditionNumber.HoldLabel, "UNKNOWN", `pull #${pr} could not be read: ${pullError}`));
  } else {
    const holdLabels = (Array.isArray(pull.labels) ? pull.labels : [])
      .map(label => label.name ?? "")
      .filter(name => /(^|[/:_-])hold([/:_-]|$)/i.test(name));
    if (holdLabels.length > 0) {
      conditions.push(condition(ConditionNumber.HoldLabel, "NOT OK", `PR #${pr} has hold label: ${holdLabels.join(", ")}`));
    } else {
      conditions.push(condition(ConditionNumber.HoldLabel, "ok", `no release/hold label on PR #${pr} (labels: ${labels.join(", ") || "none"})`));
    }
  }

  // (10) main is contained in next
  try {
    const mainSha = await readRefSha(read, api, "main");
    const nextSha = await readRefSha(read, api, "next");
    const compare = await read<CompareInfo>(api("compare/main...next"));
    if (!compare || typeof compare.status !== "string" || typeof compare.behind_by !== "number") {
      conditions.push(condition(ConditionNumber.MainInNext, "UNKNOWN", `compare main ${mainSha}...next ${nextSha} returned no status or behind_by`));
    } else if (compare.behind_by === 0 && (compare.status === "ahead" || compare.status === "identical")) {
      conditions.push(condition(
        ConditionNumber.MainInNext, "ok",
        `main ${mainSha} is contained in next ${nextSha} (status ${compare.status}, behind_by 0, ahead_by ${compare.ahead_by ?? "unknown"})`,
      ));
    } else {
      conditions.push(condition(
        ConditionNumber.MainInNext, "NOT OK",
        `main ${mainSha} is not contained in next ${nextSha} (status ${compare.status}, behind_by ${compare.behind_by})`,
      ));
    }
  } catch (error) {
    conditions.push(condition(ConditionNumber.MainInNext, "UNKNOWN", `compare main...next or refs could not be read: ${errorText(error)}`));
  }

  // (11) no private names, tracker ids or host names in the changelog diff and the notes
  if (!pull || !baseRef) {
    conditions.push(condition(ConditionNumber.PublicText, "UNKNOWN", `pull #${pr} could not be read: ${pullError ?? "base SHA missing"}`));
  } else if (!headPackage) {
    conditions.push(condition(ConditionNumber.PublicText, "UNKNOWN", "head package.json could not be requested"));
  } else if (!isPackageOk(headPackage)) {
    conditions.push(condition(ConditionNumber.PublicText, "UNKNOWN", `head package.json could not be read: ${packageReadError(headPackage)}`));
  } else {
    const version = typeof headPackage.value.version === "string" ? headPackage.value.version : null;
    if (!version) {
      conditions.push(condition(ConditionNumber.PublicText, "NOT OK", "head package.json has no version for release notes"));
    } else {
      try {
        const [baseChangelog, headChangelog] = await Promise.all([
          readText(read, api, "CHANGELOG.md", baseRef),
          readText(read, api, "CHANGELOG.md", head),
        ]);
        const added = addedLines(baseChangelog, headChangelog);
        const notes = releaseNotes(headChangelog, version);
        const findings: string[] = [];
        for (const line of added) {
          for (const finding of publicTextFindings(line)) findings.push(`changelog diff: ${finding.kind} ${JSON.stringify(finding.match)} in ${JSON.stringify(finding.line)}`);
        }
        for (const finding of publicTextFindings(notes)) findings.push(`release notes: ${finding.kind} ${JSON.stringify(finding.match)} in ${JSON.stringify(finding.line)}`);
        if (findings.length > 0) {
          conditions.push(condition(ConditionNumber.PublicText, "NOT OK", summarizeProblems(findings)));
        } else {
          conditions.push(condition(
            ConditionNumber.PublicText, "ok",
            `no private names, tracker ids or host names in ${added.length} added CHANGELOG line(s) or the release notes for ${version} at head ${head}`,
          ));
        }
      } catch (error) {
        if (error instanceof GithubReadError) {
          conditions.push(condition(ConditionNumber.PublicText, "UNKNOWN", `changelog could not be read: ${error.message}`));
        } else {
          conditions.push(condition(ConditionNumber.PublicText, "NOT OK", `release notes could not be generated: ${errorText(error)}`));
        }
      }
    }
  }

  conditions.sort((a, b) => a.number - b.number);
  return { ok: conditions.length === 11 && conditions.every(entry => entry.status === "ok"), conditions };
}

export interface ReleaseCheckArgs {
  pr: number;
  head: string;
  ciRun: string;
  summary: boolean;
}

export function parseReleaseCheckArgs(argv: readonly string[]): ReleaseCheckArgs {
  const values = new Map<string, string>();
  let summary = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--summary" || arg === "--dry-run") {
      summary = true;
      continue;
    }
    if (arg === "--pr" || arg === "--head" || arg === "--ci-run") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) throw new Error(`${arg} requires a value`);
      values.set(arg, value);
      i++;
      continue;
    }
    throw new Error(`unknown argument ${arg}`);
  }
  const prText = values.get("--pr") ?? "";
  const head = values.get("--head") ?? "";
  const ciRun = values.get("--ci-run") ?? "";
  if (!/^[1-9]\d*$/.test(prText)) throw new Error("--pr must be a positive integer");
  if (!SHA_RE.test(head)) throw new Error("--head must be a full 40-character lowercase hex SHA");
  if (!/^[1-9]\d{7,}$/.test(ciRun)) throw new Error("--ci-run must be a numeric GitHub Actions run id");
  return { pr: Number(prText), head, ciRun, summary };
}

export function formatReleaseCheck(result: ReleaseCheckResult): string[] {
  return result.conditions.map(entry => `${entry.number}. ${entry.status}: ${entry.evidence}`);
}

export function releaseCheckSummary(result: ReleaseCheckResult): string {
  const ok = result.conditions.filter(entry => entry.status === "ok").length;
  const notOk = result.conditions.filter(entry => entry.status === "NOT OK").length;
  const unknown = result.conditions.filter(entry => entry.status === "UNKNOWN").length;
  return `${ok} ok, ${notOk} not ok, ${unknown} unknown`;
}

export function ghReader(): GithubReader {
  return {
    async get<T>(path: string): Promise<T> {
      const child = Bun.spawn(["gh", "api", path], { stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(25_000) });
      const [stdout, stderr, code] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      if (code !== 0) {
        const detail = stderr.trim().replace(/\s+/g, " ").slice(0, 300) || `gh api exited ${code}`;
        throw new GithubReadError(path, null, `${path}: ${detail}`);
      }
      try {
        return JSON.parse(stdout) as T;
      } catch {
        throw new GithubReadError(path, null, `${path}: invalid JSON response`);
      }
    },
    async graphql<T>(query: string, variables: Record<string, unknown>): Promise<GraphqlResponse<T>> {
      const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
      const variablesForRequest = Object.fromEntries(
        Object.entries(variables).filter(([, value]) => value !== undefined && value !== null),
      );
      if (token) {
        const base = (process.env.GITHUB_API_URL ?? "https://api.github.com").replace(/\/+$/, "");
        let response: Response;
        try {
          response = await fetch(`${base}/graphql`, {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(25_000),
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/vnd.github+json",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ query, variables: variablesForRequest }),
          });
        } catch (error) {
          throw new GithubReadError("graphql", null, `graphql request failed: ${errorText(error)}`);
        }
        if (!response.ok) throw new GithubReadError("graphql", response.status, `graphql returned ${response.status}`);
        try {
          return await response.json() as GraphqlResponse<T>;
        } catch {
          throw new GithubReadError("graphql", null, "graphql returned invalid JSON");
        }
      }
      const args = ["api", "graphql", "-f", `query=${query}`];
      for (const [key, value] of Object.entries(variablesForRequest)) {
        if (typeof value === "number") args.push("-F", `${key}=${value}`);
        else args.push("-f", `${key}=${typeof value === "string" ? value : JSON.stringify(value)}`);
      }
      const child = Bun.spawn(["gh", ...args], { stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(25_000) });
      const [stdout, stderr, code] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      if (code !== 0) {
        const detail = stderr.trim().replace(/\s+/g, " ").slice(0, 300) || `gh api graphql exited ${code}`;
        throw new GithubReadError("graphql", null, detail);
      }
      try {
        return JSON.parse(stdout) as GraphqlResponse<T>;
      } catch {
        throw new GithubReadError("graphql", null, "graphql returned invalid JSON");
      }
    },
  };
}

export interface ReleaseCheckCliOptions {
  reader?: GithubReader;
  rules?: MergeEvidenceRules;
  root?: string;
  print?: (line: string) => void;
  printError?: (line: string) => void;
}

export async function runReleaseCheckCli(argv: readonly string[], options: ReleaseCheckCliOptions = {}): Promise<number> {
  const print = options.print ?? ((line: string) => console.log(line));
  const printError = options.printError ?? ((line: string) => console.error(line));
  let args: ReleaseCheckArgs;
  try {
    args = parseReleaseCheckArgs(argv);
  } catch (error) {
    printError(`release-check: ${errorText(error)}`);
    return 2;
  }
  try {
    const result = await checkRelease(args, options.reader ?? ghReader(), options.rules, options.root);
    for (const line of formatReleaseCheck(result)) print(line);
    if (args.summary) print(releaseCheckSummary(result));
    return result.ok ? 0 : 1;
  } catch (error) {
    printError(`release-check: ${errorText(error)}`);
    return 2;
  }
}

if (import.meta.main) {
  process.exitCode = await runReleaseCheckCli(process.argv.slice(2));
}
