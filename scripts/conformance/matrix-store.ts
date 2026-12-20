import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { canonicalJson, matrixMeasurementHash, sourceHash } from "./matrix-hash";

export const matrixDirectory = "conformance/matrix";
export const matrixIndexPath = `${matrixDirectory}/index.json`;
export const legacyMatrixPath = "conformance/matrix.json";
const componentId = /^(?!index$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type MatrixRowId = { id: string };
export type MatrixComponent<Row = MatrixRowId> = { id: string; name: string; properties: Row[] };
export type MatrixHeader = {
  schema: number;
  material: string;
  commit: string;
  measured: string;
  references: {
    spec: { name: string; url: string; read: string };
    compose: { name: string; version: string; commit: string; date: string; url: string };
  };
  method: { browsers: string[]; engines: Record<string, string>; note: string };
};
export type Matrix<Row = MatrixRowId> = MatrixHeader & {
  sourceHash: string;
  measurementHash: string;
  components: MatrixComponent<Row>[];
};
export type MatrixIndex = MatrixHeader & { components: string[] };
/** Compare the roster and publication settings independently of the last measurement stamp. */
export function sameMatrixIndexContent(first: MatrixIndex, second: MatrixIndex): boolean {
  const { commit: _firstCommit, measured: _firstMeasured, ...firstContent } = first;
  const { commit: _secondCommit, measured: _secondMeasured, ...secondContent } = second;
  return canonicalJson(firstContent) === canonicalJson(secondContent);
}

export type ComponentRecord<Row = MatrixRowId> = {
  component: MatrixComponent<Row>;
};

export const hasSplitMatrix = (root: string): boolean => existsSync(join(root, matrixDirectory));
export const matrixJson = (value: unknown): string => JSON.stringify(value, null, 2) + "\n";
export function componentPath(id: string): string {
  if (!componentId.test(id)) throw new Error(`Invalid matrix component ID: ${id}`);
  return `${matrixDirectory}/${id}.json`;
}

export async function readMatrixIndex(root: string): Promise<MatrixIndex> {
  const index = await Bun.file(join(root, matrixIndexPath)).json() as MatrixIndex;
  if (!Array.isArray(index?.components) || !index.components.length ||
      new Set(index.components).size !== index.components.length ||
      index.components.some(id => typeof id !== "string" || !componentId.test(id))) {
    throw new Error("The matrix index must list distinct component IDs");
  }
  return index;
}

export async function readComponentRecords<Row>(root: string, index: MatrixIndex): Promise<ComponentRecord<Row>[]> {
  const expected = new Set(["index.json", ...index.components.map(id => `${id}.json`)]);
  const files = await readdir(join(root, matrixDirectory), { withFileTypes: true });
  for (const file of files) {
    if (!file.isFile() || !expected.delete(file.name)) throw new Error(`Unexpected matrix entry: ${file.name}`);
  }
  if (expected.size) throw new Error(`Missing matrix entries: ${[...expected].join(", ")}`);
  return Promise.all(index.components.map(async id => {
    const record = await Bun.file(join(root, componentPath(id))).json() as ComponentRecord<Row>;
    if (record?.component?.id !== id || !Array.isArray(record.component.properties) || !record.component.properties.length) {
      throw new Error(`Invalid or empty matrix component: ${id}`);
    }
    return record;
  }));
}

export function composeMatrix<Row>(index: MatrixHeader, components: MatrixComponent<Row>[], source: string): Matrix<Row> {
  const { schema, material, commit, measured, references, method } = index;
  return {
    schema, material, commit, measured, sourceHash: source,
    measurementHash: matrixMeasurementHash(components, source), references, method, components,
  };
}

export async function readMatrix<Row = MatrixRowId>(root: string): Promise<Matrix<Row>> {
  if (!hasSplitMatrix(root)) return Bun.file(join(root, legacyMatrixPath)).json();
  const index = await readMatrixIndex(root);
  const records = await readComponentRecords<Row>(root, index);
  return composeMatrix(index, records.map(record => record.component), await sourceHash(root));
}

export function componentRecord<Row>(component: MatrixComponent<Row>): ComponentRecord<Row> {
  return { component };
}

/** Whether a committed record matches the component measured in check mode, row for row. */
export function sameComponentRecord<Row>(committed: unknown, measured: MatrixComponent<Row>): boolean {
  return canonicalJson(committed) === canonicalJson(componentRecord(measured));
}

/** A single record is published atomically, and a matching record keeps its bytes and timestamp. */
export async function writeMatrixFile(root: string, relative: string, value: unknown): Promise<void> {
  const path = join(root, relative);
  const json = matrixJson(value);
  if (await Bun.file(path).text().catch(() => undefined) === json) return;
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await Bun.write(temporary, json);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
