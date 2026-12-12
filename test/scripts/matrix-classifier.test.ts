import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { planMatrixInputs } from "../../scripts/conformance-plan/case-plan";
import { projectStylesheet, type StylesheetRequest } from "../../scripts/conformance-plan/stylesheet-proof";
import { matrixInputs } from "../../scripts/conformance/matrix-inputs";
import type { FixtureBinding } from "../../scripts/conformance/matrix-types";

type Plant = {
  name: string;
  before: string;
  after: string;
  /** Cases affected by the rule, including cases with no verified factory namespace. */
  consumers: string[];
};

// The positive and negative controls share one stylesheet. A safe classifier
// must retain the former while being able to exclude the latter.
const plants: Plant[] = [
  {
    name: "a newly matching selector changes the rows for its subject",
    before: ".mtrl-outside { padding: 1px; }",
    after: ".mtrl-button { padding: 1px; }",
    consumers: ["button", "toolbar", "unknown"],
  },
  {
    name: "a toolbar rule can reach a descendant button",
    before: ".mtrl-toolbar .mtrl-button { padding: 1px; }",
    after: ".mtrl-toolbar .mtrl-button { padding: 2px; }",
    // The subject alone cannot exclude a standalone button case.
    consumers: ["button", "toolbar", "unknown"],
  },
  {
    name: "an alternative without a mandatory marker stays broad",
    before: ".mtrl-outside { padding: 1px; }",
    after: ".mtrl-outside, button { padding: 1px; }",
    consumers: ["badge", "button", "toolbar", "unknown"],
  },
  {
    name: "an unknown factory namespace stays broad",
    before: ".mtrl-outside { padding: 1px; }",
    after: ".mtrl-outside { padding: 2px; }",
    consumers: ["unknown"],
  },
  {
    name: "inheritance reaches all cases, including via custom properties",
    before: ":root { --ink: blue; } .mtrl-button { color: var(--ink); }",
    after: ":root { --ink: red; } .mtrl-button { color: var(--ink); }",
    consumers: ["badge", "button", "toolbar", "unknown"],
  },
  {
    name: "layer order remains an input even when the changed declaration names no subject",
    before: "@layer first, second; @layer first { button { color: blue; } } @layer second { button { color: red; } }",
    after: "@layer second, first; @layer first { button { color: blue; } } @layer second { button { color: red; } }",
    consumers: ["badge", "button", "toolbar", "unknown"],
  },
];

// These comparison plants exercise a closed fixture. Live fixture evidence is
// still unproved and keeps whole-case stylesheet receipts.
const classifierPlant = test.skipIf(process.env.MATRIX_CLASSIFIER_PLANTS !== "1");

const fixtures = ["badge", "button", "toolbar", "unknown"];
const roots = {
  badge: { rest: ["src/badge.ts"] },
  button: { rest: ["src/button.ts"] },
  toolbar: { rest: ["src/toolbar.ts"] },
};
const stylesheet = {
  entry: "src/styles/fixture.css",
  cases: {
    badge: { rest: ["mtrl-badge"] },
    button: { rest: ["mtrl-button"] },
    toolbar: { rest: ["mtrl-toolbar", "mtrl-button"] },
    unknown: { rest: "unknown" },
  },
} satisfies StylesheetRequest;

