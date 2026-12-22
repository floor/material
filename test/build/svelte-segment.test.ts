import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { optInAdapterAdditions } from "../../scripts/identity-scaffold-adapters";
import { emitSvelte, optInDeclarationSource } from "../../scripts/svelte-package";

test("the Svelte segment component is generated from the opt-in element and stays out of the index", async () => {
  expect(optInDeclarationSource("segment", "segmented-button")).toContain('from "../components/segmented-button/element.js"');
  const dir = await mkdtemp(join(tmpdir(), "svelte-segment-"));
  try {
    await emitSvelte(dir);
    const source = await readFile(join(dir, "svelte/Segment.svelte"), "utf8");
    expect(source).toContain("segmentDeclaration");
    expect(source).toContain('from "../components/segmented-button/element.js"');
    expect(source).not.toContain("shadowMarkup");
    const types = await readFile(join(dir, "svelte/Segment.svelte.d.ts"), "utf8");
    expect(types).toContain("SegmentAttributes");
    expect(types).toContain("@deprecated");
    const index = await readFile(join(dir, "svelte/index.js"), "utf8");
    expect(index).not.toContain("Segment");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("an opt-in declaration child ships as its own Svelte component", () => {
  const key = "./svelte/segment";
  const file = "./dist/svelte/Segment.svelte";
  const targets = { types: `${file}.d.ts`, svelte: file, import: file };
  const entry = {
    baseExports: {},
    exports: { [key]: targets },
    scripts: { "segmented-button-adapters:check": "bunx --bun playwright test browser-checks/segmented-button-adapters.pw.ts" },
    members: new Set([file.slice(2), `${file.slice(2)}.d.ts`]),
    optIn: new Set(["segmented-button"]),
  };
  const additions = optInAdapterAdditions(entry);
  expect(additions.problems).toEqual([]);
  expect([...additions.keys]).toEqual([key]);
  expect([...additions.members].sort()).toEqual([file.slice(2), `${file.slice(2)}.d.ts`].sort());
  expect([...additions.checks]).toEqual(["segmented-button-adapters:check"]);
  expect(optInAdapterAdditions({ ...entry, optIn: new Set(["scaffold"]) }).problems).toHaveLength(1);
  expect(optInAdapterAdditions({ ...entry, exports: { [key]: { ...targets, import: "./dist/svelte/index.js" } } }).problems).toHaveLength(1);
});
