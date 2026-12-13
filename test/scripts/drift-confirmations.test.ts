import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  readAllDriftConfirmations,
  readComponentDriftConfirmations,
} from "../../scripts/conformance/drift-confirmations";

async function withDir(run: (root: string, write: (rel: string, body: unknown) => Promise<void>) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "material-drift-confirmations-"));
  const write = async (rel: string, body: unknown) => {
    const full = join(root, rel);
    await mkdir(dirname(full), { recursive: true });
    await Bun.write(full, JSON.stringify(body, null, 2) + "\n");
  };
  try {
    await run(root, write);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("per-component drift confirmations", () => {
  test("reads per-component files and returns empty maps when absent", () => withDir(async (root, write) => {
    expect((await readAllDriftConfirmations(root)).size).toBe(0);
    expect((await readComponentDriftConfirmations(root, "menu")).size).toBe(0);

    await write("conformance/drift-confirmations/menu.json", {
      confirmed: [
        { id: "menu/a", issue: "https://github.com/floor/material/issues/1332" },
        "menu/b",
      ],
    });
    await write("conformance/drift-confirmations/badge.json", {
      confirmed: [{ id: "badge/size", issue: "https://github.com/floor/material/issues/42" }],
    });

    const menu = await readComponentDriftConfirmations(root, "menu");
    expect([...menu]).toEqual([
      ["menu/a", "https://github.com/floor/material/issues/1332"],
      ["menu/b", undefined],
    ]);

    const all = await readAllDriftConfirmations(root);
    expect([...all]).toEqual([
      ["badge/size", "https://github.com/floor/material/issues/42"],
      ["menu/a", "https://github.com/floor/material/issues/1332"],
      ["menu/b", undefined],
    ]);
  }));

  test("rejects entries whose id does not match the component file stem", () => withDir(async (root, write) => {
    await write("conformance/drift-confirmations/badge.json", {
      confirmed: [{ id: "menu/wrong-owner", issue: "https://github.com/floor/material/issues/1" }],
    });
    await expect(readComponentDriftConfirmations(root, "badge")).rejects.toThrow("must start with badge/");
    await expect(readAllDriftConfirmations(root)).rejects.toThrow("must start with badge/");
  }));

  test("rejects duplicate ids inside a component file", () => withDir(async (root, write) => {
    await write("conformance/drift-confirmations/menu.json", {
      confirmed: ["menu/dup", { id: "menu/dup" }],
    });
    await expect(readComponentDriftConfirmations(root, "menu")).rejects.toThrow("Duplicate drift confirmation menu/dup");
  }));
});
