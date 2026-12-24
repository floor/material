import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import {
  proveAuthorHistory,
  proveHistoryOnlySync,
  withGitAuthorGraph,
  type AuthorGraph,
  type Commit,
  type SourceReceipt,
} from "../../scripts/shadow-author-proof";

const id = (n: number) => n.toString(16).padStart(40, "0");
const base = id(1);
const tree = id(900);
const agent = "Subject\n\nAgent: Gemini Neon 4 · medium · builder\n";

function fixtures() {
  const commits = new Map<string, Commit>();
  const receipts = new Map<string, SourceReceipt>();
  const automatic = new Map<string, string>();
  function add(sha: string, parents: string[], message = "", commitTree = tree) {
    commits.set(sha, { parents, tree: commitTree, message });
  }
  add(base, []);
  const graph: AuthorGraph = {
    read(sha) {
      const commit = commits.get(sha);
      if (!commit) throw new Error(`Missing commit ${sha}`);
      return commit;
    },
    introduced(from, to) {
      const walk = (sha: string, seen = new Set<string>()) => {
        if (seen.has(sha)) return seen;
        seen.add(sha);
        for (const parent of graph.read(sha).parents) walk(parent, seen);
        return seen;
      };
      const excluded = walk(from);
      return [...walk(to)].filter((sha) => !excluded.has(sha));
    },
    cleanMerge(left, right) {
      return automatic.get(`${left}:${right}`) ?? null;
    },
  };
  return { graph, receipts, automatic, add };
}

test("attributes both sides of an exact clean merge and preserves outside identity", () => {
  const { graph, receipts, automatic, add } = fixtures();
  const left = id(2), right = id(3), head = id(4);
  add(left, [base], agent);
  add(right, [base]);
  add(head, [left, right]);
  automatic.set(`${left}:${right}`, tree);
  receipts.set(left, { kind: "agent", lab: "google" });
  receipts.set(right, { kind: "outside", author: "github:12345" });
  expect(proveAuthorHistory(graph, { base, head, receipts })).toEqual({
    labs: ["google"], outsideAuthors: ["github:12345"],
  });
  add(head, [left, right], "", id(901));
  expect(() => proveAuthorHistory(graph, { base, head, receipts })).toThrow(/exact clean merge/);
  add(head, [left, right], agent, id(901));
  receipts.set(head, { kind: "agent", lab: "google" });
  expect(proveAuthorHistory(graph, { base, head, receipts }).labs).toEqual(["google"]);
  add(head, [left, id(99)]);
  expect(() => proveAuthorHistory(graph, { base, head, receipts })).toThrow(/Missing commit/);
});

test("rejects an unverified author past commit 250, then includes that lab when verified", () => {
  const { graph, receipts, add } = fixtures();
  for (let n = 2; n <= 252; n++) {
    add(id(n), [id(n - 1)], n === 2 ? agent : agent.replace("Gemini", "Claude"));
    if (n !== 2) receipts.set(id(n), { kind: "agent", lab: "anthropic" });
  }
  const input = { base, head: id(252), receipts };
  expect(() => proveAuthorHistory(graph, input)).toThrow(id(2));
  receipts.set(id(2), { kind: "agent", lab: "google" });
  expect(proveAuthorHistory(graph, input).labs).toEqual(["anthropic", "google"]);
});

test("binds a certified prefix to its repository and tree and attributes newer backports", () => {
  const { graph, receipts, add } = fixtures();
  const prefix = id(2), head = id(3), original = id(9);
  add(prefix, [base]);
  add(head, [prefix], `Backport\n\n(cherry picked from commit ${original})\n\n${agent.split("\n\n")[1]}`);
  receipts.set(head, { kind: "agent", lab: "google", original });
  receipts.set(original, { kind: "agent", lab: "openai" });
  const input = {
    base, head, receipts, repositoryId: 7,
    prefix: { repositoryId: 7, head: prefix, tree, labs: ["anthropic"], outsideAuthors: [] },
  };
  expect(proveAuthorHistory(graph, input).labs).toEqual(["anthropic", "google", "openai"]);
  expect(() => proveAuthorHistory(graph, { ...input, repositoryId: 8 })).toThrow(/prefix/);
  expect(() => proveAuthorHistory(graph, { ...input, prefix: { ...input.prefix, tree: id(901) } })).toThrow(/prefix/);
  receipts.set(head, { kind: "agent", lab: "google", original: id(10) });
  expect(() => proveAuthorHistory(graph, input)).toThrow(/provenance/);
});

