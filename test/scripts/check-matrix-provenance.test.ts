// test/scripts/check-matrix-provenance.test.ts
import { afterAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { checkMatrixProvenance, matrixMeasurementHash, sourceHash } from "../../scripts/check-matrix-provenance";

import { migrateMatrix } from "../../scripts/conformance/matrix-migrate";
import { componentPath, matrixIndexPath, matrixJson, readMatrix } from "../../scripts/conformance/matrix-store";

const roots: string[] = [];
const reference = {
  materialCommit: "a".repeat(40),
  measured: "2024-02-29",
  reference: { compose: { version: "1.5.0", commit: "b".repeat(40) }, m3Site: { url: "https://m3.material.io", read: "2024-02-29" } },
  tokenHashes: { "FixtureTokens.kt": "c".repeat(64) },
};
const recorded = createHash("sha256")
  .update("src/nested/a.ts\0export const a = 1;\n\0")
  .update("src/z.ts\0export const z = 1;\n\0")
  .update("src/é.ts\0export const accent = 1;\n\0")
  .digest("hex");
const components = [{ id: "bottom-app-bar", properties: [{ id: "bottom-app-bar/padding-start", material: { value: "16px" } }] }];
const digest = matrixMeasurementHash(components, recorded);

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "matrix-provenance-"));
  roots.push(root);
  return root;
}

function write(root: string, path: string, text: string): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function setHash(root: string, hash?: unknown): void {
  write(root, "conformance/matrix.json", JSON.stringify({
    commit: reference.materialCommit, sourceHash: hash, measurementHash: digest, components,
  }));
}

function fixture(): string {
  const root = tempRoot();
  write(root, "src/é.ts", "export const accent = 1;\n");
  write(root, "src/z.ts", "export const z = 1;\n");
  write(root, "src/nested/a.ts", "export const a = 1;\n");
  setHash(root, recorded);
  write(root, "conformance/reference.json", JSON.stringify(reference));
  return root;
}

test("the recorded hash matches the source files in bytewise path order", async () => {
  const root = fixture();
  expect(await sourceHash(root)).toBe(recorded);
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: true, sourceHash: recorded });
});

test("a source content change fails with both hash prefixes", async () => {
  const root = fixture();
  write(root, "src/nested/a.ts", "export const a = 2;\n");
  const found = await sourceHash(root);
  expect(found).not.toBe(recorded);
  await expect(checkMatrixProvenance(root)).resolves.toEqual({
    ok: false,
    reason: `src/ content differs from the measured tree (recorded ${recorded.slice(0, 12)}, found ${found.slice(0, 12)})`,
  });
});

test("a missing or malformed source hash fails", async () => {
  const root = fixture();
  for (const hash of [undefined, null, "not-a-hash", "A".repeat(64), "a".repeat(64) + "\n"]) {
    setHash(root, hash);
    await expect(checkMatrixProvenance(root)).resolves.toEqual({
      ok: false, reason: "conformance/matrix.json has no valid 64-character lowercase sourceHash",
    });
  }
});

test("a fresh copy at a different path passes", async () => {
  const root = fixture();
  const copy = tempRoot();
  cpSync(root, copy, { recursive: true });
  await expect(checkMatrixProvenance(copy)).resolves.toEqual({ ok: true, sourceHash: recorded });
});

test("a missing or malformed measurement digest fails", async () => {
  const root = fixture();
  const path = "conformance/matrix.json";
  const matrix = await Bun.file(join(root, path)).json();
  for (const measurementHash of [undefined, "not-a-hash"]) {
    write(root, path, JSON.stringify({ ...matrix, measurementHash }));
    await expect(checkMatrixProvenance(root)).resolves.toEqual({
      ok: false, reason: "conformance/matrix.json has no valid 64-character lowercase measurementHash",
    });
  }
});

test("a hand-edited measured value fails the measurement digest", async () => {
  const root = fixture();
  const path = "conformance/matrix.json";
  const matrix = await Bun.file(join(root, path)).text();
  write(root, path, matrix.replace('"16px"', '"17px"'));
  await expect(checkMatrixProvenance(root)).resolves.toEqual({
    ok: false, reason: expect.stringContaining("matrix rows or sourceHash differ from the measurement record"),
  });
});

test("a recomputed source hash cannot relabel old measured rows", async () => {
  const root = fixture();
  write(root, "src/nested/a.ts", "export const a = 2;\n");
  setHash(root, await sourceHash(root));
  await expect(checkMatrixProvenance(root)).resolves.toEqual({
    ok: false, reason: expect.stringContaining("matrix rows or sourceHash differ from the measurement record"),
  });
});

test("the measurement digest ignores object key order and preserves row order", () => {
  const rows = [{ id: "a", value: "16px" }, { id: "b", value: "17px" }];
  const hash = matrixMeasurementHash(rows, recorded);
  expect(matrixMeasurementHash([{ value: "16px", id: "a" }, rows[1]!], recorded)).toBe(hash);
  expect(matrixMeasurementHash([...rows].reverse(), recorded)).not.toBe(hash);
});

