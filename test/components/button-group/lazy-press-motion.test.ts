import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

describe("button-group lazy press-motion chunk (#1130)", () => {
  test("createButtonGroup entry chunk excludes press-motion and splits it into a deferred chunk", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bg-lazy-press-"));
    try {
      const entry = join(dir, "entry.ts");
      const source = resolve(import.meta.dir, "../../../src/components/button-group/index.ts");
      writeFileSync(entry, `import { createButtonGroup } from ${JSON.stringify(source)};\nconsole.log(createButtonGroup);\n`);
      const build = await Bun.build({
        entrypoints: [entry],
        target: "browser",
        format: "esm",
        minify: true,
        splitting: true,
      });
      expect(build.success).toBe(true);
      const entryArtifact = build.outputs.find((out) => out.kind === "entry-point");
      expect(entryArtifact).toBeDefined();
      const entryText = await entryArtifact!.text();
      expect(entryText).not.toContain("button-group--pressing");
      expect(entryText).not.toContain("button-group-press-duration");
      const deferredTexts = await Promise.all(
        build.outputs.filter((out) => out.kind === "chunk").map((out) => out.text()),
      );
      expect(deferredTexts.some((text) => text.includes("button-group--pressing"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
