import { readFile } from "node:fs/promises";
import { join } from "node:path";
import ts from "typescript";
import { entries } from "../conformance/entries";
import { canonicalJson, sha256, sourceFiles } from "../conformance/matrix-hash";
import { matrixBindings, matrixBuildInputs, matrixFixtureInputs } from "../conformance/matrix-inputs";
import { readAllOverrides } from "../conformance/overrides";
import { metricProbe } from "../conformance/matrix-metrics";
import type { FixtureBinding, RowBinding } from "../conformance/matrix-types";
import { projectStylesheet, resolveRelativeImport, verifyNamespaces, type StylesheetProof, type StylesheetRequest } from "./stylesheet-proof";

type Reader = {
  bindings: FixtureBinding[];
  matrixRowId: (component: string, key: string) => string;
};
type Requests = Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
type Mode = "standard" | "theme" | "metric" | "behavior";
type Case = { fixture: string; id: string; modes: Set<Mode> };
type Row = { id: string; binding: RowBinding; cases: Case[] };
type Digest = { hash: string; leaves: string[] };
type CaseReceipt = Digest & {
  fixture: string;
  id: string;
  roots: string[];
  modes: Mode[];
  sourceScope: "declared" | "whole-source";
  stylesheet: StylesheetProof;
};

const digest = (value: unknown) => sha256(canonicalJson(value));
const caseKey = (fixture: string, id: string) => JSON.stringify([fixture, id]);
const order = (values: Iterable<string>) => [...new Set(values)].sort();

export function planMatrixCases(reader: Reader) {
  const cases = new Map<string, Case>();
  const rows = new Map<string, Row>();
  for (const binding of reader.bindings) {
    for (const row of binding.rows) {
      const rowId = reader.matrixRowId(binding.id, row.key);
      if (rows.has(rowId)) throw new Error(`Duplicate matrix row id: ${rowId}`);
      const ids = "widthPair" in row.probe ? [row.case, row.probe.widthPair]
        : "heightPair" in row.probe ? [row.case, row.probe.heightPair] : [row.case];
      const requested = ids.map(id => {
        const key = caseKey(binding.fixture, id);
        const plan = cases.get(key) ?? { fixture: binding.fixture, id, modes: new Set<Mode>() };
        cases.set(key, plan);
        plan.modes.add(id === "behavior" ? "behavior" : "standard");
        return plan;
      });
      const main = requested[0]!;
      if (main.id !== "behavior") {
        const metric = metricProbe(row);
        const colour = row.aspect === "colour" && "style" in row.probe && /(?:^color$|Color$)/.test(row.probe.style);
        if (metric || colour || (row.aspect === "focus" && "outline" in row.probe)) main.modes.add("theme");
        if (metric) main.modes.add("metric");
      }
      rows.set(rowId, { id: rowId, binding: row, cases: requested });
    }
  }
  return { cases, rows };
}

function runtimeImports(path: string, bytes: Buffer) {
  const source = ts.createSourceFile(path, bytes.toString("utf8"), ts.ScriptTarget.Latest, true);
  const imports = new Set<string>();
  let unresolved = false;
  function add(target: ts.Node | undefined) {
    if (target && ts.isStringLiteralLike(target)) imports.add(target.text);
    else unresolved = true;
  }
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node)) {
      if (!node.importClause?.isTypeOnly) add(node.moduleSpecifier);
    } else if (ts.isExportDeclaration(node)) {
      if (!node.isTypeOnly && node.moduleSpecifier) add(node.moduleSpecifier);
    } else if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) {
      add(node.moduleReference.expression);
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
      add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return { imports, unresolved };
}

const resolutionFields = ["exports", "imports", "main", "module", "type", "sideEffects", "browser", "workspaces"];
const toolingFiles = [
  "scripts/browser-settle.ts",
  "scripts/catalogue-input-graph.ts",
  ...["case-plan", "comparison", "merge-plan", "stylesheet-proof"].map(name => `scripts/conformance-plan/${name}.ts`),
  ...["measure", "field-fixture", "navigation-fixture", "matrix", "matrix-colours", "matrix-metrics", "matrix-reference", "compose-tokens"]
    .map(name => `scripts/conformance/${name}.ts`),
];

