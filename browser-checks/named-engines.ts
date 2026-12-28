/**
 * The engines a spec names in its file-level `engines(...)` line: the ones its
 * script ran in. All three when the spec has no such line. The line starts at
 * the margin and is read under the name the spec imports the helper by
 * (`engines as ranIn`).
 *
 * `playwright.config.ts` reads it to leave a spec out of an engine it does not
 * name, and `compare.ts` to know where a spec must pass.
 */
import { createRequire } from "node:module";
import type ts from "typescript";

export const ENGINES = ["chromium", "firefox", "webkit"] as const;
export type Engine = (typeof ENGINES)[number];

const require = createRequire(import.meta.url);
const isEngine = (value: string): value is Engine => (ENGINES as readonly string[]).includes(value);

/** Engines explicitly requested by Playwright's project flags. */
export const projectEngines = (args: readonly string[]): Engine[] => {
  const projects = args.flatMap((arg, index) => {
    if (arg === "--project") return [args[index + 1]];
    return arg.startsWith("--project=") ? [arg.slice("--project=".length)] : [];
  });
  return ENGINES.filter((engine) => projects.includes(engine));
};

export interface EngineDeclaration {
  /** Single top-level literal `engines(...)` declaration (or all `ENGINES` if none), else `null`. */
  engines: readonly Engine[] | null;
  /** First top-level literal `engines(...)` declaration for runtime filtering, or `null` if none. */
  topLevelEngines: readonly Engine[] | null;
  /** Normalized sequence of `engines(...)` calls with enclosing call scopes, or `null` on parse/indirect error. */
  calls: readonly string[] | null;
}

export function readEngineDeclaration(text: string, file = "spec.pw.ts"): EngineDeclaration {
  const parser: typeof ts = require("typescript");
  const source = parser.createSourceFile(file, text, parser.ScriptTarget.Latest, true, parser.ScriptKind.TS);
  if ((source as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics.length) {
    return { engines: null, topLevelEngines: null, calls: null };
  }
  const aliases = new Set(["engines"]);
  for (const statement of source.statements) {
    if (!parser.isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !parser.isNamedImports(bindings)) continue;
    for (const specifier of bindings.elements) {
      if ((specifier.propertyName ?? specifier.name).text === "engines") aliases.add(specifier.name.text);
    }
  }

  const declarations: ts.CallExpression[] = [];
  let indirect = false;
  function visit(node: ts.Node): void {
    if (parser.isIdentifier(node) && aliases.has(node.text)
        && !parser.isImportSpecifier(node.parent)
        && !(parser.isCallExpression(node.parent) && node.parent.expression === node)) indirect = true;
    if (parser.isCallExpression(node) && (
      (parser.isIdentifier(node.expression) && aliases.has(node.expression.text))
      || (parser.isPropertyAccessExpression(node.expression) && node.expression.name.text === "engines")
      || (parser.isElementAccessExpression(node.expression) && parser.isStringLiteral(node.expression.argumentExpression)
        && node.expression.argumentExpression.text === "engines")
    )) declarations.push(node);
    parser.forEachChild(node, visit);
  }
  visit(source);
  if (indirect) return { engines: null, topLevelEngines: null, calls: null };
  if (!declarations.length) return { engines: ENGINES, topLevelEngines: null, calls: [] };

  const scopeOf = (node: ts.Node): string => {
    const chain: string[] = [];
    let cur: ts.Node | undefined = node.parent;
    while (cur) {
      if (parser.isCallExpression(cur)) chain.push(cur.expression.getText(source).replace(/\s+/g, " "));
      cur = cur.parent;
    }
    return chain.join(">");
  };
  const calls = declarations.map((call) => `${scopeOf(call)}:${call.getText(source).replace(/\s+/g, " ").trim()}`);
  const readLiteralTopLevel = (call: ts.CallExpression): readonly Engine[] | null => {
    if (!parser.isIdentifier(call.expression) || call.questionDotToken
        || !parser.isExpressionStatement(call.parent) || call.parent.parent !== source || !call.arguments.length) {
      return null;
    }
    const values = call.arguments.map((arg) => parser.isStringLiteral(arg) ? arg.text : "");
    return values.every(isEngine) ? values : null;
  };
  let topLevelEngines: readonly Engine[] | null = null;
  for (const call of declarations) {
    const parsed = readLiteralTopLevel(call);
    if (parsed) {
      topLevelEngines = parsed;
      break;
    }
  }
  const engines = declarations.length === 1 ? readLiteralTopLevel(declarations[0]!) : null;
  return { engines, topLevelEngines, calls };
}

export const namedEngines = (text: string, file?: string): Engine[] => {
  const { topLevelEngines } = readEngineDeclaration(text, file);
  return topLevelEngines ? [...topLevelEngines] : [...ENGINES];
};
