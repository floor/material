// test/build/tmpdir-leaks.test.ts
//
// Guard against tests and check scripts leaving temporary directories behind
// in TMPDIR (#1592). Accumulated /tmp entries slow Bun's module resolver.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

const walkTs = (dir: string): string[] => {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "fixtures") continue;
      out.push(...walkTs(full));
    } else if (entry.name.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
};

describe("temporary directory cleanup (#1592)", () => {
  test("every test and script calling mkdtemp/mkdtempSync removes its temp directory", () => {
    const files = [...walkTs(join(root, "test")), ...walkTs(join(root, "scripts"))];
    const missing: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      if (!/\bmkdtemp(?:Sync)?\s*\(/.test(text)) continue;
      if (!/\b(?:rm|rmSync|rmdir|rmdirSync)\s*\(/.test(text)) {
        missing.push(file.slice(root.length + 1));
      }
    }
    expect(missing).toEqual([]);
  });

  test("the temp-creating test files leave zero entries under TMPDIR", () => {
    const scratch = mkdtempSync(join(tmpdir(), "mtrl-leak-guard-"));
    try {
      const files = [
        "test/build/barrel-determinism.test.ts",
        "test/build/preupgrade.test.ts",
        "test/build/publish-dist-tag.test.ts",
        "test/build/strip-modules.test.ts",
        "test/build/syntax-floor.test.ts",
        "test/export-deprecation.test.ts",
        "test/scripts/check-dist-tags.test.ts",
        "test/scripts/docs-imports.test.ts",
        "test/types/config-augmentation.test.ts",
      ];
      const run = Bun.spawnSync(["bun", "test", ...files], {
        cwd: root,
        env: { ...process.env, TMPDIR: scratch },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(run.exitCode, String(run.stderr)).toBe(0);
      const remaining = readdirSync(scratch).filter((name) => name !== "node-compile-cache");
      expect(remaining).toEqual([]);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 60_000);
});
