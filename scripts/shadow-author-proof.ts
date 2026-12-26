import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCommitAuthorLab } from "./release-on-merge";

export interface Commit {
  parents: readonly string[];
  tree: string;
  message: string;
}

export interface AuthorGraph {
  read(sha: string): Commit;
  introduced(base: string, head: string): readonly string[];
  cleanMerge(left: string, right: string): string | null;
}

type Author = { kind: "agent"; lab: string } | { kind: "outside"; author: string };
export type SourceReceipt = Author & { original?: string };

interface Authors {
  labs: readonly string[];
  outsideAuthors: readonly string[];
}

interface Boundary {
  repositoryId: number;
  head: string;
  tree: string;
}

interface HistoryInput {
  base: string;
  head: string;
  receipts: ReadonlyMap<string, SourceReceipt>;
  repositoryId?: number;
  prefix?: Boundary & Authors;
}

const shaPattern = /^[0-9a-f]{40}$/;
const agentLine = /^Agent:/i;
const provenanceLine = /^\(cherry picked from commit ([0-9a-f]{40})\)$/;

function requireSha(sha: string): string {
  if (!shaPattern.test(sha)) throw new Error(`Invalid object ID: ${sha}`);
  return sha;
}

function readAttribution(message: string, sha: string) {
  if (message.includes("\0")) throw new Error(`Invalid commit message at ${sha}`);
  const cleanMessage = message.trimEnd();
  const lines = cleanMessage.split(/\r?\n/);
  const paragraphs = cleanMessage.split(/\r?\n[ \t]*\r?\n/);
  const trailerLines = paragraphs.at(-1)?.split(/\r?\n/) ?? [];
  const trailers = trailerLines.filter((line) => agentLine.test(line));
  const parsed = parseCommitAuthorLab(message);
  const terminal = agentLine.test(lines.at(-1) ?? "");
  const trailerParagraph = paragraphs.length > 1 &&
    trailerLines.every((line) => /^[a-z][a-z0-9-]*:[ \t]+\S/i.test(line));
  if (trailers.length > 1 || (parsed && (!terminal || !trailerParagraph)) || (trailers.length && !parsed)) {
    throw new Error(`Invalid or conflicting Agent attribution at ${sha}`);
  }

  const provenance = lines.flatMap((line) => {
    const match = provenanceLine.exec(line);
    return match ? [match[1]!] : [];
  });
  if (provenance.length > 1) throw new Error(`Conflicting backport provenance at ${sha}`);
  return { lab: parsed?.lab, original: provenance[0] };
}

/**
 * Calculate the author set in shadow. Receipts and prefix certificates are
 * inputs from the independent verifier after authentication and repository
 * binding. Candidate files, commit prose and host pagination cannot supply them.
 */
export function proveAuthorHistory(graph: AuthorGraph, input: HistoryInput): Authors {
  const { base, head, receipts, prefix } = input;
  graph.read(base);
  graph.read(head);
  const history = graph.introduced(base, head);
  const labs = new Set<string>();
  const outsideAuthors = new Set<string>();
  const certified = new Set<string>();
  if (prefix) {
    if (prefix.repositoryId !== input.repositoryId || !history.includes(prefix.head) ||
        graph.read(prefix.head).tree !== prefix.tree) {
      throw new Error("Certified prefix does not match the repository, introduced history and tree");
    }
    for (const sha of graph.introduced(base, prefix.head)) certified.add(sha);
    for (const lab of prefix.labs) labs.add(lab);
    for (const author of prefix.outsideAuthors) outsideAuthors.add(author);
  }

  for (const sha of history) {
    if (certified.has(sha)) continue;
    const commit = graph.read(sha);
    const { lab, original } = readAttribution(commit.message, sha);
    const receipt = receipts.get(sha);
    if (!receipt) {
      const [left, right] = commit.parents;
      if (!lab && !original && commit.parents.length === 2 && left !== right && left && right) {
        graph.read(left);
        graph.read(right);
        if (graph.cleanMerge(left, right) !== commit.tree) {
          throw new Error(`Tree at ${sha} is not an exact clean merge`);
        }
        continue;
      }
      throw new Error(`Missing verified author at ${sha}`);
    }

    if (receipt.kind === "agent" ? receipt.lab !== lab : lab !== undefined) {
      throw new Error(`Conflicting author receipt at ${sha}`);
    }
    if (receipt.original !== original) throw new Error(`Backport provenance mismatch at ${sha}`);

    const seen = new Set([sha]);
    let author: SourceReceipt | undefined = receipt;
    while (author) {
      if (author.kind === "agent") labs.add(author.lab);
      else outsideAuthors.add(author.author);
      if (!author.original) break;
      const source = requireSha(author.original);
      if (seen.has(source)) throw new Error(`Cyclic backport provenance at ${sha}`);
      seen.add(source);
      author = receipts.get(source);
      if (!author) throw new Error(`Missing verified backport source ${source} at ${sha}`);
    }
  }

  return { labs: [...labs].sort(), outsideAuthors: [...outsideAuthors].sort() };
}

