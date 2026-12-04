import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { matrixInputs } from "../../scripts/conformance/matrix-inputs";
import type { FixtureBinding } from "../../scripts/conformance/matrix-types";

const reference = {
  materialCommit: "a".repeat(40),
  measured: "2026-12-03",
  reference: { compose: { commit: "b".repeat(40), version: "1.5.0" } },
};

async function withComponentInputs(run: (fixture: {
  write: (path: string, value: string) => Promise<void>;
  changed: () => Promise<string[]>;
}) => Promise<void>) {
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
      write("conformance/reference.json", JSON.stringify(reference)),
      write("conformance/overrides.json", "{}"),
      write("conformance/spec-values.json", '{"badge/height":{"value":"24dp"}}'),
      write("package.json", "{}"),
    ]);
    const baseline = await matrixInputs(root, reader);
    const changed = async () => [...await matrixInputs(root, reader)]
      .filter(([id, hash]) => hash !== baseline.get(id)).map(([id]) => id);

    await run({ write, changed });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("component input changes follow source dependencies and leave unrelated records valid", () => withComponentInputs(async ({ write, changed }) => {
  await write("src/components/button/button.ts", "export const height = 41;");
  expect(await changed()).toEqual(["button", "card"]);

  await write("src/components/button/button.ts", "export const height = 40;");
  await write("src/unknown-global-input.txt", "Shared input");
  expect(await changed()).toEqual(["button", "card", "badge"]);
}));

test.each([
  ["materialCommit", "c".repeat(40)],
  ["measured", "2026-12-04"],
])("changing publication %s does not stale any measurement", (key, value) => withComponentInputs(async ({ write, changed }) => {
  await write("conformance/reference.json", JSON.stringify({ ...reference, [key]: value }));
  expect(await changed()).toEqual([]);
}));

test("editing one row reference only stales that row's component record", () => withComponentInputs(async ({ write, changed }) => {
  await write("conformance/spec-values.json", '{"badge/height":{"value":"25dp"}}');
  expect(await changed()).toEqual(["badge"]);
}));

test("changing the shared Compose pin still stales all component records", () => withComponentInputs(async ({ write, changed }) => {
  const compose = { ...reference.reference.compose, commit: "d".repeat(40) };
  await write("conformance/reference.json", JSON.stringify({ ...reference, reference: { compose } }));
  expect(await changed()).toEqual(["button", "card", "badge"]);
}));
