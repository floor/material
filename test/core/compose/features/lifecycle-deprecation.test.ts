import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

const interfaceIn = (path: string, name: string): ts.InterfaceDeclaration => {
  const file = new URL(path, import.meta.url);
  const source = ts.createSourceFile(file.pathname, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const declaration = source.statements.find(
    (node): node is ts.InterfaceDeclaration => ts.isInterfaceDeclaration(node) && node.name.text === name,
  );
  expect(declaration).toBeDefined();
  return declaration!;
};

const lifecycle = interfaceIn("../../../../src/core/compose/features/lifecycle.ts", "Lifecycle");
const notice = (member: ts.TypeElement) =>
  ts.getJSDocTags(member).filter(tag => tag.tagName.text === "deprecated")
    .map(tag => ts.getTextOfJSDocComment(tag.comment));

const notices = [
  ["mount", "use `parent.append(component.element)` to attach the component. It keeps working throughout 3.x."],
  ["unmount", "use `component.element.remove()` to detach the component. It keeps working throughout 3.x."],
  ["onMount", "use explicit setup after inserting the component's element. It keeps working throughout 3.x."],
  ["onUnmount", "use explicit cleanup when removing the component's element. It keeps working throughout 3.x."],
  ["isMounted", "use `component.element.isConnected` to check DOM attachment. It keeps working throughout 3.x."],
] as const;

test.each(notices)("Lifecycle.%s has its migration and compatibility notice", (name, note) => {
  const member = lifecycle.members.find(member => member.name?.getText() === name);
  expect(member).toBeDefined();
  expect(notice(member!)).toEqual([note]);
});

test("Lifecycle.destroy remains available without a deprecation notice", () => {
  const member = lifecycle.members.find(member => member.name?.getText() === "destroy");
  expect(member).toBeDefined();
  expect(notice(member!)).toEqual([]);
});

const description = (node: ts.Node) =>
  ts.getJSDocCommentsAndTags(node).filter(ts.isJSDoc)
    .map(doc => ts.getTextOfJSDocComment(doc.comment)).join(" ").replace(/\s+/g, " ");

test("Lifecycle.onMount explains that the consumer triggers the handler", () => {
  const member = lifecycle.members.find(member => member.name?.getText() === "onMount");
  expect(member).toBeDefined();
  expect(description(member!)).toContain("The handler runs only if you call `lifecycle.mount()` yourself.");
});

test.each([["button", "ButtonEvents"], ["fab", "FabEvents"]])(
  "%s event docs explain the deprecated lifecycle callbacks",
  (component, name) => {
    const events = interfaceIn(`../../../../src/components/${component}/types.ts`, name);
    const docs = description(events);
    expect(docs).toContain("The deprecated `lifecycle.onMount` and `lifecycle.onUnmount` use a separate emitter.");
    expect(docs).toContain("An `onMount` handler runs only if you call `lifecycle.mount()` yourself.");
    expect(docs).toContain("use explicit setup after inserting the component's element");
    expect(docs).toContain("explicit cleanup when removing it. Both callbacks keep working throughout 3.x.");
  },
);
