// test/build/pins-update.test.ts
//
// The ordinary `bun run pins:update` run (scripts/pins-update.ts): it reads
// the build and the legacy byte pin, and it does not write per-file payload
// hashes.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { updatePins } from "../../scripts/pins-update";

describe("pins:update, the run", () => {
  const roots: string[] = [];
  const tree = async (built: Record<string, string> | null): Promise<{ root: string; fixture(): Promise<string>; original: string }> => {
    const root = await mkdtemp(join(tmpdir(), "pins-update-test-"));
    roots.push(root);
    await mkdir(join(root, "scripts/fixtures"), { recursive: true });
    const original = `${JSON.stringify({
      tested: "base",
      payloads: { "styles.css": "c".repeat(64), "elements/styles.js": "e".repeat(64) },
    }, null, 2)}\n`;
    await writeFile(join(root, "scripts/fixtures/sass-config-baseline.json"), original);
    await writeFile(join(root, "scripts/check-bottom-app-bar-toolbar.ts"), 'check(legacyAfter.length === 12_345, "legacy entry raw bytes");\n');
    if (built) {
      await mkdir(join(root, "dist"), { recursive: true });
      for (const [path, text] of Object.entries(built)) await writeFile(join(root, "dist", path), text);
    }
    return { root, original, fixture: () => readFile(join(root, "scripts/fixtures/sass-config-baseline.json"), "utf8") };
  };
  afterEach(async () => {
    for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
  });
  const bundled = async (): Promise<number> => 12_345;

  test("no build: nothing is written", async () => {
    const { root, fixture, original } = await tree(null);
    const result = await updatePins(root, { legacyBytes: bundled });
    expect(result.written).toBe(false);
    expect(result.problem).toContain("no build");
    expect(await fixture()).toBe(original);
  });

  test("an empty build: the fixture is left as it was", async () => {
    const { root, fixture, original } = await tree({});
    const result = await updatePins(root, { legacyBytes: bundled });
    expect(result.written).toBe(false);
    expect(result.problem).toContain("incomplete");
    expect(await fixture()).toBe(original);
  });

  test("a bundle that fails: nothing is written", async () => {
    const { root, fixture, original } = await tree({ "a.js": "export const a = 9;\n" });
    const result = await updatePins(root, { legacyBytes: async () => { throw new Error("cannot resolve"); } });
    expect(result.written).toBe(false);
    expect(result.problem).toContain("cannot resolve");
    expect(await fixture()).toBe(original);
    const real = await updatePins(root);
    expect(real.written).toBe(false);
    expect(await fixture()).toBe(original);
  });

  test("a whole build: a moved file leaves the fixture payloads as they were", async () => {
    const { root, fixture, original } = await tree({ "a.js": "export const a = 9;\n" });
    const result = await updatePins(root, { legacyBytes: bundled });
    expect(result.written).toBe(false);
    expect(result.moved).toEqual([]);
    expect([result.bytes, result.pinnedBytes]).toEqual([12_345, 12_345]);
    expect(await fixture()).toBe(original);
  });

  test("--check writes nothing", async () => {
    const { root, fixture, original } = await tree({ "a.js": "export const a = 1;\n" });
    const checked = await updatePins(root, { check: true, legacyBytes: bundled });
    expect(checked.written).toBe(false);
    expect(await fixture()).toBe(original);
  });
});
