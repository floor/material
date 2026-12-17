import { createHash } from "node:crypto";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { entries } from "./entries";
import { cssProperty } from "./probe-bindings";
import { readProbeLiterals, type LiteralSidecar, type LiteralTarget } from "./probe-literal-bindings";
import type { ProbeSnapshot } from "./probe-snapshot-bindings";
import { resolveToken } from "./reference-resolver";

type Coordinate = Omit<LiteralTarget, "token">;
type Row = {
  token: string;
  cataloguePage: string;
  coordinates?: readonly Coordinate[];
  reason?: string;
};
type Page = { sheet?: string; rows: readonly Row[] };
type Manifest = { schema: 1; components: Readonly<Record<string, Page>> };

const usage = "Usage: bun run scripts/conformance/read-probe-literals.ts --components=<id[,id]> --targets=<json> --captures=<dir> --sidecar=<json>";
const states = new Set(["rest", "hover", "focus-visible", "pressed", "dragged", "disabled"]);
/** Resolver rows the library deliberately does not paint: never probed, reported as declared. */
const declaredStates = new Set(["not-implemented", "accepted-deviation"]);
const present = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

async function readJson<T>(path: string) {
  const data = await Bun.file(path).text();
  return { data: JSON.parse(data) as T, sha256: createHash("sha256").update(data).digest("hex") };
}

function checkPage(component: string, page: Page | undefined): asserts page is Page {
  if (!page || !Array.isArray(page.rows) || (page.sheet !== undefined && !present(page.sheet))) {
    throw new Error(`${component}: missing or invalid target page`);
  }
  const rows = new Set<string>();
  for (const row of page.rows as readonly Row[]) {
    if (!row || !present(row.token) || !present(row.cataloguePage)) throw new Error(`${component}: invalid token row`);
    const key = JSON.stringify([row.cataloguePage, row.token]);
    if (rows.has(key)) throw new Error(`${component}: duplicate token ${row.token}`);
    rows.add(key);
    if (!row.coordinates) {
      if (!present(row.reason)) throw new Error(`${component}: ${row.token} needs coordinates or a review reason`);
      continue;
    }
    if (!Array.isArray(row.coordinates) || !row.coordinates.length) throw new Error(`${component}: ${row.token} has no coordinates`);
    const seen = new Set<string>();
    for (const coordinate of row.coordinates as readonly Coordinate[]) {
      if (!coordinate || ![coordinate.case, coordinate.fixturePart, coordinate.grammarPart, coordinate.property].every(present) ||
          !states.has(coordinate.state)) throw new Error(`${component}: invalid coordinate for ${row.token}`);
      const address = JSON.stringify([coordinate.case, coordinate.fixturePart, cssProperty(coordinate.property), coordinate.state]);
      if (seen.has(address)) throw new Error(`${component}: duplicate coordinate for ${row.token}`);
      seen.add(address);
    }
  }
}

async function readPage(component: string, page: Page, captures: string, sidecar: LiteralSidecar) {
  const groups = page.rows.map(row => ({ row, resolved: resolveToken(row.token, { cataloguePage: row.cataloguePage }) }));
  const sheet = page.sheet ?? "styles.css";
  const targets = groups.flatMap(({ row, resolved }) => declaredStates.has(resolved.state) ? [] :
    (row.coordinates ?? []).map(coordinate => ({ ...coordinate, token: row.token })));
  const file = `${component}.json`;
  const path = join(captures, file);
  const hasCapture = targets.length > 0 || (page.rows.length > 0 && await Bun.file(path).exists());
  const capture = hasCapture ? await readJson<ProbeSnapshot>(path) : undefined;
  if (capture && capture.data.component !== component) throw new Error(`${file}: capture component does not match ${component}`);
  const readings = capture ? readProbeLiterals(capture.data, sidecar, targets, sheet) : [];
  let offset = 0;
  const rows = groups.map(({ row, resolved }) => {
    const identity = { token: row.token, cataloguePage: row.cataloguePage };
    if (declaredStates.has(resolved.state)) {
      return { ...identity, state: resolved.state, issue: resolved.issue, reason: resolved.reason };
    }
    if (!row.coordinates) return { ...identity, state: "review", reason: row.reason };
    const end = offset + row.coordinates.length;
    const evidence = readings.slice(offset, end);
    offset = end;
    const state = evidence.some(result => result.state === "fixture-gap") ? "fixture-gap"
      : evidence.every(result => result.state === "read") ? "read" : "review";
    return { ...identity, state, evidence };
  });
  return {
    component, sheet,
    capture: capture ? { file, sha256: capture.sha256, source: capture.data.theme.source, engine: capture.data.engine } : null,
    rows,
  };
}

async function main() {
  const { values } = parseArgs({ options: {
    components: { type: "string" }, targets: { type: "string" },
    captures: { type: "string" }, sidecar: { type: "string" }, help: { type: "boolean" },
  } });
  if (values.help) {
    console.log(usage);
    return;
  }
  const { components, targets, captures, sidecar } = values;
  if (!components || !targets || !captures || !sidecar) throw new Error(usage);
  const ids = components.split(",");
  // The scroll field is a published fixture of the time picker, not a canonical
  // matrix component; the literal reader addresses it without joining entries.ts,
  // which the matrix requires every fixture to participate in.
  const literalOnly = new Set(["scroll-field"]);
  if (ids.some(id => !entries.has(id) && !literalOnly.has(id)) || new Set(ids).size !== ids.length) {
    throw new Error("Pick unique canonical component names from conformance/entries.ts");
  }
  const [manifest, witness] = await Promise.all([readJson<Manifest>(targets), readJson<LiteralSidecar>(sidecar)]);
  if (manifest.data?.schema !== 1 || !manifest.data.components) throw new Error("Unsupported literal target manifest");
  if (witness.data?.schema !== 1 || !witness.data.deliveries) throw new Error("Unsupported Sass sidecar");
  const pages = [];
  for (const id of ids) {
    const page = manifest.data.components[id];
    checkPage(id, page);
    pages.push(await readPage(id, page, captures, witness.data));
  }
  console.log(JSON.stringify({ schema: 1, inputs: { targets: manifest.sha256, sidecar: witness.sha256 }, pages }, null, 2));
}

if (import.meta.main) await main();
