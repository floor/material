import { posix } from "node:path";
import postcss from "postcss";
import ts from "typescript";

export type NamespaceEvidence = { marker: string; sources: string[] };
type Decision = {
  selector: string;
  alternative: string;
  mandatorySubjectMarkers: string[];
  ruleRetained: boolean;
  reason: "mandatory-marker-absent" | "possible-subject" | "unproved-alternative" | "unproved-rule-body";
};
export type StylesheetProof =
  | { scope: "whole-case"; reason: string; namespaces: NamespaceEvidence[] }
  | { scope: "rules"; reason: string; namespaces: NamespaceEvidence[]; decisions: Decision[] };
export type StylesheetRequest = {
  /** The complete plain CSS asset for the closed comparison fixture. */
  entry: string;
  /** Exact class markers claimed by a closed static fixture, or an explicit unknown. */
  cases: Readonly<Record<string, Readonly<Record<string, readonly string[] | "unknown">>>>;
};

const markerPattern = /^mtrl-[a-z0-9_-]+$/;
const htmlTag = /<\/?(?:button|div|main|section|span)(?: class=(?:"([a-zA-Z0-9_ -]+)"|'([a-zA-Z0-9_ -]+)'|([a-zA-Z0-9_-]+)))?>/y;

function literalMarkers(html: string, markers: Set<string>) {
  // Accept complete tags and inert text only. Incomplete tags, shadow hosts,
  // event handlers, script/style tags and HTML entity escapes need broad scope.
  const text = /[^<&]+/y;
  for (let cursor = 0; cursor < html.length;) {
    htmlTag.lastIndex = cursor;
    text.lastIndex = cursor;
    const tag = htmlTag.exec(html);
    const token = tag ?? text.exec(html);
    if (!token) return false;
    for (const name of (tag?.[1] ?? tag?.[2] ?? tag?.[3] ?? "").split(/\s+/)) {
      if (markerPattern.test(name)) markers.add(name);
    }
    cursor += token[0].length;
  }
  return true;
}

function tree(path: string, content: Buffer) {
  return ts.createSourceFile(path, content.toString("utf8"), ts.ScriptTarget.Latest, true);
}

function factoryMarkers(path: string, content: Buffer): Set<string> | null {
  const markers = new Set<string>();
  const imports = new Set<string>();
  const body: ts.Expression[] = [];
  for (const stmt of tree(path, content).statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier) && stmt.moduleSpecifier.text.startsWith(".")) {
      const names = stmt.importClause?.namedBindings;
      const symbol = names && ts.isNamedImports(names) && names.elements.length === 1 ? names.elements[0] : undefined;
      if (!symbol || stmt.importClause?.isTypeOnly || stmt.importClause?.name || symbol.isTypeOnly ||
        (symbol.propertyName ?? symbol.name).text !== "render" || stmt.attributes) return null;
      imports.add(symbol.name.text);
      continue;
    }
    if (!ts.isVariableStatement(stmt) || stmt.modifiers?.length !== 1 ||
      stmt.modifiers[0]?.kind !== ts.SyntaxKind.ExportKeyword || stmt.declarationList.declarations.length !== 1 ||
      !(stmt.declarationList.flags & ts.NodeFlags.Const)) return null;
    const declaration = stmt.declarationList.declarations[0]!;
    const fn = declaration.initializer;
    if (!ts.isIdentifier(declaration.name) || declaration.name.text !== "render" || !fn || !ts.isArrowFunction(fn) ||
      fn.modifiers?.length || fn.parameters.length || ts.isBlock(fn.body)) return null;
    body.push(fn.body);
  }
  if (body.length !== 1) return null;

  function read(expression: ts.Expression): boolean {
    if (ts.isStringLiteralLike(expression)) return literalMarkers(expression.text, markers);
    if (ts.isParenthesizedExpression(expression)) return read(expression.expression);
    if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      return read(expression.left) && read(expression.right);
    }
    return ts.isCallExpression(expression) && !expression.questionDotToken && !expression.arguments.length &&
      ts.isIdentifier(expression.expression) && imports.has(expression.expression.text);
  }
  return read(body[0]!) ? markers : null;
}

