import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import type { Declaration, Root } from "postcss";
import scss from "postcss-scss";
import valueParser, { type Node as ValueNode } from "postcss-value-parser";
import ts from "typescript";
import source from "../src/core/motion/tokens.json";

const canonical = new Set([
  "src/core/motion/tokens.json",
  "src/core/motion/tokens.generated.ts",
  "src/styles/abstract/_motion-tokens.generated.scss",
]);
const ratchetPath = "scripts/motion-literals-ratchet.json";
const pathOf = (file: string) => relative(process.cwd(), resolve(file)).replaceAll("\\", "/");
const time = /^[+-]?(?:\d*\.\d+|\d+\.?\d*)(?:ms|s)$/i;
const curve = /^(?:ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)$/i;
const curveFunction = /^(?:cubic-bezier|linear|steps)$/i;
const motionDeclaration = /^(?:(?:-\w+-)?(?:animation|transition)(?:$|-(?:duration|delay|timing-function)$)|scroll-behavior$)/;
const onlyTiming = /(?:duration|delay|timing-function)$/;
const namedTiming = /(?:DURATION|DELAY|DAMPING|STIFFNESS|EASING|MOTION_MS|SPRING_RATE|SETTLE_MS)$/;
const physicsInputs = /^(?:OMEGA|LONGEST_THROW|NOTCH_GLIDE|SETTLE_RATE|WHEEL_RATE|MORPH_INTERVAL|EMPHASIZED_ACCELERATE|EMPHASIZED_DECELERATE)$/;
const motionMember = /^(?:animation|transition)(?:Duration|Delay|TimingFunction)?$/;
const animationOption = /^(?:duration|delay|endDelay|easing)$/;

const systemKeys = new Set<string>();
for (const key of [...Object.keys(source.durations), ...Object.keys(source.compatDurations)]) systemKeys.add(`duration-${key}`);
for (const key of Object.keys(source.easings)) systemKeys.add(`easing-${key}`);
for (const key of Object.keys(source.springs.expressive)) {
  for (const property of ["damping", "stiffness", "duration", "easing"]) {
    systemKeys.add(`spring-${key}-${property}`);
    systemKeys.add(`standard-spring-${key}-${property}`);
  }
}
systemKeys.add("spring-fast-spatial-clamped-easing");

