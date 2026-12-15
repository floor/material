import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { generateCoverage } from "../../scripts/conformance/coverage";
import { sourceHash } from "../../scripts/conformance/matrix-hash";
import { readMatrix } from "../../scripts/conformance/matrix-store";
import type { ComposeReference } from "../../scripts/conformance/matrix-types";

const repo = resolve(import.meta.dir, "../..");

test("live export reads every planned batch, verifies proofs and writes both aggregate files", async () => {
  const root = await mkdtemp(join(tmpdir(), "material-matrix-live-test-"));
  const write = async (path: string, value: string) => {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await Bun.write(file, value);
  };
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe" });
    if (result.exitCode) throw new Error(result.stderr.toString());
    return result.stdout.toString().trim();
  };
  async function run(...args: string[]) {
    const child = Bun.spawn([process.execPath, "scripts/conformance-plan/comparison.ts", ...args], {
      cwd: root, stdout: "pipe", stderr: "pipe",
    });
    const [exit, stdout, stderr] = await Promise.all([
      child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
    ]);
    return { exit, stdout, stderr };
  }
  try {
    const files = [
      "conformance-plan/case-plan", "conformance-plan/comparison", "conformance-plan/merge-plan",
      "conformance-plan/stylesheet-proof", "conformance/matrix", "conformance/concurrency",
      "conformance/drift-confirmations", "conformance/matrix-colours",
      "conformance/matrix-metrics", "conformance/matrix-hash", "conformance/matrix-store",
      "conformance/matrix-inputs", "conformance/overrides", "conformance/removed-rows", "conformance/resolver-rule-path", "check-matrix-provenance", "style-manifest",
    ];
    await Promise.all(files.map(async name => {
      const file = "scripts/" + name + ".ts";
      await write(file, await Bun.file(join(repo, file)).text());
    }));
    await mkdir(join(root, "node_modules"));
    await Promise.all(["typescript", "postcss", "playwright-core"].map(name =>
      symlink(join(repo, "node_modules", name), join(root, "node_modules", name))));
    const pin = await Bun.file(join(repo, "conformance/reference.json")).json();
    const recorded = await Bun.file(join(repo, "conformance/matrix/index.json")).json();
    const { method, references, commit, measured } = recorded;
    const versions = method.engines;
    await write("node_modules/playwright/package.json", '{"name":"playwright","type":"module","exports":"./index.js"}');
    await write("node_modules/playwright/index.js",
      "const stub = version => ({ launch: async () => ({ version: () => version, close: async () => {} }) });\n" +
      "export const chromium = stub(" + JSON.stringify(versions.chromium) + "), webkit = stub(" + JSON.stringify(versions.webkit) + ");\n");
    await write("scripts/conformance/entries.ts", 'export const entries = new Map([["badge","badge"]]);\n');
    await write("scripts/conformance/matrix-reference.ts", "export const matrixTokens = async () => [];\n");
    await write("scripts/conformance/coverage.ts",
      'export const generateCoverage = async matrix => JSON.stringify({ measured: matrix.components[0].properties.length }) + "\\n";\n');
    await write("scripts/conformance/matrix-bindings.ts", [
      'export const matrixRowId = (id, key) => id + "/" + key;',
      'export const bindings = [{ id: "badge", fixture: "badge", name: "Badge", rows: [',
      '{ key: "size", case: "rest", property: "Size", aspect: "size", probe: { part: "root", box: "width" } },',
      '{ key: "pair", case: "rest", property: "Pair", aspect: "size", probe: { part: "root", widthPair: "wide" } },',
      '{ key: "behavior", case: "behavior", property: "Behavior", aspect: "size", probe: { part: "root", box: "width" } },',
      ']}];',
    ].join("\n"));
    await write("scripts/conformance/badge.ts", [
      'import { appendFileSync } from "node:fs";',
      'import { widths } from "../../dist/index.js";',
      'const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";',
      'const cases = JSON.parse(process.argv.find(arg => arg.startsWith("--cases=")).slice(8));',
      'appendFileSync("analysis/batches.jsonl", JSON.stringify({ engine, cases, behavior: process.argv.includes("--matrix-behavior") }) + "\\n");',
      'console.log(JSON.stringify({ source: "dist", engine, rows: cases.map(id => ({ id, density: 0, state: "rest", parts: { root: { rect: { width: widths[id] }, style: {} } } })) }));',
    ].join("\n"));
    await write(".gitignore", "analysis/\ndist/\nnode_modules/\n");
    await write("package.json", '{"version":"1.0.0"}\n');
    await write("conformance/reference.json", JSON.stringify(pin));
    await write("conformance/matrix/index.json", JSON.stringify({
      schema: 1, material: "1.0.0", commit, measured, references, method, components: ["badge"],
    }));
    await write("conformance/spec-values.json", "{}\n");
    await write("src/index.ts", "export const widths = { rest: 16, wide: 32, behavior: 24 };\n");
    await mkdir(join(root, "analysis"));
    const build = await Bun.build({ entrypoints: [join(root, "src/index.ts")], outdir: join(root, "dist") });
    expect(build.success).toBe(true);
    await write("dist/styles.css", "/* fixture */\n");
    await write("dist/source-hash", "0".repeat(64));
    git("init", "--quiet");
    git("add", ".");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--quiet", "-m", "test: commit the live export fixture");
    const revision = git("rev-parse", "HEAD");

    expect((await run("--live-export")).stderr).toContain("--live-export <output-directory>");
    const stale = await run("--live-export", "analysis/stale");
    expect(stale.exit).not.toBe(0);
    expect(stale.stderr).toContain("dist/source-hash differs");
    expect(await Bun.file(join(root, "analysis/stale/matrix.json")).exists()).toBe(false);

    await write("dist/source-hash", await sourceHash(root) + "\n");
    const output = await run("--live-export", "analysis/candidate");
    expect(output.exit, output.stderr).toBe(0);
    expect(JSON.parse(output.stdout)).toMatchObject({ revision, components: 1, rows: 3, engines: versions, reusedRows: 0 });
    const out = join(root, "analysis/candidate");
    const { components } = await Bun.file(join(out, "matrix.json")).json();
    expect(components[0].properties.map(({ id, material }: { id: string; material: { value: string } }) =>
      [id, material.value])).toEqual([["badge/behavior", "24px"], ["badge/pair", "16px / 32px"], ["badge/size", "16px"]]);
    expect(await Bun.file(join(out, "coverage.json")).json()).toEqual({ measured: 3 });
    const { provenance } = await Bun.file(join(out, "conformance/matrix/badge.json")).json();
    expect(provenance.rowReceipts).toMatchObject({ version: 1, reusedFrom: {} });
    expect(Object.keys(provenance.rowReceipts.rowInputs)).toEqual(["badge/behavior", "badge/pair", "badge/size"]);
    const batches = (await Bun.file(join(root, "analysis/batches.jsonl")).text()).trim().split("\n").map(line => JSON.parse(line));
    expect(batches).toEqual(["chromium", "webkit"].flatMap(engine => [
      { engine, cases: ["rest", "wide"], behavior: false }, { engine, cases: ["behavior"], behavior: true },
    ]));
    expect((await run("--live-export", "analysis/candidate")).stderr).toContain("requires a new output directory");
    expect(git("status", "--porcelain")).toBe("");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("coverage honors the matrix supplied by the comparison exporter", async () => {
  const matrix = await readMatrix<{ id: string; compose: ComposeReference }>(repo);
  expect(await generateCoverage(matrix)).toBe(await generateCoverage());
  matrix.components.pop();
  await expect(generateCoverage(matrix)).rejects.toThrow("Review files must be assigned for every matrix component");
});
