import { afterAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { checkMatrixProvenance, sourceHash } from "../../scripts/check-matrix-provenance";
import { changedComponents, comparisonCode, referenceRulesChanged } from "../../scripts/conformance/matrix-changes";
import {
  matrixBindings, matrixBindingsClosure, matrixHashedPaths, scriptValueImportClosure,
} from "../../scripts/conformance/matrix-inputs";
import { migrateMatrix } from "../../scripts/conformance/matrix-migrate";
import { componentPath, componentRecord, matrixIndexPath, matrixJson, writeMatrixFile } from "../../scripts/conformance/matrix-store";

const roots: string[] = [];
const ids = ["badge", "button", "card"];
const mapSha = "1".repeat(40);
const composePin = { commit: "b".repeat(40), version: "1.5.0" };
const reference = {
  materialCommit: mapSha,
  measured: "2024-02-29",
  reference: {
    m3Site: { name: "Material 3", url: "https://m3.material.io", read: "2024-02-29" },
    compose: { name: "Compose Material", version: "1.5.0", commit: composePin.commit, date: "2024-01-01", url: "https://example.invalid" },
  },
  tokenHashes: { "FixtureTokens.kt": "c".repeat(64) },
};
const index = {
  schema: 1, material: "1.0.0", commit: mapSha, measured: "2024-02-29",
  references: {
    spec: { name: "Material 3 specification", url: "https://m3.material.io", read: "2024-02-29" },
    compose: { name: "Jetpack Compose Material 3", version: "1.5.0", commit: composePin.commit, date: "2024-01-01", url: "https://example.invalid" },
  },
  method: { browsers: ["chromium"], engines: { chromium: "153" }, note: "Fixture" },
  components: ids,
};

function write(root: string, path: string, text: string): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "material-matrix-freshness-"));
  roots.push(root);
  const git = (...args: string[]) => {
    const out = Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe" });
    if (out.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${out.stderr.toString()}`);
    return out.stdout.toString().trim();
  };
  const commit = (message: string) => {
    git("add", "-A");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "--initial-branch=main");
  git("config", "user.name", "Matrix Test");
  git("config", "user.email", "matrix@example.invalid");
  git("config", "commit.gpgsign", "false");
  write(root, "src/components/button/button.ts", "export const height = 40;\n");
  write(root, "src/components/card/card.ts", "import { height } from \"../button/button\";\nexport const minimum = height;\n");
  write(root, "src/components/badge/badge.ts", "export const size = 24;\n");
  write(root, "src/core/shared.ts", "export const shared = 1;\n");
  write(root, "scripts/conformance/button.ts", "fixture\n");
  write(root, "scripts/conformance/card.ts", "fixture\n");
  write(root, "scripts/conformance/badge.ts", "fixture\n");
  write(root, "scripts/conformance/shared-helper.ts", "export const helper = 1;\n");
  write(root, "scripts/conformance/badge-bindings.ts",
    "export const badgeSizeRow = { key: \"size\", case: \"rest\", property: \"Size\", aspect: \"size\", probe: { part: \"root\", box: \"height\" } };\n");
  write(root, "scripts/conformance/matrix-bindings.ts", [
    "import { badgeSizeRow } from \"./badge-bindings\";",
    "export const matrixRowId = (id, key) => id + \"/\" + key;",
    "export const bindings = [",
    "  { id: \"badge\", fixture: \"badge\", name: \"Badge\", rows: [badgeSizeRow] },",
    "  { id: \"button\", fixture: \"button\", name: \"Button\", rows: [{ key: \"height\", case: \"rest\", property: \"Height\", aspect: \"size\", probe: { part: \"root\", box: \"height\" } }] },",
    "  { id: \"card\", fixture: \"card\", name: \"Card\", rows: [{ key: \"minimum\", case: \"rest\", property: \"Minimum\", aspect: \"size\", probe: { part: \"root\", box: \"height\" } }] },",
    "];",
    "",
  ].join("\n"));
  for (const path of comparisonCode) write(root, path, `// fixture ${path}\n`);
  write(root, "scripts/conformance/token-tables/button.ts", "export default {};\n");
  write(root, "conformance/reference.json", matrixJson(reference));
  write(root, "conformance/spec-values.json", "{}\n");
  write(root, "package.json", matrixJson({ name: "fixture", version: "1.0.0" }));
  write(root, "README.md", "# Fixture\n");
  write(root, "test/fixture.test.ts", "export const testOnly = true;\n");
  write(root, matrixIndexPath, matrixJson(index));
  const components = {
    badge: { id: "badge", name: "Badge", properties: [{ id: "badge/size", material: { value: "24px" } }] },
    button: { id: "button", name: "Button", properties: [{ id: "button/height", material: { value: "40px" } }] },
    card: { id: "card", name: "Card", properties: [{ id: "card/minimum", material: { value: "40px" } }] },
  };
  for (const id of ids) write(root, componentPath(id), matrixJson(componentRecord(components[id as keyof typeof components])));
  const base = commit("fixture base");
  return { root, git, commit, base, components };
}

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe("matrix freshness comparison", () => {
  test("changes only docs or tests outside the inputs measure nothing", async () => {
    const { root, base } = fixture();
    write(root, "README.md", "# Fixture\n\nMore words.\n");
    write(root, "test/fixture.test.ts", "export const testOnly = false;\n");
    expect(await changedComponents(root, ids, base)).toEqual([]);
  });

  test("a component's own source change measures it and its dependents", async () => {
    const { root, base } = fixture();
    write(root, "src/components/button/button.ts", "export const height = 40; // unchanged value\n");
    expect(await changedComponents(root, ids, base)).toEqual(["button", "card"]);
  });

  test("a shared source file measures every component", async () => {
    const { root, base } = fixture();
    write(root, "src/core/shared.ts", "export const shared = 2;\n");
    expect(await changedComponents(root, ids, base)).toEqual(ids);
  });

  test("a harness script every page uses measures every component", async () => {
    const { root, base } = fixture();
    write(root, "scripts/conformance/shared-helper.ts", "export const helper = 2;\n");
    expect(await changedComponents(root, ids, base)).toEqual(ids);
  });

  test("a hand-edited committed row selects that record", async () => {
    const { root, base, components, commit } = fixture();
    const edited = structuredClone(components.badge);
    edited.properties[0]!.material.value = "25px";
    await writeMatrixFile(root, componentPath("badge"), componentRecord(edited));
    commit("hand edit badge row");
    expect(await changedComponents(root, ids, base)).toEqual(["badge"]);
  });

  test("an index content change measures every component, while a publication stamp alone does not", async () => {
    const { root, base } = fixture();
    write(root, matrixIndexPath, matrixJson({ ...index, material: "1.1.0" }));
    expect(await changedComponents(root, ids, base)).toEqual(ids);
    write(root, matrixIndexPath, matrixJson({ ...index, commit: "d".repeat(40), measured: "2024-03-01" }));
    expect(await changedComponents(root, ids, base)).toEqual([]);
  });

  test("a reference pin change measures every component, but publication fields do not", async () => {
    const { root, base } = fixture();
    write(root, "conformance/reference.json", matrixJson({
      ...reference,
      reference: { ...reference.reference, compose: { ...composePin, commit: "e".repeat(40) } },
    }));
    expect(await changedComponents(root, ids, base)).toEqual(ids);
    write(root, "conformance/reference.json", matrixJson({ ...reference, materialCommit: "f".repeat(40), measured: "2024-03-01" }));
    expect(await changedComponents(root, ids, base)).toEqual([]);
  });

  test("a package.json script entry change measures nothing", async () => {
    const { root, base } = fixture();
    write(root, "package.json", matrixJson({ name: "fixture", version: "1.0.0", scripts: { test: "true" } }));
    expect(await changedComponents(root, ids, base)).toEqual([]);
  });

  test("a pull request behind next compares with its merge base, not next's tip", async () => {
    const { root, git, commit, base } = fixture();
    git("switch", "-q", "-c", "next");
    write(root, "src/core/shared.ts", "export const shared = 2;\n");
    const nextTip = commit("shared change on next");
    git("switch", "-q", "-c", "feature", base);
    write(root, "src/components/button/button.ts", "export const height = 41;\n");
    commit("button change on feature");
    expect(await changedComponents(root, ids, nextTip)).toEqual(["button", "card"]);
  });

  test("a pull request that merged next compares with the merged commit", async () => {
    const { root, git, commit, base } = fixture();
    git("switch", "-q", "-c", "next");
    write(root, "src/core/shared.ts", "export const shared = 2;\n");
    const nextTip = commit("shared change on next");
    git("switch", "-q", "-c", "feature", base);
    write(root, "src/components/button/button.ts", "export const height = 41;\n");
    commit("button change on feature");
    git("merge", "--no-edit", "next");
    expect(await changedComponents(root, ids, nextTip)).toEqual(["button", "card"]);
  });

  test("an unreadable or missing base measures every component", async () => {
    const { root, base, git, commit } = fixture();
    expect(await changedComponents(root, ids, undefined)).toEqual(ids);
    expect(await changedComponents(root, ids, "not-a-sha")).toEqual(ids);
    expect(await changedComponents(root, ids, "0".repeat(40))).toEqual(ids);
    expect(await changedComponents(root, ids, base)).toEqual([]);
    git("switch", "-q", "-c", "broken-base", base);
    const bindings = readFileSync(join(root, "scripts/conformance/matrix-bindings.ts"), "utf8");
    git("rm", "-q", "scripts/conformance/matrix-bindings.ts");
    const brokenBase = commit("base without bindings");
    git("switch", "-q", "-c", "feature", brokenBase);
    write(root, "scripts/conformance/matrix-bindings.ts", bindings);
    expect(await changedComponents(root, ids, brokenBase)).toEqual(ids);
  });

  test("a legacy base without split records measures every component", async () => {
    const { root, git, commit, base } = fixture();
    git("switch", "-q", "-c", "legacy", base);
    git("rm", "-r", "-q", "conformance/matrix");
    write(root, "conformance/matrix.json", matrixJson({ schema: 1, material: "3.21.0", components: [] }));
    const legacyBase = commit("legacy main");
    git("switch", "-q", "-c", "feature", legacyBase);
    git("checkout", "-q", base, "--", "conformance/matrix");
    commit("split records on next");
    expect(await changedComponents(root, ids, legacyBase)).toEqual(ids);
  });

  test("a change under token-tables/ measures every component", async () => {
    const { root, base } = fixture();
    write(root, "scripts/conformance/token-tables/button.ts", "export default { changed: true };\n");
    expect(await changedComponents(root, ids, base)).toEqual(ids);
  });

  test("unreadable head inputs fail closed to every component", async () => {
    const { root, base } = fixture();
    rmSync(join(root, "scripts/conformance/button.ts"));
    expect(await changedComponents(root, ids, base)).toEqual(ids);
  });

  test("a change to the comparison's own code measures every component", async () => {
    const { root, base } = fixture();
    for (const path of comparisonCode) {
      write(root, path, `// changed ${path}\n`);
      expect(await changedComponents(root, ids, base)).toEqual(ids);
      write(root, path, `// fixture ${path}\n`);
    }
  });

  test("reference rules changed fails closed without a readable base", () => {
    const { root, base, commit } = fixture();
    expect(referenceRulesChanged(root, base)).toBe(false);
    expect(referenceRulesChanged(root, undefined)).toBe(true);
    write(root, "conformance/spec-sections.json", "{}\n");
    commit("change reference sections");
    expect(referenceRulesChanged(root, base)).toBe(true);
  });
});

async function checkModeFixture() {
  const root = mkdtempSync(join(tmpdir(), "material-matrix-check-"));
  roots.push(root);
  const repo = resolve(import.meta.dir, "../..");
  for (const name of ["matrix", "concurrency", "drift-confirmations", "matrix-colours", "matrix-metrics", "matrix-hash", "matrix-store", "matrix-inputs", "overrides", "removed-rows", "resolver-rule-path", "entries"]) {
    const path = `scripts/conformance/${name}.ts`;
    write(root, path, readFileSync(join(repo, path), "utf8"));
  }
  for (const path of ["scripts/check-matrix-provenance.ts", "scripts/style-manifest.ts"]) {
    write(root, path, readFileSync(join(repo, path), "utf8"));
  }
  write(root, "scripts/conformance/matrix-bindings.ts", `
    export const matrixRowId = (id, key) => id + "/" + key;
    export const bindings = [{ id: "bottom-app-bar", fixture: "bottom-app-bar", name: "Bottom app bar", rows: [
      { key: "padding-start", case: "rest", property: "Padding start", aspect: "spacing", probe: { part: "bar", style: "paddingLeft" } },
    ] }];
  `);
  write(root, "scripts/conformance/matrix-reference.ts", "export const matrixTokens = async () => [];\n");
  write(root, "scripts/conformance/bottom-app-bar.ts", `
    import { padding } from "../../dist/index.js";
    console.log(JSON.stringify({ source: "dist", engine: process.argv.includes("--webkit") ? "webkit" : "chromium",
      rows: [{ id: "rest", density: 0, state: "rest", parts: { bar: { rect: {}, style: { paddingLeft: padding } } } }],
    }));
  `);
  write(root, "conformance/reference.json", JSON.stringify(reference));
  write(root, "conformance/spec-values.json", "{}\n");
  write(root, "package.json", '{ "version": "1.0.0" }\n');
  symlinkSync(join(repo, "node_modules"), join(root, "node_modules"), "dir");
  const { generateMatrix } = await import(join(root, "scripts/conformance/matrix.ts")) as typeof import("../../scripts/conformance/matrix");
  const entries = new Map([["bottom-app-bar", "bottom-app-bar"]]);
  const rebuild = async () => {
    write(root, "src/index.ts", 'export const padding = "16px";\n');
    const build = await Bun.build({ entrypoints: [join(root, "src/index.ts")], outdir: join(root, "dist") });
    expect(build.success).toBe(true);
    write(root, "dist/source-hash", `${await sourceHash(root)}\n`);
  };
  await rebuild();
  await generateMatrix(entries, false);
  await migrateMatrix(root);
  const generate = (check: boolean, options?: { components?: string[] }) => generateMatrix(entries, check, options);
  return { root, generate };
}

test("the real bindings closure includes token-tables.ts and the token-tables folder", async () => {
  expect(await matrixBindingsClosure(resolve(import.meta.dir, "../.."))).toEqual(
    expect.arrayContaining(["scripts/conformance/token-tables.ts", "scripts/conformance/token-tables/"]),
  );
});

test("every script reachable from check.ts is hashed, in the bindings closure, compared, or a named exception", async () => {
  const root = resolve(import.meta.dir, "../..");
  const hashed = await matrixHashedPaths(root, await matrixBindings(root));
  const bindings = new Set(await matrixBindingsClosure(root));
  const compared = new Set(comparisonCode);
  const exceptions = new Map([
    ["scripts/check-matrix-provenance.ts", "structural provenance check that runs before the input comparison"],
    ["scripts/conformance/removed-rows.ts", "reads removed-row history from the last release tag, outside measured rows"],
    ["scripts/check-matrix-references.ts", "checks reference rows against pinned sources, separate from input hashes"],
  ]);
  const reachable = await scriptValueImportClosure(root, [
    "scripts/conformance/check.ts",
    // check.ts spawns this driver by path.
    "scripts/conformance/check-state-driver.ts",
  ]);
  const uncovered = reachable.filter(path =>
    !hashed.has(path) && !bindings.has(path) && !compared.has(path) && !exceptions.has(path) &&
    !path.startsWith("scripts/conformance/token-tables/"),
  );
  expect(uncovered).toEqual([]);
  for (const path of exceptions.keys()) expect(reachable).toContain(path);
});

describe("matrix freshness plants", () => {
  test("plant 1: one line changed in a shared source file measures the whole roster", async () => {
    const { root, base } = fixture();
    const shared = readFileSync(join(root, "src/core/shared.ts"), "utf8");
    write(root, "src/core/shared.ts", shared.replace("1", "2"));
    expect(await changedComponents(root, ids, base)).toEqual(ids);
  });

  test("plant 2: one line changed in a component's own file measures it and its dependents only", async () => {
    const { root, base } = fixture();
    const button = readFileSync(join(root, "src/components/button/button.ts"), "utf8");
    write(root, "src/components/button/button.ts", button.replace("40", "41"));
    expect(await changedComponents(root, ids, base)).toEqual(["button", "card"]);
  });

  test("plant 3: a committed row edited by hand selects the record and fails the check on it", async () => {
    const { root, base, components, commit } = fixture();
    const edited = structuredClone(components.card);
    edited.properties[0]!.material.value = "41px";
    await writeMatrixFile(root, componentPath("card"), componentRecord(edited));
    commit("plant 3 hand edit");
    expect(await changedComponents(root, ids, base)).toEqual(["card"]);

    const check = await checkModeFixture();
    expect(await checkMatrixProvenance(check.root)).toEqual({ ok: true });
    const path = componentPath("bottom-app-bar");
    const record = await Bun.file(join(check.root, path)).json();
    record.component.properties[0].material.value = "17px";
    write(check.root, path, matrixJson(record));
    expect(await checkMatrixProvenance(check.root)).toEqual({ ok: true });
    await expect(check.generate(true, { components: ["bottom-app-bar"] })).rejects.toThrow(
      new RegExp(`^Regenerated matrix records differ: (?:conformance/matrix/index\\.json, )?${path.replace(".", "\\.")}$`),
    );
  });

  test("plant 6: a comment added to one *-bindings.ts file measures the whole roster", async () => {
    const { root, base } = fixture();
    const path = "scripts/conformance/badge-bindings.ts";
    write(root, path, `${readFileSync(join(root, path), "utf8")}\n// plant 6 comment\n`);
    expect(await changedComponents(root, ids, base)).toEqual(ids);
  });

  test("plant 4: a base that cannot be read measures the whole roster", async () => {
    const { root, base, git, commit } = fixture();
    expect(await changedComponents(root, ids, undefined)).toEqual(ids);
    expect(await changedComponents(root, ids, "f".repeat(40))).toEqual(ids);
    git("switch", "-q", "-c", "broken-base", base);
    const bindings = readFileSync(join(root, "scripts/conformance/matrix-bindings.ts"), "utf8");
    git("rm", "-q", "scripts/conformance/matrix-bindings.ts");
    const brokenBase = commit("base without bindings");
    git("switch", "-q", "-c", "feature", brokenBase);
    write(root, "scripts/conformance/matrix-bindings.ts", bindings);
    expect(await changedComponents(root, ids, brokenBase)).toEqual(ids);
  });
});
