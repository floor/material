// test/build/pins-update.test.ts
//
// The pins `bun run pins:update` moves (scripts/pins-update.ts): which built
// files count as moved, and what the fixture's map becomes.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyMoves, movedPins, updatePins } from "../../scripts/pins-update";
import { defaultPayloadDrift } from "../../scripts/stylesheet-pins";

const pinned = {
  "components/button.js": "a".repeat(64),
  "core/dom/direction.js": "b".repeat(64),
  "elements/styles.js": "c".repeat(64),
  "gone.js": "d".repeat(64),
  "styles.css": "e".repeat(64),
};
const built = {
  "components/button.js": "a".repeat(64),
  "core/dom/direction.js": "1".repeat(64),
  "added.js": "2".repeat(64),
  // The two combined stylesheet payloads have their own check and pins.
  "elements/styles.js": "3".repeat(64),
  "styles.css": "4".repeat(64),
};

describe("pins:update", () => {
  test("a changed hash, a new file and a file that is gone move; an unchanged one and the combined payloads do not", () => {
    expect(movedPins(built, pinned)).toEqual([
      { path: "added.js", was: undefined, now: "2".repeat(64) },
      { path: "core/dom/direction.js", was: "b".repeat(64), now: "1".repeat(64) },
      { path: "gone.js", was: "d".repeat(64), now: undefined },
    ]);
    expect(movedPins(pinned, pinned)).toEqual([]);
  });

  test("it moves exactly what the package job would refuse", () => {
    const refused = defaultPayloadDrift(built, pinned).map((line) => line.split(/[ :]/)[1]);
    expect(movedPins(built, pinned).map((pin) => pin.path)).toEqual(refused);
  });

  test("the applied pins satisfy the package job, sorted, with the combined pins untouched", () => {
    const next = applyMoves(pinned, movedPins(built, pinned));
    expect(defaultPayloadDrift(built, next)).toEqual([]);
    expect(Object.keys(next)).toEqual(["added.js", "components/button.js", "core/dom/direction.js", "elements/styles.js", "styles.css"]);
    expect(next["styles.css"]).toBe(pinned["styles.css"]);
    expect(next["elements/styles.js"]).toBe(pinned["elements/styles.js"]);
    // The input is left as it was.
    expect(Object.keys(pinned)).toContain("gone.js");
  });

  test("a pin that moves keeps its line, in a fixture whose lines are not in order", () => {
    const unordered = { "z.js": "a".repeat(64), "b.js": "b".repeat(64), "m.js": "c".repeat(64) };
    const next = applyMoves(unordered, [
      { path: "b.js", was: "b".repeat(64), now: "9".repeat(64) },
      { path: "c.js", now: "8".repeat(64) },
      { path: "zz.js", now: "7".repeat(64) },
    ]);
    expect(Object.keys(next)).toEqual(["c.js", "z.js", "b.js", "m.js", "zz.js"]);
    expect(next["b.js"]).toBe("9".repeat(64));
  });
});

// The command itself, on a small tree of its own: a fixture of three pins, the
// check that carries the byte pin, and whatever build the case gives it.
describe("pins:update, the run", () => {
  const roots: string[] = [];
  const hash = (text: string): string => new Bun.CryptoHasher("sha256").update(text).digest("hex");
  const files = { "a.js": "export const a = 1;\n", "b.js": "export const b = 2;\n", "c.css": ".c{color:red}\n" };
  const tree = async (built: Record<string, string> | null): Promise<{ root: string; fixture(): Promise<string>; original: string }> => {
    const root = await mkdtemp(join(tmpdir(), "pins-update-test-"));
    roots.push(root);
    await mkdir(join(root, "scripts/fixtures"), { recursive: true });
    const original = `${JSON.stringify({ tested: "base", payloads: Object.fromEntries(Object.entries(files).map(([path, text]) => [path, hash(text)])) }, null, 2)}\n`;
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

  test("an empty build: the pins are not emptied", async () => {
    const { root, fixture, original } = await tree({});
    const result = await updatePins(root, { legacyBytes: bundled });
    expect(result.written).toBe(false);
    expect(result.problem).toContain("3 of the 3 pinned files");
    expect(result.moved.length).toBe(3);
    expect(await fixture()).toBe(original);
  });

  test("an incomplete build is refused even when another pin moved", async () => {
    const { root, fixture, original } = await tree({ "a.js": "export const a = 9;\n", "b.js": files["b.js"] });
    const result = await updatePins(root, { legacyBytes: bundled });
    expect(result.written).toBe(false);
    expect(await fixture()).toBe(original);
  });

  test("a bundle that fails: nothing is written, although a pin moved", async () => {
    const { root, fixture, original } = await tree({ ...files, "a.js": "export const a = 9;\n" });
    const result = await updatePins(root, { legacyBytes: async () => { throw new Error("cannot resolve"); } });
    expect(result.written).toBe(false);
    expect(result.problem).toContain("cannot resolve");
    expect(await fixture()).toBe(original);
    // The real bundle, on a tree that is no package, fails the same way.
    const real = await updatePins(root);
    expect(real.written).toBe(false);
    expect(await fixture()).toBe(original);
  });

  test("a whole build: the moved pin is written, once, and the rest of the file is as it was", async () => {
    const changed = "export const a = 9;\n";
    const { root, fixture, original } = await tree({ ...files, "a.js": changed });
    const result = await updatePins(root, { legacyBytes: bundled });
    expect(result.moved).toEqual([{ path: "a.js", was: hash(files["a.js"]), now: hash(changed) }]);
    expect(result.written).toBe(true);
    expect([result.bytes, result.pinnedBytes]).toEqual([12_345, 12_345]);
    expect(await fixture()).toBe(original.replace(hash(files["a.js"]), hash(changed)));
    // Run again: nothing moves, nothing is written.
    const again = await updatePins(root, { legacyBytes: bundled });
    expect([again.moved.length, again.written]).toEqual([0, false]);
  });

  test("--check writes nothing, and --remove takes a deleted file out", async () => {
    const { root, fixture, original } = await tree({ "a.js": files["a.js"], "b.js": files["b.js"] });
    const checked = await updatePins(root, { check: true, remove: true, legacyBytes: bundled });
    expect([checked.moved.length, checked.written]).toEqual([1, false]);
    expect(await fixture()).toBe(original);

    const removed = await updatePins(root, { remove: true, legacyBytes: bundled });
    expect(removed.written).toBe(true);
    expect(Object.keys(JSON.parse(await fixture()).payloads)).toEqual(["a.js", "b.js"]);
  });
});
