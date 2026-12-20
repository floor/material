import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { changedComponents } from "../../scripts/conformance/matrix-changes";
import { assertPublishedMatrixUnchanged, verifyMatrixCutover } from "../../scripts/conformance/matrix-migrate";
import { componentRecord, matrixJson, writeMatrixFile } from "../../scripts/conformance/matrix-store";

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