function propertyKey(authored: string): string {
  return authored.trim().replace(/^--(?:#\{[^}]+\}|\$\{[^}]+\}|[\w-]+?)-(?=sys-motion-|internal-default-|(?:[\w-]+-)?spring-|[\w-]+-)/, "--");
}

function registeredProperty(authored: string): boolean {
  const key = propertyKey(authored);
  if (key.startsWith("--sys-motion-")) return systemKeys.has(key.slice("--sys-motion-".length));
  if (key.startsWith("--internal-default-")) return systemKeys.has(key.slice("--internal-default-".length));
  return Object.keys(source.compatSprings).some(role => ["damping", "stiffness"].some(part =>
    key === `--${role}-spring-${part}`,
  ));
}

interface Finding {
  file: string;
  line: number;
  sink: string;
  expression: string;
  reason: string;
}

interface SassModule {
  file: string;
  root: Root;
  imports: Map<string, string>;
  variables: Map<string, Declaration[]>;
}

const executable = (node: ValueNode) => node.type !== "space" && node.type !== "comment";
const literalTime = (value: string) => time.test(value) && Number.parseFloat(value) !== 0;
const sassRef = /^(?:([\w-]+)\.)?(\$[\w-]+)$/;
const approvedSass = new Map<string, ReadonlySet<string>>([
  ["src/styles/abstract/_variables.scss", new Set(["motion", "spring-duration-div", "spring-delay-scale"])],
  ["src/styles/abstract/_mixins.scss", new Set(["spring", "spring-duration"])],
  ["src/styles/abstract/_functions.scss", new Set(["get-motion-duration", "get-motion-easing"])],
]);

function sassImport(module: string, url: string, files: ReadonlyMap<string, SassModule>): string | undefined {
  for (const base of [dirname(module), "src/styles"]) {
    const absolute = pathOf(resolve(base, url));
    const name = absolute.slice(absolute.lastIndexOf("/") + 1);
    const parent = dirname(absolute);
    for (const candidate of [absolute, `${absolute}.scss`, `${parent}/_${name}.scss`, `${absolute}/_index.scss`]) {
      if (files.has(candidate) || canonical.has(candidate) || approvedSass.has(candidate)) return candidate;
    }
  }
}

export function scanSass(sources: Readonly<Record<string, string>>): Finding[] {
  const findings: Finding[] = [];
  const files = new Map<string, SassModule>();
  const properties = new Map<string, { module: SassModule; decl: Declaration }[]>();
  for (const [file, text] of Object.entries(sources)) {
    if (canonical.has(file)) continue;
    const module: SassModule = { file, root: scss.parse(text, { from: file }), imports: new Map(), variables: new Map() };
    files.set(file, module);
  }
  for (const module of files.values()) {
    module.root.walkAtRules("use", ({ params }) => {
      const match = /^(['"])(.*?)\1(?:\s+as\s+([\w*-]+))?/.exec(params);
      if (!match) return;
      const [, , url, alias = url.split("/").at(-1)!] = match;
      const producer = sassImport(module.file, url, files);
      if (producer) module.imports.set(alias, producer);
      else if (url.startsWith("sass:")) module.imports.set(alias.replace("sass:", ""), url);
    });
    module.root.walkDecls(declaration => {
      const key = declaration.prop;
      if (key.startsWith("$")) {
        const list = module.variables.get(key) ?? [];
        list.push(declaration);
        module.variables.set(key, list);
      } else if (key.startsWith("--")) {
        const normalized = propertyKey(key);
        const list = properties.get(normalized) ?? [];
        list.push({ module, decl: declaration });
        properties.set(normalized, list);
      }
    });
  }

  function trace(
    value: string, module: SassModule, mode: "scan" | "timing" | "math" | "shorthand", visited: ReadonlySet<Declaration>,
  ): string | undefined {
    // A Sass name interpolation can include timing expressions. Ignore the
    // opening name only when it is a simple variable joined to an identifier.
    const normalized = value
      .replace(/#\{((?:[\w-]+\.)?\$[\w-]+)\}(?!-)/gi, "$1")
      .replace(/#\{(\$component|\$prefix)\}(?=-[a-z])/gi, "component");
    const nodes = valueParser(normalized).nodes.filter(executable);
    const authored = nodes.find(node => literalTime(node.value));
    if (authored) return `authored time ${authored.value}`;
    for (const node of nodes) {
      if (mode !== "scan" && node.type === "word" && curve.test(node.value)) return `authored easing ${node.value}`;
      if (node.type === "function" && curveFunction.test(node.value)) return `authored easing ${node.value}()`;

      const ref = sassRef.exec(node.value);
      if (node.type === "word" && ref && mode !== "scan") {
        const [, namespace, name] = ref;
        const origin = namespace ? module.imports.get(namespace) : module.file;
        if (origin && canonical.has(origin)) continue;
        const producer = origin ? files.get(origin) : undefined;
        const declarations = producer?.variables.get(name);
        if (!producer || !declarations?.length) return `unresolved ${node.value}`;
        for (const declaration of declarations) {
          if (visited.has(declaration)) return `cyclic ${node.value}`;
          const next = new Set(visited).add(declaration);
          const failure = trace(declaration.value, producer, mode, next);
          if (failure) return `${node.value} → ${failure}`;
        }
      } else if (node.type === "function") {
        const [namespace, member] = node.value.split(".");
        const origin = module.imports.get(namespace);
        if (origin && approvedSass.get(origin)?.has(member)) {
          // A timing key may be assembled by a component helper. Its operands
          // still cannot carry authored times or custom curve functions.
          const failure = trace(valueParser.stringify(node.nodes), module, "scan", visited);
          if (failure) return failure;
          continue;
        }
        if (node.value === "var" && mode !== "scan") {
          const comma = node.nodes.findIndex(part => part.type === "div" && part.value === ",");
          const name = valueParser.stringify(comma < 0 ? node.nodes : node.nodes.slice(0, comma));
          const producers = properties.get(propertyKey(name));
          for (const { module: owner, decl } of producers ?? []) {
            if (visited.has(decl)) return `cyclic ${name}`;
            const failure = trace(decl.value, owner, mode, new Set(visited).add(decl));
            if (failure) return `${name} → ${failure}`;
          }
          if ((!producers?.length && !registeredProperty(name))) return `unresolved ${name}`;
          if (comma >= 0) {
            const failure = trace(valueParser.stringify(node.nodes.slice(comma + 1)), module, mode, visited);
            if (failure) return failure;
          }
          continue;
        }
        if (mode !== "scan" && node.value === "map.get" && origin === "sass:map") {
          const argument = node.nodes.filter(executable)[0]?.value;
          if (argument === "v.$motion" && module.imports.get("v") === "src/styles/abstract/_variables.scss") continue;
        }
        if (mode !== "scan" && !["", "calc", "min", "max", "clamp"].includes(node.value) && origin !== "sass:math" && origin !== "sass:list") {
          return `unresolved ${node.value}()`;
        }
        const nested = mode === "scan" ? mode : "math";
        const failure = trace(valueParser.stringify(node.nodes), module, nested, visited);
        if (failure) return failure;
      } else if (mode !== "scan" && node.type === "word" && node.value.includes("#{")) {
        return `unresolved interpolation ${node.value}`;
      } else if (mode === "timing" && node.type === "word" &&
        !/^(?:0(?:ms|s)?|none|initial|inherit|unset|revert(?:-layer)?|normal)$/i.test(node.value)) {
        return `unresolved timing operand ${node.value}`;
      }
    }
  }

  for (const module of files.values()) {
    module.root.walkAtRules("return", node => {
      const reason = trace(node.params, module, "scan", new Set());
      if (reason) findings.push({
        file: module.file, line: node.source?.start?.line ?? 0, sink: "@return", expression: node.params, reason,
      });
    });
    module.root.walkDecls(decl => {
      const motion = motionDeclaration.test(decl.prop);
      const custom = decl.prop.startsWith("--");
      if (!motion && !custom && !/\b(?:ms|cubic-bezier|steps|linear\()/i.test(decl.value) &&
          !valueParser(decl.value).nodes.some(node => node.type === "word" && literalTime(node.value))) return;
      const timing = motion && decl.prop !== "scroll-behavior";
      const interpolatedTiming = custom && onlyTiming.test(decl.prop) &&
        /#\{(?:[\w-]+\.)?\$[\w-]+\}/.test(decl.value);
      const reason = trace(decl.value, module,
        interpolatedTiming || timing && onlyTiming.test(decl.prop) ? "timing" : timing ? "shorthand" : "scan",
        new Set([decl]));
      if (reason) findings.push({
        file: module.file, line: decl.source?.start?.line ?? 0, sink: decl.prop, expression: decl.value, reason,
      });
    });
  }
  return findings;
}

const readerFile = "src/core/motion/reader.ts";
const names = (name: ts.PropertyName | ts.BindingName | undefined): string | undefined =>
  name && (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) ? name.text : undefined;
const unwrapped = (node: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) ||
         ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node)) node = node.expression;
  return node;
};

const solverParameters = new Map<string, readonly number[]>([
  ["settle", [0]],
  ["springProgress", [0, 1]],
  ["springStep", [0, 1]],
  ["springSettle", [0, 1]],
  ["staggerDelay", [1]],
]);

export function scanTypeScript(program: ts.Program, inputFiles: ReadonlySet<string>): Finding[] {
  const checker = program.getTypeChecker();
  const findings: Finding[] = [];
  const authoredProperties = new Map<string, ts.Expression[]>();
  const memberWrites = new Map<ts.Declaration, ts.Expression[]>();
  function declaration(expression: ts.Expression): ts.Declaration | undefined {
    let symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(expression) ? expression.name : expression);
    if (symbol && (symbol.flags & ts.SymbolFlags.Alias)) symbol = checker.getAliasedSymbol(symbol);
    return symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  }

  function walk(node: ts.Node, callback: (node: ts.Node) => void): void {
    callback(node);
    ts.forEachChild(node, child => { walk(child, callback); });
  }

  function member(expression: ts.Expression): string | undefined {
    if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
    if (ts.isElementAccessExpression(expression)) return names(expression.argumentExpression as ts.PropertyName);
    if (ts.isIdentifier(expression)) return expression.text;
  }

  function literal(expression: ts.Expression, seen = new Set<ts.Node>()): string | undefined {
    expression = unwrapped(expression);
    if (ts.isStringLiteralLike(expression) || ts.isNumericLiteral(expression)) return expression.text;
    if (ts.isTemplateExpression(expression)) {
      return expression.head.text + expression.templateSpans.map(span =>
        `\${${literal(span.expression, seen) ?? span.expression.getText()}}${span.literal.text}`).join("");
    }
    const producer = declaration(expression);
    if (producer && ts.isVariableDeclaration(producer) && producer.initializer && !seen.has(producer)) {
      return literal(producer.initializer, new Set(seen).add(producer));
    }
  }

  const inputs = program.getSourceFiles().filter(file => inputFiles.has(pathOf(file.fileName)) && !canonical.has(pathOf(file.fileName)));
  const addPropertyWrite = (key: string, value: ts.Expression) => {
    const normalized = propertyKey(key);
    const producers = authoredProperties.get(normalized) ?? [];
    producers.push(value);
    authoredProperties.set(normalized, producers);
  };
  for (const file of inputs) walk(file, (node) => {
    if (ts.isCallExpression(node) && member(node.expression) === "setProperty" && node.arguments.length >= 2) {
      const key = literal(node.arguments[0]);
      if (key?.startsWith("--")) addPropertyWrite(key, node.arguments[1]);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      if (ts.isElementAccessExpression(node.left)) {
        const key = literal(node.left.argumentExpression);
        if (key?.startsWith("--")) addPropertyWrite(key, node.right);
      }
      if (ts.isPropertyAccessExpression(node.left) || ts.isElementAccessExpression(node.left)) {
        const authored = declaration(node.left);
        if (authored && ts.isPropertyAssignment(authored)) {
          const values = memberWrites.get(authored) ?? [];
          values.push(node.right);
          memberWrites.set(authored, values);
        }
      }
    }
  });

  function fromComputedStyle(input: ts.Expression, seen = new Set<ts.Node>()): boolean {
    const value = unwrapped(input);
    if (seen.has(value)) return false;
    if (ts.isCallExpression(value)) {
      const producer = declaration(value.expression);
      return member(value.expression) === "getComputedStyle" &&
        (producer?.getSourceFile().fileName.endsWith("/lib.dom.d.ts") ?? false);
    }
    const producer = declaration(value);
    return !!(producer && ts.isVariableDeclaration(producer) && producer.initializer &&
      (producer.parent.flags & ts.NodeFlags.Const) &&
      fromComputedStyle(producer.initializer, new Set(seen).add(value)));
  }

  function trace(
    input: ts.Expression, mode: "timing" | "options" | "style", visited = new Set<ts.Node>(),
    bindings = new Map<ts.Declaration, ts.Expression>(),
  ): string | undefined {
    const expression = unwrapped(input);
    if (visited.has(expression)) return "cyclic producer";
    const seen = new Set(visited).add(expression);
    const next = (value: ts.Expression, kind = mode) => trace(value, kind, seen, bindings);
    if (ts.isNumericLiteral(expression)) return Number(expression.text) === 0 ? undefined : `authored number ${expression.text}`;
    if (ts.isStringLiteralLike(expression)) {
      if (!expression.text.trim() || /^(?:none|auto|normal|initial|unset|inherit|0(?:ms|s)?)$/.test(expression.text)) return;
      return `authored ${JSON.stringify(expression.text)}`;
    }
    if (ts.isTemplateExpression(expression)) {
      const staticValue = expression.head.text + expression.templateSpans.map(span => span.literal.text).join(" ");
      if (/\b(?:ease(?:-in|-out|-in-out)?|linear|cubic-bezier|steps)\b/i.test(staticValue) ||
          staticValue.split(/\s+/).some(literalTime)) return `authored timing in ${expression.getText()}`;
      for (const span of expression.templateSpans) {
        const failure = next(span.expression);
        if (failure) return failure;
      }
      return;
    }
    if (ts.isArrayLiteralExpression(expression)) {
      for (const element of expression.elements) {
        const failure = next(element);
        if (failure) return failure;
      }
      return;
    }
    if (ts.isObjectLiteralExpression(expression) && mode === "options") {
      for (const property of expression.properties) {
        if (ts.isSpreadAssignment(property)) {
          const failure = next(property.expression);
          if (failure) return failure;
          continue;
        }
        const key = names(property.name);
        if (!key) return `unresolved animation option ${property.getText()}`;
        if (!animationOption.test(key)) continue;
        if (ts.isPropertyAssignment(property)) {
          const failure = [property.initializer, ...memberWrites.get(property) ?? []]
            .map(value => next(value, "timing")).find(Boolean);
          if (failure) return `${key} → ${failure}`;
        } else if (ts.isShorthandPropertyAssignment(property)) {
          const failure = next(property.name, "timing");
          if (failure) return `${key} → ${failure}`;
        } else {
          return `unresolved animation option ${key}`;
        }
      }
      return;
    }
    if (mode === "style" && ts.isBinaryExpression(expression) &&
        expression.operatorToken.kind === ts.SyntaxKind.EqualsToken) return next(expression.right);
    if (ts.isBinaryExpression(expression) &&
        ["+", "-", "/", "*", "**", "??", "||", "&&"].includes(expression.operatorToken.getText())) {
      return next(expression.left) ?? next(expression.right);
    }
    if (ts.isConditionalExpression(expression)) return next(expression.whenTrue) ?? next(expression.whenFalse);
    if (ts.isPrefixUnaryExpression(expression)) return next(expression.operand);

    let producer = declaration(expression);
    if (producer && ts.isShorthandPropertyAssignment(producer)) producer =
      checker.getShorthandAssignmentValueSymbol(producer)?.valueDeclaration;
    if (producer && canonical.has(pathOf(producer.getSourceFile().fileName))) return;
    if (producer) {
      const bound = bindings.get(producer);
      if (bound) return next(bound);
      if ((ts.isVariableDeclaration(producer) && (producer.parent.flags & ts.NodeFlags.Const) ||
           ts.isPropertyAssignment(producer)) && producer.initializer) {
        const failure = [producer.initializer, ...memberWrites.get(producer) ?? []].map(value => next(value)).find(Boolean);
        if (failure) return `${expression.getText()} → ${failure}`;
        return;
      }
      if (ts.isBindingElement(producer)) {
        const declaration = producer.parent.parent;
        if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
          const key = producer.propertyName ?? producer.name;
          const item = names(key);
          const property = item && checker.getPropertyOfType(checker.getTypeAtLocation(declaration.initializer), item)?.valueDeclaration;
          if (property && ts.isPropertyAssignment(property)) return next(property.initializer);
          return next(declaration.initializer);
        }
      }
    }

    if (ts.isPropertyAccessExpression(expression) || ts.isElementAccessExpression(expression)) {
      // A member of a reader result can be consumed without trusting the
      // return type annotation of unrelated functions.
      if (producer && pathOf(producer.getSourceFile().fileName) === readerFile) return next(expression.expression);
      const origin = declaration(expression.expression);
      if (origin && canonical.has(pathOf(origin.getSourceFile().fileName))) return;
    }

    if (ts.isCallExpression(expression)) {
      const method = member(expression.expression);
      if (method === "getPropertyValue") {
        const receiver = ts.isPropertyAccessExpression(expression.expression) ? expression.expression.expression : undefined;
        if (!receiver || !fromComputedStyle(receiver)) return "unresolved computed style receiver";
        const key = expression.arguments[0] && literal(expression.arguments[0]);
        if (!key || !registeredProperty(key)) return `unregistered computed property ${key ?? expression.getText()}`;
        for (const value of authoredProperties.get(propertyKey(key)) ?? []) {
          const failure = next(value, "style");
          if (failure) return `${key} → ${failure}`;
        }
        return;
      }
      if (expression.arguments.length === 1 &&
          /^(?:Number\.(?:parseFloat|parseInt)|parseFloat|parseInt|Number|String)$/.test(expression.expression.getText())) {
        const transform = declaration(expression.expression);
        if (transform?.getSourceFile().fileName.includes("/lib.es")) return next(expression.arguments[0]);
      }
      if (method === "trim" && ts.isPropertyAccessExpression(expression.expression)) return next(expression.expression.expression);
      let target = declaration(expression.expression);
      if (target && pathOf(target.getSourceFile().fileName) === readerFile &&
          /^readMotion(?:Duration|Easing|Spring|Frame)$/.test(method ?? "")) return;
      if (target && ts.isVariableDeclaration(target) && target.initializer &&
          (ts.isArrowFunction(target.initializer) || ts.isFunctionExpression(target.initializer))) target = target.initializer;
      if (target && (ts.isFunctionDeclaration(target) || ts.isArrowFunction(target) || ts.isFunctionExpression(target) ||
          ts.isMethodDeclaration(target)) && target.body) {
        const scoped = new Map(bindings);
        target.parameters.forEach((parameter, index) => {
          const value = expression.arguments[index] ?? parameter.initializer;
          if (value) scoped.set(parameter, value);
        });
        if (!ts.isBlock(target.body)) return trace(target.body, mode, seen, scoped);
        const returns: ts.Expression[] = [];
        const collect = (node: ts.Node): void => {
          if (ts.isReturnStatement(node) && node.expression) returns.push(node.expression);
          else if (!ts.isFunctionLike(node)) ts.forEachChild(node, collect);
        };
        collect(target.body);
        for (const value of returns) {
          const failure = trace(value, mode, seen, scoped);
          if (failure) return `${method ?? "helper"} → ${failure}`;
        }
        if (returns.length) return;
      }
    }
    return `unresolved ${expression.getText()}`;
  }

  for (const file of inputs) {
    const fileName = pathOf(file.fileName);
    const report = (node: ts.Node, sink: string, expression: string, reason: string) =>
      findings.push({ file: fileName, line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1, sink, expression, reason });
    const check = (node: ts.Node, sink: string, value: ts.Expression, mode: Parameters<typeof trace>[1]) => {
      const reason = trace(value, mode);
      if (reason) report(node, sink, value.getText(), reason);
    };
    walk(file, node => {
      if (ts.isCallExpression(node)) {
        const method = member(node.expression);
        if (method === "animate" && node.arguments[1]) check(node, "WAAPI options", node.arguments[1], "options");
        // Only this public application boundary writes caller-supplied values.
        const themeInput = fileName === "src/core/motion/theme.ts" &&
          node.expression.getText() === "scope.style.setProperty" && node.arguments[1] !== undefined &&
          /^(?:value|`\$\{(?:value|spring\.durationMs)\}ms`|String\(spring\.(?:damping|stiffness)\)|spring\.easing)$/
            .test(node.arguments[1].getText());
        if (!themeInput && method === "setProperty" && node.arguments.length >= 2) {
          const key = literal(node.arguments[0]);
          if (key && /(?:duration|delay|easing|stiffness|damping|transition|animation)$/.test(key))
            check(node, key, node.arguments[1], "style");
        }
        // Source modules also use "settle" for focus, list positioning
        // and mounting. Those calls have no spring-parameter contract.
        const motionSolver = method !== "settle" || !fileName.startsWith("src/");
        for (const index of (motionSolver && solverParameters.get(method ?? "")) || []) {
          if (node.arguments[index]) check(node, method!, node.arguments[index], "timing");
        }
      }
      if ((ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) && node.initializer) {
        const name = names(node.name);
        if (name && (namedTiming.test(name) || physicsInputs.test(name))) check(node, name, node.initializer, "timing");
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        const property = member(node.left);
        if (property && motionMember.test(property) &&
            (ts.isPropertyAccessExpression(node.left) || ts.isElementAccessExpression(node.left))) {
          check(node, property, node.right, "style");
        }
      }
      if ((ts.isStringLiteralLike(node) || ts.isTemplateExpression(node))) {
        const authored = literal(node);
        if (authored && /(?:animation|transition)(?:-duration|-delay|-timing-function)?\s*:/.test(authored)) {
          const declarations = authored.matchAll(/([\w-]*(?:duration|delay|easing|animation|transition))\s*:\s*([^;}]+)/g);
          for (const [, property, value] of declarations) {
            const terms = valueParser(value).nodes.filter(executable);
            if (terms.some(term => literalTime(term.value) || curve.test(term.value) || curveFunction.test(term.value)))
              report(node, property, value, "embedded authored timing");
          }
        }
      }
    });
  }
  return findings;
}

function identity({ file, sink, expression }: Finding): string {
  const digest = createHash("sha256").update(expression.replace(/\s+/g, " ").trim()).digest("hex").slice(0, 16);
  return `${file}#${sink}:${digest}`;
}

if (import.meta.main) {
  const files = [...new Bun.Glob("**/*.{ts,tsx,scss,css}").scanSync({ cwd: "src" })].map(file => `src/${file}`).sort();
  const styles = Object.fromEntries(files.filter(file => /\.(scss|css)$/.test(file)).map(file => [file, readFileSync(file, "utf8")]));
  const tsFiles = new Set(files.filter(file => /\.tsx?$/.test(file)));
  const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
  if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, ".");
  const program = ts.createProgram([...tsFiles], options);
  const findings = [...scanSass(styles), ...scanTypeScript(program, tsFiles)];
  const counts = new Map<string, number>();
  for (const finding of findings) {
    const key = identity(finding);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const actual = Object.fromEntries([...counts].sort(([a], [b]) => a.localeCompare(b)));
  if (process.argv.includes("--inventory")) {
    console.log(JSON.stringify(actual, null, 2));
  } else {
    const allowed = existsSync(ratchetPath) ? JSON.parse(readFileSync(ratchetPath, "utf8")) as Record<string, number> : {};
    const comparison = Bun.spawnSync(["git", "show", `origin/next:${ratchetPath}`], { stderr: "ignore" });
    if (comparison.exitCode === 0) {
      const previous = JSON.parse(new TextDecoder().decode(comparison.stdout)) as Record<string, number>;
      for (const [key, count] of Object.entries(allowed)) {
        if (count > (previous[key] ?? 0)) {
          console.error(`Ratchet allowance increased: ${key}`);
          process.exitCode = 1;
        }
      }
    }
    const remaining = new Map(Object.entries(allowed));
    for (const finding of findings) {
      const key = identity(finding);
      const count = remaining.get(key) ?? 0;
      if (count > 0) remaining.set(key, count - 1);
      else {
        const { file, line, sink, reason } = finding;
        console.error(`${file}:${line} ${sink}: ${reason}`);
        process.exitCode = 1;
      }
    }
    for (const [key, count] of remaining) {
      if (count > 0) {
        console.error(`Remove ${count} obsolete ratchet allowance(s) for ${key}`);
        process.exitCode = 1;
      }
    }
    if (!process.exitCode) console.log(`Motion source check passed (${findings.length} recorded legacy sites).`);
  }
}