async function withFixture(css: string, run: (fixture: {
  write: (path: string, value: string) => Promise<void>;
  plan: (request?: StylesheetRequest) => ReturnType<typeof planMatrixInputs>;
  componentInputs: () => ReturnType<typeof matrixInputs>;
}) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "material-matrix-classifier-"));
  const write = async (path: string, value: string) => {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await Bun.write(file, value);
  };
  const bindings: FixtureBinding[] = fixtures.map(id => ({
    fixture: id, id, name: id, rows: [
      { key: "height", property: "Height", aspect: "size", case: "rest", probe: { part: "root", box: "height" } },
    ],
  }));
  const reader = { bindings, matrixRowId: (component: string, key: string) => `${component}/${key}` };
  try {
    await Promise.all([
      write("src/badge.ts", 'export const render = () => "<span class=mtrl-badge></span>";'),
      write("src/button.ts", 'export const render = () => "<button class=mtrl-button></button>";'),
      write("src/toolbar.ts", `import { render as button } from "./button";
        export const render = () => "<div class=mtrl-toolbar>" + button() + "</div>";`),
      ...fixtures.map(id => write(`scripts/conformance/${id}.ts`, `export { render } from "../../src/${id}";`)),
      ...["reference", "overrides", "spec-values"].map(name => write(`conformance/${name}.json`, "{}")),
      write("package.json", "{}"),
      write(stylesheet.entry, css),
    ]);
    await run({
      write,
      plan: (request = stylesheet) => planMatrixInputs(root, reader, roots, request),
      componentInputs: () => matrixInputs(root, reader),
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const caseId = (id: string) => JSON.stringify([id, "rest"]);

for (const plant of plants) {
  classifierPlant(plant.name, () => withFixture(plant.before, async ({ write, plan, componentInputs }) => {
    const [baseline, former] = await Promise.all([plan(), componentInputs()]);
    async function change(css: string) {
      await write(stylesheet.entry, css);
      const [next, current] = await Promise.all([plan(), componentInputs()]);
      return {
        old: fixtures.filter(id => current.get(id) !== former.get(id)),
        proposed: fixtures.filter(id => next.rows.get(`${id}/height`)?.hash !== baseline.rows.get(`${id}/height`)?.hash),
      };
    }
    const changed = await change(plant.after);
    for (const id of plant.consumers) expect(changed.proposed).toContain(id);
    expect(changed).toEqual({ old: fixtures, proposed: plant.consumers });
    const unrelated = await change(`${plant.before}
.mtrl-outside { margin: 3px; }`);
    expect(unrelated).toEqual({ old: fixtures, proposed: ["unknown"] });
    if (process.env.MATRIX_CLASSIFIER_REPORT === "1") {
      console.log(JSON.stringify({ plant: plant.name, changed, unrelated }));
    }
  }));
}

classifierPlant("the plan ties each admitted marker to a factory and explains exclusion", () => withFixture(
  ".mtrl-toolbar .mtrl-button { height: 48px; } .mtrl-outside, button { margin: 3px; }",
  async ({ plan }) => {
    const result = await plan();
    const toolbar = result.cases.get(caseId("toolbar"))?.stylesheet;
    const badge = result.cases.get(caseId("badge"))?.stylesheet;
    expect(toolbar).toMatchObject({
      scope: "rules", reason: "verified-factory-roots",
      namespaces: [{ marker: "mtrl-button", sources: ["src/button.ts"] }, { marker: "mtrl-toolbar", sources: ["src/toolbar.ts"] }],
      decisions: [
        { alternative: ".mtrl-toolbar .mtrl-button", mandatorySubjectMarkers: ["mtrl-button"], reason: "possible-subject" },
        { alternative: ".mtrl-outside", mandatorySubjectMarkers: ["mtrl-outside"], reason: "mandatory-marker-absent", ruleRetained: true },
        { alternative: "button", mandatorySubjectMarkers: [], reason: "unproved-alternative" },
      ],
    });
    expect(badge).toMatchObject({ decisions: [
      { mandatorySubjectMarkers: ["mtrl-button"], reason: "mandatory-marker-absent", ruleRetained: false },
      { mandatorySubjectMarkers: ["mtrl-outside"], reason: "mandatory-marker-absent" },
      { mandatorySubjectMarkers: [], reason: "unproved-alternative" },
    ] });
    expect(result.cases.get(caseId("unknown"))?.stylesheet).toEqual({
      scope: "whole-case", reason: "factory-namespace-unknown", namespaces: [],
    });
    expect(result.leafToRows.get(stylesheet.entry)).toEqual(["unknown/height"]);
    const selected = result.cases.get(caseId("toolbar"))?.leaves.find(path => path.startsWith(`${stylesheet.entry}#rules:`));
    expect(selected).toBeDefined();
    expect(result.leafToRows.get(selected!)).toEqual(["toolbar/height"]);
  },
));

classifierPlant("a projected layer order statement keeps its terminator", () => {
  const css = "@layer second, first; .mtrl-outside { width: 3px; } @layer first { button { color: blue; } }";
  expect(projectStylesheet(css, [{ marker: "mtrl-button", sources: ["src/button.ts"] }])?.retained).toEqual([
    "@layer second, first;",
    "@layer first { button { color: blue; } }",
  ]);
});

classifierPlant("claims with forged evidence fail and unlisted evidence keeps broad scope", () => withFixture(
  ".mtrl-outside { margin: 3px; }",
  async ({ plan }) => {
    const claims = { ...stylesheet.cases, toolbar: { rest: ["mtrl-toolbar", "mtrl-badge"] } };
    await expect(plan({ ...stylesheet, cases: claims })).rejects.toThrow("namespace mtrl-badge has no evidence");
    const omitted = { ...stylesheet.cases, toolbar: { rest: ["mtrl-toolbar"] } };
    const result = await plan({ ...stylesheet, cases: omitted });
    expect(result.cases.get(caseId("toolbar"))?.stylesheet).toMatchObject({
      scope: "whole-case", reason: "incomplete-namespace-claims",
    });
    expect(result.leafToRows.get(stylesheet.entry)).toEqual(["toolbar/height", "unknown/height"]);
  },
));

classifierPlant("unproved portal and shadow output keep the whole stylesheet", () => withFixture(
  "::part(icon) { color: red; } .mtrl-outside { width: 3px; }",
  async ({ write, plan }) => {
    await write("src/toolbar.ts", `export const render = () => {
      document.body.append(document.createElement("mtrl-portal"));
      return "<div class=mtrl-toolbar></div>";
    };`);
    await write("src/button.ts", 'export const render = () => "<m-button><template shadowrootmode=open></template></m-button>";');
    const before = await plan();
    for (const id of ["button", "toolbar"]) {
      expect(before.cases.get(caseId(id))?.stylesheet).toMatchObject({
        scope: "whole-case", reason: "factory-output-unproved",
      });
    }
    await write(stylesheet.entry, "::part(icon) { color: blue; } .mtrl-outside { width: 4px; }");
    const after = await plan();
    for (const id of ["button", "toolbar", "unknown"]) {
      expect(after.rows.get(`${id}/height`)?.hash).not.toEqual(before.rows.get(`${id}/height`)?.hash);
    }
  },
));

classifierPlant("unproved imported stylesheets keep the original stylesheet leaf", () => withFixture(
  '@import "./outside.css"; .mtrl-outside { margin: 3px; }',
  async ({ plan }) => {
    const result = await plan();
    expect(result.cases.get(caseId("badge"))?.stylesheet).toMatchObject({
      scope: "whole-case", reason: "stylesheet-entry-unproved",
    });
    expect(result.leafToRows.get(stylesheet.entry)).toEqual(fixtures.map(id => `${id}/height`));
  },
));

classifierPlant("an ambiguous fixture root keeps the whole stylesheet", () => withFixture(
  ".mtrl-outside { margin: 3px; }",
  async ({ write, plan }) => {
    await write("src/button/index.ts", 'export const render = () => "<span class=mtrl-outside></span>";');
    const result = await plan();
    expect(result.cases.get(caseId("button"))).toMatchObject({
      sourceScope: "whole-source", stylesheet: { scope: "whole-case", reason: "fixture-root-unproved" },
    });
    expect(result.leafToRows.get("src/button/index.ts")).toContain("button/height");
  },
));

classifierPlant("shadow and relational selectors retain their rule when their subject is unproved", () => withFixture(
  "::part(icon), :host(.mtrl-outside), button:has(.mtrl-outside) { color: red; }",
  async ({ write, plan }) => {
    const before = await plan();
    expect(before.cases.get(caseId("button"))?.stylesheet).toMatchObject({
      scope: "rules",
      decisions: Array.from({ length: 3 }, () => ({
        mandatorySubjectMarkers: [], reason: "unproved-alternative", ruleRetained: true,
      })),
    });
    await write(stylesheet.entry, "::part(icon), :host(.mtrl-outside), button:has(.mtrl-outside) { color: blue; }");
    const after = await plan();
    for (const id of fixtures) {
      expect(after.rows.get(`${id}/height`)?.hash).not.toEqual(before.rows.get(`${id}/height`)?.hash);
    }
  },
));
