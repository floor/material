// test/build/element-index.test.ts
//
// elementIndex maps each src/elements file and its tags to the component it
// wraps, from the distinct ../components/<name> imports: the one matching the
// file name, else the only one, else the override map. Import order is
// irrelevant.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { componentFolders, elementComponentOf, elementIndex } from "../../scripts/ci-checks";

const components = await componentFolders();

test("keeps the special element mappings", async () => {
  const elements = await elementIndex(components);
  const expectedFiles: Record<string, string> = {
    "src/elements/app-bar.ts": "top-app-bar",
    "src/elements/navigation-drawer.ts": "drawer",
    "src/elements/text-field-group.ts": "text-field",
    "src/elements/select.ts": "select",
  };
  for (const [file, component] of Object.entries(expectedFiles)) {
    expect(elements.byFile.get(file), file).toBe(component);
  }
  const expectedTags: Record<string, string> = {
    "m-app-bar": "top-app-bar",
    "m-top-app-bar": "top-app-bar",
    "m-navigation-drawer": "drawer",
    "m-navigation-drawer-item": "drawer",
    "m-text-field-group": "text-field",
    "m-select": "select",
    "m-select-option": "select",
  };
  for (const [tag, component] of Object.entries(expectedTags)) {
    expect(elements.byTag.get(tag), tag).toBe(component);
  }
});

test("swapping select.ts imports does not change the component it maps to", async () => {
  const swapImports = (source: string): string => {
    const lines = source.split("\n");
    const first = lines.findIndex(line => line.includes('from "../components/text-field/types"'));
    const create = lines.findIndex(line => line.includes('import createSelect from "../components/select"'));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(create).toBeGreaterThanOrEqual(0);
    const [moved] = lines.splice(first, 1);
    const at = lines.findIndex(line => line.includes('import createSelect from "../components/select"'));
    lines.splice(at, 0, moved!);
    return lines.join("\n");
  };
  const swapped = swapImports(readFileSync("src/elements/select.ts", "utf8"));
  // The first component import is now a type-only import from text-field.
  expect(/["']\.\.\/components\/([^/"']+)/.exec(swapped)?.[1]).toBe("text-field");
  const elements = await elementIndex(components, path =>
    path === "src/elements/select.ts" ? swapped : readFileSync(path, "utf8"));
  expect(elements.byFile.get("src/elements/select.ts")).toBe("select");
  expect(elements.byTag.get("m-select")).toBe("select");
  expect(elements.byTag.get("m-select-option")).toBe("select");
});

test("an ambiguous element file fails naming the file and candidates", () => {
  const source = `
    import createAlpha from "../components/alpha";
    import createBeta from "../components/beta";
    const mysterySpec = {
      name: "mystery",
      create: (config) => createAlpha(config) && createBeta(config),
    };
    export const mysteryElement = defineElement(mysterySpec);
  `;
  expect(() => elementComponentOf(
    "src/elements/mystery.ts",
    source,
    new Set([...components, "alpha", "beta"]),
  )).toThrow(/src\/elements\/mystery\.ts: ambiguous component: its imports name "alpha", "beta"/);
});
