import { expect, test } from "bun:test";
import { dirname, resolve } from "node:path";
import ts from "typescript";

const src = resolve(import.meta.dir, "../../src");

function forbiddenImports(file: string, source: string): string[] {
  // The compiler's dependency scan includes re-exports, type references and import().
  return ts.preProcessFile(source, true, true).importedFiles
    .map(entry => entry.fileName.startsWith("material/")
      ? resolve(src, entry.fileName.slice("material/".length))
      : resolve(dirname(file), entry.fileName))
    .filter(path => path.startsWith(src + "/components/") || path.startsWith(src + "/elements/"));
}

test("core does not depend on components or elements", async () => {
  const dependencies: string[] = [];
  for await (const file of new Bun.Glob("core/**/*.{ts,tsx}").scan(src)) {
    const path = resolve(src, file);
    for (const target of forbiddenImports(path, await Bun.file(path).text())) {
      dependencies.push(file + " → " + target);
    }
  }
  expect(dependencies).toEqual([]);
});

test("the boundary catches type-only and dynamic imports", () => {
  const file = resolve(src, "core/layout/probe.ts");
  expect(forbiddenImports(file, 'import type { Button } from "../../components/button"; import("../../elements/button");'))
    .toEqual([resolve(src, "components/button"), resolve(src, "elements/button")]);
});