test.each([
  ["an empty reference", {}, "materialCommit must be a full 40-character hex SHA"],
  ["a wrong material commit", { ...reference, materialCommit: "0".repeat(40) }, "materialCommit does not match"],
  ["an impossible date", { ...reference, measured: "2026-02-29" }, "measured must be a real YYYY-MM-DD date"],
  ["empty token hashes", { ...reference, tokenHashes: {} }, "tokenHashes must be a non-empty object"],
  ["an incomplete Compose pin", { ...reference, reference: { compose: { commit: " " } } }, "must specify reference.compose.commit and reference.compose.version"],
] as const)("refuses %s", async (_name, planted, reason) => {
  const root = fixture();
  write(root, "conformance/reference.json", JSON.stringify(planted));
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: false, reason: expect.stringContaining(reason) });
});

async function generatorFixture() {
  const root = tempRoot();
  const repo = resolve(import.meta.dir, "../..");
  // Use the real generator and a single probe that reads the built fixture module.
  // The fixture child and token loader keep this test independent of browsers and the network.
  for (const name of ["matrix", "concurrency", "drift-confirmations", "matrix-colours", "matrix-metrics", "matrix-hash", "matrix-store", "matrix-inputs", "overrides", "removed-rows", "resolver-rule-path", "entries"]) {
    const path = `scripts/conformance/${name}.ts`;
    write(root, path, await Bun.file(join(repo, path)).text());
  }
  for (const path of ["scripts/check-matrix-provenance.ts", "scripts/style-manifest.ts"]) {
    write(root, path, await Bun.file(join(repo, path)).text());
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
  const matrix = Bun.file(join(root, "conformance/matrix.json"));
  const rebuild = async () => {
    const build = await Bun.build({ entrypoints: [join(root, "src/index.ts")], outdir: join(root, "dist") });
    expect(build.success).toBe(true);
    write(root, "dist/source-hash", `${await sourceHash(root)}\n`);
  };

  const generate = (check: boolean, options?: { components?: string[] }) => generateMatrix(entries, check, options);
  return { root, matrix, rebuild, generate };
}

test("generation refuses a 16px build after the source changes to 17px and proceeds after rebuilding", async () => {
  const { root, matrix, rebuild, generate } = await generatorFixture();
  write(root, "src/index.ts", 'export const padding = "16px";\n');
  await rebuild();
  await generate(false);
  const previous = await matrix.text();
  expect(JSON.parse(previous).components[0].properties[0].material.value).toBe("16px");

  const stamp = join(root, "dist/source-hash");
  const previousStamp = await Bun.file(stamp).text();
  rmSync(stamp);
  await expect(generate(false)).rejects.toThrow("dist/source-hash is missing or empty. Run bun run build");
  await Bun.write(stamp, previousStamp);

  write(root, "src/index.ts", 'export const padding = "17px";\n');
  await expect(generate(false)).rejects.toThrow("dist/source-hash differs from src/ content. Run bun run build");
  expect(await matrix.text()).toBe(previous);

  await rebuild();
  await generate(false);
  const measured = await matrix.json();
  expect(measured.components[0].properties[0].material.value).toBe("17px");
  expect(measured.sourceHash).toBe(await sourceHash(root));
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: true, sourceHash: measured.sourceHash });

  await migrateMatrix(root);
  expect(matrixJson(await readMatrix(root))).toBe(matrixJson(measured));
  await generate(true, { components: ["bottom-app-bar"] });
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: true });

  write(root, "src/index.ts", 'export const padding = "18px";\n');
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: true });
  await expect(generate(false, { components: ["bottom-app-bar"] })).rejects.toThrow("dist/source-hash differs");
  await rebuild();
  await generate(false, { components: ["bottom-app-bar"] });
  await generate(true, { components: ["bottom-app-bar"] });
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: true });

  const path = componentPath("bottom-app-bar");
  const component = await Bun.file(join(root, path)).json();
  component.component.properties[0].material.value = "19px";
  write(root, path, matrixJson(component));
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: true });
  await expect(generate(true, { components: ["bottom-app-bar"] })).rejects.toThrow(
    `Regenerated matrix records differ: ${path}`,
  );
});

const nextPublication = { ...reference, materialCommit: "d".repeat(40), measured: "2024-03-01" };
const fixtureComponent = { components: ["bottom-app-bar"] };

async function splitGeneratorFixture() {
  const fixture = await generatorFixture();
  write(fixture.root, "src/index.ts", 'export const padding = "16px";\n');
  await fixture.rebuild();
  await fixture.generate(false);
  await migrateMatrix(fixture.root);
  return fixture;
}

async function generateInFreshProcess(root: string, components?: string[], check = false) {
  const command = `
    import { generateMatrix } from "./scripts/conformance/matrix";
    await generateMatrix(new Map([["bottom-app-bar", "bottom-app-bar"]]), ${check}, ${JSON.stringify({ components })});
  `;
  const child = Bun.spawn([process.execPath, "-e", command], { cwd: root, stdout: "pipe", stderr: "pipe" });
  const [, error, status] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (status !== 0) throw new Error(error);
}

