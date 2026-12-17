// The dist a release measures must be the dist this tree builds.
//
// The build writes `dist/source-hash`, a digest of every file under `src/`
// that it compiled. Comparing that receipt with a fresh digest of `src/`
// pins a measurement run to the tree being released: the same guarantee as
// comparing a stamp of `git rev-parse HEAD`, and it also refuses a dist
// built from a dirty tree whose commit id would still match.
import { join } from "node:path";
import { sourceHash } from "./conformance/matrix-hash";

/** The stamp the current dist carries, or null when there is no usable stamp. */
export async function readDistStamp(root: string): Promise<string | null> {
  const text = await Bun.file(join(root, "dist", "source-hash")).text().catch(() => "");
  const stamp = text.trim();
  return stamp === "" ? null : stamp;
}

/**
 * Refuse a dist that was not built from this tree, with the command that
 * fixes it. Returns the source hash both sides agreed on.
 */
export async function assertDistFromTree(root: string): Promise<string> {
  const stamp = await readDistStamp(root);
  if (stamp === null) {
    throw new Error(
      "dist/source-hash is missing: the release measures the built package, and no build stamped this dist. Run `bun run build` before `release:prepare` measures.",
    );
  }
  const current = await sourceHash(root);
  if (stamp !== current) {
    throw new Error(
      `dist/source-hash ${stamp.slice(0, 12)} is not this tree's source (${current.slice(0, 12)}): the dist is stale. Run \`bun run build\` before \`release:prepare\` measures.`,
    );
  }
  return current;
}
