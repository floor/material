import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readAllOverrides, readComponentOverrides } from "../../scripts/conformance/overrides";

async function withDir(run: (root: string, write: (rel: string, body: unknown) => Promise<void>) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "material-overrides-"));
  const write = async (rel: string, body: unknown) => {
    const full = join(root, rel);
    await mkdir(dirname(full), { recursive: true });
    await Bun.write(full, typeof body === "string" ? body : JSON.stringify(body, null, 1) + "\n");
  };
  try {
    await run(root, write);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("per-component conformance overrides", () => {
  test("reads per-component files and merges them, empty when absent", () => withDir(async (root, write) => {
    expect(await readAllOverrides(root)).toEqual({});
    expect(await readComponentOverrides(root, "menu")).toEqual({});

    await write("conformance/overrides/menu.json", {
      "menu/trailing-icon/color": { reason: "menu reason" },
    });
    await write("conformance/overrides/badge.json", {
      "badge/size/large": { reason: "badge reason", compose: { value: "24dp", file: "BadgeTokens.kt" } },
    });

    expect(await readComponentOverrides(root, "menu")).toEqual({
      "menu/trailing-icon/color": { reason: "menu reason" },
    });
    expect(Object.keys(await readAllOverrides(root))).toEqual(["badge/size/large", "menu/trailing-icon/color"]);
  }));

  test("rejects a duplicate key across files", () => withDir(async (root, write) => {
    await write("conformance/overrides/button.json", { "button/height/filled": { reason: "one" } });
    await write("conformance/overrides/menu.json", { "button/height/filled": { reason: "two" } });
    await expect(readAllOverrides(root)).rejects.toThrow("Duplicate override button/height/filled across conformance/overrides/");
  }));

  test("rejects a key that does not belong to its file's component", () => withDir(async (root, write) => {
    await write("conformance/overrides/menu.json", { "button/height/filled": { reason: "misfiled" } });
    await expect(readComponentOverrides(root, "menu")).rejects.toThrow(
      "Override button/height/filled in conformance/overrides/menu.json must start with menu/",
    );
    await expect(readAllOverrides(root)).rejects.toThrow(
      "Override button/height/filled in conformance/overrides/menu.json must start with menu/",
    );
  }));

  test("rejects a stray file in the overrides directory", () => withDir(async (root, write) => {
    await write("conformance/overrides/notes.txt", "not an override");
    await expect(readAllOverrides(root)).rejects.toThrow("Stray file conformance/overrides/notes.txt");
  }));

  test("rejects a legacy conformance/overrides.json beside the split files", () => withDir(async (root, write) => {
    await write("conformance/overrides/button.json", { "button/height/filled": { reason: "one" } });
    await write("conformance/overrides.json", {});
    await expect(readAllOverrides(root)).rejects.toThrow("Stray conformance/overrides.json");
  }));

  test("rejects a malformed override entry", () => withDir(async (root, write) => {
    await write("conformance/overrides/button.json", { "button/height/filled": "not an object" });
    await expect(readAllOverrides(root)).rejects.toThrow("conformance/overrides/button.json: override button/height/filled must be an object");
  }));

  test("rejects a key repeated inside one file, which JSON.parse would drop", () => withDir(async (root, write) => {
    await write("conformance/overrides/button.json",
      '{\n "button/height/filled": { "reason": "one" },\n "button/height/filled": { "reason": "two" }\n}\n');
    await expect(readComponentOverrides(root, "button")).rejects.toThrow(
      "Duplicate override button/height/filled in conformance/overrides/button.json",
    );
    await expect(readAllOverrides(root)).rejects.toThrow(
      "Duplicate override button/height/filled in conformance/overrides/button.json",
    );
  }));

  test("rejects a key repeated inside one override object", () => withDir(async (root, write) => {
    await write("conformance/overrides/button.json",
      '{\n "button/height/filled": { "reason": "one", "reason": "two" }\n}\n');
    await expect(readAllOverrides(root)).rejects.toThrow(
      "Duplicate key button/height/filled.reason in conformance/overrides/button.json",
    );
  }));

  test("reads JSON text inside a string value as a string, not as keys", () => withDir(async (root, write) => {
    const reason = 'text {"a": 1, "a": 2} and a \\ escape';
    await write("conformance/overrides/button.json",
      JSON.stringify({ "button/height/filled": { reason } }, null, 1) + "\n");
    expect(await readComponentOverrides(root, "button")).toEqual({ "button/height/filled": { reason } });
  }));
});
