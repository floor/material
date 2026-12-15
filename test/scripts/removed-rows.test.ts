import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readComponentRemovedRows, readRemovedRows } from "../../scripts/conformance/removed-rows";

async function withDir(run: (root: string, write: (rel: string, body: unknown) => Promise<void>) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "material-removed-rows-"));
  const write = async (rel: string, body: unknown) => {
    const full = join(root, rel);
    await mkdir(dirname(full), { recursive: true });
    await Bun.write(full, typeof body === "string" ? body : JSON.stringify(body, null, 2) + "\n");
  };
  try {
    await run(root, write);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("per-component removed rows", () => {
  test("reads per-prefix files and merges them; absent or empty directory is valid", () => withDir(async (root, write) => {
    expect(await readRemovedRows(root)).toEqual([]);
    expect(await readComponentRemovedRows(root, "dialog")).toEqual([]);
    await mkdir(join(root, "conformance/removed-rows"), { recursive: true });
    expect(await readRemovedRows(root)).toEqual([]);

    await write("conformance/removed-rows/dialog.json", ["dialog/a"]);
    await write("conformance/removed-rows/chips.json", ["chips/b", "chips/a"]);
    expect(await readComponentRemovedRows(root, "dialog")).toEqual(["dialog/a"]);
    expect(await readRemovedRows(root)).toEqual(["chips/b", "chips/a", "dialog/a"]);
  }));

  test("rejects a duplicate id across files", () => withDir(async (root, write) => {
    await write("conformance/removed-rows/dialog.json", ["dialog/a"]);
    await write("conformance/removed-rows/chips.json", ["dialog/a"]);
    await expect(readRemovedRows(root)).rejects.toThrow("Duplicate removed row dialog/a across conformance/removed-rows/");
  }));

  test("rejects a duplicate id inside one file", () => withDir(async (root, write) => {
    await write("conformance/removed-rows/dialog.json", ["dialog/a", "dialog/a"]);
    await expect(readComponentRemovedRows(root, "dialog")).rejects.toThrow(
      "Duplicate removed row dialog/a in conformance/removed-rows/dialog.json",
    );
    await expect(readRemovedRows(root)).rejects.toThrow(
      "Duplicate removed row dialog/a in conformance/removed-rows/dialog.json",
    );
  }));

  test("rejects a row outside its file's prefix", () => withDir(async (root, write) => {
    await write("conformance/removed-rows/dialog.json", ["chips/a"]);
    await expect(readComponentRemovedRows(root, "dialog")).rejects.toThrow(
      "Removed row chips/a in conformance/removed-rows/dialog.json must start with dialog/",
    );
    await expect(readRemovedRows(root)).rejects.toThrow(
      "Removed row chips/a in conformance/removed-rows/dialog.json must start with dialog/",
    );
  }));

  test("rejects a stray file in the removed-rows directory", () => withDir(async (root, write) => {
    await write("conformance/removed-rows/notes.txt", "not removed rows");
    await expect(readRemovedRows(root)).rejects.toThrow("Stray file conformance/removed-rows/notes.txt: expected <prefix>.json");
  }));

  test("rejects a legacy conformance/removed-rows.json beside the split files", () => withDir(async (root, write) => {
    await write("conformance/removed-rows/dialog.json", ["dialog/a"]);
    await write("conformance/removed-rows.json", ["dialog/a"]);
    await expect(readRemovedRows(root)).rejects.toThrow("Stray conformance/removed-rows.json");
  }));

  test("rejects a malformed file", () => withDir(async (root, write) => {
    await write("conformance/removed-rows/dialog.json", { rows: ["dialog/a"] });
    await expect(readRemovedRows(root)).rejects.toThrow("conformance/removed-rows/dialog.json: removed rows must be a JSON array of row ids");
    await write("conformance/removed-rows/dialog.json", ["dialog/a", 7]);
    await expect(readRemovedRows(root)).rejects.toThrow("conformance/removed-rows/dialog.json: every removed row must be a non-empty string");
  }));
});
