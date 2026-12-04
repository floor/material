import { expect, test } from "bun:test";
import { segmentedButtonElement } from "../../src/components/segmented-button/element";
import { elements } from "../../src/elements";

const specs = [...Object.values(elements), segmentedButtonElement].map(element => element.spec);
const readme = await Bun.file(new URL("../../README.md", import.meta.url)).text();
const table = readme.split("### Factory stylesheets\n")[1]?.split(/^### /m)[0] ?? "";
const rows = new Map<string, string[]>();

for (const row of table.split("\n").filter(line => line.startsWith("|")).slice(2)) {
  const [, , element, styles] = row.split("|").map(cell => cell.trim());
  const name = element.replaceAll("`", "");
  if (rows.has(name)) throw new Error(`Duplicate factory stylesheet row for ${name}`);
  rows.set(name, styles.split(", ").map(style => style.replaceAll("`", "")));
}

for (const { name, styles } of specs) {
  test(`${name} documents the element spec's styles in cascade order`, () => {
    expect(rows.get(name)).toEqual([...styles]);
  });
}

test("every documented factory stylesheet row has an element spec", () => {
  const names = new Set(specs.map(spec => spec.name));
  expect([...rows.keys()].filter(name => !names.has(name))).toEqual([]);
});
