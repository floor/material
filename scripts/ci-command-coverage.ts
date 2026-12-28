import { createRequire } from "node:module";
import type ts from "typescript";
import { ENGINES, type Engine } from "../browser-checks/named-engines";

type Scripts = Readonly<Record<string, string>>;
type EngineMap = Readonly<Record<string, readonly string[]>>;
type ReadSpec = (file: string) => string | null;

export interface CheckScriptCoverage {
  baseScripts: Scripts;
  headScripts: Scripts;
  baseEngines?: EngineMap;
  readBaseSpec?: ReadSpec;
  readHeadSpec?: ReadSpec;
  changedFiles?: readonly string[];
}

interface TestTarget {
  runner: "playwright" | "bun-test" | "script";
  file: string;
  engine?: Engine;
  include?: string;
  exclude?: string;
  args?: string;
}

const PLAYWRIGHT_FILE = /^(?:\.\/)?browser-checks\/(?:[\w-]+\/)*[\w.-]+\.pw\.ts$/;
const UNIT_TARGET = /^(?:\.\/)?test(?:\/[\w.-]+)*\/?$/;
const SCRIPT_FILE = /^(?:\.\/)?scripts\/(?:[\w-]+\/)*[\w.-]+\.(?:[cm]?ts|[cm]?js)$/;
const CHECK_NAME = /(?:^check:|:check(?::|$)|^test(?::|$)|:floor$)/;

const require = createRequire(import.meta.url);
const isBrowserSpec = (file: string): boolean => PLAYWRIGHT_FILE.test(file) && !file.split("/").includes("..");
const isEngine = (value: string): value is Engine => (ENGINES as readonly string[]).includes(value);

/** Read only literal argv and success-dependent chains. No shell is evaluated. */
function literalSteps(command: string): string[][] | null {
  const pattern = /\s*(&&|'([^'\r\n]*)'|"([^"$`\\\r\n]*)"|([\w./:@+,=-]+))(?=\s|&&|$)/gy;
  const text = command.trim();
  if (!text) return null;
  const result: string[][] = [[]];
  let at = 0;
  while (at < text.length) {
    pattern.lastIndex = at;
    const token = pattern.exec(text);
    if (!token) return null;
    const step = result.at(-1)!;
    if (token[1] === "&&") {
      if (!step.length) return null;
      result.push([]);
    } else {
      step.push(token[2] ?? token[3] ?? token[4]!);
    }
    at = pattern.lastIndex;
  }
  return result.at(-1)!.length ? result : null;
}