test.each([["full", undefined], ["component-scoped", fixtureComponent.components]] as const)(
  "a %s no-content regeneration preserves the exact index bytes",
  async (_mode, selection) => {
    const { root, rebuild } = await splitGeneratorFixture();
    const index = Bun.file(join(root, matrixIndexPath));
    const previous = await index.text();
    const record = Bun.file(join(root, componentPath("bottom-app-bar")));
    const measured = await record.json();
    write(root, "conformance/reference.json", matrixJson(nextPublication));
    write(root, "src/index.ts", '// Rebuilt without changing geometry.\nexport const padding = "16px";\n');
    await rebuild();

    await generateInFreshProcess(root, selection);
    expect(await index.text()).toBe(previous);
    const refreshed = await record.json();
    expect(refreshed).toEqual(measured);
    expect(refreshed.provenance).toBeUndefined();
    expect(await Bun.file(join(root, "conformance/reference.json")).json()).toEqual(reference);
    await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: true });
    await generateInFreshProcess(root, selection, true);
  },
);

test("split provenance checks row bindings without verifying measurement hashes", async () => {
  const { root } = await splitGeneratorFixture();
  const path = componentPath("bottom-app-bar");
  const record = await Bun.file(join(root, path)).json();
  record.component.properties.push({ id: "bottom-app-bar/extra", material: { value: "1px" } });
  write(root, path, matrixJson(record));
  await expect(checkMatrixProvenance(root)).resolves.toEqual({
    ok: false, reason: "bottom-app-bar has a duplicate or unexpected row: bottom-app-bar/extra",
  });
});

test("a changed measured row advances the publication metadata in a component-scoped regeneration", async () => {
  const { root, rebuild } = await splitGeneratorFixture();
  write(root, "conformance/reference.json", matrixJson(nextPublication));
  write(root, "src/index.ts", 'export const padding = "17px";\n');
  await rebuild();

  const today = new Date().toISOString().slice(0, 10);
  await generateInFreshProcess(root, fixtureComponent.components);
  const publication = await Bun.file(join(root, matrixIndexPath)).json();
  expect(publication).toMatchObject({ commit: nextPublication.materialCommit, measured: today });
  const record = await Bun.file(join(root, componentPath("bottom-app-bar"))).json();
  expect(record.component.properties[0].material.value).toBe("17px");
  expect(record.measured).toBe(today);
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: true });
  await generateInFreshProcess(root, fixtureComponent.components, true);
});


function git(root: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString()}`);
  return result.stdout.toString().trim();
}

/** A fixture whose last release tag has two rows while the working matrix has one. */
function taggedFixture(currentIds: string[]): string {
  const root = fixture();
  git(root, "init", "-q");
  git(root, "config", "user.email", "fixture@example.invalid");
  git(root, "config", "user.name", "fixture");
  const previous = [{ id: "component", properties: [{ id: "row/a" }, { id: "row/b" }] }];
  write(root, "conformance/matrix.json", JSON.stringify({ components: previous }));
  git(root, "add", "-A");
  git(root, "commit", "-qm", "previous release");
  git(root, "tag", "v1.0.0");
  const current = [{ id: "component", properties: currentIds.map(id => ({ id })) }];
  const currentDigest = matrixMeasurementHash(current, recorded);
  write(root, "conformance/matrix.json", JSON.stringify({
    commit: reference.materialCommit, sourceHash: recorded, measurementHash: currentDigest, components: current,
  }));
  return root;
}

test("an empty matrix is red", async () => {
  const root = fixture();
  const empty: never[] = [];
  write(root, "conformance/matrix.json", JSON.stringify({
    commit: reference.materialCommit, sourceHash: recorded, measurementHash: matrixMeasurementHash(empty, recorded), components: empty,
  }));
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: false, reason: expect.stringContaining("has no measured rows") });
});

test("a row lost since the last release tag is red unless removed-rows names it", async () => {
  const root = taggedFixture(["row/a"]);
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: false, reason: expect.stringContaining("lost 1 row") });
  write(root, "conformance/removed-rows/row.json", JSON.stringify(["row/b"]));
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: true, sourceHash: recorded });
});

test("a named removal does not excuse a different lost row", async () => {
  const root = taggedFixture(["row/a"]);
  write(root, "conformance/removed-rows/row.json", JSON.stringify(["row/c"]));
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: false, reason: expect.stringContaining("row/b") });
});

test("an empty removed-rows directory is valid after a reset", async () => {
  const root = taggedFixture(["row/a", "row/b"]);
  mkdirSync(join(root, "conformance/removed-rows"), { recursive: true });
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: true, sourceHash: recorded });
});

test("a broken removed-rows layout is a provenance failure", async () => {
  const root = taggedFixture(["row/a"]);
  write(root, "conformance/removed-rows/other.json", JSON.stringify(["row/b"]));
  await expect(checkMatrixProvenance(root)).resolves.toEqual({
    ok: false, reason: expect.stringContaining("Removed row row/b in conformance/removed-rows/other.json must start with other/"),
  });
});

test("without a release tag the row check is skipped", async () => {
  const root = fixture();
  await expect(checkMatrixProvenance(root)).resolves.toEqual({ ok: true, sourceHash: recorded });
});
