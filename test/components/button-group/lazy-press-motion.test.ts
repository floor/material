import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../../..");

describe("button-group lazy press-motion", () => {
  test("keeps press-motion out of the button-group entry chunk", async () => {
    const entry = "button-group-lazy-entry.ts";
    const built = await Bun.build({
      entrypoints: [entry],
      target: "browser",
      format: "esm",
      minify: true,
      splitting: true,
      plugins: [{
        name: "button-group-lazy-entry",
        setup(plugin) {
          plugin.onResolve({ filter: /^button-group-lazy-entry\.ts$/ }, () => ({ path: resolve(root, entry) }));
          plugin.onLoad({ filter: /button-group-lazy-entry\.ts$/ }, () => ({
            contents: `import { createButtonGroup } from "./src/components/button-group";\nexport { createButtonGroup };\n`,
            loader: "ts",
          }));
        },
      }],
    });
    expect(built.success).toBe(true);
    const entryChunk = built.outputs.find(output => output.kind === "entry-point");
    expect(entryChunk).toBeDefined();
    const entryText = await entryChunk!.text();
    expect(entryText).not.toContain("button-group--pressing");
    expect(entryText).not.toContain("getAnimations");

    const chunks = await Promise.all(
      built.outputs.filter(output => output.kind === "chunk").map(output => output.text()),
    );
    expect(chunks.some(text => text.includes("button-group--pressing"))).toBe(true);
  });
});
