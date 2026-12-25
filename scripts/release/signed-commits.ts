#!/usr/bin/env bun
/**
 * Publish release-bot commits through GitHub's Git Data API.
 *
 * Commits created with the workflow installation token (`GH_TOKEN` /
 * `GITHUB_TOKEN`) through `POST /git/commits` are signed by GitHub for the bot
 * identity, unlike commits pushed from a runner with `git push`. These helpers
 * rebuild each local commit's tree with the API (blobs, tree, commit) and move
 * the branch ref, preserving parent commits, merge parents, file modes,
 * deletions, messages and trees exactly.
 */
import assert from "node:assert/strict";

export class GitHubApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
  }
}

export interface GitHubApi {
  request<T>(method: string, path: string, body?: unknown): Promise<T>;
}

export interface GitHubApiOptions {
  readonly token?: string;
  readonly apiUrl?: string;
  readonly fetchImpl?: typeof fetch;
}

export function createGitHubApi(options: GitHubApiOptions = {}): GitHubApi {
  const token = options.token ?? process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? "";
  assert(token.length > 0, "GH_TOKEN or GITHUB_TOKEN is required to publish signed commits");
  const apiUrl = (options.apiUrl ?? process.env.GITHUB_API_URL ?? "https://api.github.com").replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  return {
    async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      const response = await fetchImpl(`${apiUrl}${path}`, {
        method,
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const text = await response.text();
      if (!response.ok) {
        throw new GitHubApiError(response.status, `GitHub API ${method} ${path} returned ${response.status}: ${text.slice(0, 300)}`);
      }
      return (text ? JSON.parse(text) : undefined) as T;
    },
  };
}

export interface PublishSignedBranchOptions {
  readonly cwd: string;
  readonly repository: string;
  readonly api: GitHubApi;
  readonly branch: string;
  /** Local commit SHAs to publish, oldest first; each parent must be a known remote commit or an earlier entry. */
  readonly commits: readonly string[];
  /** Local SHA -> already-published remote SHA for parent commits outside `commits` (base, merge second parent). */
  readonly knownParentCommits?: Readonly<Record<string, string>>;
  /** Remote branch tip before publishing, or null when the branch must not exist yet. */
  readonly expectedRemoteHead: string | null;
  readonly force?: boolean;
}

export interface PublishSignedBranchResult {
  readonly headSha: string;
  readonly published: readonly { readonly localSha: string; readonly remoteSha: string }[];
}

export type SignedBranchPublisherInput = Omit<PublishSignedBranchOptions, "repository" | "api">;
export type PublishSignedBranch = (options: SignedBranchPublisherInput) => Promise<PublishSignedBranchResult>;

export function publishSignedBranchWithGitHub(
  options: SignedBranchPublisherInput & { readonly repository?: string; readonly api?: GitHubApi },
): Promise<PublishSignedBranchResult> {
  const repository = options.repository || process.env.GITHUB_REPOSITORY || "";
  assert(repository.length > 0, "GITHUB_REPOSITORY is required to publish signed commits");
  return publishSignedBranch({ ...options, repository, api: options.api ?? createGitHubApi() });
}

/** The publisher injected by the release scripts' main(): repository and token come from the workflow env. */
export const publishSignedBranchForWorkflow: PublishSignedBranch = (options) =>
  publishSignedBranchWithGitHub({ ...options, repository: process.env.GITHUB_REPOSITORY ?? "" });

interface GitResult {
  readonly code: number;
  readonly stdout: Buffer;
  readonly stderr: string;
}

async function execGit(cwd: string, args: readonly string[]): Promise<GitResult> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).arrayBuffer().then((buffer) => Buffer.from(buffer)),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr: stderr.trim() };
}

async function mustGitText(cwd: string, args: readonly string[]): Promise<string> {
  const res = await execGit(cwd, args);
  if (res.code !== 0) throw new Error(`git ${args.join(" ")} failed (${res.code}): ${res.stderr}`);
  return res.stdout.toString("utf8").trim();
}

async function mustGitBuffer(cwd: string, args: readonly string[]): Promise<Buffer> {
  const res = await execGit(cwd, args);
  if (res.code !== 0) throw new Error(`git ${args.join(" ")} failed (${res.code}): ${res.stderr}`);
  return res.stdout;
}

interface RawDiffEntry {
  readonly oldMode: string;
  readonly newMode: string;
  readonly oldSha: string;
  readonly newSha: string;
  readonly status: string;
  readonly path: string;
}

async function rawDiff(cwd: string, parent: string, commit: string): Promise<RawDiffEntry[]> {
  const raw = await mustGitBuffer(cwd, ["diff-tree", "-r", "--no-renames", "--raw", "-z", parent, commit]);
  const tokens = raw.toString("utf8").split("\0");
  const entries: RawDiffEntry[] = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const header = tokens[i]!;
    const path = tokens[i + 1]!;
    if (!header.startsWith(":")) continue;
    const fields = header.slice(1).split(" ");
    if (fields.length < 5) throw new Error(`Unrecognized git raw diff header: ${header}`);
    entries.push({
      oldMode: fields[0]!,
      newMode: fields[1]!,
      oldSha: fields[2]!,
      newSha: fields[3]!,
      status: fields[4]!,
      path,
    });
  }
  return entries;
}

