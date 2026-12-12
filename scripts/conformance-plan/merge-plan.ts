import { verifyComponentRecord } from "../check-matrix-provenance";
import { canonicalJson, isSha256, sha256 } from "../conformance/matrix-hash";
import { componentRecord, type ComponentRecord, type MatrixRowId } from "../conformance/matrix-store";
import type { Engine } from "../conformance/measure";

type Mode = "standard" | "theme" | "metric" | "behavior";
type CaseInput = { fixture: string; id: string; modes: readonly Mode[] };
type RowInput = { id: string; receipt: string; cases: readonly CaseInput[] };
export type EnginePin = { name: Engine; version: string };
export type ComponentExpectation = {
  id: string;
  name: string;
  inputHash: string;
  engines: readonly EnginePin[];
  rows: readonly RowInput[];
};
type ReceiptProof = {
  version: 1;
  engines: readonly EnginePin[];
  rowInputs: Record<string, string>;
  reusedFrom: Record<string, string>;
};
export type ComparisonRecord<Row extends MatrixRowId> = ComponentRecord<Row> & {
  provenance: ComponentRecord<Row>["provenance"] & {
    rowReceipts: ReceiptProof & { proofHash: string };
  };
};
export type ParentComponent<Row extends MatrixRowId> = {
  revision: string;
  parentRevisions: readonly string[];
  /** Computed from the parent's own checkout, independently of its stored record. */
  expected: ComponentExpectation;
  record: ComponentRecord<Row>;
  unavailable?: string;
};
type Decision<Row> =
  | { id: string; kind: "reuse"; revision: string; row: Row }
  | { id: string; kind: "live"; reason: "no-matching-candidate" | "disagreeing-candidates"; cases: readonly CaseInput[] };
export type ReadingBatch = {
  engine: Engine;
  fixture: string;
  cases: string[];
  themeCases: string[];
  metricCases: string[];
  behavior: boolean;
};
type ComponentMerge<Row> = {
  expected: ComponentExpectation;
  decisions: Decision<Row>[];
  batches: ReadingBatch[];
  removed: string[];
  rejected: { revision: string; reason: string }[];
};
type CaseReading<Reading> = { fixture: string; id: string; byEngine: ReadonlyMap<Engine, Reading> };

const revisionPattern = /^[0-9a-f]{40}$/;
const rowInputs = (expected: ComponentExpectation) => Object.fromEntries(expected.rows.map(({ id, receipt }) => [id, receipt]));
const evidenceHash = <Row extends MatrixRowId>(legacy: ComponentRecord<Row>, proof: ReceiptProof) =>
  sha256(canonicalJson({ ...legacy, rowReceipts: proof }));

function validateExpected(expected: ComponentExpectation) {
  const { id, inputHash, rows, engines } = expected;
  if (!isSha256(inputHash) || !rows.length || new Set(rows.map(row => row.id)).size !== rows.length ||
    rows.some(row => !row.id || !isSha256(row.receipt) || !row.cases.length) ||
    !engines.length || new Set(engines.map(engine => engine.name)).size !== engines.length ||
    engines.some(engine => !["chromium", "webkit", "firefox"].includes(engine.name) || !engine.version?.trim())) {
    throw new Error(`${id} has invalid comparison inputs`);
  }
}

function verifyLegacy<Row extends MatrixRowId>(record: ComponentRecord<Row>, expected: ComponentExpectation) {
  const { component } = record;
  if (component.id !== expected.id || component.name !== expected.name ||
    component.properties.length !== expected.rows.length ||
    component.properties.some((row, index) => row.id !== expected.rows[index]!.id)) {
    throw new Error(`${expected.id} comparison proof has a different component or ordered row roster`);
  }
  if (verifyComponentRecord(record, expected.rows.map(row => row.id), expected.inputHash)) {
    throw new Error(`${expected.id} comparison proof has stale component inputs`);
  }
}

export function sealComparisonComponent<Row extends MatrixRowId>(
  expected: ComponentExpectation, properties: Row[], reusedFrom: Record<string, string> = {},
): ComparisonRecord<Row> {
  validateExpected(expected);
  const legacy = componentRecord({ id: expected.id, name: expected.name, properties }, expected.inputHash);
  verifyLegacy(legacy, expected);
  const proof: ReceiptProof = { version: 1, engines: expected.engines, rowInputs: rowInputs(expected), reusedFrom };
  return { ...legacy, provenance: { ...legacy.provenance, rowReceipts: { ...proof, proofHash: evidenceHash(legacy, proof) } } };
}

export function verifyComparisonComponent<Row extends MatrixRowId>(
  record: ComponentRecord<Row>, expected: ComponentExpectation, parentRevisions: readonly string[],
): asserts record is ComparisonRecord<Row> {
  validateExpected(expected);
  verifyLegacy(record, expected);
  const proof = (record as ComparisonRecord<Row>).provenance.rowReceipts;
  if (!proof || proof.version !== 1 || !isSha256(proof.proofHash) || !proof.reusedFrom ||
    typeof proof.reusedFrom !== "object" || Array.isArray(proof.reusedFrom)) {
    throw new Error(`${expected.id} has no supported comparison proof`);
  }
  const { inputHash, measurementHash } = record.provenance;
  const { proofHash, ...payload } = proof;
  if (evidenceHash({ component: record.component, provenance: { inputHash, measurementHash } }, payload) !== proofHash) {
    throw new Error(`${expected.id} comparison proof does not bind the component and its receipts`);
  }
  if (canonicalJson(proof.engines) !== canonicalJson(expected.engines) ||
    canonicalJson(proof.rowInputs) !== canonicalJson(rowInputs(expected))) {
    throw new Error(`${expected.id} comparison proof has different row inputs or engines`);
  }
  for (const [id, revision] of Object.entries(proof.reusedFrom)) {
    if (!Object.hasOwn(proof.rowInputs, id) || !revisionPattern.test(revision) || !parentRevisions.includes(revision)) {
      throw new Error(`${expected.id} comparison proof has an invalid parent revision for ${id}`);
    }
  }
}

