import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { matrixInputs } from "../../scripts/conformance/matrix-inputs";
import type { FixtureBinding } from "../../scripts/conformance/matrix-types";

test("component input changes follow source dependencies and leave unrelated records valid", async () => {
  const root = await mkdtemp(join(tmpdir(), "material-matrix-inputs-"));
  const write = async (path: string, value: string) => {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await Bun.write(file, value);
  };
  const makeBinding = (id: string): FixtureBinding => ({
    fixture: id, id, name: id, rows: [
      { key: "height", property: "Height", aspect: "size", case: "rest", probe: { part: "root", box: "height" } },
    ],
  });
  const reader = {
    bindings: ["button", "card", "badge"].map(makeBinding),
    matrixRowId: (component: string, key: string) => `${component}/${key}`,
  };
  try {
    await Promise.all([
      write("src/components/button/button.ts", "export const height = 40;"),
      write("src/components/card/card.ts", "import { height } from '../button/button'; export const minimum = height;"),
      write("src/components/badge/badge.ts", "export const height = 24;"),
      ...["button", "card", "badge"].map(id => write(`scripts/conformance/${id}.ts`, "fixture")),
      ...["reference", "overrides", "spec-values"].map(name => write(`conformance/${name}.json`, "{}")),
      write("package.json", "{}"),
    ]);
    const baseline = await matrixInputs(root, reader);
    const changed = async () => [...await matrixInputs(root, reader)]
      .filter(([id, hash]) => hash !== baseline.get(id)).map(([id]) => id);

    await write("src/components/button/button.ts", "export const height = 41;");
    expect(await changed()).toEqual(["button", "card"]);

    await write("src/components/button/button.ts", "export const height = 40;");
    await write("conformance/spec-values.json", '{"badge/height":{"value":"25dp"}}');
    expect(await changed()).toEqual(["badge"]);

    await write("conformance/spec-values.json", "{}");
    await write("src/unknown-global-input.txt", "Shared input");
    expect(await changed()).toEqual(["button", "card", "badge"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