interface HistoryOnlyInput {
  repositoryId: number;
  base: string;
  head: string;
  release: Boundary;
  merged?: string;
}

function hasParents(commit: Commit, first: string, second: string): boolean {
  return commit.parents.length === 2 && commit.parents[0] === first && commit.parents[1] === second;
}

/** Check the history-only graph against a separately verified release certificate. */
export function proveHistoryOnlySync(graph: AuthorGraph, input: HistoryOnlyInput): string {
  const { base, head, release, merged } = input;
  const tree = graph.read(base).tree;
  if (release.repositoryId !== input.repositoryId ||
      graph.read(release.head).tree !== release.tree ||
      graph.introduced(base, release.head).length === 0) {
    throw new Error("Release evidence does not bind distinct history in the same repository");
  }
  const sync = graph.read(head);
  if (!hasParents(sync, base, release.head) || sync.tree !== tree) {
    throw new Error("History-only sync head does not match the live base, release tip and unchanged tree");
  }
  if (merged !== undefined) {
    const outer = graph.read(merged);
    if (!hasParents(outer, base, head) || outer.tree !== tree) {
      throw new Error("History-only outer merge does not match the ordered parents and unchanged tree");
    }
  }
  return tree;
}

const gitEnvironment = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_GRAFT_FILE: "/dev/null",
  GIT_ATTR_NOSYSTEM: "1",
  GIT_NO_LAZY_FETCH: "1",
};

function git(cwd: string, args: string[], input?: string, allowConflict = false): Buffer | null {
  const result = spawnSync("git", ["--no-replace-objects", ...args], {
    cwd, env: gitEnvironment, input, maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (allowConflict && result.status === 1) return null;
  if (result.status !== 0) throw new Error(`Git ${args[0]} failed: ${result.stderr.toString().trim()}`);
  return result.stdout;
}

function output(cwd: string, args: string[]): string {
  return git(cwd, args)!.toString().trim();
}

function loadCommits(cwd: string, shas: readonly string[], commits: Map<string, Commit>) {
  const missing = shas.filter((sha) => !commits.has(sha));
  if (!missing.length) return;
  const raw = git(cwd, ["cat-file", "--batch"], `${missing.join("\n")}\n`)!;
  let offset = 0;
  for (const sha of missing) {
    const end = raw.indexOf(10, offset);
    const [oid, type, size] = raw.toString("ascii", offset, end).split(" ");
    const length = Number(size);
    if (end < 0 || oid !== sha || type !== "commit" || !Number.isSafeInteger(length) ||
        length < 1 || raw[end + 1 + length] !== 10) {
      throw new Error(`Missing or invalid commit ${sha}`);
    }
    const body = raw.toString("utf8", end + 1, end + 1 + length);
    const separator = body.indexOf("\n\n");
    if (separator < 0) throw new Error(`Invalid commit headers at ${sha}`);
    const headers = body.slice(0, separator).split("\n");
    const tree = requireSha(headers[0]?.slice(5) ?? "");
    if (!headers[0]?.startsWith("tree ")) throw new Error(`No tree at ${sha}`);
    const parents = headers.filter((line) => line.startsWith("parent ")).map((line) => requireSha(line.slice(7)));
    commits.set(sha, { tree, parents, message: body.slice(separator + 2) });
    offset = end + length + 2;
  }
}

/**
 * Use an isolated object store for merge-tree, which writes temporary objects.
 * Pass the Git version from the protected policy. No candidate checkout or local
 * repository config is used for graph traversal or merge execution.
 */
export function withGitAuthorGraph<T>(repository: string, gitVersion: string, run: (graph: AuthorGraph) => T): T {
  if (output(repository, ["--version"]) !== gitVersion) throw new Error("Git version does not match the proof policy");
  if (output(repository, ["rev-parse", "--is-shallow-repository"]) !== "false") {
    throw new Error("Author proof requires full history");
  }
  const objects = output(repository, ["rev-parse", "--path-format=absolute", "--git-path", "objects"]);
  if (objects.includes("\n")) throw new Error("Invalid source object path");
  const scratch = mkdtempSync(join(tmpdir(), "material-author-proof-"));
  try {
    output(scratch, ["init", "--bare", "--template=", "--object-format=sha1"]);
    mkdirSync(join(scratch, "objects", "info"), { recursive: true });
    writeFileSync(join(scratch, "objects", "info", "alternates"), `${objects}\n`);
    const commits = new Map<string, Commit>();
    return run({
      read(sha) {
        loadCommits(scratch, [requireSha(sha)], commits);
        return commits.get(sha)!;
      },
      introduced(base, head) {
        const list = output(scratch, ["rev-list", "--topo-order", `${requireSha(base)}..${requireSha(head)}`]);
        const shas = list ? list.split("\n").map(requireSha) : [];
        loadCommits(scratch, shas, commits);
        return shas;
      },
      cleanMerge(left, right) {
        const merged = git(scratch, ["merge-tree", "--write-tree", requireSha(left), requireSha(right)], undefined, true);
        return merged ? requireSha(merged.toString().trim()) : null;
      },
    });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
