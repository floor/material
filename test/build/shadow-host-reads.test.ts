import { expect, test } from "bun:test";
import { relative } from "node:path";
import ts from "typescript";

// The text check also covers literal reads when receiver types are unavailable.
// Keys stored in variables are outside its scope.
const literalReads = [
  ["dot access", /\.[ \t]*host\b/g],
  ["bracket access", /\[\s*(['"`])host\1\s*\]/g],
  ["membership", /(['"`])host\1\s*in\b/g],
  ["root binding", /\{(?:[^{}]*,)?\s*host\b[^{}]*\}\s*(?::[^=;]+)?=\s*[^;{}]*\bgetRootNode\s*\(/g],
  ["Reflect.get", /\bReflect\s*\.\s*get\s*\([^;{}]*?,\s*(['"`])host\1\s*[,)]/g],
  ["descriptor read", /\bgetOwnPropertyDescriptor\s*\([^;{}]*?,\s*(['"`])host\1\s*,?\s*\)/g],
] as const;

const tooltipWiringReads = new Set([
  "const target = explicit.get(component) ?? forTarget(wiring.host);",
  "wiring.undescribe = describe(wiring.host, target, component);",
]);

test("DOM root host reads use the shared reader", () => {
  const config = ts.getParsedCommandLineOfConfigFile("tsconfig.json", {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: diagnostic => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
    },
  });
  if (!config) throw new Error("Missing source configuration");
  const program = ts.createProgram(config.fileNames, { ...config.options, types: [] });
  const checker = program.getTypeChecker();
  const isRoot = (type: ts.Type): boolean => {
    if (type.isUnionOrIntersection()) return type.types.some(isRoot);
    if (type.aliasTypeArguments?.some(isRoot)) return true;
    const name = type.getSymbol()?.getName();
    return name === "ParentNode" || name === "DocumentOrShadowRoot" ||
      !!(checker.getPropertyOfType(type, "nodeType") && checker.getPropertyOfType(type, "getRootNode"));
  };
  const reads: string[] = [];
  for (const source of program.getSourceFiles()) {
    const file = relative(process.cwd(), source.fileName).replaceAll("\\", "/");
    if (!file.startsWith("src/") || file === "src/core/dom/shadow-host.ts") continue;
    const visit = (node: ts.Node): void => {
      let receiver: ts.Expression | undefined;
      if (ts.isPropertyAccessExpression(node) && node.name.text === "host") receiver = node.expression;
      if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) &&
          node.argumentExpression.text === "host") receiver = node.expression;
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InKeyword &&
          ts.isStringLiteralLike(node.left) && node.left.text === "host") receiver = node.right;
      if (receiver && isRoot(checker.getTypeAtLocation(receiver))) {
        reads.push(file + ":" + (source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }

  const sourceFiles = new Bun.Glob("src/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts,svelte}");
  for (const path of sourceFiles.scanSync({ onlyFiles: true })) {
    const file = path.replaceAll("\\", "/");
    if (file === "src/core/dom/shadow-host.ts") continue;
    const text = program.getSourceFile(file)?.text ?? ts.sys.readFile(file);
    if (text === undefined) throw new Error(`Could not read ${file}`);
    const tooltipLines = file === "src/elements/tooltip.ts" ? text.split(/\r?\n/) : [];
    for (const [kind, pattern] of literalReads) {
      for (const match of text.matchAll(pattern)) {
        const line = text.slice(0, match.index).split(/\r?\n/).length;
        if (tooltipWiringReads.has(tooltipLines[line - 1]?.trim() ?? "")) continue;
        reads.push(`${file}:${line} (${kind})`);
      }
    }
  }
  expect(reads).toEqual([]);
}, 30_000);
