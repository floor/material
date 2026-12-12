// scripts/check-review-current.ts
import { appendFileSync } from "node:fs";
import { cleanMerge, git, isObjectId, reportReview, reviewCandidate, unverifiable, type ReviewRecord } from "./review-current";

class ReportInputError extends Error {}

interface PullRequest {
  number: number;
  body: string | null;
  base: { ref: string; sha: string; repo: { full_name: string } };
  head: { sha: string };
}

interface MergeGroup {
  base_ref: string;
  base_sha: string;
  head_ref: string;
  head_sha: string;
}

interface Event {
  pull_request?: PullRequest;
  merge_group?: MergeGroup;
}

interface ApiReview {
  id: number;
  body: string | null;
  author_association?: string;
  user?: { login?: string; type?: string } | null;
  state?: string;
  commit_id?: string;
}

interface Subject {
  number: number;
  target: string;
  targetRef: string;
  head?: string;
  queue?: string;
}

export function eventSubject(event: Event, eventName: string): Subject {
  if (eventName === "pull_request" || eventName === "pull_request_review") {
    const pr = event.pull_request;
    if (!pr || !Number.isSafeInteger(pr.number) || pr.number <= 0 || !isObjectId(pr.base.sha) || !isObjectId(pr.head.sha)) {
      throw new ReportInputError("The PR event does not identify an immutable target and head.");
    }
    return { number: pr.number, target: pr.base.sha, targetRef: pr.base.ref, head: pr.head.sha };
  }
  if (eventName === "merge_group" && event.merge_group) {
    const group = event.merge_group;
    const targetRef = group.base_ref.replace(/^refs\/heads\//, "");
    const prefix = `refs/heads/gh-readonly-queue/${targetRef}/pr-`;
    const number = group.head_ref.startsWith(prefix) ? Number(/^(\d+)(?:-[0-9a-f]{40})?$/.exec(group.head_ref.slice(prefix.length))?.[1]) : NaN;
    if (!Number.isSafeInteger(number) || number <= 0 || !isObjectId(group.base_sha) || !isObjectId(group.head_sha)) {
      throw new ReportInputError("Queue membership is ambiguous. Refresh the queue entry.");
    }
    return { number, target: group.base_sha, targetRef, queue: group.head_sha };
  }
  throw new ReportInputError("This event does not identify a PR or merge group.");
}

const toRecord = (record: ApiReview, source: ReviewRecord["source"]): ReviewRecord => ({
  source, id: record.id, body: record.body ?? "", association: record.author_association,
  login: record.user?.login, userType: record.user?.type, state: record.state, commit: record.commit_id,
});

function githubApi(origin: string, repository: string, token: string) {
  const request = async (path: string): Promise<Response> => {
    const response = await fetch(`${origin}/repos/${repository}/${path}`, {
      redirect: "error",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new ReportInputError(`The GitHub API could not read review metadata (HTTP ${response.status}).`);
    return response;
  };
  const json = async <T>(response: Response): Promise<T> => {
    try {
      return await response.json() as T;
    } catch {
      throw new ReportInputError("The GitHub API returned invalid review metadata.");
    }
  };
  return {
    async read<T>(path: string): Promise<T> {
      return json<T>(await request(path));
    },
    async list<T>(path: string): Promise<T[]> {
      const records: T[] = [];
      for (let page = 1; page <= 50; page++) {
        const response = await request(`${path}?per_page=100&page=${page}`);
        const rows = await json<T[]>(response);
        if (!Array.isArray(rows)) throw new ReportInputError("The GitHub API returned invalid review metadata.");
        records.push(...rows);
        if (!/rel="next"/.test(response.headers.get("link") ?? "")) return records;
      }
      throw new ReportInputError("Review metadata exceeded the reporting job's pagination limit.");
    },
  };
}

async function generateReport() {
  const { GITHUB_EVENT_PATH, GITHUB_EVENT_NAME, GITHUB_REPOSITORY, GITHUB_API_URL, GH_TOKEN } = process.env;
  if (!GITHUB_EVENT_PATH || !GITHUB_REPOSITORY || !GITHUB_API_URL || !GH_TOKEN) {
    throw new ReportInputError("The reporting job is missing its GitHub event or read credentials.");
  }
  const repo = process.cwd();
  const version = git(repo, ["--version"]);
  const versionParts = /^git version (\d+)\.(\d+)\./.exec(version);
  if (!versionParts || Number(versionParts[1]) < 2 || (Number(versionParts[1]) === 2 && Number(versionParts[2]) < 43)) {
    throw new ReportInputError("Review-current needs Git 2.43 or later for its patch and clean-merge checks.");
  }
  console.log(version);
  const event = await Bun.file(GITHUB_EVENT_PATH).json() as Event;
  const subject = eventSubject(event, GITHUB_EVENT_NAME ?? "");
  if (git(repo, ["rev-parse", "HEAD"]) !== subject.target) throw new ReportInputError("The verifier checkout differs from the event's target SHA.");
  const api = githubApi(GITHUB_API_URL, GITHUB_REPOSITORY, GH_TOKEN);
  const prPath = `pulls/${subject.number}`;
  const pr = await api.read<PullRequest>(prPath);
  if (pr.number !== subject.number || pr.base.repo.full_name.toLowerCase() !== GITHUB_REPOSITORY.toLowerCase()
    || pr.base.ref !== subject.targetRef || (subject.head && pr.head.sha !== subject.head) || !isObjectId(pr.head.sha)) {
    throw new ReportInputError(subject.queue ? "Queue membership is ambiguous. Refresh the queue entry." : "The PR moved. Refresh the report on its current head.");
  }

  const authorization = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${GH_TOKEN}`).toString("base64")}`;
  const fetchRevision = (sha: string): void => {
    if (!isObjectId(sha)) throw new ReportInputError("Invalid immutable Git revision.");
    try { git(repo, ["cat-file", "-e", `${sha}^{commit}`]); }
    catch {
      // The base repository owns origin. Fetch only an immutable object and
      // keep credentials out of argv and out of the checkout configuration.
      git(repo, ["-c", "http.followRedirects=false", "fetch", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", "origin", sha], { authorization });
      git(repo, ["cat-file", "-e", `${sha}^{commit}`]);
    }
  };

  fetchRevision(pr.head.sha);
  if (subject.queue) {
    fetchRevision(subject.queue);
    if (!cleanMerge(repo, subject.queue, subject.target, pr.head.sha)) {
      throw new ReportInputError("The queue tree is not a clean merge of exactly this PR and target. Refresh the queue entry.");
    }
  }

  const [reviews, comments] = await Promise.all([
    api.list<ApiReview>(`${prPath}/reviews`),
    api.list<ApiReview>(`issues/${subject.number}/comments`),
  ]);
  const records = [...reviews.map(row => toRecord(row, "review")), ...comments.map(row => toRecord(row, "comment"))]
    .filter(row => reviewCandidate(row) && /^Review-Patch:/im.test(row.body));
  const permissions = new Map<string, string>();
  for (const record of records) {
    const login = record.login!;
    if (!permissions.has(login)) {
      const { permission } = await api.read<{ permission: string }>(`collaborators/${encodeURIComponent(login)}/permission`);
      permissions.set(login, permission);
    }
    record.permission = permissions.get(login);
  }
  return reportReview(repo, { target: subject.target, head: pr.head.sha, body: pr.body ?? "", records, fetchRevision });
}

if (import.meta.main) {
  const report = await generateReport().catch((error: unknown) =>
    unverifiable(error instanceof ReportInputError ? error.message : "The reporting job could not verify the patch."));
  console.log(report.text);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) appendFileSync(summary, report.text);
}
