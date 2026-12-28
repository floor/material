// test/scripts/package-fixture.test.ts
//
// Proves the bound shared package tarball path (`packPackageTarball` + `MTRL_PACKAGE_TARBALL`):
// - reuse unpacks the exact same package files AND preserves full `pack` metadata
//   (`filename`, `version`, `size`, `unpackedSize`, `entryCount`, `integrity`, `files`)
//   plus the copied tarball at `join(directory, pack.filename)`;
// - `forSize: true` ignores `MTRL_PACKAGE_TARBALL` and still packs its own normalized copy;
// - a second checkout/baseline directory with a planted difference packs anew instead of
//   reusing the candidate tarball, so candidate-vs-baseline comparison turns red;
// - rebuilding/mutating a built file in the same checkout invalidates the build fingerprint
//   and packs anew instead of reusing a stale tarball;
// - a missing `MTRL_PACKAGE_TARBALL` fails loudly.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { cp, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createPackageFixture, packPackageTarball } from "../../scripts/package-fixture";

const hasDist = existsSync("dist/index.js");

async function cloneBuildableCheckout(root: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "mtrl-second-tree-"));
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { files?: string[] };
  for (const linkName of [".github", "scripts", "node_modules"]) {
    if (existsSync(join(root, linkName))) {
      await symlink(join(root, linkName), join(dir, linkName));
    }
  }
  const copiedTopFiles = [...new Set([
    ...(manifest.files ?? []).filter((entry) => !entry.startsWith("!") && entry !== "dist" && entry !== "src/styles"),
    "package.json", "README.md", "npm-readme.md", "LICENSE",
  ])];
  for (const name of copiedTopFiles) {
    if (existsSync(join(root, name))) {
      await cp(join(root, name), join(dir, name), { recursive: true });
    }
  }
  await cp(join(root, "dist"), join(dir, "dist"), { recursive: true });
  await cp(join(root, "src/styles"), join(dir, "src/styles"), { recursive: true });
  return dir;
}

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

  test.skipIf(!hasDist)("reuse preserves full pack metadata and tarball file, and forSize ignores shared tarball", async () => {
    const prev = process.env.MTRL_PACKAGE_TARBALL;
    const packed = await packPackageTarball();
    try {
      expect(existsSync(packed.tarball)).toBe(true);
      process.env.MTRL_PACKAGE_TARBALL = packed.tarball;

      const reused = await createPackageFixture();
      try {
        expect(existsSync(join(reused.installed, "package.json"))).toBe(true);
        expect(existsSync(join(reused.installed, "dist/index.js"))).toBe(true);
        expect(reused.pack.filename).toMatch(/^material-.*\.tgz$/);
        expect(reused.pack.version).toMatch(/^\d+\.\d+\.\d+/);
        expect(reused.pack.size).toBeGreaterThan(0);
        expect(reused.pack.unpackedSize).toBeGreaterThan(reused.pack.size);
        expect(reused.pack.entryCount).toBe(reused.pack.files.length);
        expect(reused.pack.integrity).toMatch(/^sha512-/);
        expect(reused.pack.files.length).toBeGreaterThan(100);
        // Callers like check-ssr-worker.ts and check-comparators.ts hash join(directory, pack.filename).
        const copiedArchive = join(reused.directory, reused.pack.filename);
        expect(existsSync(copiedArchive)).toBe(true);
        const expectedSha = createHash("sha256").update(readFileSync(packed.tarball)).digest("hex");
        const actualSha = createHash("sha256").update(readFileSync(copiedArchive)).digest("hex");
        expect(actualSha).toBe(expectedSha);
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

  test.skipIf(!hasDist)("planted difference in a second tree (baseline) is not masked by candidate MTRL_PACKAGE_TARBALL", async () => {
    const root = resolve(".");
    const prev = process.env.MTRL_PACKAGE_TARBALL;
    const packed = await packPackageTarball();
    const baselineDir = await cloneBuildableCheckout(root);
    const plantedMarker = "\n/* planted-baseline-difference */\n";
    try {
      await writeFile(
        join(baselineDir, "dist/index.js"),
        readFileSync(join(baselineDir, "dist/index.js"), "utf8") + plantedMarker,
      );
      process.env.MTRL_PACKAGE_TARBALL = packed.tarball;

      const candidate = await createPackageFixture();
      let baseline: Awaited<ReturnType<typeof createPackageFixture>> | undefined;
      try {
        try {
          process.chdir(baselineDir);
          // Even without ignoreSharedTarball, root + build fingerprint binding refuses reuse.
          baseline = await createPackageFixture();
        } finally {
          process.chdir(root);
        }
        const candBytes = readFileSync(join(candidate.installed, "dist/index.js"), "utf8");
        const baseBytes = readFileSync(join(baseline.installed, "dist/index.js"), "utf8");
        expect(candBytes).not.toContain(plantedMarker);
        expect(baseBytes).toContain(plantedMarker);
        // Comparison against the planted baseline must detect the difference (go red on equality).
        expect(() => {
          if (candBytes !== baseBytes) throw new Error("candidate differs from baseline");
        }).toThrow(/candidate differs from baseline/);
      } finally {
        await candidate.cleanup();
        await baseline?.cleanup();
      }
    } finally {
      if (prev === undefined) delete process.env.MTRL_PACKAGE_TARBALL;
      else process.env.MTRL_PACKAGE_TARBALL = prev;
      await packed.cleanup();
      await rm(baselineDir, { recursive: true, force: true });
    }
  }, 60_000);

  test.skipIf(!hasDist)("rebuilding dist in the same directory invalidates MTRL_PACKAGE_TARBALL and packs anew", async () => {
    const root = resolve(".");
    const prev = process.env.MTRL_PACKAGE_TARBALL;
    const tempCheckout = await cloneBuildableCheckout(root);
    let packed: { tarball: string; cleanup: () => Promise<void> } | undefined;
    try {
      try {
        process.chdir(tempCheckout);
        packed = await packPackageTarball();
        process.env.MTRL_PACKAGE_TARBALL = packed.tarball;
        const rebuiltMarker = "\n/* rebuilt-dist-after-pack */\n";
        await writeFile(
          join(tempCheckout, "dist/index.js"),
          readFileSync(join(tempCheckout, "dist/index.js"), "utf8") + rebuiltMarker,
        );
        const fresh = await createPackageFixture();
        try {
          const installedIndex = readFileSync(join(fresh.installed, "dist/index.js"), "utf8");
          expect(installedIndex).toContain(rebuiltMarker);
        } finally {
          await fresh.cleanup();
        }
      } finally {
        process.chdir(root);
      }
    } finally {
      if (prev === undefined) delete process.env.MTRL_PACKAGE_TARBALL;
      else process.env.MTRL_PACKAGE_TARBALL = prev;
      await packed?.cleanup();
      await rm(tempCheckout, { recursive: true, force: true });
    }
  }, 60_000);
});
