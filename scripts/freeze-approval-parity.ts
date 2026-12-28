/* eslint-disable @typescript-eslint/no-explicit-any */
// Freeze live GitHub inputs for the last-60 merged PR approval parity fixture,
// then regenerate the pre-move baseline with the base commit. Run on the server
// with a GitHub token; writes only under test/scripts/fixtures/approval-rules.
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
const token = (process.env.GH_TOKEN || process.env.GITHUB_TOKEN ||
  execFileSync("gh", ["auth", "token"], { encoding: "utf8" })).trim();
if (!token) throw new Error("A GitHub token is required (GH_TOKEN/GITHUB_TOKEN or gh auth token)");
const apiRoot = "https://api.github.com/repos/floor/material/";
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "material-approval-parity-freeze",
};

async function request(path: string, accept?: string): Promise<Response> {
  const response = await fetch(new URL(path, apiRoot), {
    headers: accept ? { ...headers, Accept: accept } : headers,
  });
  if (!response.ok) throw new Error(`GitHub ${path} returned ${response.status}`);
  return response;
}

async function get<T>(path: string): Promise<T> {
  return await (await request(path)).json() as T;
}

async function getMaybe<T>(path: string): Promise<T | null> {
  const response = await fetch(new URL(path, apiRoot), { headers });
  if (response.status === 404 || response.status === 410) return null;
  if (!response.ok) throw new Error(`GitHub ${path} returned ${response.status}`);
  return await response.json() as T;
}

async function pages<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | null = path + (path.includes("?") ? "&" : "?") + "per_page=100&page=1";
  while (next) {
    const response = await request(next);
    const data = await response.json() as unknown;
    if (Array.isArray(data)) out.push(...data as T[]);
    else throw new Error(`GitHub ${next} did not return an array`);
    const link = response.headers.get("link") ?? "";
    next = /<([^>]+)>;\s*rel="next"/.exec(link)?.[1] ?? null;
  }
  return out;
}

