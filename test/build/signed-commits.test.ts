import { describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishSignedBranch, GitHubApiError, type GitHubApi, type SignedBranchPublisherInput } from "../../scripts/release/signed-commits";
import { runForwardMergeInRepo } from "../../scripts/release/forward-merge";
import { runDeclareNextMinorInRepo } from "../../scripts/release/declare-next-minor";
import { runWeeklyMinorInRepo } from "../../scripts/release/weekly-minor";
import { runBackportInRepo } from "../../scripts/release/backport";

const git = async (cwd: string, ...args: string[]): Promise<string> => {
  const proc = Bun.spawn(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed (${code}): ${stderr || stdout}`);
  return stdout.trim();
};

async function initRepo(): Promise<{ root: string; cwd: string }> {
  const root = await mkdtemp(join(tmpdir(), "mtrl-signed-commits-"));
  await git(root, "init", "-b", "main");
  await git(root, "config", "user.name", "Test");
  await git(root, "config", "user.email", "test@example.com");
  return { root, cwd: root };
}

interface ApiCall {
  method: string;
  path: string;
  body?: unknown;
}

interface FakeApiOptions {
  treeOfCommit?: Record<string, string>;
  refs?: Record<string, string>;
  verification?: { verified?: boolean; reason?: string; signature?: string | null };
}

function fakeApi(options: FakeApiOptions = {}) {
  const calls: ApiCall[] = [];
  const blobs = new Map<string, string>();
  const trees = new Map<string, unknown>();
  const commits = new Map<string, unknown>();
  const treeOfCommit = new Map<string, string>();
  const refs = new Map<string, string>();
  for (const [sha, tree] of Object.entries(options.treeOfCommit ?? {})) treeOfCommit.set(sha, tree);
  for (const [branch, sha] of Object.entries(options.refs ?? {})) refs.set(branch, sha);
  let blobCount = 0;
  let treeCount = 0;
  let commitCount = 0;
  const api: GitHubApi = {
    async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      calls.push({ method, path, body });
      if (method === "GET" && path.startsWith("/repos/o/r/git/commits/")) {
        const sha = path.slice("/repos/o/r/git/commits/".length);
        const tree = treeOfCommit.get(sha);
        if (!tree) throw new GitHubApiError(404, `commit ${sha} not found`);
        return { tree: { sha: tree } } as T;
      }
      if (method === "POST" && path === "/repos/o/r/git/blobs") {
        const payload = body as { content: string; encoding: string };
        const sha = `blob-${++blobCount}`;
        blobs.set(sha, Buffer.from(payload.content, payload.encoding === "base64" ? "base64" : "utf8").toString("utf8"));
        return { sha } as T;
      }
      if (method === "POST" && path === "/repos/o/r/git/trees") {
        const sha = `tree-${++treeCount}`;
        trees.set(sha, body);
        return { sha } as T;
      }
      if (method === "POST" && path === "/repos/o/r/git/commits") {
        const sha = `commit-${++commitCount}`;
        commits.set(sha, body);
        const tree = (body as { tree: string }).tree;
        treeOfCommit.set(sha, tree);
        const verification = options.verification ?? {
          verified: true,
          reason: "valid",
          signature: "-----BEGIN PGP SIGNATURE-----\ntest\n-----END PGP SIGNATURE-----",
        };
        return { sha, verification } as T;
      }
      if (method === "GET" && path.startsWith("/repos/o/r/git/ref/heads/")) {
        const branch = path.slice("/repos/o/r/git/ref/heads/".length);
        const sha = refs.get(branch);
        if (!sha) throw new GitHubApiError(404, `branch ${branch} not found`);
        return { object: { sha } } as T;
      }
      if (method === "POST" && path === "/repos/o/r/git/refs") {
        const payload = body as { ref: string; sha: string };
        refs.set(payload.ref.replace(/^refs\/heads\//, ""), payload.sha);
        return { ref: payload.ref, object: { sha: payload.sha } } as T;
      }
      if (method === "PATCH" && path.startsWith("/repos/o/r/git/refs/heads/")) {
        const branch = path.slice("/repos/o/r/git/refs/heads/".length);
        const payload = body as { sha: string; force?: boolean };
        refs.set(branch, payload.sha);
        return { ref: `refs/heads/${branch}`, object: { sha: payload.sha } } as T;
      }
      throw new Error(`unexpected API call ${method} ${path}`);
    },
  };
  return { api, calls, blobs, trees, commits, refs };
}

describe("publishSignedBranch (GitHub signing API)", () => {
  test("publishes a linear commit with exact tree changes and creates the branch", async () => {
    const repo = await initRepo();
    try {
      await writeFile(join(repo.cwd, "a.txt"), "one\n");
      await writeFile(join(repo.cwd, "gone.txt"), "bye\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "base");
      const base = await git(repo.cwd, "rev-parse", "HEAD");
      await writeFile(join(repo.cwd, "a.txt"), "two\n");
      await git(repo.cwd, "rm", "gone.txt");
      await mkdir(join(repo.cwd, "dir"));
      await writeFile(join(repo.cwd, "dir/new.txt"), "new\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "fix: change files", "-m", "Agent: GitHub Actions · backport");
      const commit = await git(repo.cwd, "rev-parse", "HEAD");

      const fake = fakeApi({ treeOfCommit: { "remote-A": "base-tree" } });
      const result = await publishSignedBranch({
        cwd: repo.cwd,
        repository: "o/r",
        api: fake.api,
        branch: "release/3.21.1",
        commits: [commit],
        knownParentCommits: { [base]: "remote-A" },
        expectedRemoteHead: null,
      });

      expect(result.headSha).toBe("commit-1");
      expect(fake.refs.get("release/3.21.1")).toBe("commit-1");
      const treeCall = fake.calls.find((c) => c.method === "POST" && c.path === "/repos/o/r/git/trees");
      expect(treeCall?.body).toMatchObject({ base_tree: "base-tree" });
      const entries = (treeCall?.body as { tree: { path: string; mode: string; sha: string | null }[] }).tree;
      const byPath = new Map(entries.map((entry) => [entry.path, entry]));
      expect(byPath.get("gone.txt")?.sha).toBeNull();
      expect(byPath.get("a.txt")?.mode).toBe("100644");
      expect(byPath.get("a.txt")?.sha).not.toBeNull();
      expect(byPath.get("dir/new.txt")?.sha).not.toBeNull();
      expect([...fake.blobs.values()].sort()).toEqual(["new\n", "two\n"]);
      const commitCall = fake.calls.find((c) => c.method === "POST" && c.path === "/repos/o/r/git/commits");
      expect(commitCall?.body).toMatchObject({
        message: "fix: change files\n\nAgent: GitHub Actions · backport",
        tree: "tree-1",
        parents: ["remote-A"],
      });
      // GitHub signs an installation-token API commit only without custom author/committer.
      expect(Object.keys(commitCall?.body as Record<string, unknown>).sort()).toEqual(["message", "parents", "tree"]);
      const refCall = fake.calls.find((c) => c.method === "POST" && c.path === "/repos/o/r/git/refs");
      expect(refCall?.body).toEqual({ ref: "refs/heads/release/3.21.1", sha: "commit-1" });
    } finally {
      await rm(repo.root, { recursive: true, force: true });
    }
  });

  test("publishes a two-parent merge commit with both parents and merged tree changes", async () => {
    const repo = await initRepo();
    try {
      await writeFile(join(repo.cwd, "a.txt"), "one\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "base");
      await git(repo.cwd, "checkout", "-b", "next");
      await writeFile(join(repo.cwd, "next.txt"), "next\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "next change");
      const nextSha = await git(repo.cwd, "rev-parse", "HEAD");
      await git(repo.cwd, "checkout", "main");
      await writeFile(join(repo.cwd, "main.txt"), "main\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "main change");
      const mainSha = await git(repo.cwd, "rev-parse", "HEAD");
      await git(repo.cwd, "checkout", "next");
      await git(repo.cwd, "merge", "--no-ff", "main", "-m", "chore(release): forward-merge v3.21.1 from main into next");
      const mergeSha = await git(repo.cwd, "rev-parse", "HEAD");

      const fake = fakeApi({ treeOfCommit: { "remote-next": "tree-next", "remote-main": "tree-main" } });
      const result = await publishSignedBranch({
        cwd: repo.cwd,
        repository: "o/r",
        api: fake.api,
        branch: "forward-merge/v3.21.1",
        commits: [mergeSha],
        knownParentCommits: { [nextSha]: "remote-next", [mainSha]: "remote-main" },
        expectedRemoteHead: null,
      });

      expect(result.headSha).toBe("commit-1");
      const commitCall = fake.calls.find((c) => c.method === "POST" && c.path === "/repos/o/r/git/commits");
      expect(commitCall?.body).toMatchObject({
        message: "chore(release): forward-merge v3.21.1 from main into next",
        tree: "tree-1",
        parents: ["remote-next", "remote-main"],
      });
      const treeCall = fake.calls.find((c) => c.method === "POST" && c.path === "/repos/o/r/git/trees");
      expect(treeCall?.body).toMatchObject({ base_tree: "tree-next" });
      const entries = (treeCall?.body as { tree: { path: string; sha: string | null }[] }).tree;
      expect(entries.some((entry) => entry.path === "main.txt")).toBe(true);
      expect([...fake.blobs.values()]).toEqual(["main\n"]);
    } finally {
      await rm(repo.root, { recursive: true, force: true });
    }
  });

  test("updates an existing branch only on the exact lease, and refuses a changed head", async () => {
    const repo = await initRepo();
    try {
      await writeFile(join(repo.cwd, "a.txt"), "one\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "base");
      const base = await git(repo.cwd, "rev-parse", "HEAD");
      await writeFile(join(repo.cwd, "a.txt"), "two\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "next");
      const commit = await git(repo.cwd, "rev-parse", "HEAD");

      const mismatch = fakeApi({ treeOfCommit: { base: "base-tree" }, refs: { "release/3.21.1": "changed-head" } });
      await expect(
        publishSignedBranch({
          cwd: repo.cwd,
          repository: "o/r",
          api: mismatch.api,
          branch: "release/3.21.1",
          commits: [commit],
          knownParentCommits: { [base]: "base" },
          expectedRemoteHead: "old-head",
        }),
      ).rejects.toThrow(/lease failed/);
      expect(mismatch.calls.some((c) => c.method === "PATCH")).toBe(false);
      expect(mismatch.refs.get("release/3.21.1")).toBe("changed-head");

      const match = fakeApi({ treeOfCommit: { base: "base-tree" }, refs: { "release/3.21.1": "old-head" } });
      const result = await publishSignedBranch({
        cwd: repo.cwd,
        repository: "o/r",
        api: match.api,
        branch: "release/3.21.1",
        commits: [commit],
        knownParentCommits: { [base]: "base" },
        expectedRemoteHead: "old-head",
        force: true,
      });
      expect(result.headSha).toBe("commit-1");
      const patch = match.calls.find((c) => c.method === "PATCH");
      expect(patch?.path).toBe("/repos/o/r/git/refs/heads/release/3.21.1");
      expect(patch?.body).toEqual({ sha: "commit-1", force: true });

      const existing = fakeApi({ treeOfCommit: { base: "base-tree" }, refs: { "release/3.21.1": "old-head" } });
      await expect(
        publishSignedBranch({
          cwd: repo.cwd,
          repository: "o/r",
          api: existing.api,
          branch: "release/3.21.1",
          commits: [commit],
          knownParentCommits: { [base]: "base" },
          expectedRemoteHead: null,
        }),
      ).rejects.toThrow(/already exists/);
    } finally {
      await rm(repo.root, { recursive: true, force: true });
    }
  });

  test("refuses to continue when GitHub does not return a verified signature", async () => {
    const repo = await initRepo();
    try {
      await writeFile(join(repo.cwd, "a.txt"), "one\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "base");
      const base = await git(repo.cwd, "rev-parse", "HEAD");
      await writeFile(join(repo.cwd, "a.txt"), "two\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "next");
      const commit = await git(repo.cwd, "rev-parse", "HEAD");

      for (const verification of [
        { verified: false, reason: "unsigned", signature: null },
        { verified: true, reason: "valid", signature: null },
      ]) {
        const fake = fakeApi({ treeOfCommit: { base: "base-tree" }, verification });
        await expect(
          publishSignedBranch({
            cwd: repo.cwd,
            repository: "o/r",
            api: fake.api,
            branch: "release/3.21.1",
            commits: [commit],
            knownParentCommits: { [base]: "base" },
            expectedRemoteHead: null,
          }),
        ).rejects.toThrow(/did not sign/);
        expect(fake.refs.size).toBe(0);
      }
    } finally {
      await rm(repo.root, { recursive: true, force: true });
    }
  });
});

describe("release runners publish through the signing API when injected", () => {
  test("forward-merge and declare pass their commit and known parents to the signed publisher", async () => {
    const repo = await initRepo();
    try {
      await writeFile(join(repo.cwd, "package.json"), JSON.stringify({ name: "material", version: "3.21.1" }, null, 2) + "\n");
      await writeFile(join(repo.cwd, "a.txt"), "one\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "release 3.21.1");
      await git(repo.cwd, "checkout", "-b", "next");
      await writeFile(join(repo.cwd, "next.txt"), "next\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "next work");
      await git(repo.cwd, "checkout", "main");
      await writeFile(join(repo.cwd, "main.txt"), "main\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "main work");
      const mainSha = await git(repo.cwd, "rev-parse", "main");
      const nextSha = await git(repo.cwd, "rev-parse", "next");

      let fmInput: SignedBranchPublisherInput | undefined;
      const fm = await runForwardMergeInRepo({
        cwd: repo.cwd,
        remote: "origin",
        mainRef: "main",
        nextRef: "next",
        version: "3.21.1",
        npmLatestVersion: "3.21.1",
        push: true,
        publishSignedBranch: async (input) => {
          fmInput = input;
          return { headSha: "signed-merge", published: [] };
        },
      });
      expect(fm.status).toBe("merged");
      if (fm.status !== "merged") throw new Error("expected merged result");
      expect(fm.headSha).toBe("signed-merge");
      expect(fmInput?.branch).toBe("forward-merge/v3.21.1");
      expect(fmInput?.expectedRemoteHead).toBeNull();
      expect(fmInput?.commits).toHaveLength(1);
      expect(fmInput?.knownParentCommits).toEqual({ [nextSha]: nextSha, [mainSha]: mainSha });

      await git(repo.cwd, "checkout", "next");
      await mkdir(join(repo.cwd, "conformance/matrix"), { recursive: true });
      await writeFile(join(repo.cwd, "conformance/matrix/index.json"), JSON.stringify({ schema: 1, material: "3.22.0" }, null, 2) + "\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "matrix index");
      const declareBase = await git(repo.cwd, "rev-parse", "next");
      let declareInput: SignedBranchPublisherInput | undefined;
      const declared = await runDeclareNextMinorInRepo({
        cwd: repo.cwd,
        remote: "origin",
        nextRef: "next",
        publishedVersion: "3.21.0",
        existingTags: ["v3.21.0", "v3.21.1"],
        push: true,
        publishSignedBranch: async (input) => {
          declareInput = input;
          return { headSha: "signed-declare", published: [] };
        },
      });
      expect(declared.status).toBe("declared");
      if (declared.status !== "declared") throw new Error("expected declared result");
      expect(declared.headSha).toBe("signed-declare");
      expect(declareInput?.branch).toBe("chore/next-3.22.0");
      expect(declareInput?.commits).toHaveLength(1);
      expect(declareInput?.knownParentCommits).toEqual({ [declareBase]: declareBase });
      expect(declareInput?.expectedRemoteHead).toBeNull();
    } finally {
      await rm(repo.root, { recursive: true, force: true });
    }
  });

  test("weekly-minor and backport (new and reused stripped branch) publish signed commits with the right lease", async () => {
    const repo = await initRepo();
    try {
      await writeFile(join(repo.cwd, "package.json"), JSON.stringify({ name: "material", version: "3.21.0" }, null, 2) + "\n");
      await writeFile(join(repo.cwd, "CHANGELOG.md"), "# Changelog\n\n## [Unreleased]\n\n## [3.21.0] - 2026-12-18\n");
      await writeFile(join(repo.cwd, "app.ts"), "export const value = 1;\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "release 3.21.0");
      await git(repo.cwd, "tag", "v3.21.0");
      await git(repo.cwd, "checkout", "-b", "next");
      await mkdir(join(repo.cwd, ".changes"), { recursive: true });
      await writeFile(join(repo.cwd, ".changes", "feature.md"), "Section: Added\n\n**App**: feature (#1)\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "feat(app): feature");
      const nextSha = await git(repo.cwd, "rev-parse", "next");
      await git(repo.cwd, "checkout", "main");

      let weeklyInput: SignedBranchPublisherInput | undefined;
      const cut = await runWeeklyMinorInRepo({
        cwd: repo.cwd,
        remote: "origin",
        nextRef: "next",
        openReleaseBranches: [],
        push: true,
        prepare: async (cwd, version) => {
          const pkg = JSON.parse(await Bun.file(join(cwd, "package.json")).text());
          pkg.version = version;
          await writeFile(join(cwd, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
          await git(cwd, "add", "package.json");
          await git(cwd, "commit", "-m", `chore(release): ${version}`, "-m", "Agent: GitHub Actions · weekly-minor");
          return { sizeLine: "Size: 1 B packed." };
        },
        publishSignedBranch: async (input) => {
          weeklyInput = input;
          return { headSha: "signed-weekly", published: [] };
        },
      });
      expect(cut.status).toBe("cut");
      if (cut.status !== "cut") throw new Error("expected cut");
      expect(cut.headSha).toBe("signed-weekly");
      expect(weeklyInput?.branch).toBe("release/3.22.0");
      expect(weeklyInput?.commits).toHaveLength(1);
      expect(weeklyInput?.knownParentCommits).toEqual({ [nextSha]: nextSha });
      expect(weeklyInput?.expectedRemoteHead).toBeNull();

      await git(repo.cwd, "checkout", "-b", "fix/one", "main");
      await mkdir(join(repo.cwd, ".changes"), { recursive: true });
      await writeFile(join(repo.cwd, ".changes", "fix-one.md"), "Section: Fixed\n\n**Button**: fix (#2)\n");
      await writeFile(join(repo.cwd, "app.ts"), "export const value = 2;\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "fix(app): bump");
      const fixSha = await git(repo.cwd, "rev-parse", "HEAD");
      await git(repo.cwd, "checkout", "main");
      const mainSha = await git(repo.cwd, "rev-parse", "main");
      const prepare = async (cwd: string, version: string) => {
        await writeFile(join(cwd, "RELEASE.txt"), version);
        await git(cwd, "add", "RELEASE.txt");
        await git(cwd, "commit", "-m", `release: bump material to ${version}`, "-m", "Agent: GitHub Actions · backport");
        return { sizeLine: "Size: 1 B packed." };
      };

      let backportInput: SignedBranchPublisherInput | undefined;
      const fresh = await runBackportInRepo({
        cwd: repo.cwd,
        remote: "origin",
        mainRef: "main",
        commitSha: fixSha,
        prNumber: 2,
        prTitle: "fix(app): bump",
        openReleaseBranches: [],
        push: true,
        prepare,
        publishSignedBranch: async (input) => {
          backportInput = input;
          return { headSha: "signed-backport", published: [] };
        },
      });
      expect(fresh.status).toBe("ok");
      if (fresh.status !== "ok") throw new Error("expected ok");
      expect(fresh.headSha).toBe("signed-backport");
      expect(backportInput?.branch).toBe("release/3.21.1");
      expect(backportInput?.commits).toHaveLength(2);
      expect(backportInput?.knownParentCommits).toEqual({ [mainSha]: mainSha });
      expect(backportInput?.expectedRemoteHead).toBeNull();
      expect(backportInput?.force).toBe(false);

      // Reused open branch: its remote head carries the previous release commit,
      // which the next backport strips and replaces; the lease pins that old head.
      const oldHead = await git(repo.cwd, "rev-parse", "release/3.21.1");
      const oldParent = await git(repo.cwd, "rev-parse", `${oldHead}~1`);
      await git(repo.cwd, "update-ref", "refs/remotes/origin/release/3.21.1", oldHead);
      await git(repo.cwd, "checkout", "-b", "fix/two", "main");
      await writeFile(join(repo.cwd, "other.ts"), "export const other = 2;\n");
      await git(repo.cwd, "add", ".");
      await git(repo.cwd, "commit", "-m", "fix(other): second");
      const fixSha2 = await git(repo.cwd, "rev-parse", "HEAD");
      await git(repo.cwd, "checkout", "main");
      let reusedInput: SignedBranchPublisherInput | undefined;
      const reused = await runBackportInRepo({
        cwd: repo.cwd,
        remote: "origin",
        mainRef: "main",
        commitSha: fixSha2,
        prNumber: 3,
        prTitle: "fix(other): second",
        openReleaseBranches: ["release/3.21.1"],
        push: true,
        prepare,
        publishSignedBranch: async (input) => {
          reusedInput = input;
          return { headSha: "signed-reused", published: [] };
        },
      });
      if (reused.status !== "ok") throw new Error(`expected ok: ${reused.detail}`);
      expect(reused.status).toBe("ok");
      expect(reused.headSha).toBe("signed-reused");
      expect(reusedInput?.expectedRemoteHead).toBe(oldHead);
      expect(reusedInput?.force).toBe(true);
      expect(reusedInput?.knownParentCommits).toEqual({ [oldParent]: oldParent });
      expect(reusedInput?.commits).toHaveLength(2);
    } finally {
      await rm(repo.root, { recursive: true, force: true });
    }
  });
});
