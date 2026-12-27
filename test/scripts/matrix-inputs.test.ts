import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { bindings, matrixRowId } from "../../scripts/conformance/matrix-bindings";
import { matrixInputs } from "../../scripts/conformance/matrix-inputs";
import { mapInOrder } from "../../scripts/conformance/matrix";
import { planMatrixCases, planMatrixInputs } from "../../scripts/conformance-plan/case-plan";
import type { FixtureBinding } from "../../scripts/conformance/matrix-types";

const reference = {
  materialCommit: "a".repeat(40),
  measured: "2026-12-03",
  reference: { compose: { commit: "b".repeat(40), version: "1.5.0" } },
};

async function withComponentInputs(run: (fixture: {
  write: (path: string, value: string) => Promise<void>;
  changed: () => Promise<string[]>;
  resetBaseline: () => Promise<void>;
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
      write("conformance/spec-values.json", '{"badge/height":{"value":"24dp"}}'),
      write("package.json", "{}"),
    ]);
    let baseline = await matrixInputs(root, reader);
    const resetBaseline = async () => { baseline = await matrixInputs(root, reader); };
    const changed = async () => [...await matrixInputs(root, reader)]
      .filter(([id, hash]) => hash !== baseline.get(id)).map(([id]) => id);

    await run({ write, changed, resetBaseline });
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

test("framework adapter edits do not stale any matrix page", () => withComponentInputs(async ({ write, changed }) => {
  for (const path of [
    "src/react/button.ts",
    "src/solid/button.ts",
    "src/vue/button.ts",
    "src/svelte/runtime.ts",
  ]) {
    await write(path, `// ${path}\nexport const adapter = 1;`);
    expect(await changed()).toEqual([]);
  }
}));

test("unimported non-member component edits do not stale any matrix page", () => withComponentInputs(async ({ write, changed }) => {
  await write("src/components/orphan/orphan.ts", "export const size = 1;");
  await write("src/elements/orphan.ts", "export const tag = 'm-orphan';");
  await write("src/styles/components/_orphan.scss", ".mtrl-orphan { display: block; }");
  await write("src/styles/elements/_orphan.scss", "m-orphan { display: block; }");
  await write("src/elements/grouped.ts", "export const tag = 'm-grouped';");
  await write("src/styles/elements/_grouped.scss", "m-grouped { display: flex; }");
  expect(await changed()).toEqual([]);
}));

test("a non-member component imported by a member stales only that member and its dependents", () => withComponentInputs(async ({ write, changed, resetBaseline }) => {
  await write("src/components/leaf/leaf.ts", "export const pad = 4;");
  await write("src/components/helper/helper.ts", "import { pad } from '../leaf/leaf'; export const gap = pad + 4;");
  await write("src/components/card/card.ts", "import { height } from '../button/button'; import { gap } from '../helper/helper'; export const minimum = height + gap;");
  expect(await changed()).toEqual(["card"]);

  await resetBaseline();
  await write("src/components/leaf/leaf.ts", "export const pad = 6;");
  expect(await changed()).toEqual(["card"]);
}));

test("shared element infrastructure still stales every matrix page", () => withComponentInputs(async ({ write, changed }) => {
  await write("src/elements/define.ts", "export const define = () => {};");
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

test("editing one component's drift confirmations only stales that component record", () => withComponentInputs(async ({ write, changed }) => {
  await write("conformance/drift-confirmations/badge.json", JSON.stringify({
    confirmed: [{ id: "badge/height", issue: "https://github.com/floor/material/issues/1" }],
  }));
  expect(await changed()).toEqual(["badge"]);
}));

test("editing one component's overrides only stales that component record", () => withComponentInputs(async ({ write, changed }) => {
  await write("conformance/overrides/badge.json", JSON.stringify({ "badge/height": { reason: "fixture" } }));
  expect(await changed()).toEqual(["badge"]);
}));

test("changing the shared Compose pin still stales all component records", () => withComponentInputs(async ({ write, changed }) => {
  const compose = { ...reference.reference.compose, commit: "d".repeat(40) };
  await write("conformance/reference.json", JSON.stringify({ ...reference, reference: { compose } }));
  expect(await changed()).toEqual(["button", "card", "badge"]);
}));

const caseReader = (): { bindings: FixtureBinding[]; matrixRowId: (component: string, key: string) => string } => ({
  bindings: [{
    fixture: "button", id: "button", name: "Button", rows: [
      { key: "height", property: "Height", aspect: "size", case: "compact", probe: { part: "root", box: "height" } },
      { key: "width", property: "Width", aspect: "size", case: "compact", probe: { part: "root", box: "width" } },
      { key: "expands", property: "Expansion", aspect: "size", case: "compact", probe: { part: "root", widthPair: "expanded" } },
      { key: "expanded-width", property: "Width", aspect: "size", case: "other", probe: { part: "root", box: "width" } },
    ],
  }, {
    fixture: "card", id: "card", name: "Card", rows: [
      { key: "height", property: "Height", aspect: "size", case: "rest", probe: { part: "root", box: "height" } },
    ],
  }],
  matrixRowId: (component, key) => `${component}/${key}`,
});

const compact = `import { height } from "../shared"; export { height };`;
const fixtures: Record<string, string> = {
  "src/factories/compact.ts": compact,
  "src/factories/expanded.ts": "export { width } from './remove';",
  "src/factories/other.ts": "export const width = 70;",
  "src/factories/card.ts": "export { height } from '../shared';",
  "src/factories/remove.ts": "export const width = 64;",
  "src/shared.ts": "export const height = 48;",
  "src/unrelated.ts": "export const value = 0;",
  "src/styles/main.scss": ":root { color: black; }",
  "scripts/conformance/button.ts": "fixture",
  "scripts/conformance/card.ts": "fixture",
  "scripts/conformance/fixture-cases.ts": "export const cases = ['compact'];",
  "conformance/reference.json": "{}",
  "conformance/overrides/button.json": "{}",
  "conformance/spec-values.json": "{}",
  "package.json": "{}",
};
const caseRoots = {
  button: { compact: ["src/factories/compact.ts"], expanded: ["src/factories/expanded.ts"], other: ["src/factories/other.ts"] },
  card: { rest: ["src/factories/card.ts"] },
};

async function withCasePlan(run: (plant: {
  edit: (path: string, text: string) => Promise<void>;
  remove: (path: string) => Promise<void>;
  reader: ReturnType<typeof caseReader>;
  changed: () => Promise<string[]>;
  plan: () => ReturnType<typeof planMatrixInputs>;
}) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "material-matrix-case-plan-"));
  const edit = async (path: string, text: string) => {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await Bun.write(file, text);
  };
  const reader = caseReader();
  const plan = () => planMatrixInputs(root, reader, caseRoots);
  const receipts = async () => new Map([...(await plan()).rows].map(([id, row]) => [id, row.hash]));
  try {
    await Promise.all(Object.entries(fixtures).map(([path, text]) => edit(path, text)));
    const baseline = await receipts();
    await run({
      reader, edit, plan, remove: path => rm(join(root, path)),
      changed: async () => [...await receipts()].filter(([id, hash]) => hash !== baseline.get(id)).map(([id]) => id).sort(),
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("unrelated source edits leave case receipts stable", () => withCasePlan(async ({ edit, changed }) => {
  await edit("src/unrelated.ts", "export const value = 1;");
  expect(await changed()).toEqual([]);
}));

test("a changed shared runtime import invalidates all and only its consumers", () => withCasePlan(async ({ edit, changed, plan }) => {
  expect((await plan()).leafToRows.get("src/shared.ts")).toEqual(["button/height", "button/width", "button/expands", "card/height"]);
  await edit("src/shared.ts", "export const height = 49;");
  expect(await changed()).toEqual(["button/expands", "button/height", "button/width", "card/height"]);
}));

test("a removed import leaf invalidates its consumers", () => withCasePlan(async ({ remove, changed, plan }) => {
  expect((await plan()).leafToRows.get("src/factories/remove.ts")).toEqual(["button/expands"]);
  await remove("src/factories/remove.ts");
  const after = await plan();
  expect(after.leafToRows.has("src/factories/remove.ts")).toBe(false);
  expect(after.cases.get(JSON.stringify(["button", "expanded"]))?.sourceScope).toBe("whole-source");
  expect(await changed()).toEqual(["button/expands"]);
}));

test("a probe edit invalidates only its row", () => withCasePlan(async ({ reader, changed }) => {
  reader.bindings[0]!.rows[0]!.probe = { part: "target", box: "height" };
  expect(await changed()).toEqual(["button/height"]);
}));

test("an effective reference edit invalidates only its row", () => withCasePlan(async ({ edit, changed }) => {
  await edit("conformance/spec-values.json", '{"button/width":{"value":"48dp"}}');
  expect(await changed()).toEqual(["button/width"]);
}));

test("an override edit invalidates only its row", () => withCasePlan(async ({ edit, changed }) => {
  await edit("conformance/overrides/button.json", '{"button/width":{"reason":"fixture"}}');
  expect(await changed()).toEqual(["button/width"]);
}));

test("a paired reading includes the second case even without its own row", () => withCasePlan(async ({ edit, changed }) => {
  await edit("src/factories/expanded.ts", "export const width = 65;");
  expect(await changed()).toEqual(["button/expands"]);
}));

test("transitive build scripts invalidate every measurement they can affect", () => withCasePlan(async ({ edit, plan }) => {
  await edit("scripts/build.ts", 'import "./build-styles";');
  await edit("scripts/build-styles.ts", 'import "./optional-style-profiles";');
  const leaf = "scripts/optional-style-profiles.ts";
  await edit(leaf, "export const pattern = 1;");
  const baseline = await plan();
  const ids = [...baseline.rows.keys()];
  expect(baseline.leafToRows.get(leaf)).toEqual(ids);

  await edit(leaf, "export const pattern = 2;");
  const next = await plan();
  expect(ids.filter(id => baseline.rows.get(id)?.hash !== next.rows.get(id)?.hash)).toEqual(ids);
}));

test("fixture support files remain shared planner inputs", () => withCasePlan(async ({ edit, changed, plan }) => {
  const file = "scripts/conformance/fixture-cases.ts";
  const baseline = await plan();
  const rows = [...baseline.rows.keys()].sort();
  expect([...(baseline.leafToRows.get(file) ?? [])].sort()).toEqual(rows);
  await edit(file, "export const cases = ['expanded'];");
  expect(await changed()).toEqual(rows);
}));

test("the browser-free plan collects exactly the case modes and the pair", () => {
  const reader = caseReader();
  reader.bindings[0]!.rows.push(
    { key: "colour", property: "Colour", aspect: "colour", case: "compact", probe: { part: "root", style: "color" } },
    { key: "shape", property: "Shape", aspect: "shape", case: "compact", probe: { part: "root", style: "borderRadius" } },
    { key: "behavior", property: "Behavior", aspect: "other", case: "behavior", probe: { part: "root", read: "present" } },
  );
  const { cases, rows } = planMatrixCases(reader);
  expect([...cases.values()].map(item => [item.fixture, item.id, [...item.modes]])).toEqual([
    ["button", "compact", ["standard", "theme", "metric"]],
    ["button", "expanded", ["standard"]],
    ["button", "other", ["standard"]],
    ["button", "behavior", ["behavior"]],
    ["card", "rest", ["standard"]],
  ]);
  expect(rows.get("button/expands")?.cases.map(item => item.id)).toEqual(["compact", "expanded"]);
});

test("an unresolved runtime import falls back to the full source", () => withCasePlan(async ({ edit, plan }) => {
  await edit("src/factories/compact.ts", 'export const load = (name: string) => import(name);');
  const current = await plan();
  const compact = current.cases.get(JSON.stringify(["button", "compact"]));
  expect(compact?.sourceScope).toBe("whole-source");
  expect(compact?.leaves).toContain("src/unrelated.ts");
}));

const checkout = join(import.meta.dir, "../..");
const liveReader = { bindings, matrixRowId };
async function withLiveEdit(path: string, edit: (text: string) => string, run: (changed: string[]) => void) {
  const full = join(checkout, path);
  const original = await readFile(full);
  const next = edit(original.toString("utf8"));
  expect(next).not.toBe(original.toString("utf8"));
  const before = await matrixInputs(checkout, liveReader);
  try {
    await writeFile(full, next);
    const after = await matrixInputs(checkout, liveReader);
    run([...after].filter(([id, hash]) => hash !== before.get(id)).map(([id]) => id).sort());
  } finally {
    await writeFile(full, original);
  }
}

const everyPage = () => bindings.map(binding => binding.id).sort();

test("editing matrix-metrics.ts stales every page, including divider and radios", () => withLiveEdit(
  "scripts/conformance/matrix-metrics.ts",
  text => text.replace("export function measureMetric(", "export function measureMetric( /* metrics reader */"),
  changed => {
    expect(changed).toEqual(everyPage());
    expect(changed).toContain("divider");
    expect(changed).toContain("radios");
  },
), 120_000);

test("editing matrix-colours.ts stales every page", () => withLiveEdit(
  "scripts/conformance/matrix-colours.ts",
  text => text.replace("export function parseColour(", "export function parseColour( /* colour reader */"),
  changed => {
    expect(changed).toEqual(everyPage());
  },
), 120_000);

test("editing the probe reader in matrix.ts stales every page", () => withLiveEdit(
  "scripts/conformance/matrix.ts",
  text => text.replace('if (probe.read === "opacity") {', 'if (probe.read === "opacity") { /* opacity read */'),
  changed => {
    expect(changed).toEqual(everyPage());
  },
), 120_000);

test("a token-table comment rehashes only that page", () => withLiveEdit(
  "scripts/conformance/token-tables/divider.ts",
  text => text.replace("\n", "\n// table slice\n"),
  changed => {
    expect(changed).toEqual(["divider"]);
  },
), 120_000);

test("a generator-wide edit rehashes every page", () => withLiveEdit(
  "scripts/conformance/token-generator.ts",
  text => text.replace(
    "export function generateComponentRows(",
    "export function generateComponentRows( /* generator slice */",
  ),
  changed => {
    expect(changed).toEqual(bindings.map(binding => binding.id).sort());
  },
), 120_000);

test("editing a component's resolver rules rehashes only that page", () => withLiveEdit(
  "scripts/conformance/reference-resolver/datepicker.ts",
  text => text.replace("The library keeps 568dp", "The library keeps 568dp."),
  changed => {
    expect(changed).toEqual(["datepicker"]);
  },
), 120_000);

test("editing the shared resolver core rehashes every page", () => withLiveEdit(
  "scripts/conformance/reference-resolver.ts",
  text => text.replace(
    "export function supersededBy(token: string): string | undefined {",
    "export function supersededBy(token: string): string | undefined { /* core edit */",
  ),
  changed => {
    expect(changed).toEqual(everyPage());
  },
), 120_000);

test.each([
  "src/react/button.ts",
  "src/solid/button.ts",
  "src/vue/button.ts",
  "src/svelte/runtime.ts",
])("editing framework adapter %s changes no page input hash", path => withLiveEdit(
  path,
  text => `${text}\n// adapter edit\n`,
  changed => {
    expect(changed).toEqual([]);
  },
), 120_000);

test.each([
  "src/components/scaffold/scaffold.ts",
  "src/styles/components/_scaffold.scss",
  "src/styles/components/_scaffold-shadow.scss",
  "src/components/listbox/listbox.ts",
  "src/elements/text-field-group.ts",
  "src/styles/elements/_text-field-group.scss",
])("editing unimported non-member %s changes no page input hash", path => withLiveEdit(
  path,
  text => `${text}\n// non-member edit\n`,
  changed => {
    expect(changed).toEqual([]);
  },
), 120_000);

test.each([
  "src/components/scroll-field/scroll-field.ts",
  "src/styles/components/_scroll-field.scss",
])("editing non-member %s stales timepicker and leaves unrelated pages valid", path => withLiveEdit(
  path,
  text => `${text}\n// scroll-field edit\n`,
  changed => {
    expect(changed).toContain("timepicker");
    expect(changed).not.toEqual(everyPage());
    expect(changed).not.toContain("chips");
    expect(changed).not.toContain("radios");
    expect(changed).not.toContain("slider");
  },
), 120_000);

test("mapInOrder returns results in input order", async () => {
  const result = await mapInOrder([1, 2, 3, 4], 2, async value => {
    await new Promise(resolve => setTimeout(resolve, value === 1 ? 40 : 1));
    return value * 10;
  });
  expect(result).toEqual([10, 20, 30, 40]);
});