interface TreeEntry {
  readonly path: string;
  readonly mode: string;
  readonly type: "blob";
  readonly sha: string | null;
}

function refPath(branch: string): string {
  return branch.split("/").map(encodeURIComponent).join("/");
}

async function getRemoteCommitTree(api: GitHubApi, repository: string, sha: string, cache: Map<string, string>): Promise<string> {
  const cached = cache.get(sha);
  if (cached) return cached;
  const commit = await api.request<{ tree: { sha: string } }>("GET", `/repos/${repository}/git/commits/${sha}`);
  cache.set(sha, commit.tree.sha);
  return commit.tree.sha;
}

async function getRemoteRef(api: GitHubApi, repository: string, branch: string): Promise<string | null> {
  try {
    const ref = await api.request<{ object: { sha: string } }>("GET", `/repos/${repository}/git/ref/heads/${refPath(branch)}`);
    return ref.object.sha;
  } catch (error) {
    if (error instanceof GitHubApiError && error.status === 404) return null;
    throw error;
  }
}

export async function publishSignedBranch(options: PublishSignedBranchOptions): Promise<PublishSignedBranchResult> {
  const { cwd, repository, api, branch, commits, expectedRemoteHead, force = false } = options;
  assert(commits.length > 0, "publishSignedBranch needs at least one commit");
  const localToRemote = new Map<string, string>(Object.entries(options.knownParentCommits ?? {}));
  const treeCache = new Map<string, string>();
  const published: { localSha: string; remoteSha: string }[] = [];
  let lastRemoteSha: string | null = null;

  for (const localSha of commits) {
    const parentLine = await mustGitText(cwd, ["rev-list", "--parents", "-n", "1", localSha]);
    const localParents = parentLine.split(" ").slice(1);
    if (localParents.length === 0) throw new Error(`Commit ${localSha.slice(0, 12)} has no parent to publish against`);
    const remoteParents = localParents.map((parent) => {
      const known = localToRemote.get(parent);
      if (!known) {
        throw new Error(`Commit ${localSha.slice(0, 12)} has parent ${parent.slice(0, 12)} that is not on GitHub yet`);
      }
      return known;
    });

    const firstParent = localParents[0]!;
    const baseTreeSha = await getRemoteCommitTree(api, repository, remoteParents[0]!, treeCache);
    const diff = await rawDiff(cwd, firstParent, localSha);
    const tree: TreeEntry[] = [];
    for (const entry of diff) {
      if (entry.status.startsWith("D")) {
        tree.push({ path: entry.path, mode: "100644", type: "blob", sha: null });
        continue;
      }
      if (entry.newMode === "160000") throw new Error(`Unsupported submodule change in ${localSha.slice(0, 12)}: ${entry.path}`);
      const content = await mustGitBuffer(cwd, ["cat-file", "blob", `${localSha}:${entry.path}`]);
      const blob = await api.request<{ sha: string }>("POST", `/repos/${repository}/git/blobs`, {
        content: content.toString("base64"),
        encoding: "base64",
      });
      const mode = entry.newMode === "100755" ? "100755" : entry.newMode === "120000" ? "120000" : "100644";
      tree.push({ path: entry.path, mode, type: "blob", sha: blob.sha });
    }

    const treeResponse = tree.length > 0
      ? await api.request<{ sha: string }>("POST", `/repos/${repository}/git/trees`, { base_tree: baseTreeSha, tree })
      : { sha: baseTreeSha };
    const message = await mustGitText(cwd, ["log", "-1", "--format=%B", localSha]);
    const created = await api.request<{
      sha: string;
      verification?: { verified?: boolean; reason?: string; signature?: string | null };
    }>("POST", `/repos/${repository}/git/commits`, {
      message,
      tree: treeResponse.sha,
      parents: remoteParents,
    });
    if (created.verification?.verified !== true || !created.verification.signature) {
      throw new Error(
        `GitHub did not sign commit ${String(created.sha ?? "").slice(0, 12)} (verified=${String(created.verification?.verified)} reason=${created.verification?.reason ?? "unknown"})`,
      );
    }
    localToRemote.set(localSha, created.sha);
    published.push({ localSha, remoteSha: created.sha });
    lastRemoteSha = created.sha;
  }

  assert(lastRemoteSha, "no commit was published");
  const current = await getRemoteRef(api, repository, branch);
  if (expectedRemoteHead === null) {
    if (current !== null) {
      throw new Error(`Branch ${branch} already exists at ${current.slice(0, 12)}; expected a new branch`);
    }
    await api.request("POST", `/repos/${repository}/git/refs`, { ref: `refs/heads/${branch}`, sha: lastRemoteSha });
  } else {
    if (current === null) throw new Error(`Branch ${branch} does not exist; expected ${expectedRemoteHead.slice(0, 12)}`);
    if (current !== expectedRemoteHead) {
      throw new Error(`Branch ${branch} head is ${current.slice(0, 12)}, expected ${expectedRemoteHead.slice(0, 12)}; lease failed`);
    }
    await api.request("PATCH", `/repos/${repository}/git/refs/heads/${refPath(branch)}`, { sha: lastRemoteSha, force });
  }
  return { headSha: lastRemoteSha, published };
}