function readDeclaredEngines(file: string, text: string): readonly Engine[] | null {
  const parser: typeof ts = require("typescript");
  const source = parser.createSourceFile(file, text, parser.ScriptTarget.Latest, true, parser.ScriptKind.TS);
  if ((source as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics.length) return null;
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
  if (indirect) return null;
  if (!declarations.length) return ENGINES;
  const call = declarations[0]!;
  if (declarations.length !== 1 || !parser.isIdentifier(call.expression) || call.questionDotToken
      || !parser.isExpressionStatement(call.parent) || call.parent.parent !== source || !call.arguments.length) return null;
  const values = call.arguments.map(arg => parser.isStringLiteral(arg) ? arg.text : "");
  return values.every(isEngine) ? values : null;
}

function testModifiers(file: string, text: string | null): Set<string> {
  const found = new Set<string>();
  if (text === null) return found;
  const parser: typeof ts = require("typescript");
  const source = parser.createSourceFile(file, text, parser.ScriptTarget.Latest, true, parser.ScriptKind.TS);
  function visit(node: ts.Node): void {
    if (parser.isCallExpression(node) && parser.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text;
      const receiver = node.expression.expression;
      const test = parser.isIdentifier(receiver) && receiver.text === "test";
      const describe = (parser.isIdentifier(receiver) && receiver.text === "describe")
        || (parser.isPropertyAccessExpression(receiver) && receiver.name.text === "describe"
          && parser.isIdentifier(receiver.expression) && receiver.expression.text === "test");
      if ((test && (name === "skip" || name === "only")) || (describe && name === "skip")) {
        found.add(node.getText(source));
      }
    }
    parser.forEachChild(node, visit);
  }
  visit(source);
  return found;
}

export function coverageReviewFiles(files: readonly string[], base: ReadSpec, head: ReadSpec): string[] {
  return files.filter(file => {
    if (file === "playwright.config.ts" || /^scripts\/check-[\w.-]+\.ts$/.test(file)) return true;
    if (!isBrowserSpec(file)) return false;
    const previous = testModifiers(file, base(file));
    return [...testModifiers(file, head(file))].some(mark => !previous.has(mark));
  });
}

function readTests(
  steps: readonly (readonly string[])[],
  scripts: Scripts,
  visiting: ReadonlySet<string>,
  readSpec?: (file: string) => readonly Engine[],
  onlyFiles?: ReadonlySet<string>,
): TestTarget[] | null {
  const targets: TestTarget[] = [];
  for (const step of steps) {
    const [first, ...rest] = step;
    const browserEnv = first?.startsWith("BROWSERS=") ? first.slice("BROWSERS=".length).split(/\s+/) : undefined;
    const scriptEnv = first?.startsWith("ENGINES=") ? first.slice("ENGINES=".length).split(",") : undefined;
    if ((browserEnv && !browserEnv.every(isEngine)) || (scriptEnv && !scriptEnv.every(isEngine))) return null;
    const argv = browserEnv || scriptEnv ? rest : step;
    const playwright = argv.slice(0, 4).join(" ") === "bunx --bun playwright test";
    const unit = argv[0] === "bun" && argv[1] === "test";
    if (playwright || unit) {
      if ((browserEnv && !playwright) || scriptEnv) return null;
      const files: string[] = [];
      const projects: Engine[] = [];
      const unitOptions: string[] = [];
      let include: string | undefined;
      let exclude: string | undefined;
      const args = argv.slice(playwright ? 4 : 2);
      for (let index = 0; index < args.length; index++) {
        const arg = args[index]!;
        if ((playwright ? PLAYWRIGHT_FILE : UNIT_TARGET).test(arg)) {
          if (arg.split("/").includes("..")) return null;
          files.push(arg.replace(/^\.\//, "").replace(/\/$/, ""));
          continue;
        }
        if (unit && arg === "--isolate") continue;
        if (unit && (arg === "--watch" || arg === "--coverage")) {
          unitOptions.push(arg);
          continue;
        }
        const flag = /^(--project|--grep|--grep-invert|--test-name-pattern|-g|-G|-t)(?:=(.*))?$/.exec(arg);
        if (!flag) return null;
        const value = flag[2] ?? args[++index];
        if (!value || value.startsWith("-")) return null;
        if (playwright && flag[1] === "--project" && isEngine(value)) projects.push(value);
        else if (playwright && (flag[1] === "--grep-invert" || flag[1] === "-G") && exclude === undefined) exclude = value;
        else if (include === undefined && (playwright ? ["-g", "--grep"] : ["-t", "--test-name-pattern"]).includes(flag[1]!)) include = value;
        else return null;
      }
      if (playwright) {
        const requested = projects.length ? projects : ENGINES;
        const engines = requested.filter(engine => !browserEnv || browserEnv.includes(engine));
        if (!files.length || !engines.length) return null;
        for (const file of files) {
          if (onlyFiles && !onlyFiles.has(file)) continue;
          const supported = readSpec?.(file) ?? ENGINES;
          for (const engine of engines.filter(engine => supported.includes(engine))) {
            targets.push({ runner: "playwright", file, engine, include, exclude });
          }
        }
      } else {
        const args = unitOptions.length ? JSON.stringify(unitOptions.sort()) : undefined;
        for (const file of files.length ? files : ["."]) targets.push({ runner: "bun-test", file, include, args });
      }
      continue;
    }
    if (browserEnv || (argv[0] !== "bun" && argv[0] !== "node")) return null;
    const offset = argv[0] === "bun" && argv[1] === "run" ? 2 : 1;
    const file = argv[offset];
    if (!file) return null;
    if (SCRIPT_FILE.test(file) || (scriptEnv && /^test\/pages\/[\w./-]+\.ts$/.test(file))) {
      if (file.split("/").includes("..")) return null;
      const args = JSON.stringify([argv[0], ...argv.slice(offset + 1)]);
      for (const engine of scriptEnv ?? [undefined]) {
        if (engine !== undefined && !isEngine(engine)) return null;
        targets.push({ runner: "script", file: file.replace(/^\.\//, ""), args, engine });
      }
      continue;
    }
    // A named script alias must resolve to known literal invocations.
    if (scriptEnv || offset !== 2 || argv.length !== 3 || visiting.has(file) || !Object.hasOwn(scripts, file)) return null;
    const nested = literalSteps(scripts[file]!);
    const resolved = nested && readTests(nested, scripts, new Set([...visiting, file]), readSpec, onlyFiles);
    if (!resolved) return null;
    targets.push(...resolved);
  }
  return targets;
}

const covers = (candidate: TestTarget, original: TestTarget): boolean =>
  candidate.runner === original.runner && candidate.engine === original.engine && candidate.args === original.args
  && (candidate.file === original.file
    || (candidate.runner === "bun-test" && (candidate.file === "." || original.file.startsWith(`${candidate.file}/`))))
  && (candidate.include === undefined || candidate.include === original.include)
  && (candidate.exclude === undefined || candidate.exclude === original.exclude);

const identity = (target: TestTarget): string => [
  target.file,
  target.engine,
  target.include && `grep ${JSON.stringify(target.include)}`,
  target.exclude && `grep-invert ${JSON.stringify(target.exclude)}`,
  target.args && target.args !== "[]" ? target.args : undefined,
].filter(Boolean).join(" ");

function read(
  check: string,
  scripts: Scripts,
  readSpec?: (file: string) => readonly Engine[],
  onlyFiles?: ReadonlySet<string>,
): TestTarget[] | null {
  const script = scripts[check];
  const steps = typeof script === "string" ? literalSteps(script) : null;
  return steps && readTests(steps, scripts, new Set([check]), readSpec, onlyFiles);
}

const changedDefinitions = (base: Scripts, head: Scripts): string[] =>
  Object.keys(base).filter(check => /^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(check)
    && (!Object.hasOwn(head, check) || base[check] !== head[check])).sort();

export function removedCheckScripts(base: Scripts = {}, head?: Scripts): string[] {
  return head ? changedDefinitions(base, head).filter(check => !Object.hasOwn(head, check)) : [];
}

export function changedBrowserSpecs(baseScripts: Scripts, headScripts: Scripts, changedFiles: readonly string[] = []): string[] {
  return [...new Set([
    ...changedFiles.filter(isBrowserSpec),
    ...changedDefinitions(baseScripts, headScripts).flatMap(check =>
      (read(check, baseScripts) ?? []).filter(target => target.runner === "playwright").map(target => target.file)),
  ])];
}

const branches = (target: TestTarget): TestTarget[] => {
  const pattern = target.include;
  // Only literal tag alternatives are split. Other regexes must match as written.
  return target.runner === "playwright" && pattern && /^@[\w-]+(?:\|@[\w-]+)+$/.test(pattern)
    ? pattern.split("|").map(include => ({ ...target, include }))
    : [target];
};

export function checkCommandCoverage(
  { baseScripts, headScripts, baseEngines = {}, readBaseSpec, readHeadSpec, changedFiles = [] }: CheckScriptCoverage,
  planned: ReadonlySet<string>,
): string[] {
  const changed = changedDefinitions(baseScripts, headScripts)
    .filter(check => planned.has(check) || CHECK_NAME.test(check) || Object.hasOwn(baseEngines, check));
  const browserFiles = new Set(changedBrowserSpecs(baseScripts, headScripts, changedFiles));
  const base = new Map<string, readonly Engine[]>();
  const head = new Map<string, readonly Engine[]>();
  const gaps: string[] = [];
  for (const file of browserFiles) {
    for (const [side, lookup, specs] of [["base", readBaseSpec, base], ["head", readHeadSpec, head]] as const) {
      const source = lookup?.(file);
      const engines = source === undefined ? ENGINES : source === null ? [] : readDeclaredEngines(file, source);
      if (engines === null) gaps.push(`cannot read ${side} engine declaration in ${file}`);
      specs.set(file, engines ?? []);
    }
    if (changedFiles.includes(file)) {
      const missing = base.get(file)?.filter(engine => !head.get(file)!.includes(engine)) ?? [];
      if (missing.length) gaps.push(`changed browser spec is missing coverage for ${missing.map(engine => `${file} ${engine}`).join(", ")}`);
    }
  }
  if (!changed.length) return gaps;

  const oldSpecs = (file: string) => base.get(file) ?? ENGINES;
  const currentSpecs = (file: string) => head.get(file) ?? ENGINES;
  const headTargets = new Map([...planned].map(check => [
    check, read(check, headScripts, currentSpecs, browserFiles),
  ]));
  const available = [...headTargets.values()].flatMap(targets => (targets ?? []).flatMap(branches));
  for (const check of changed) {
    const old = read(check, baseScripts, oldSpecs);
    const removed = !Object.hasOwn(headScripts, check);
    const current = headTargets.get(check) ?? read(check, headScripts, currentSpecs);
    const detail = `Old command ${JSON.stringify(baseScripts[check])}, new command ${removed ? "(removed)" : JSON.stringify(headScripts[check])}`;
    if (!old?.length || (!removed && !current)) {
      const side = !old?.length ? "base" : "head";
      gaps.push(`changed check ${check} has an empty or unsupported ${side} command. ${detail}`);
      continue;
    }
    const missing = [...new Set(old.flatMap(branches).filter(target => !available.some(other => covers(other, target))).map(identity))];
    if (missing.length) gaps.push(`changed check ${check} is missing coverage for ${missing.join(", ")}. ${detail}`);
  }
  return gaps;
}
