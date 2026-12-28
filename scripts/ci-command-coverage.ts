import { ENGINES, namedEngines, type Engine } from "../browser-checks/named-engines";
import { changedCheckDefinitions } from "./ci-check-plan";

type Scripts = Readonly<Record<string, string>>;
type EngineMap = Readonly<Record<string, readonly string[]>>;
type ReadSpec = (file: string) => string | null;

export interface CheckScriptCoverage {
  baseScripts: Scripts;
  headScripts: Scripts;
  baseEngines?: EngineMap;
  headEngines?: EngineMap;
  readBaseSpec?: ReadSpec;
  readHeadSpec?: ReadSpec;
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
const CHECK_NAME = /(?:^check:|:check(?::|$)|^test:|:floor$)/;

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

function readTests(
  check: string,
  steps: readonly (readonly string[])[],
  scripts: Scripts,
  engineMap: EngineMap,
  visiting: ReadonlySet<string>,
  readSpec?: ReadSpec,
  onlyFiles?: ReadonlySet<string>,
): TestTarget[] | null {
  const targets: TestTarget[] = [];
  for (const step of steps) {
    const [first, ...rest] = step;
    const browserEnv = first?.startsWith("BROWSERS=") ? first.slice("BROWSERS=".length).split(/\s+/) : undefined;
    if (browserEnv && !browserEnv.every(isEngine)) return null;
    const argv = browserEnv ? rest : step;
    const playwright = argv.slice(0, 4).join(" ") === "bunx --bun playwright test";
    const unit = argv[0] === "bun" && argv[1] === "test";
    if (playwright || unit) {
      if (browserEnv && !playwright) return null;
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
        const scope = engineMap[check] ?? ENGINES;
        const engines = requested.filter(engine => scope.includes(engine) && (!browserEnv || browserEnv.includes(engine)));
        if (!files.length || !engines.length) return null;
        for (const file of files) {
          if (onlyFiles && !onlyFiles.has(file)) continue;
          const source = readSpec?.(file);
          if (source === null) continue;
          const supported = source === undefined ? ENGINES : namedEngines(source);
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
    if (SCRIPT_FILE.test(file) && !file.split("/").includes("..")) {
      targets.push({ runner: "script", file: file.replace(/^\.\//, ""), args: JSON.stringify([argv[0], ...argv.slice(offset + 1)]) });
      continue;
    }
    // A named script alias must resolve to known literal invocations.
    if (offset !== 2 || argv.length !== 3 || visiting.has(file) || !Object.hasOwn(scripts, file)) return null;
    const nested = literalSteps(scripts[file]!);
    const resolved = nested && readTests(file, nested, scripts, { ...engineMap, [file]: engineMap[check] ?? ENGINES },
      new Set([...visiting, file]), readSpec, onlyFiles);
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
  engines: EngineMap,
  readSpec?: ReadSpec,
  onlyFiles?: ReadonlySet<string>,
): TestTarget[] | null {
  const script = scripts[check];
  const steps = typeof script === "string" ? literalSteps(script) : null;
  return steps && readTests(check, steps, scripts, engines, new Set([check]), readSpec, onlyFiles);
}

export function changedBrowserSpecs(baseScripts: Scripts, headScripts: Scripts): string[] {
  return [...new Set(changedCheckDefinitions(baseScripts, headScripts).flatMap(check =>
    (read(check, baseScripts, {}) ?? []).filter(target => target.runner === "playwright").map(target => target.file),
  ))];
}

export function checkCommandCoverage(
  { baseScripts, headScripts, baseEngines = {}, headEngines = {}, readBaseSpec, readHeadSpec }: CheckScriptCoverage,
  planned: ReadonlySet<string>,
): string[] {
  const changed = changedCheckDefinitions(baseScripts, headScripts)
    .filter(check => planned.has(check) || CHECK_NAME.test(check) || Object.hasOwn(baseEngines, check));
  if (!changed.length) return [];

  const browserFiles = new Set(changedBrowserSpecs(baseScripts, headScripts));
  const headTargets = new Map([...planned].map(check => [
    check, read(check, headScripts, headEngines, readHeadSpec, browserFiles),
  ]));
  const available = [...headTargets.values()].flatMap(targets => targets ?? []);
  return changed.flatMap(check => {
    const old = read(check, baseScripts, baseEngines, file => {
      const source = readBaseSpec?.(file);
      if (source === null) throw new Error(`could not read base browser spec ${file} for ${check}`);
      return source ?? "";
    });
    const current = headTargets.get(check) ?? read(check, headScripts, headEngines);
    const detail = `Old command ${JSON.stringify(baseScripts[check])}, new command ${JSON.stringify(headScripts[check])}`;
    if (!old || !current) {
      const side = !old ? "base" : "head";
      return [`changed check ${check} has an empty or unsupported ${side} command. ${detail}`];
    }
    const missing = [...new Set(old.filter(target => !available.some(other => covers(other, target))).map(identity))];
    return missing.length ? [`changed check ${check} is missing coverage for ${missing.join(", ")}. ${detail}`] : [];
  });
}