export function resolveRelativeImport(from: string, target: string, sources: ReadonlySet<string>) {
  const base = posix.normalize(posix.join(posix.dirname(from), target));
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.json`,
    `${base}/index.ts`, `${base}/index.tsx`, `${base}/index.js`].filter(candidate => sources.has(candidate));
  return candidates.length === 1 ? candidates[0] : undefined;
}

function fixtureImport(path: string, content: Buffer): string | undefined {
  const { statements } = tree(path, content);
  const statement = statements[0];
  if (statements.length !== 1 || !statement || !ts.isExportDeclaration(statement) || statement.isTypeOnly ||
    statement.attributes || !statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier) ||
    !statement.moduleSpecifier.text.startsWith(".") || !statement.exportClause || !ts.isNamedExports(statement.exportClause)) return;
  const [symbol] = statement.exportClause.elements;
  if (statement.exportClause.elements.length !== 1 || !symbol || symbol.isTypeOnly ||
    symbol.name.text !== "render" || symbol.propertyName) return;
  return statement.moduleSpecifier.text;
}

export async function verifyNamespaces(
  fixture: string,
  roots: readonly string[],
  closure: ReadonlySet<string> | null | undefined,
  available: ReadonlySet<string>,
  claims: readonly string[] | "unknown" | undefined,
  bytes: (path: string) => Promise<Buffer | null>,
): Promise<{ reason: string; namespaces: NamespaceEvidence[]; closed: boolean }> {
  const broad = (reason: string) => ({ reason, namespaces: [], closed: false });
  if (!claims || claims === "unknown") return broad("factory-namespace-unknown");
  const fixtureBytes = await bytes(fixture);
  const target = fixtureBytes && fixtureImport(fixture, fixtureBytes);
  if (!closure || roots.length !== 1 || !target || resolveRelativeImport(fixture, target, available) !== roots[0]) {
    return broad("fixture-root-unproved");
  }
  const sources = new Map<string, string[]>();
  for (const path of closure) {
    const data = await bytes(path);
    const markers = data && factoryMarkers(path, data);
    if (!markers) return broad("factory-output-unproved");
    for (const marker of markers) {
      const paths = sources.get(marker) ?? [];
      paths.push(path);
      sources.set(marker, paths);
    }
  }
  for (const marker of claims) {
    if (!sources.has(marker)) throw new Error(`${fixture}: namespace ${marker} has no evidence in its factory roots`);
  }
  const namespaces = [...sources.keys()].sort().map(marker => ({ marker, sources: sources.get(marker)!.sort() }));
  const closed = namespaces.every(({ marker }) => claims.includes(marker));
  return { namespaces, closed, reason: closed ? "verified-factory-roots" : "incomplete-namespace-claims" };
}

const cssSpace = /[ \t\r\n\f]+/;
const compound = /^(?=.)(?:\*|[a-zA-Z][\w-]*)?(?:\.[a-zA-Z_][\w-]*)*$/;

function subjectMarkers(alternative: string): string[] {
  // The rightmost compound is the subject of these descendant selectors.
  // Escapes, pseudos, attributes and other grammar stay conservative.
  const compounds = alternative.trim().split(cssSpace);
  if (!compounds.every(part => compound.test(part))) return [];
  return [...compounds.at(-1)!.matchAll(/\.([\w-]+)/g)].map(([, marker]) => marker!).filter(marker => markerPattern.test(marker));
}

export function projectStylesheet(css: string, namespaces: NamespaceEvidence[]) {
  let sheet: postcss.Root;
  try {
    sheet = postcss.parse(css);
  } catch {
    return null;
  }
  // Imported sheets cannot be proved from this asset alone.
  let external = false;
  sheet.walkAtRules(rule => {
    if (/^(?:import|use|forward)$/i.test(rule.name) || rule.name.includes("\\")) external = true;
  });
  if (external) return null;
  const admitted = new Set(namespaces.map(({ marker }) => marker));
  const decisions: Decision[] = [];
  const retained: string[] = [];
  for (const node of sheet.nodes) {
    if (node.type !== "rule") {
      // Preserve the order and complete body of layers and other at-rules.
      // PostCSS omits a statement at-rule's terminator when serializing it alone.
      retained.push(node.type === "atrule" && !node.nodes ? `${node.toString()};` : node.toString());
      continue;
    }
    const plainBody = !node.raws.selector && node.nodes.every(child => child.type === "decl" || child.type === "comment");
    const alternatives = node.selectors.map(alternative => {
      const mandatorySubjectMarkers = subjectMarkers(alternative);
      let reason: Decision["reason"] = "possible-subject";
      if (!plainBody) reason = "unproved-rule-body";
      else if (!mandatorySubjectMarkers.length) reason = "unproved-alternative";
      else if (mandatorySubjectMarkers.some(marker => !admitted.has(marker))) reason = "mandatory-marker-absent";
      return { selector: node.selector, alternative, mandatorySubjectMarkers, reason };
    });
    const ruleRetained = !alternatives.length || alternatives.some(({ reason }) => reason !== "mandatory-marker-absent");
    decisions.push(...alternatives.map(alternative => ({ ...alternative, ruleRetained })));
    if (ruleRetained) retained.push(node.toString());
  }
  return { decisions, retained };
}
