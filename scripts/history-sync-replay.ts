// Read-only Git facts for the history-only sync exemption.
//
// Fetch immutable commit objects into an isolated bare repository under the
// temporary directory and read the head commit, its two parents and their
// trees, plus the count of distinct commits reachable from the second parent
// but not the first parent. No working tree, hooks, credential files or PR
// scripts are used.
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HistorySyncReplay } from "./history-sync";

export interface ReplayHistorySyncOptions {
  source: string;
  head: string;
  fetchRefs?: string[];
  env?: NodeJS.ProcessEnv;
}

const FULL_SHA = /^[0-9a-f]{40}$/;

const git = (cwd: string, args: readonly string[], env: NodeJS.ProcessEnv, timeout = 180_000) => {
  const proc = Bun.spawnSync(["git", "-C", cwd, "-c", "core.hooksPath=/dev/null", ...args], {
    env,
    stdout: "pipe",
    stderr: "pipe",
    timeout,
  });
  return { code: proc.exitCode ?? 1, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
};

const parseCommit = (raw: string): { tree: string; parents: string[] } | null => {
  const separator = raw.indexOf("\n\n");
  if (separator < 0) return null;
  const headers = raw.slice(0, separator).split("\n");
  let tree: string | null = null;
  const parents: string[] = [];
  for (const line of headers) {
    if (line.startsWith("tree ")) tree = line.slice(5).trim();
    else if (line.startsWith("parent ")) parents.push(line.slice(7).trim());
  }
  if (!tree || !FULL_SHA.test(tree)) return null;
  return { tree, parents };
};

export const replayHistorySyncInGitRepo = async (options: ReplayHistorySyncOptions): Promise<HistorySyncReplay> => {
  const { source, head } = options;
  const failed = (reason: string, extra: Partial<HistorySyncReplay> = {}): HistorySyncReplay => ({
    ok: false,
    reason,
    head,
    parents: [],
    headTree: "",
    treeEqualsFirstParent: false,
    ...extra,
  });
  if (!FULL_SHA.test(head)) return failed("head must be a full 40-character SHA");
  if (!source) return failed("no Git source to fetch immutable objects from");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "true",
    LC_ALL: "C",
    ...(options.env ?? {}),
  };
  const scratch = mkdtempSync(join(tmpdir(), "mtrl-history-sync-"));
  const repo = join(scratch, "repo.git");
  try {
    mkdirSync(repo, { recursive: true });
    const init = git(scratch, ["init", "--bare", "--quiet", repo], env);
    if (init.code !== 0) return failed(`git init failed: ${init.stderr.trim().slice(0, 200)}`);
    const refs = options.fetchRefs && options.fetchRefs.length > 0 ? options.fetchRefs : [head];
    const fetch = git(repo, ["fetch", "--no-tags", "--no-recurse-submodules", "--quiet", source, ...refs], env);
    if (fetch.code !== 0) return failed(`fetching immutable objects failed: ${(fetch.stderr || fetch.stdout).trim().slice(0, 300)}`);
    const shallow = git(repo, ["rev-parse", "--is-shallow-repository"], env);
    if (shallow.code !== 0 || shallow.stdout.trim() === "true") {
      return failed("fetched repository is shallow", { truncated: true });
    }
    const cat = (sha: string) => {
      const res = git(repo, ["cat-file", "commit", sha], env);
      return res.code === 0 ? parseCommit(res.stdout) : null;
    };
    const headCommit = cat(head);
    if (!headCommit) return failed(`head commit ${head.slice(0, 12)} is missing from the isolated repository`);
    const parents = headCommit.parents;
    const firstParentTree = parents[0] ? cat(parents[0])?.tree : undefined;
    const secondParentTree = parents[1] ? cat(parents[1])?.tree : undefined;
    if (parents[0] && !firstParentTree) return failed(`first parent ${parents[0].slice(0, 12)} is missing from the isolated repository`, { headTree: headCommit.tree, parents });
    if (parents[1] && !secondParentTree) return failed(`second parent ${parents[1].slice(0, 12)} is missing from the isolated repository`, { headTree: headCommit.tree, parents });
    let secondParentDistinctHistory: number | undefined;
    if (parents.length === 2) {
      const [firstParent, secondParent] = parents as [string, string];
      if (!FULL_SHA.test(firstParent) || !FULL_SHA.test(secondParent)) {
        return failed("a two-parent replay has a parent that is not a full SHA", {
          headTree: headCommit.tree,
          parents,
          ...(firstParentTree ? { firstParentTree } : {}),
          ...(secondParentTree ? { secondParentTree } : {}),
        });
      }
      const revList = git(repo, ["rev-list", "--count", secondParent, `^${firstParent}`], env);
      const countText = revList.stdout.trim();
      if (revList.code !== 0 || !/^\d+$/.test(countText) || !Number.isSafeInteger(Number(countText))) {
        const detail = (revList.stderr || revList.stdout).trim().slice(0, 200) || "inconclusive output";
        return failed(`could not read distinct history from second parent ${secondParent.slice(0, 12)} outside first parent ${firstParent.slice(0, 12)}: ${detail}; failing closed`, {
          headTree: headCommit.tree,
          parents,
          ...(firstParentTree ? { firstParentTree } : {}),
          ...(secondParentTree ? { secondParentTree } : {}),
        });
      }
      secondParentDistinctHistory = Number(countText);
    }
    return {
      ok: true,
      head,
      parents,
      headTree: headCommit.tree,
      ...(firstParentTree ? { firstParentTree } : {}),
      ...(secondParentTree ? { secondParentTree } : {}),
      ...(secondParentDistinctHistory !== undefined ? { secondParentDistinctHistory } : {}),
      treeEqualsFirstParent: Boolean(firstParentTree) && headCommit.tree === firstParentTree,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};
