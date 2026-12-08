// Per-id cascade evidence for the sweep's review rows: the winning longhand
// declaration on the painted node or pseudo (with its origin rule and
// stylesheet), the inherited colour source, the effective var() branch, and —
// for held states — the same node under the driver's held class. Joins each
// review row's binding candidates to the capture's cascade graph and to the
// published matrix rows that own the contested addresses. Read-only: it writes
// no matrix record and edits no reviewed row.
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
interface ReviewRow { token: string; reason: string; candidates: readonly Candidate[]; publishedRows?: unknown; }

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
  component: { properties: Array<{ id: string; m3Token?: string | null; m3Tokens?: string[] | null; status?: { spec?: string } }> };
}).component.properties;

// Address ownership: which published rows cite a token, and which own a case address.
const tokenOwners = new Map<string, Array<{ id: string; spec: string }>>();
const addressOwners = new Map<string, Array<{ id: string; tokens: string[] }>>();
for (const row of published) {
  const tokens = [...new Set([row.m3Token ?? "", ...(row.m3Tokens ?? [])].filter(Boolean))];
  for (const token of tokens) {
    const list = tokenOwners.get(token) ?? [];
    list.push({ id: row.id, spec: row.status?.spec ?? "unknown" });
    tokenOwners.set(token, list);
  }
}

type Declaration = {
  property: string; value: string; important?: boolean; inherited: boolean;
  sourceNode: string; selector: string; origin: string;
  stylesheet: { sourceURL: string | null; isInline: boolean; startLine: number | null } | null;
  customProperties: Array<{ name: string; value: string | null; branch: string; sourceNode: string; selector: string }>;
  currentColor?: Record<string, unknown>;
};
type Node = {
  id: string; parent?: string | null; parts: string[]; selectors: string[];
  style: Record<string, string>; cascade?: Record<string, Declaration>;
  pseudos?: Array<{ id?: string; parts?: string[]; selectors?: string[]; cascade?: Record<string, Declaration>; style?: Record<string, string> }>;
};
interface CaptureCase { id: string; state: string; proof?: { status?: string; witnesses?: unknown; held?: { state: string; nodes: unknown[] } }; nodes: Node[]; }

const cases = new Map<string, CaptureCase>();
for (const fixture of snapshot.cases as unknown as CaptureCase[]) cases.set(fixture.id, fixture);

const evidenceOf = (node: Node | undefined, property: string): Declaration | undefined => {
  if (!node?.cascade) return undefined;
  const direct = node.cascade[property];
  if (direct) return direct;
  const alias = Object.keys(node.cascade).find(key => key.toLowerCase() === property.toLowerCase());
  return alias ? node.cascade[alias] : undefined;
};

const out = [];
for (const row of report.review) {
  const owners = (tokenOwners.get(row.token) ?? []).map(owner => `${owner.id} (${owner.spec})`);
  const entry: Record<string, unknown> = {
    token: row.token, cause: row.reason, publishedRowsCitingToken: owners,
    reportedPublishedRows: row.publishedRows ?? null,
    candidates: row.candidates.map(candidate => {
      const fixture = cases.get(candidate.case);
      const node = fixture?.nodes.find(item => item.id === candidate.element)
        ?? fixture?.nodes.find(item => item.parts.includes(candidate.part));
      const declaration = evidenceOf(node, candidate.property);
      const pseudo = node?.pseudos?.find(item => declarationOf(item as Node, candidate.property));
      const pseudoDeclaration = declarationOf(pseudo as Node | undefined, candidate.property);
      const addressKey = JSON.stringify([candidate.case, candidate.element, candidate.property]);
      const address = addressOwners.get(addressKey) ?? [];
      return {
        address: { case: candidate.case, element: candidate.element, part: candidate.part, property: candidate.property },
        selectors: candidate.selectors,
        interaction: candidate.interaction ?? null,
        inheritance: candidate.inheritance ?? null,
        heldState: fixture?.proof?.held ? { state: fixture.proof.held.state, nodes: fixture.proof.held.nodes.length } : null,
        winningDeclaration: declaration ? {
          value: declaration.value, selector: declaration.selector,
          stylesheet: declaration.stylesheet?.sourceURL ?? null,
          line: declaration.stylesheet?.startLine ?? null,
          inherited: declaration.inherited, sourceNode: declaration.sourceNode, origin: declaration.origin,
          customProperties: declaration.customProperties.map(prop => ({
            name: prop.name, value: prop.value, branch: prop.branch, sourceNode: prop.sourceNode, selector: prop.selector,
          })),
          currentColorChain: declaration.currentColor ?? null,
        } : "not captured on this node",
        pseudoDeclaration: pseudoDeclaration ? { value: pseudoDeclaration.value, selector: pseudoDeclaration.selector, line: pseudoDeclaration.stylesheet?.startLine ?? null } : null,
        nodeParts: node?.parts ?? null,
        computedValue: node?.style?.[candidate.property] ?? node?.style?.color ?? null,
        addressOwners: address.map(owner => owner.id),
      };
    }),
  };
  out.push(entry);
}

const summary = {
  component: values.component,
  reviewRows: out.length,
  byCause: out.reduce<Record<string, number>>((tally, row) => {
    tally[row.cause as string] = (tally[row.cause as string] ?? 0) + 1;
    return tally;
  }, {}),
  rows: out,
};
await Bun.write(values.out, JSON.stringify(summary, null, 2) + "\n");
console.log(`${values.component}: ${out.length} review rows evidenced -> ${values.out}`);
function declarationOf(node: Node | undefined, property: string): Declaration | undefined {
  return evidenceOf(node, property);
}
