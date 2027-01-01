import { expect, test } from "bun:test";
import { hasReadmeFactory, parseText } from "../../scripts/readme-blocks";

const path = "material/components/scaffold";
const exports = { root: ["createButton"], components: { [path]: ["createScaffold", "createLayout"] } };
const inline = (text: string) => parseText("README.md", text).spans;

test("a root factory needs no component path", () => {
  expect(hasReadmeFactory("createButton", [], exports)).toBe(true);
});

test("a component factory needs its path in inline code in the same file", () => {
  expect(hasReadmeFactory("createScaffold", inline("`material/components/scaffold`"), exports)).toBe(true);
  expect(hasReadmeFactory("createScaffold", inline("`material/components/button`"), exports)).toBe(false);
  expect(hasReadmeFactory("createScaffold", inline("```ts\nimport x from 'material/components/scaffold';\n```"), exports)).toBe(false);
});

test("a named path does not admit a made-up factory", () => {
  expect(hasReadmeFactory("createMissing", [path], exports)).toBe(false);
});
