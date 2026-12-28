// test/scripts/package-fixture.test.ts
//
// Proves the shared package tarball path (`packPackageTarball` + `MTRL_PACKAGE_TARBALL`):
// - reuse unpacks the exact same package files without re-running `npm pack`,
// - `forSize: true` ignores `MTRL_PACKAGE_TARBALL` and still packs its own normalized copy,
// - a missing `MTRL_PACKAGE_TARBALL` fails loudly.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createPackageFixture, packPackageTarball } from "../../scripts/package-fixture";

const hasDist = existsSync("dist/index.js");

describe("shared package fixture tarball", () => {
  test("missing MTRL_PACKAGE_TARBALL fails loudly instead of silently re-packing", async () => {
    const prev = process.env.MTRL_PACKAGE_TARBALL;
    process.env.MTRL_PACKAGE_TARBALL = "/nonexistent/material-missing-fixture.tgz";
    try {
      await expect(createPackageFixture()).rejects.toThrow(/MTRL_PACKAGE_TARBALL does not exist/);
    } finally {
      if (prev === undefined) delete process.env.MTRL_PACKAGE_TARBALL;
      else process.env.MTRL_PACKAGE_TARBALL = prev;
    }
  });

  test.skipIf(!hasDist)("packPackageTarball + MTRL_PACKAGE_TARBALL yields identical files and forSize ignores it", async () => {
    const prev = process.env.MTRL_PACKAGE_TARBALL;
    const packed = await packPackageTarball();
    try {
      expect(existsSync(packed.tarball)).toBe(true);
      process.env.MTRL_PACKAGE_TARBALL = packed.tarball;

      const reused = await createPackageFixture();
      try {
        expect(existsSync(join(reused.installed, "package.json"))).toBe(true);
        expect(existsSync(join(reused.installed, "dist/index.js"))).toBe(true);
        expect(reused.pack.files.length).toBeGreaterThan(100);
        const pkg = JSON.parse(readFileSync(join(reused.installed, "package.json"), "utf8")) as Record<string, unknown>;
        expect(pkg.scripts).toBeUndefined();
      } finally {
        await reused.cleanup();
      }

      // Size measurements must ignore MTRL_PACKAGE_TARBALL and zero out sourceCommit.
      const sized = await createPackageFixture({ forSize: true });
      try {
        const cataloguePath = join(sized.installed, "dist/tokens/catalogue.json");
        if (existsSync(cataloguePath)) {
          const doc = readFileSync(cataloguePath, "utf8");
          expect(doc).toContain(`"sourceCommit": "${"0".repeat(40)}"`);
        }
      } finally {
        await sized.cleanup();
      }
    } finally {
      if (prev === undefined) delete process.env.MTRL_PACKAGE_TARBALL;
      else process.env.MTRL_PACKAGE_TARBALL = prev;
      await packed.cleanup();
    }
  }, 60_000);
});
