import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { changedComponents } from "../../scripts/conformance/matrix-changes";
import { assertPublishedMatrixUnchanged, verifyMatrixCutover } from "../../scripts/conformance/matrix-migrate";
import { componentRecord, matrixJson, resolveRecordMeasuredDate, writeMatrixFile } from "../../scripts/conformance/matrix-store";
import { verifyComponentRecord } from "../../scripts/check-matrix-provenance";

const checkout = resolve(import.meta.dir, "../..");

test("independent component measurements merge without a shared matrix edit", async () => {
  const root = mkdtempSync(join(tmpdir(), "material-matrix-merge-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  const put = (path: string, value: unknown) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
  };
  const raw = (path: string, text: string) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  const button = { id: "button", name: "Button", properties: [{ id: "button/height", value: 40 }] };
  const card = { id: "card", name: "Card", properties: [{ id: "card/radius", value: 12 }] };
  const split = existsSync(join(checkout, "conformance/matrix/index.json"));

  try {
    git("init", "--initial-branch=main");
    git("config", "user.name", "Matrix Test");
    git("config", "user.email", "matrix@example.invalid");
    git("config", "commit.gpgsign", "false");
    const shared = "conformance/matrix.json";
    const buttonFile = "conformance/matrix/button.json";
    const cardFile = "conformance/matrix/card.json";
    if (split) {
      put("conformance/matrix/index.json", { components: ["button", "card"] });
      await writeMatrixFile(root, buttonFile, componentRecord(button));
      await writeMatrixFile(root, cardFile, componentRecord(card));
      raw("src/components/button/button.ts", "export const height = 40;\n");
      raw("src/components/card/card.ts", "export const radius = 12;\n");
      raw("scripts/conformance/button.ts", "fixture");
      raw("scripts/conformance/card.ts", "fixture");
      raw("scripts/conformance/matrix-bindings.ts", [
        "export const matrixRowId = (id, key) => id + \"/\" + key;",
        "export const bindings = [",
        "  { id: \"button\", fixture: \"button\", name: \"Button\", rows: [{ key: \"height\", case: \"rest\", property: \"Height\", aspect: \"size\", probe: { part: \"root\", box: \"height\" } }] },",
        "  { id: \"card\", fixture: \"card\", name: \"Card\", rows: [{ key: \"radius\", case: \"rest\", property: \"Radius\", aspect: \"shape\", probe: { part: \"root\", box: \"height\" } }] },",
        "];",
      ].join("\n") + "\n");
      put("conformance/reference.json", { reference: { compose: { commit: "b".repeat(40), version: "1.5.0" } } });
      put("conformance/spec-values.json", {});
      put("package.json", { version: "1.0.0" });
    } else {
      put(shared, { sourceHash: "base source", measurementHash: "base readings", components: [button, card] });
    }
    git("add", ".");
    git("commit", "-m", "Record the base measurements");

    const nextButton = { ...button, properties: [{ id: "button/height", value: 41 }] };
    const nextCard = { ...card, properties: [{ id: "card/radius", value: 13 }] };
    git("switch", "-c", "button-change");
    if (split) {
      await writeMatrixFile(root, buttonFile, componentRecord(nextButton));
    } else {
      put(shared, { sourceHash: "button source", measurementHash: "button readings", components: [nextButton, card] });
    }
    git("commit", "-am", "Measure button");

    git("switch", "-c", "card-change", "main");
    if (split) {
      await writeMatrixFile(root, cardFile, componentRecord(nextCard));
    } else {
      put(shared, { sourceHash: "card source", measurementHash: "card readings", components: [button, nextCard] });
    }
    git("commit", "-am", "Measure card");

    const merge = spawnSync("git", ["merge", "--no-edit", "button-change"], { cwd: root, encoding: "utf8" });
    expect(merge.status, merge.stdout + merge.stderr).toBe(0);
    expect(JSON.parse(git("show", `HEAD:${buttonFile}`).toString()).component).toEqual(nextButton);
    expect(JSON.parse(git("show", `HEAD:${cardFile}`).toString()).component).toEqual(nextCard);
    const priorTip = git("rev-parse", "HEAD^1").toString().trim();
    expect(await changedComponents(root, ["button", "card"], priorTip)).toEqual(["button"]);
    put("conformance/matrix/index.json", { components: ["button", "card"], commit: "a".repeat(40), measured: "2026-12-03" });
    expect(await changedComponents(root, ["button", "card"], priorTip)).toEqual(["button"]);
    put("conformance/matrix/index.json", { components: ["button", "card"], material: "4.0.0" });
    expect(await changedComponents(root, ["button", "card"], priorTip)).toEqual(["button", "card"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});


test("the published matrix check refuses changed bytes and changed row IDs independently", () => {
  const before = { components: [{ properties: [{ id: "button/height", value: 40 }] }] };
  const bytes = Buffer.from(matrixJson(before));
  expect(() => assertPublishedMatrixUnchanged(bytes, bytes)).not.toThrow();
  expect(() => assertPublishedMatrixUnchanged(bytes, Buffer.from(JSON.stringify(before)))).toThrow("published bytes");
  const changed = structuredClone(before);
  changed.components[0]!.properties[0]!.id = "button/width";
  expect(() => assertPublishedMatrixUnchanged(bytes, Buffer.from(matrixJson(changed)))).toThrow("published row IDs");
});

test("the cutover fails when its base revision is unavailable", async () => {
  await expect(verifyMatrixCutover(checkout, "")).rejects.toThrow("Expected a full matrix base SHA");
  await expect(verifyMatrixCutover(checkout, "0".repeat(40))).rejects.toThrow("Missing matrix base");
});

test.skipIf(!process.env.MATRIX_CUTOVER_BASE)("the cutover preserves the base publication and every public row ID", async () => {
  await verifyMatrixCutover(checkout, process.env.MATRIX_CUTOVER_BASE);
});

test("matrix measurement stamps measured date on record, index and reference; rebinds never touch it", async () => {
  const baseComp = {
    id: "badge",
    name: "Badge",
    properties: [{ id: "badge/size", spec: { read: "2026-12-06" }, material: { value: "16px" } }],
  };

  // Initial measurement stamps runDate.
  expect(resolveRecordMeasuredDate(undefined, baseComp, "2026-12-22")).toBe("2026-12-22");
  const rec = componentRecord(baseComp, "2026-12-22");
  expect(rec.measured).toBe("2026-12-22");
  expect(verifyComponentRecord(rec, ["badge/size"])).toBeUndefined();
  expect(() => verifyComponentRecord({ ...rec, measured: "not-a-date" }, ["badge/size"])).toThrow("YYYY-MM-DD");

  // Identical measurements preserve the date.
  expect(resolveRecordMeasuredDate(rec, baseComp, "2026-12-25")).toBe("2026-12-22");
  const unstamped = componentRecord(baseComp);
  expect(unstamped.measured).toBeUndefined();
  expect(resolveRecordMeasuredDate(unstamped, baseComp, "2026-12-25")).toBeUndefined();

  // Citation-only edit (spec.read changes, material unchanged) preserves measured untouched.
  const citationOnly = {
    ...baseComp,
    properties: [{ id: "badge/size", spec: { read: "2026-12-25" }, material: { value: "16px" } }],
  };
  expect(resolveRecordMeasuredDate(rec, citationOnly, "2026-12-25")).toBe("2026-12-22");

  // Real measurement change updates measured to runDate.
  const remeasured = {
    ...baseComp,
    properties: [{ id: "badge/size", spec: { read: "2026-12-06" }, material: { value: "18px" } }],
  };
  expect(resolveRecordMeasuredDate(rec, remeasured, "2026-12-26")).toBe("2026-12-26");
  expect(componentRecord(remeasured, "2026-12-26").measured).toBe("2026-12-26");
});

test("matrix runner stamps record, index.json and reference.json on measurement and preserves dates on rebind", async () => {
  const root = mkdtempSync(join(tmpdir(), "material-matrix-stamp-"));
  const write = async (path: string, value: string) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    await Bun.write(file, value);
  };
  const runMatrix = async (measuredDate: string, check = false) => {
    const child = Bun.spawn(
      [process.execPath, "-e", `import { entries } from "./scripts/conformance/entries.ts"; import { generateMatrix } from "./scripts/conformance/matrix.ts"; await generateMatrix(entries, ${check}, {});`],
      {
        cwd: root,
        env: { ...process.env, MATRIX_MEASURED_DATE: measuredDate },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [exit, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    return { exit, stdout, stderr };
  };
  try {
    const files = [
      "conformance/matrix", "conformance/concurrency", "conformance/drift-confirmations",
      "conformance/matrix-colours", "conformance/matrix-metrics", "conformance/matrix-hash",
      "conformance/matrix-store", "conformance/matrix-inputs", "conformance/overrides",
      "conformance/removed-rows", "conformance/resolver-rule-path", "check-matrix-provenance", "style-manifest",
    ];
    await Promise.all(files.map(async name => {
      const file = `scripts/${name}.ts`;
      await write(file, await Bun.file(join(checkout, file)).text());
    }));
    mkdirSync(join(root, "node_modules"), { recursive: true });
    const { symlinkSync } = await import("node:fs");
    for (const name of ["typescript", "postcss", "playwright-core"]) {
      symlinkSync(join(checkout, "node_modules", name), join(root, "node_modules", name));
    }
    const pin = await Bun.file(join(checkout, "conformance/reference.json")).json();
    const recorded = await Bun.file(join(checkout, "conformance/matrix/index.json")).json();
    const { method, references, commit, measured } = recorded;
    const versions = method.engines;
    await write("node_modules/playwright/package.json", '{"name":"playwright","type":"module","exports":"./index.js"}');
    await write(
      "node_modules/playwright/index.js",
      `const stub = version => ({ launch: async () => ({ version: () => version, close: async () => {} }) });\n` +
      `export const chromium = stub(${JSON.stringify(versions.chromium)}), webkit = stub(${JSON.stringify(versions.webkit)});\n`,
    );
    await write("scripts/conformance/entries.ts", 'export const entries = new Map([["badge","badge"]]);\n');
    await write("scripts/conformance/matrix-reference.ts", "export const matrixTokens = async () => [];\n");
    await write("scripts/conformance/matrix-bindings.ts", [
      'export const matrixRowId = (id, key) => id + "/" + key;',
      'export const bindings = [{ id: "badge", fixture: "badge", name: "Badge", rows: [',
      '{ key: "size", case: "rest", property: "Size", aspect: "size", probe: { part: "root", box: "width" } },',
      ']}];',
    ].join("\n"));
    await write("scripts/conformance/badge.ts", [
      'import { widths } from "../../dist/index.js";',
      'const engine = process.argv.includes("--webkit") ? "webkit" : "chromium";',
      'const cases = JSON.parse(process.argv.find(arg => arg.startsWith("--cases=")).slice(8));',
      'console.log(JSON.stringify({ source: "dist", engine, rows: cases.map(id => ({ id, density: 0, state: "rest", parts: { root: { rect: { width: widths[id] }, style: {} } } })) }));',
    ].join("\n"));
    await write("package.json", '{"version":"1.0.0"}\n');
    await write("conformance/reference.json", JSON.stringify(pin));
    await write("conformance/matrix/index.json", JSON.stringify({
      schema: 1, material: "1.0.0", commit, measured, references, method, components: ["badge"],
    }));
    await write("conformance/spec-values.json", "{}\n");
    const rebuild = async (src: string) => {
      await write("src/index.ts", src);
      const build = await Bun.build({ entrypoints: [join(root, "src/index.ts")], outdir: join(root, "dist") });
      expect(build.success).toBe(true);
      await write("dist/styles.css", "/* fixture */\n");
      const { sourceHash } = await import("../../scripts/conformance/matrix-hash");
      await write("dist/source-hash", await sourceHash(root) + "\n");
    };

    // 1. Initial measurement stamps 2026-12-22 on badge.json, index.json, and reference.json.
    await rebuild("export const widths = { rest: 16 };\n");
    const run1 = await runMatrix("2026-12-22");
    expect(run1.exit, run1.stderr || run1.stdout).toBe(0);
    const rec1 = await Bun.file(join(root, "conformance/matrix/badge.json")).json();
    const idx1 = await Bun.file(join(root, "conformance/matrix/index.json")).json();
    const ref1 = await Bun.file(join(root, "conformance/reference.json")).json();
    expect(rec1.measured).toBe("2026-12-22");
    expect(idx1.measured).toBe("2026-12-22");
    expect(ref1.measured).toBe("2026-12-22");

    // 2. Provenance-only rebind (comment in src/index.ts, identical 16px reading) never touches measured.
    await rebuild("// comment only\nexport const widths = { rest: 16 };\n");
    const run2 = await runMatrix("2026-12-25");
    expect(run2.exit, run2.stderr || run2.stdout).toBe(0);
    const rec2 = await Bun.file(join(root, "conformance/matrix/badge.json")).json();
    const idx2 = await Bun.file(join(root, "conformance/matrix/index.json")).json();
    const ref2 = await Bun.file(join(root, "conformance/reference.json")).json();
    expect(rec2.measured).toBe("2026-12-22");
    expect(idx2.measured).toBe("2026-12-22");
    expect(ref2.measured).toBe("2026-12-22");
    expect(rec2).toEqual(rec1);

    // Check mode on a later date still passes when readings match.
    const check2 = await runMatrix("2026-12-28", true);
    expect(check2.exit, check2.stderr || check2.stdout).toBe(0);

    // 3. Real measurement change (16 -> 18) stamps 2026-12-26 on badge.json, index.json, and reference.json.
    await rebuild("export const widths = { rest: 18 };\n");
    const run3 = await runMatrix("2026-12-26");
    expect(run3.exit, run3.stderr || run3.stdout).toBe(0);
    const rec3 = await Bun.file(join(root, "conformance/matrix/badge.json")).json();
    const idx3 = await Bun.file(join(root, "conformance/matrix/index.json")).json();
    const ref3 = await Bun.file(join(root, "conformance/reference.json")).json();
    expect(rec3.measured).toBe("2026-12-26");
    expect(idx3.measured).toBe("2026-12-26");
    expect(ref3.measured).toBe("2026-12-26");

    // 4. Impossible calendar date in MATRIX_MEASURED_DATE is rejected loudly.
    const invalidDate = await runMatrix("2026-02-31");
    expect(invalidDate.exit).not.toBe(0);
    expect(invalidDate.stderr).toContain("2026-02-31");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
