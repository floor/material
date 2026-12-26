import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { exactGitId, validateReleaseSeal, type FrozenRelease } from "./freeze-shadow";

interface MeasuredChange {
  readonly id: string;
  readonly before?: unknown;
  readonly after?: unknown;
}

interface GenerationPass {
  readonly inputTree: string;
  readonly tree: string;
  // The receiving-tree resolver returns these two fields.
  readonly paths: readonly string[];
  readonly measuredChanges: readonly MeasuredChange[];
}

export interface GeneratedReplay {
  readonly base: string;
  readonly head: string;
  readonly first: GenerationPass;
  readonly second: GenerationPass;
}

export interface ReplayAssessment {
  readonly status: "repeatable" | "refused";
  readonly problems: readonly string[];
}

const matrixComponent = /^conformance\/matrix\/(?!index\.json$)[^/]+\.json$/;

function git(cwd: string, args: readonly string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
}

function requireTree(cwd: string, value: string): void {
  exactGitId(value, "tree ID");
  assert.equal(git(cwd, ["cat-file", "-t", value]).trim(), "tree", `Expected Git tree ${value}`);
}

function verifyGeneratedEntries(cwd: string, trees: readonly string[], paths: readonly string[]): string[] {
  const problems: string[] = [];
  const checkedBlobs = new Set<string>();
  for (const tree of new Set(trees)) {
    requireTree(cwd, tree);
    if (!paths.length) continue;
    const entries = git(cwd, ["--literal-pathspecs", "ls-tree", "-z", "--full-tree", tree, "--", ...paths]).split("\0");
    assert.equal(entries.pop(), "", "Unterminated Git tree listing");
    for (const entry of entries) {
      const [metadata, path] = entry.split("\t");
      const [mode, kind, object] = metadata!.split(" ");
      if (mode === "100644" && kind === "blob" && object &&
          (checkedBlobs.has(object) || git(cwd, ["cat-file", "-t", object]).trim() === "blob")) {
        checkedBlobs.add(object);
      } else {
        problems.push(`Generated path ${path} in tree ${tree} must be a regular 100644 blob`);
      }
    }
  }
  return problems;
}

function measurements(cwd: string, tree: string, path: string, exists: boolean): Map<string, unknown> {
  const rows = new Map<string, unknown>();
  if (!exists) return rows;
  const file = JSON.parse(git(cwd, ["cat-file", "blob", `${tree}:${path}`])) as {
    component?: { properties?: { id: string; material?: unknown }[] };
  };
  assert(Array.isArray(file.component?.properties), `${path}: missing matrix properties`);
  for (const row of file.component.properties) {
    assert(typeof row.id === "string" && row.id !== "" && !rows.has(row.id), `${path}: invalid matrix row ID`);
    rows.set(row.id, row.material ?? null);
  }
  return rows;
}

function readDelta(cwd: string, pass: GenerationPass): { paths: string[]; measuredChanges: MeasuredChange[] } {
  const difference = git(cwd, ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--name-status", "-z",
    pass.inputTree, pass.tree, "--"]).split("\0");
  assert.equal(difference.pop(), "", "Unterminated Git tree diff");
  assert(difference.length % 2 === 0, "Malformed Git tree diff");
  const paths: string[] = [];
  const measuredChanges: MeasuredChange[] = [];
  for (let index = 0; index < difference.length; index += 2) {
    const status = difference[index]!;
    const path = difference[index + 1]!;
    paths.push(path);
    if (!matrixComponent.test(path)) continue;
    const before = measurements(cwd, pass.inputTree, path, status !== "A");
    const after = measurements(cwd, pass.tree, path, status !== "D");
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      if (!isDeepStrictEqual(before.get(id), after.get(id))) {
        measuredChanges.push({ id, before: before.get(id), after: after.get(id) });
      }
    }
  }
  return { paths, measuredChanges };
}

function verifyPass(cwd: string, label: string, pass: GenerationPass, problems: string[]) {
  const actual = readDelta(cwd, pass);
  assert(Array.isArray(pass.paths) && Array.isArray(pass.measuredChanges), `${label}: invalid regeneration receipt`);
  if (!isDeepStrictEqual([...actual.paths].sort(), [...pass.paths].sort())) {
    problems.push(`${label} path receipt disagrees with the Git tree diff`);
  }
  const byId = (rows: readonly MeasuredChange[]) => rows.map(({ id, before, after }) => ({ id, before, after }))
    .sort((left, right) => left.id.localeCompare(right.id, "en"));
  if (!isDeepStrictEqual(byId(actual.measuredChanges), byId(pass.measuredChanges))) {
    problems.push(`${label} measurement receipt disagrees with the Git tree diff`);
  }
  return actual;
}

/** Audit two detached receiving-tree outputs without invoking either generator. */
export function auditGeneratedReplay(cwd: string, seal: FrozenRelease, replay: GeneratedReplay): ReplayAssessment {
  const { base, head, generated } = validateReleaseSeal(seal).release;
  const problems: string[] = [];
  if (replay.base !== base || replay.head !== head) problems.push("Replay base or head differs from the sealed candidate");
  if (replay.first.inputTree !== generated.inputTree) problems.push("First pass started from a different receiving tree");
  if (replay.first.tree !== generated.tree) problems.push("First pass differs from the sealed generated tree");
  if (replay.second.inputTree !== replay.first.tree) problems.push("Replay did not start from the first output tree");

  const entries = verifyGeneratedEntries(cwd,
    [replay.first.inputTree, replay.first.tree, replay.second.inputTree, replay.second.tree], generated.paths);
  if (entries.length) return { status: "refused", problems: [...problems, ...entries] };

  const first = verifyPass(cwd, "First pass", replay.first, problems);
  const second = verifyPass(cwd, "Replay", replay.second, problems);
  const allowed = new Set(generated.paths);
  for (const path of first.paths) {
    if (!allowed.has(path)) problems.push(`First pass changed undeclared path ${path}`);
  }
  for (const row of second.measuredChanges) problems.push(`Replay changed measured row ${row.id}`);
  for (const path of second.paths) problems.push(`Replay changed ${path}`);
  if (second.paths.length === 0 && replay.second.tree !== replay.first.tree) {
    problems.push("Replay produced a different Git tree");
  }
  return { status: problems.length ? "refused" : "repeatable", problems };
}