/** Comparison receipts. Cases with no declared roots keep the full source scope. */
export async function planMatrixInputs(
  root: string, reader: Reader, caseRoots: Requests = {}, stylesheet?: StylesheetRequest,
) {
  const plan = planMatrixCases(reader);
  const sources = await sourceFiles(root);
  const sourceSet = new Set(sources);
  const styles = sources.filter(path => path.startsWith("src/styles/"));
  const fileCache = new Map<string, Promise<Buffer | null>>();
  const leafHashes = new Map<string, string>();
  function bytes(path: string) {
    let pending = fileCache.get(path);
    if (!pending) {
      pending = readFile(join(root, path)).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      fileCache.set(path, pending);
    }
    return pending;
  }
  async function json(path: string): Promise<Record<string, unknown>> {
    const data = await bytes(path);
    if (!data) throw new Error(`Missing plan input: ${path}`);
    return JSON.parse(data.toString("utf8"));
  }
  async function hashFiles(paths: Iterable<string>) {
    const files = order(paths);
    await Promise.all(files.filter(path => !leafHashes.has(path)).map(async path => {
      const data = await bytes(path);
      if (!leafHashes.has(path)) leafHashes.set(path, data ? sha256(data) : digest({ missing: true }));
    }));
    return files;
  }
  const parsed = new Map<string, ReturnType<typeof runtimeImports>>();
  const closures = new Map<string, Set<string> | null>();
  async function sourceClosure(roots: readonly string[]) {
    const scope = new Set(roots);
    for (const path of scope) {
      if (!sourceSet.has(path)) return null;
      if (path.endsWith(".json")) continue;
      if (!/\.[cm]?[jt]sx?$/.test(path)) return null;
      const data = await bytes(path);
      if (!data) return null;
      const result = parsed.get(path) ?? runtimeImports(path, data);
      parsed.set(path, result);
      if (result.unresolved) return null;
      for (const target of result.imports) {
        if (target.startsWith("node:")) continue;
        // An alias or external package can resolve through project or package configuration.
        if (!target.startsWith(".")) return null;
        const resolved = resolveRelativeImport(path, target, sourceSet);
        if (!resolved) return null;
        scope.add(resolved);
      }
    }
    return scope;
  }
  const [reference, overrides, specs, manifest] = await Promise.all([
    json("conformance/reference.json"), readAllOverrides(root),
    json("conformance/spec-values.json"), json("package.json"),
  ]);
  const resolution = Object.fromEntries(resolutionFields.map(key => [key, manifest[key]]));
  leafHashes.set("conformance/reference.json", digest(reference));
  leafHashes.set("package.json#resolution", digest(resolution));
  const build = await matrixBuildInputs(bytes);
  const shared = await hashFiles([...toolingFiles, ...build.map(([path]) => path), ...await matrixFixtureInputs(root, reader)]);
  const hashedLeaves = (leaves: string[]) => leaves.map(path => [path, leafHashes.get(path)] as const);
  const sharedSources = new Map<string, Digest>();
  const stylesheetEntry = stylesheet && styles.includes(stylesheet.entry) && stylesheet.entry.endsWith(".css")
    ? stylesheet.entry : undefined;
  const stylesheetBytes = stylesheetEntry ? await bytes(stylesheetEntry) : null;
  const projections = new Map<string, ReturnType<typeof projectStylesheet>>();
  const caseReceipts = new Map<string, CaseReceipt>();
  for (const [key, request] of plan.cases) {
    const roots = order(caseRoots[request.fixture]?.[request.id] ?? []);
    const keyForRoots = canonicalJson(roots);
    if (!closures.has(keyForRoots)) closures.set(keyForRoots, roots.length ? await sourceClosure(roots) : null);
    const closure = closures.get(keyForRoots);
    const fixture = `scripts/conformance/${entries.get(request.fixture) ?? request.fixture}.ts`;
    const evidence = await verifyNamespaces(fixture, roots, closure, sourceSet, stylesheet?.cases[request.fixture]?.[request.id], bytes);
    const sourceScope = evidence.reason === "fixture-root-unproved" ? null : closure;
    const markers = canonicalJson(evidence.namespaces.map(({ marker }) => marker));
    if (evidence.closed && stylesheetBytes && !projections.has(markers)) {
      projections.set(markers, projectStylesheet(stylesheetBytes.toString("utf8"), evidence.namespaces));
    }
    const projection = evidence.closed ? projections.get(markers) : null;
    const stylesheetProof: StylesheetProof = projection
      ? { scope: "rules", reason: evidence.reason, namespaces: evidence.namespaces, decisions: projection.decisions }
      : { scope: "whole-case", reason: evidence.closed ? "stylesheet-entry-unproved" : evidence.reason, namespaces: evidence.namespaces };

    let stylesheetLeaf: string | undefined;
    if (stylesheetEntry && projection) {
      stylesheetLeaf = `${stylesheetEntry}#rules:${digest(markers)}`;
      if (!leafHashes.has(stylesheetLeaf)) leafHashes.set(stylesheetLeaf, digest(projection.retained));
    }
    const scope = canonicalJson([sourceScope ? keyForRoots : "whole-source", stylesheetLeaf]);
    let inputs = sharedSources.get(scope);
    if (!inputs) {
      const paths = [...shared, ...(sourceScope ?? sources), ...styles];
      const files = await hashFiles(stylesheetLeaf ? paths.filter(path => path !== stylesheetEntry) : paths);
      const leaves = order([...files, "conformance/reference.json", "package.json#resolution", ...(stylesheetLeaf ? [stylesheetLeaf] : [])]);
      inputs = { leaves, hash: digest(hashedLeaves(leaves)) };
      sharedSources.set(scope, inputs);
    }
    await hashFiles([fixture]);
    const settings = { fixture: request.fixture, id: request.id, modes: [...request.modes].sort(), roots };
    const leaves = order([...inputs.leaves, fixture]);
    caseReceipts.set(key, {
      ...settings,
      hash: digest({ version: 2, settings, inputs: inputs.hash, fixture: leafHashes.get(fixture) }),
      leaves,
      sourceScope: sourceScope ? "declared" : "whole-source",
      stylesheet: stylesheetProof,
    });
  }

  const rows = new Map<string, Digest & { cases: string[] }>();
  const leafToRows = new Map<string, string[]>();
  for (const [id, row] of plan.rows) {
    const cases = row.cases.map(request => caseKey(request.fixture, request.id));
    const receipts = cases.map(key => caseReceipts.get(key)!);
    const citations = [
      [`conformance/overrides/${id.split("/")[0]!}.json#${id}`, overrides[id] ?? null],
      [`conformance/spec-values.json#${id}`, specs[id] ?? null],
    ] as const;
    for (const [path, value] of citations) leafHashes.set(path, digest(value));
    const leaves = order([...receipts.flatMap(receipt => receipt.leaves), ...citations.map(([path]) => path)]);
    const hash = digest({ version: 1, id, binding: row.binding, cases: receipts.map(receipt => receipt.hash), citations });
    rows.set(id, { hash, leaves, cases });
    for (const path of leaves) {
      const consumers = leafToRows.get(path) ?? [];
      consumers.push(id);
      leafToRows.set(path, consumers);
    }
  }
  return { cases: caseReceipts, rows, leafHashes, leafToRows };
}

