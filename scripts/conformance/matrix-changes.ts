import { readFileSync } from "node:fs";
import { join } from "node:path";
import { componentPath, matrixIndexPath, sameMatrixIndexContent, type MatrixIndex } from "./matrix-store";

function changedPaths(root: string, base: string | undefined, paths: string[]): Set<string> | undefined {
  if (!base || !/^[0-9a-f]{40}$/i.test(base)) return;
  const git = (...args: string[]) => Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe" });
  if (git("cat-file", "-e", `${base}:${matrixIndexPath}`).exitCode !== 0) return;
  const diff = git("diff", "--name-only", "-z", base, "--", ...paths);
  if (diff.exitCode !== 0) throw new Error(`Could not select changed matrix inputs: ${diff.stderr.toString()}`);
  return new Set(diff.stdout.toString().split("\0").filter(Boolean));
}

function indexContentChanged(root: string, base: string): boolean {
  const previous = Bun.spawnSync(["git", "-C", root, "show", `${base}:${matrixIndexPath}`], { stdout: "pipe", stderr: "pipe" });
  if (previous.exitCode !== 0) return true;
  try {
    const current = JSON.parse(readFileSync(join(root, matrixIndexPath), "utf8")) as MatrixIndex;
    return !sameMatrixIndexContent(JSON.parse(previous.stdout.toString()) as MatrixIndex, current);
  } catch {
    return true;
  }
}

/** Select changed records. A roster or settings change, or absent base, requires the full matrix. */
export function changedComponents(root: string, ids: string[], base: string | undefined): string[] {
  const changed = changedPaths(root, base, [matrixIndexPath, ...ids.map(componentPath)]);
  if (!changed || (changed.has(matrixIndexPath) && indexContentChanged(root, base!))) return ids;
  return ids.filter(id => changed.has(componentPath(id)));
}

export function referenceRulesChanged(root: string, base: string | undefined): boolean {
  const changed = changedPaths(root, base, ["conformance/spec-sections.json", "scripts/check-matrix-references.ts"]);
  return !changed || changed.size > 0;
}
