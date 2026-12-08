// Per-id cascade evidence for the sweep's review rows: the winning longhand
// declaration on the painted node or pseudo (with its origin rule and
// stylesheet), the inherited colour source, the effective var() branch, and —
// for held states — the same node under the driver's held class. Joins each
// review row's binding candidates to the capture's cascade graph by exact node
// ID (pseudos included: a candidate may name `0/1/0/0::before`), and preserves
// the reviewed row that owns the contested address (`publishedRow`). Read-only:
// it writes no matrix record and edits no reviewed row.
//
//   bun run scripts/conformance/probe-review-cascade-evidence.ts \
//     --component=icon-button --report=<out>/icon-button.probe-report.json \
//     --capture=<captures>/icon-button.json --out=<evidence.json>
import { parseArgs } from "node:util";
import { realpath, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ProbeSnapshot } from "./probe-snapshot-bindings";

interface Candidate {
  case: string; element: string; part: string; property: string;
  selectors: readonly string[];
  interaction?: { node: string; selector: string };
  inheritance?: { ancestor: string; paintedElement: string; partSelector: string };
}
export interface ReviewRow {
  token: string;
  reason: string;
  candidates: readonly Candidate[];
  /** The reviewed row that owns the binding address, as the sweep names it. */
  publishedRow?: string | null;
}

type Declaration = {
  property: string; value: string; important?: boolean; inherited: boolean;
  sourceNode: string; selector: string; origin: string;
  stylesheet: { sourceURL: string | null; isInline: boolean; startLine: number | null } | null;
  customProperties: Array<{ name: string; value: string | null; branch: string; sourceNode: string; selector: string }>;
  currentColor?: Record<string, unknown>;
};
type CaptureNode = {
  id: string; parent?: string | null; parts: string[]; selectors: string[];
  style: Record<string, string>; cascade?: Record<string, Declaration>;
  pseudos?: CaptureNode[];
};
interface CaptureCase { id: string; state: string; nodes: CaptureNode[]; }

/** Every element and pseudo of every case, by exact case id and node id. */
export function indexCaptureCases(cases: readonly CaptureCase[]): Map<string, Map<string, CaptureNode>> {
  const byCase = new Map<string, Map<string, CaptureNode>>();
  const walk = (map: Map<string, CaptureNode>, node: CaptureNode): void => {
    map.set(node.id, node);
    for (const pseudo of node.pseudos ?? []) walk(map, pseudo);
  };
  for (const fixture of cases) {
    const map = new Map<string, CaptureNode>();
    for (const node of fixture.nodes ?? []) walk(map, node);
    byCase.set(fixture.id, map);
  }
  return byCase;
}

const declarationOf = (node: CaptureNode | undefined, property: string): Declaration | undefined => {
  if (!node?.cascade) return undefined;
  const direct = node.cascade[property];
  if (direct) return direct;
  const alias = Object.keys(node.cascade).find(key => key.toLowerCase() === property.toLowerCase());
  return alias ? node.cascade[alias] : undefined;
};

export function extractReviewEvidence(
  report: { review: readonly ReviewRow[] },
  snapshot: ProbeSnapshot,
  publishedRows: ReadonlyArray<{ id: string; m3Token?: string | null; m3Tokens?: string[] | null; status?: { spec?: string } }>,
): { component: string; reviewRows: number; byCause: Record<string, number>; rows: unknown[] } {
  const tokenOwners = new Map<string, string[]>();
  for (const row of publishedRows) {
    for (const token of new Set([row.m3Token ?? "", ...(row.m3Tokens ?? [])].filter(Boolean))) {
      const list = tokenOwners.get(token) ?? [];
      list.push(`${row.id} (${row.status?.spec ?? "unknown"})`);
      tokenOwners.set(token, list);
    }
  }
  const byCase = indexCaptureCases(snapshot.cases as unknown as readonly CaptureCase[]);

  const rows = report.review.map(row => ({
    token: row.token,
    cause: row.reason,
    addressOwner: row.publishedRow ?? null,
    publishedRowsCitingToken: tokenOwners.get(row.token) ?? [],
    candidates: row.candidates.map(candidate => {
      const node = byCase.get(candidate.case)?.get(candidate.element);
      const declaration = declarationOf(node, candidate.property);
      return {
        address: { case: candidate.case, element: candidate.element, part: candidate.part, property: candidate.property },
        selectors: candidate.selectors,
        interaction: candidate.interaction ?? null,
        inheritance: candidate.inheritance ?? null,
        nodeFound: Boolean(node),
        nodeParts: node?.parts ?? null,
        winningDeclaration: declaration ? {
          value: declaration.value, selector: declaration.selector,
          stylesheet: declaration.stylesheet?.sourceURL ?? null,
          line: declaration.stylesheet?.startLine ?? null,
          inherited: declaration.inherited, sourceNode: declaration.sourceNode, origin: declaration.origin,
          customProperties: declaration.customProperties.map(prop => ({
            name: prop.name, value: prop.value, branch: prop.branch, sourceNode: prop.sourceNode, selector: prop.selector,
          })),
          currentColorChain: declaration.currentColor ?? null,
        } : null,
        computedValue: node?.style?.[candidate.property] ?? null,
      };
    }),
  }));

  const byCause: Record<string, number> = {};
  for (const row of rows) byCause[row.cause as string] = (byCause[row.cause as string] ?? 0) + 1;
  return { component: "", reviewRows: rows.length, byCause, rows };
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      component: { type: "string" }, report: { type: "string" },
      capture: { type: "string" }, out: { type: "string" },
    },
  });
  if (!values.component || !values.report || !values.capture || !values.out) {
    throw new Error("Usage: probe-review-cascade-evidence.ts --component=<id> --report=<json> --capture=<json> --out=<json>");
  }
  const report = JSON.parse(await readFile(values.report, "utf8")) as { review: readonly ReviewRow[] };
  const snapshot = JSON.parse(await readFile(values.capture, "utf8")) as ProbeSnapshot;
  const matrixPath = join(await realpath(join(import.meta.dir, "../../conformance/matrix")), `${values.component}.json`);
  const published = (JSON.parse(await readFile(matrixPath, "utf8")) as {
    component: { properties: ReadonlyArray<{ id: string; m3Token?: string | null; m3Tokens?: string[] | null; status?: { spec?: string } }> };
  }).component.properties;
  const summary = { ...extractReviewEvidence(report, snapshot, published), component: values.component };
  await Bun.write(values.out, JSON.stringify(summary, null, 2) + "\n");
  console.log(`${values.component}: ${summary.reviewRows} review rows evidenced -> ${values.out}`);
}