async function pageObjects<T>(path: string, rows: (page: any) => T[] | undefined): Promise<T[] | null> {
  const out: T[] = [];
  let next: string | null = path + (path.includes("?") ? "&" : "?") + "per_page=100&page=1";
  while (next) {
    const response = await request(next);
    const page = await response.json() as any;
    const items = rows(page);
    if (!Array.isArray(items)) return null;
    out.push(...items);
    const link = response.headers.get("link") ?? "";
    next = /<([^>]+)>;\s*rel="next"/.exec(link)?.[1] ?? null;
  }
  return out;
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

const commitFilesCache = new Map<string, any>();
async function releaseFiles(sha: string) {
  if (commitFilesCache.has(sha)) return commitFilesCache.get(sha);
  let value: any = null;
  const response = await fetch(new URL(`commits/${sha}?per_page=100&page=1`, apiRoot), { headers });
  if (response.ok) {
    const first = await response.json() as any;
    if (first?.sha !== sha || !Array.isArray(first?.files)) {
      value = null;
    } else {
      const files = [...first.files];
      let link = response.headers.get("link") ?? "";
      for (let page = 2; /rel="next"/.test(link); page++) {
        const nextResponse = await request(`commits/${sha}?per_page=100&page=${page}`);
        const pageData = await nextResponse.json() as any;
        if (pageData?.sha !== sha || !Array.isArray(pageData?.files)) { value = null; break; }
        files.push(...pageData.files);
        link = nextResponse.headers.get("link") ?? "";
      }
      value = value === null ? null : files
        .filter(file => typeof file?.filename === "string" && file.filename.length > 0)
        .map(file => ({
          filename: file.filename,
          ...(file.previous_filename ? { previous_filename: file.previous_filename } : {}),
          status: file.status,
          ...(typeof file.sha === "string" ? { sha: file.sha } : {}),
          additions: file.additions,
          deletions: file.deletions,
          ...(typeof file.patch === "string" ? { patch: file.patch } : {}),
        }));
      if (value && value.length !== files.length) value = null;
    }
  } else if (response.status === 404 || response.status === 410) {
    value = null;
  } else {
    throw new Error(`GitHub commits/${sha} returned ${response.status}`);
  }
  commitFilesCache.set(sha, value);
  return value;
}

const sourcePullCache = new Map<number, any>();
async function releasePull(number: number) {
  if (sourcePullCache.has(number)) return sourcePullCache.get(number);
  const pull = await getMaybe<any>(`pulls/${number}`);
  if (!pull?.head || !pull?.base) {
    sourcePullCache.set(number, null);
    return null;
  }
  const commits = (await pages<any>(`pulls/${number}/commits`)).map(normalizeCommit);
  const value = { pull: normalizeReleasePull(pull), commits };
  sourcePullCache.set(number, value);
  return value;
}

const associationCache = new Map<string, any>();
async function associations(sha: string) {
  if (associationCache.has(sha)) return associationCache.get(sha);
  let value: any = null;
  let page = 1;
  const list: any[] = [];
  for (;;) {
    const response = await fetch(new URL(`commits/${sha}/pulls?per_page=100&page=${page}`, apiRoot), { headers });
    if (response.status === 404 || response.status === 410) { value = null; break; }
    if (!response.ok) { value = null; break; }
    const data = await response.json() as unknown;
    if (!Array.isArray(data)) { value = null; break; }
    list.push(...data.map(normalizeReleasePull));
    const link = response.headers.get("link") ?? "";
    if (!/rel="next"/.test(link)) { value = list; break; }
    page++;
  }
  associationCache.set(sha, value);
  return value;
}

const compareCache = new Map<string, any>();
async function compare(base: string, head: string) {
  const key = `${base}...${head}`;
  if (compareCache.has(key)) return compareCache.get(key);
  let value: any = null;
  let page = 1;
  let meta: any;
  const commits: any[] = [];
  for (;;) {
    const response = await fetch(new URL(`compare/${key}?per_page=100&page=${page}`, apiRoot), { headers });
    if (response.status === 404 || response.status === 410) { value = null; break; }
    if (!response.ok) { value = null; break; }
    const data = await response.json() as any;
    meta ??= data;
    if (Array.isArray(data?.commits)) commits.push(...data.commits.map(normalizeCommit));
    const link = response.headers.get("link") ?? "";
    if (!/rel="next"/.test(link)) {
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
    page++;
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
  const response = await fetch(new URL(`contents/package.json?ref=${ref}`, apiRoot), {
    headers: { ...headers, Accept: "application/vnd.github.raw+json" },
  });
  let value: any = null;
  if (response.ok) {
    try { value = JSON.parse(await response.text()); } catch { value = null; }
  } else if (response.status !== 404 && response.status !== 410) {
    throw new Error(`GitHub contents/package.json?ref=${ref} returned ${response.status}`);
  }
  packageCache.set(ref, value);
  return value;
}

const runCache = new Map<string, any>();
async function runInfo(id: string) {
  if (runCache.has(id)) return runCache.get(id);
  const run = await getMaybe<any>(`actions/runs/${id}`);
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
  const pull = await getMaybe<any>(`pulls/${number}`);
  if (!pull) { carriedCache.set(number, null); return null; }
  const commits = await pages<any>(`pulls/${number}/commits`);
  const value = {
    pull: {
      number: pull.number,
      user: pull.user?.login ? { login: pull.user.login, type: pull.user.type } : undefined,
      author_association: pull.author_association,
      base: pull.base?.repo ? { repo: { full_name: pull.base.repo.full_name } } : null,
    },
    commits: commits.map(commit => ({ sha: commit.sha })),
  };
  carriedCache.set(number, value);
  return value;
}

async function freezeEntry(number: number) {
  const rawPull = await get<any>(`pulls/${number}`);
  const pull = normalizePull(rawPull);
  const comments = (await pages<any>(`issues/${number}/comments`)).map(comment => ({
    id: comment.id,
    user: comment.user?.login ? { login: comment.user.login, type: comment.user.type } : undefined,
    author_association: comment.author_association,
    created_at: comment.created_at,
    body: comment.body ?? "",
    ...(comment.isMinimized ? { isMinimized: true } : {}),
  }));
  const reviews = (await pages<any>(`pulls/${number}/reviews`)).map(review => ({
    id: review.id,
    user: review.user?.login ? { login: review.user.login, type: review.user.type } : undefined,
    author_association: review.author_association,
    body: review.body ?? "",
    state: review.state ?? "",
    commit_id: review.commit_id,
    submitted_at: review.submitted_at,
    ...(review.isMinimized ? { isMinimized: true } : {}),
  }));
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

await main();
