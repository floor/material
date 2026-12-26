import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { matrixBindings, matrixBindingsClosure, matrixInputs } from "./matrix-inputs";
import {
  componentPath, matrixIndexPath, readMatrixIndex, sameMatrixIndexContent, type MatrixIndex,
} from "./matrix-store";

export const comparisonCode = [
  "scripts/conformance/matrix-inputs.ts",
  "scripts/conformance/matrix-hash.ts",
  "scripts/conformance/matrix-changes.ts",
  "scripts/conformance/matrix-store.ts",
  "scripts/conformance/check.ts",
  "scripts/conformance/matrix-plants.ts",
  "scripts/conformance/overrides.ts",
  "scripts/conformance/resolver-rule-path.ts",
];

function git(root: string, args: string[]) {
  // The selector can inherit the outer checkout's Git paths from the gate.
  // All comparisons here are relative to the explicit, isolated checkout.
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  delete env.GIT_COMMON_DIR;
  return Bun.spawnSync(["git", "-C", root, ...args], { env, stdout: "pipe", stderr: "pipe" });
}

/** Resolve the merge base of `base` and HEAD, or undefined when the base cannot be read. */
function mergeBase(root: string, base: string | undefined): string | undefined {
  if (!base || !/^[0-9a-f]{40}$/i.test(base)) return undefined;
  if (git(root, ["cat-file", "-e", `${base}^{commit}`]).exitCode !== 0) return undefined;
  const merged = git(root, ["merge-base", base, "HEAD"]);
  if (merged.exitCode !== 0) return undefined;
  const resolved = merged.stdout.toString().trim();
  return /^[0-9a-f]{40}$/i.test(resolved) ? resolved : undefined;
}

function changedPaths(root: string, base: string, paths: string[]): Set<string> | undefined {
  const diff = git(root, ["diff", "--name-only", "-z", base, "--", ...paths]);
  if (diff.exitCode !== 0) return undefined;
  return new Set(diff.stdout.toString().split("\0").filter(Boolean));
}

function baseIndex(root: string, base: string): MatrixIndex | undefined {
  const previous = git(root, ["show", `${base}:${matrixIndexPath}`]);
  if (previous.exitCode !== 0) return undefined;
  try {
    return JSON.parse(previous.stdout.toString()) as MatrixIndex;
  } catch {
    return undefined;
  }
}

async function indexContentChanged(root: string, base: string): Promise<boolean> {
  const previous = baseIndex(root, base);
  if (!previous) return true;
  try {
    const current = await readMatrixIndex(root);
    return !sameMatrixIndexContent(previous, current);
  } catch {
    return true;
  }
}

async function headInputs(root: string): Promise<Map<string, string>> {
  return matrixInputs(root, await matrixBindings(root));
}

async function baseInputs(root: string, base: string): Promise<Map<string, string>> {
  // The temporary checkout sits under analysis/ so module resolution from its
  // scripts still finds the checkout's node_modules and .gitignore covers it.
  const analysis = join(root, "analysis");
  await mkdir(analysis, { recursive: true });
  const parent = await mkdtemp(join(analysis, "matrix-base-"));
  const tree = join(parent, "tree");
  try {
    const add = git(root, ["worktree", "add", "--detach", "--quiet", tree, base]);
    if (add.exitCode !== 0) throw new Error(`Could not check out matrix base ${base}: ${add.stderr.toString().trim()}`);
    return await matrixInputs(tree, await matrixBindings(tree));
  } finally {
    git(root, ["worktree", "remove", "--force", tree]);
    await rm(parent, { recursive: true, force: true });
  }
}

export type MatrixComparison = {
  /** The components the check must measure. */
  components: string[];
  /** Why the selection happened, for logs and plants. */
  reason: string;
};

/** Select the matrix components a change can stale, comparing merge base with the working tree. */
export async function compareMatrix(
  root: string, ids: readonly string[], base: string | undefined,
): Promise<MatrixComparison> {
  const all = [...ids];
  const resolved = mergeBase(root, base);
  if (!resolved) return { components: all, reason: "base cannot be read" };
  if (git(root, ["cat-file", "-e", `${resolved}:${matrixIndexPath}`]).exitCode !== 0) {
    return { components: all, reason: "base matrix cannot be read" };
  }
  if (await indexContentChanged(root, resolved)) return { components: all, reason: "matrix index content changed" };

  const code = changedPaths(root, resolved, comparisonCode);
  if (!code) return { components: all, reason: "comparison code cannot be read" };
  if (code.size > 0) return { components: all, reason: `comparison code changed (${[...code].join(", ")})` };

  const bindings = changedPaths(root, resolved, await matrixBindingsClosure(root));
  if (!bindings) return { components: all, reason: "bindings closure cannot be read" };
  if (bindings.size > 0) return { components: all, reason: `bindings import closure changed (${[...bindings].join(", ")})` };

  const records = changedPaths(root, resolved, [matrixIndexPath, ...ids.map(componentPath)]);
  if (!records) return { components: all, reason: "changed matrix records cannot be read" };
  const selected = new Set(ids.filter(id => records.has(componentPath(id))));

  let previous: Map<string, string>;
  try {
    previous = await baseInputs(root, resolved);
  } catch {
    return { components: all, reason: "base inputs cannot be read" };
  }
  let current: Map<string, string>;
  try {
    current = await headInputs(root);
  } catch {
    return { components: all, reason: "head inputs cannot be read" };
  }
  const rosterMatches = current.size === ids.length && previous.size === ids.length &&
    ids.every(id => current.has(id) && previous.has(id));
  if (!rosterMatches) return { components: all, reason: "matrix input roster differs" };
  for (const id of ids) {
    if (current.get(id) !== previous.get(id)) selected.add(id);
  }
  return {
    components: ids.filter(id => selected.has(id)),
    reason: selected.size ? "changed inputs or records" : "no changed inputs or records",
  };
}

/** Select changed records and components whose computed inputs changed since the merge base. */
export async function changedComponents(
  root: string, ids: readonly string[], base: string | undefined,
): Promise<string[]> {
  return (await compareMatrix(root, ids, base)).components;
}

export function referenceRulesChanged(root: string, base: string | undefined): boolean {
  const resolved = mergeBase(root, base);
  if (!resolved) return true;
  if (git(root, ["cat-file", "-e", `${resolved}:${matrixIndexPath}`]).exitCode !== 0) return true;
  const changed = changedPaths(root, resolved, ["conformance/spec-sections.json", "scripts/check-matrix-references.ts"]);
  return !changed || changed.size > 0;
}
