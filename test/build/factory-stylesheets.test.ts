import { expect, test } from "bun:test";
import { scrollFieldElement } from "../../src/components/scroll-field/element";
import { segmentedButtonElement } from "../../src/components/segmented-button/element";
import { elements } from "../../src/elements";

const specs = [...Object.values(elements), scrollFieldElement, segmentedButtonElement].map(element => element.spec);
const reference = await Bun.file(new URL("../fixtures/readme-contracts.md", import.meta.url)).text();
const table = reference.split("### Factory stylesheets\n")[1]?.split(/^#{1,3} /m)[0] ?? "";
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
