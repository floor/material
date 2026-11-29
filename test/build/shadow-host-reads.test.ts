import { expect, test } from "bun:test";
import { relative } from "node:path";
import ts from "typescript";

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
  expect(reads).toEqual([]);
}, 30_000);
