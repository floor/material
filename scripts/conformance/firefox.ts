// scripts/conformance/firefox.ts
import { join, resolve } from "node:path";
import { list } from "postcss";
import { readMatrix } from "./matrix-store";
import { FIXTURE_CONCURRENCY_ENV, resolveFixtureConcurrency } from "./concurrency";
import { entries } from "./entries";
import { comparable, generateMatrix } from "./matrix";
import type { Status } from "./matrix-types";

type Reference = { value: string | null; resolved?: unknown };
type MatrixRow = {
  id: string;
  aspect?: string;
  material: { value: string; engines?: Record<string, string> | null; resolved?: unknown; resolvedEngines?: unknown };
  status: { spec: Status; compose: Status };
  spec: Reference;
  compose: Reference;
};
type Matrix = { components: { properties: MatrixRow[] }[] };
type Difference = { id: string; fields: { field: string; committed: string | null; firefox: string | null }[] };

/**
 * The matrix rounds lengths to 0.01 px and already stores a 0.02 px engine
 * difference, so a length may differ by up to 0.02 px between engines.
 */
const LENGTH_TOLERANCE_PX = 0.02;

/**
 * The pointer-exit hide delay is quantised to 25 ms (tooltip.ts rounds to the
 * nearest 25 ms step), so Firefox's timer may add exactly one quantum. A 50 ms
 * difference is still a failure.
 */
const HIDE_DELAY_TOLERANCE_MS = 25;
const HIDE_DELAY_ROW = "tooltip/hide-delay/plain/after-pointer-exit";