const caseKey = (fixture: string, id: string) => JSON.stringify([fixture, id]);
function batchesFor(rows: readonly RowInput[], engines: readonly EnginePin[]): ReadingBatch[] {
  const fixtures = new Map<string, Map<string, Set<Mode>>>();
  for (const row of rows) {
    for (const { fixture, id, modes } of row.cases) {
      const cases = fixtures.get(fixture) ?? new Map<string, Set<Mode>>();
      const activeModes = cases.get(id) ?? new Set<Mode>();
      for (const mode of modes) activeModes.add(mode);
      cases.set(id, activeModes);
      fixtures.set(fixture, cases);
    }
  }
  const batches: ReadingBatch[] = [];
  for (const [fixture, cases] of fixtures) {
    const regular = [...cases].filter(([, modes]) => !modes.has("behavior"));
    for (const { name: engine } of engines) {
      if (regular.length) batches.push({
        engine, fixture, cases: regular.map(([id]) => id),
        themeCases: regular.filter(([, modes]) => modes.has("theme")).map(([id]) => id),
        metricCases: regular.filter(([, modes]) => modes.has("metric")).map(([id]) => id),
        behavior: false,
      });
      for (const [id, modes] of cases) {
        if (modes.has("behavior")) batches.push({ engine, fixture, cases: [id], themeCases: [], metricCases: [], behavior: true });
      }
    }
  }
  return batches;
}

export function planComponentMerge<Row extends MatrixRowId>(
  expected: ComponentExpectation, parents: readonly ParentComponent<Row>[],
): ComponentMerge<Row> {
  validateExpected(expected);
  if (new Set(parents.map(parent => parent.revision)).size !== parents.length ||
    parents.some(parent => !revisionPattern.test(parent.revision))) {
    throw new Error("Comparison parents must have distinct full Git revisions");
  }
  const candidates = new Map<string, { revision: string; row: Row }[]>();
  const current = new Map(expected.rows.map(input => [input.id, input]));
  const removed = new Set<string>();
  const rejected: ComponentMerge<Row>["rejected"] = [];
  for (const { revision, parentRevisions, record, expected: atParent, unavailable } of parents) {
    try {
      if (unavailable) throw new Error(unavailable);
      if (atParent.id !== expected.id) throw new Error(`Parent did not prove ${expected.id}`);
      verifyComparisonComponent(record, atParent, parentRevisions);
    } catch (error) {
      rejected.push({ revision, reason: error instanceof Error ? error.message : String(error) });
      continue;
    }
    const proof = record.provenance.rowReceipts;
    const sameEngines = canonicalJson(proof.engines) === canonicalJson(expected.engines);
    for (const row of record.component.properties) {
      const input = current.get(row.id);
      if (!input) {
        removed.add(row.id);
        continue;
      }
      if (!sameEngines || proof.rowInputs[row.id] !== input.receipt) continue;
      const matching = candidates.get(row.id) ?? [];
      matching.push({ revision, row });
      candidates.set(row.id, matching);
    }
  }
  const stale: RowInput[] = [];
  const decisions = expected.rows.map((input): Decision<Row> => {
    const matches = candidates.get(input.id) ?? [];
    const first = matches[0];
    if (first && matches.every(candidate => canonicalJson(candidate.row) === canonicalJson(first.row))) {
      return { id: input.id, kind: "reuse", ...first };
    }
    stale.push(input);
    return { id: input.id, kind: "live", cases: input.cases, reason: first ? "disagreeing-candidates" : "no-matching-candidate" };
  });
  return { expected, decisions, batches: batchesFor(stale, expected.engines), removed: [...removed], rejected };
}

/** A comparison caller supplies readings. Planning and complete reuse need no browser. */
export async function materializeComparison<Row extends MatrixRowId, Reading>(
  plan: ComponentMerge<Row>,
  read: (batch: ReadingBatch) => Promise<ReadonlyMap<string, Reading>>,
  assemble: (id: string, cases: readonly CaseReading<Reading>[]) => Row,
): Promise<ComparisonRecord<Row>> {
  const readings = new Map<string, Map<Engine, Reading>>();
  for (const batch of plan.batches) {
    const measured = await read(batch);
    if (measured.size !== batch.cases.length || batch.cases.some(id => !measured.has(id))) {
      throw new Error(`${batch.fixture} (${batch.engine}) returned a different case roster`);
    }
    for (const id of batch.cases) {
      const key = caseKey(batch.fixture, id);
      const byEngine = readings.get(key) ?? new Map<Engine, Reading>();
      byEngine.set(batch.engine, measured.get(id)!);
      readings.set(key, byEngine);
    }
  }
  const reusedFrom: Record<string, string> = {};
  const rows = plan.decisions.map(decision => {
    if (decision.kind === "reuse") {
      reusedFrom[decision.id] = decision.revision;
      return decision.row;
    }
    return assemble(decision.id, decision.cases.map(({ fixture, id }) => {
      const byEngine = readings.get(caseKey(fixture, id));
      if (!byEngine || byEngine.size !== plan.expected.engines.length) {
        throw new Error(`${decision.id} needs every engine's reading for ${fixture}/${id}`);
      }
      return { fixture, id, byEngine };
    }));
  });
  return sealComparisonComponent(plan.expected, rows, reusedFrom);
}