test("a history-only sync verifies both ordered merge boundaries and the unchanged tree", () => {
  const { graph, add } = fixtures();
  const release = id(2), head = id(3), merged = id(4), intermediate = id(5);
  add(release, []);
  add(head, [base, release]);
  add(merged, [base, head]);
  add(intermediate, [release]);
  const input = { repositoryId: 7, base, head, release: { repositoryId: 7, head: release, tree } };
  expect(proveHistoryOnlySync(graph, input)).toBe(tree);
  expect(proveHistoryOnlySync(graph, { ...input, merged })).toBe(tree);
  add(merged, [head, base]);
  expect(() => proveHistoryOnlySync(graph, { ...input, merged })).toThrow(/outer merge/);
  add(head, [base, intermediate]);
  expect(() => proveHistoryOnlySync(graph, input)).toThrow(/sync head/);
});

test("uses Git to replay ordered parents without writing scratch trees to the checkout", () => {
  const repository = mkdtempSync(join(tmpdir(), "material-author-test-"));
  function git(args: string[], input?: string) {
    return execFileSync("git", args, { cwd: repository, encoding: "utf8", input }).trim();
  }
  try {
    git(["init", "--quiet", "--initial-branch=main"]);
    git(["config", "user.name", "Fixture"]);
    git(["config", "user.email", "fixture@example.test"]);
    git(["commit", "--quiet", "--allow-empty", "-m", "Base"]);
    const start = git(["rev-parse", "HEAD"]);
    writeFileSync(join(repository, "one"), "first");
    git(["add", "one"]);
    git(["commit", "--quiet", "-F", "-"], agent);
    const left = git(["rev-parse", "HEAD"]);
    git(["switch", "--quiet", "-c", "second", start]);
    writeFileSync(join(repository, "two"), "second");
    git(["add", "two"]);
    git(["commit", "--quiet", "-F", "-"], agent.replace("Gemini", "Claude"));
    const right = git(["rev-parse", "HEAD"]);
    git(["merge", "--quiet", "--no-ff", left, "-m", "Merge"]);
    const head = git(["rev-parse", "HEAD"]);
    const altered = git(["commit-tree", `${left}^{tree}`, "-p", right, "-p", left, "-m", "Altered"]);
    const realTree = git(["rev-parse", `${head}^{tree}`]);
    const missing = git(["hash-object", "-t", "commit", "-w", "--stdin", "--literally"], [
      `tree ${realTree}`, `parent ${left}`, `parent ${id(99)}`,
      "author Fixture <fixture@example.test> 0 +0000",
      "committer Fixture <fixture@example.test> 0 +0000",
      "", "Missing parent", "",
    ].join("\n"));
    const version = git(["--version"]);
    const receipts = new Map<string, SourceReceipt>([
      [left, { kind: "agent", lab: "google" }],
      [right, { kind: "agent", lab: "anthropic" }],
    ]);
    withGitAuthorGraph(repository, version, (graph) => {
      expect(graph.read(head).parents).toEqual([right, left]);
      expect(() => proveAuthorHistory(graph, { base: start, head: realTree, receipts })).toThrow(realTree);
      expect(() => proveAuthorHistory(graph, { base: realTree, head, receipts })).toThrow(realTree);
      expect(proveAuthorHistory(graph, { base: start, head, receipts }).labs).toEqual(["anthropic", "google"]);
      expect(() => proveAuthorHistory(graph, { base: start, head: altered, receipts })).toThrow(/exact clean merge/);
      expect(() => proveAuthorHistory(graph, { base: start, head: missing, receipts })).toThrow(id(99));
    });
    expect(() => withGitAuthorGraph(repository, "wrong version", () => null)).toThrow(/Git version/);
    const shallow = join(repository, "shallow");
    git(["clone", "--quiet", "--depth=1", `file://${repository}`, shallow]);
    expect(() => withGitAuthorGraph(shallow, version, () => null)).toThrow(/full history/);
  } finally {
    rmSync(repository, { recursive: true, force: true });
  }
});

test("rejects misleading Agent trailers and conflicting author receipts", () => {
  const { graph, receipts, add } = fixtures();
  const head = id(2);
  receipts.set(head, { kind: "agent", lab: "google" });
  const input = { base, head, receipts };
  for (const message of [
    `${agent}Co-authored-by: Fixture <fixture@example.test>\n`,
    `${agent}Agent: Claude Opus 5.5 · builder\n`,
    agent.replace("Gemini", "Unknown"),
    "Subject\n\nThis prose quotes a proposed attribution below.\nAgent: Gemini Neon 4 · builder\n",
  ]) {
    add(head, [base], message);
    expect(() => proveAuthorHistory(graph, input)).toThrow(/Agent attribution/);
  }
  add(head, [base], agent.replace("Gemini", "Claude"));
  expect(() => proveAuthorHistory(graph, input)).toThrow(/Conflicting author receipt/);
});