// Gecko and Blink can serialize the same multi-word family as a quoted string
// or a sequence of CSS identifiers. Keep the list order and any quotes that
// distinguish a generic keyword or preserve punctuation in the family name.
const fontFamily = (value: string): string => list.comma(value).map(family =>
  family.replace(/^(["'])([A-Za-z_][\w-]*(?: [A-Za-z_][\w-]*)+)\1$/, "$2"),
).join(", ");

const stable = (value: unknown, typography: boolean): string | null =>
  value === undefined ? null : JSON.stringify(value, (key, item: unknown) => {
    if (typography && key === "font" && typeof item === "string") return fontFamily(item);
    if (item === null || typeof item !== "object" || Array.isArray(item)) return item;
    const record = item as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map(key => [key, record[key]]));
  });

const rowFields = (row: MatrixRow) => {
  const typography = row.aspect === "typography";
  const fontToken = row.id.endsWith("/font");
  const tracking = typography && /[/-]tracking$/.test(row.id);
  let value = row.material.value;
  if (typography || fontToken) value = fontFamily(value);
  // CSSOM may resolve zero letter-spacing to normal. Keep every nonzero
  // tracking reading strict and leave the raw Firefox receipt untouched.
  if (tracking && (value === "normal" || value === "0")) value = "0px";
  return {
    "material.value": value,
    "material.resolved": stable(row.material.resolved, typography),
    "material.resolvedEngines": stable(row.material.resolvedEngines, typography),
    "status.spec": row.status.spec,
    "status.compose": row.status.compose,
    "spec.value": row.spec.value,
    "compose.value": row.compose.value,
  };
};

function lengthsWithin(tolerance: number, committed: string, firefox: string): boolean | null {
  const parse = (value: string) => value.split(" / ").map(part => {
    const match = /^(-?[\d.]+)(px)$/.exec(part);
    return match ? Number(match[1]) : NaN;
  });
  const left = parse(committed);
  const right = parse(firefox);
  if (left.length !== right.length || ![...left, ...right].every(Number.isFinite)) return null;
  return left.every((value, index) => Math.abs(value - right[index]!) <= tolerance + Number.EPSILON * 1e3);
}

function milliseconds(value: string): number {
  const match = /^(-?[\d.]+)ms$/.exec(value);
  return match ? Number(match[1]) : NaN;
}

function fieldDiffers(id: string, field: string, committed: string | null, firefox: string | null): boolean {
  if (committed === firefox) return false;
  if (field !== "material.value" || committed === null || firefox === null) return true;
  if (id === HIDE_DELAY_ROW) {
    const left = milliseconds(committed);
    const right = milliseconds(firefox);
    return !(Number.isFinite(left) && Number.isFinite(right)
      && Math.abs(left - right) <= HIDE_DELAY_TOLERANCE_MS + Number.EPSILON * 1e3);
  }
  return lengthsWithin(LENGTH_TOLERANCE_PX, committed, firefox) !== true;
}

function isExactLengthStatusFlip(left: MatrixRow, right: MatrixRow, source: "spec" | "compose"): boolean {
  const reference = left[source].value;
  // Limits, geometry predicates and resolved metrics carry their own statuses.
  if (reference === null || reference !== right[source].value ||
      !/^-?\d+(?:\.\d+)?\s*(?:dp|sp|px)$/.test(reference) ||
      left[source].resolved != null || right[source].resolved != null) return false;
  const target = comparable(reference);
  const status = (row: MatrixRow): Status => {
    const values = [row.material.value, ...Object.values(row.material.engines ?? {})];
    return values.every(value => comparable(value) === target) ? "match" : "drift";
  };
  return left.status[source] === status(left) && right.status[source] === status(right);
}

function indexRows(rows: readonly MatrixRow[], source: string): Map<string, MatrixRow> {
  const indexed = new Map<string, MatrixRow>();
  for (const row of rows) {
    if (indexed.has(row.id)) throw new Error(`Duplicate row id ${row.id} in ${source} matrix`);
    indexed.set(row.id, row);
  }
  return indexed;
}

/** Compare the Firefox reading and reference statuses with the committed primary reading. */
export function compareRows(committed: readonly MatrixRow[], firefox: readonly MatrixRow[]): Difference[] {
  const expected = indexRows(committed, "committed");
  const measured = indexRows(firefox, "Firefox");
  const differences: Difference[] = [];
  for (const id of new Set([...expected.keys(), ...measured.keys()])) {
    const left = expected.get(id);
    const right = measured.get(id);
    if (!left || !right) {
      differences.push({ id, fields: [{ field: "(row)", committed: left ? "present" : "missing", firefox: right ? "present" : "missing" }] });
      continue;
    }
    const leftFields = rowFields(left);
    const rightFields = rowFields(right);
    const fields: Difference["fields"] = [];
    const lengthWithinTolerance = left.material.value !== right.material.value &&
      lengthsWithin(LENGTH_TOLERANCE_PX, left.material.value, right.material.value) === true;
    for (const field of Object.keys(leftFields) as (keyof typeof leftFields)[]) {
      if (!fieldDiffers(left.id, field, leftFields[field], rightFields[field])) continue;
      if (lengthWithinTolerance && (field === "status.spec" || field === "status.compose") &&
          isExactLengthStatusFlip(left, right, field === "status.spec" ? "spec" : "compose")) continue;
      fields.push({ field, committed: leftFields[field], firefox: rightFields[field] });
    }
    if (fields.length) differences.push({ id, fields });
  }
  return differences;
}

async function checkFirefox(): Promise<number> {
  const root = resolve(import.meta.dir, "../..");
  const out = "analysis/conformance-firefox.json";
  // Each Firefox fixture can open five independent theme contexts. Two
  // concurrent fixtures avoid exhausting the runner when those contexts open.
  const concurrency = process.env[FIXTURE_CONCURRENCY_ENV] === undefined ? 2 : resolveFixtureConcurrency();
  await generateMatrix(entries, false, { engines: ["firefox"], out, concurrency });
  const committed = await readMatrix<Matrix["components"][number]["properties"][number]>(root);
  const measured = await Bun.file(join(root, out)).json() as Matrix;
  const rows = committed.components.flatMap(component => component.properties);
  const differences = compareRows(rows, measured.components.flatMap(component => component.properties));
  for (const { id, fields } of differences) {
    for (const { field, committed, firefox } of fields) {
      console.error(`${id} ${field}: committed ${JSON.stringify(committed)}, Firefox ${JSON.stringify(firefox)}`);
    }
  }
  console.log(`conformance-firefox: ${rows.length} rows, ${differences.length} differ`);
  return differences.length ? 1 : 0;
}

if (import.meta.main) process.exitCode = await checkFirefox();