if (import.meta.main) {
  const root = process.cwd();
  const result = await planMatrixInputs(root, await matrixBindings(root));
  if (process.argv.includes("--details")) {
    console.log(JSON.stringify({
      cases: Object.fromEntries([...result.cases].map(([key, receipt]) => [key, {
        fixture: receipt.fixture, id: receipt.id, roots: receipt.roots, modes: receipt.modes, hash: receipt.hash,
        sourceScope: receipt.sourceScope, stylesheet: receipt.stylesheet,
        leafCount: receipt.leaves.length,
      }])),
      rows: Object.fromEntries([...result.rows].map(([id, receipt]) => [id, {
        hash: receipt.hash, cases: receipt.cases,
      }])),
      leafHashes: Object.fromEntries(result.leafHashes),
      leafToRows: Object.fromEntries(result.leafToRows),
    }));
  } else {
    console.log(JSON.stringify({
      cases: result.cases.size, rows: result.rows.size, leaves: result.leafHashes.size,
      indexedLeaves: result.leafToRows.size,
      wholeSourceCases: [...result.cases.values()].filter(receipt => receipt.sourceScope === "whole-source").length,
      wholeStylesheetCases: [...result.cases.values()].filter(receipt => receipt.stylesheet.scope === "whole-case").length,
    }, null, 2));
  }
}
