import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sourceHash } from "../../scripts/conformance/matrix-hash";
import { assertDistFromTree, readDistStamp } from "../../scripts/dist-stamp";

function tree(): string {
  const root = mkdtempSync(join(tmpdir(), "dist-stamp-"));
  mkdirSync(join(root, "src", "nested"), { recursive: true });
  writeFileSync(join(root, "src", "index.ts"), "export const a = 1;\n");
  writeFileSync(join(root, "src", "nested", "b.ts"), "export const b = 2;\n");
  mkdirSync(join(root, "dist"));
  return root;
}

const stamp = (root: string, value: string): void => {
  writeFileSync(join(root, "dist", "source-hash"), `${value}\n`);
};

describe("the release dist stamp", () => {
  test("passes when the dist was built from this tree", async () => {
    const root = tree();
    try {
      const hash = await sourceHash(root);
      stamp(root, hash);
      expect(await readDistStamp(root)).toBe(hash);
      await expect(assertDistFromTree(root)).resolves.toBe(hash);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("refuses a dist built from another tree", async () => {
    const root = tree();
    try {
      stamp(root, "a".repeat(64));
      await expect(assertDistFromTree(root)).rejects.toThrow(/stale.*bun run build/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("refuses a dist with no stamp", async () => {
    const root = tree();
    try {
      await expect(readDistStamp(root)).resolves.toBeNull();
      await expect(assertDistFromTree(root)).rejects.toThrow(/missing.*bun run build/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
