import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import { componentStyles } from "../style-manifest";
import { readComponentDriftConfirmations } from "./drift-confirmations";
import { readAllOverrides } from "./overrides";
import { entries } from "./entries";
import { canonicalJson, sha256, sourceFiles } from "./matrix-hash";
import type { FixtureBinding } from "./matrix-types";
import { resolverRulePath } from "./resolver-rule-path";

const aliases: Record<string, string> = {
  "app-bar": "top-app-bar", "navigation-drawer": "drawer", radio: "radios",
  "date-picker": "datepicker", "time-picker": "timepicker",
};
const componentName = (id: string): string => aliases[id] ?? id;
const words = /(?:mtrl-|\}-)([\w-]+)/g;
const imports = /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\(\s*|@(?:use|forward|import)\s+|\bmeta\.load-css\(\s*)["']([^"']+)["']/g;
// Framework adapters wrap the custom elements for consumer frameworks and are
// not imported by the conformance fixtures, so adapter-only edits do not change
// any measured page.
const frameworkAdapter = /^src\/(?:react|solid|vue|svelte)\//;
const buildInputs = ["bun.lock", "tsconfig.json", "scripts/build.ts", "scripts/style-manifest.ts"];
const reportOnly = new Set([
  "check.ts", "coverage.ts", "determinism.ts", "firefox.ts", "rtl.ts", "rtl-bindings.ts",
  "matrix-store.ts", "matrix-hash.ts", "matrix-inputs.ts", "matrix-plants.ts",
  "matrix-migrate.ts", "matrix-changes.ts", "run.ts", "reference-pin.ts", "m3-bindings.ts", "overrides.ts", "removed-rows.ts",
  "resolver-rule-path.ts",
]);

type BindingReader = { bindings: FixtureBinding[]; matrixRowId: (component: string, key: string) => string };
export async function matrixBindings(root: string): Promise<BindingReader> {
  return import(join(root, "scripts/conformance/matrix-bindings.ts")) as Promise<BindingReader>;
}

/** Resolve a relative import under scripts/conformance/ to a file, never a folder. */
function resolveClosureFile(root: string, fromPath: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const base = posix.normalize(posix.join(posix.dirname(fromPath), spec));
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, posix.join(base, "index.ts")]) {
    if (!candidate.startsWith("scripts/conformance/")) continue;
    const full = join(root, candidate);
    if (existsSync(full) && statSync(full).isFile()) return candidate;
  }
  return null;
}

/** The head's matrix-bindings.ts and the value imports it reaches inside scripts/conformance/. */
export async function matrixBindingsClosure(root: string): Promise<string[]> {
  const start = "scripts/conformance/matrix-bindings.ts";
  const seen = new Set<string>();
  const queue: string[] = [];
  const add = (path: string) => {
    if (!path.startsWith("scripts/conformance/") || seen.has(path)) return;
    seen.add(path);
    queue.push(path);
  };
  add(start);
  // token-generator.ts line 225 loads the 39 tables under this folder with a
  // require() of a computed path, which no import scan can see. The folder is
  // named explicitly so a change to any table fails closed too.
  add("scripts/conformance/token-tables/");
  while (queue.length > 0) {
    const path = queue.pop()!;
    const full = join(root, path);
    if (!existsSync(full)) continue;
    if (statSync(full).isDirectory()) continue;
    const source = await readFile(full, "utf8");
    for (const edge of parseModule(source).imports) {
      if (/^(?:import|export)\s+type\b/.test(edge.text)) continue;
      const resolved = resolveClosureFile(root, path, edge.spec);
      if (resolved) {
        add(resolved);
        continue;
      }
      if (!edge.spec.startsWith(".")) continue;
      const base = posix.normalize(posix.join(posix.dirname(path), edge.spec));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, posix.join(base, "index.ts")]) {
        if (candidate.startsWith("scripts/conformance/")) add(candidate);
      }
    }
  }
  return [...seen].sort();
}

/** The scripts under scripts/ that the start scripts reach through relative value imports. */
export async function scriptValueImportClosure(root: string, starts: readonly string[]): Promise<string[]> {
  const seen = new Set<string>();
  const queue = [...starts];
  const resolve = (fromPath: string, spec: string): string | null => {
    if (!spec.startsWith(".")) return null;
    const base = posix.normalize(posix.join(posix.dirname(fromPath), spec));
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, posix.join(base, "index.ts")]) {
      if (!candidate.startsWith("scripts/")) continue;
      const full = join(root, candidate);
      if (existsSync(full) && statSync(full).isFile()) return candidate;
    }
    return null;
  };
  while (queue.length > 0) {
    const path = queue.pop()!;
    if (seen.has(path) || !path.startsWith("scripts/")) continue;
    const full = join(root, path);
    if (!existsSync(full) || !statSync(full).isFile()) continue;
    seen.add(path);
    const source = await readFile(full, "utf8");
    for (const edge of parseModule(source).imports) {
      if (/^(?:import|export)\s+type\b/.test(edge.text)) continue;
      const target = resolve(path, edge.spec);
      if (target && !seen.has(target)) queue.push(target);
    }
  }
  return [...seen].sort();
}

/** Every file whose bytes enter a component's computed matrix input hash. */
export async function matrixHashedPaths(root: string, reader: BindingReader): Promise<Set<string>> {
  const paths = new Set((await sourceFiles(root)).filter(path => !frameworkAdapter.test(path)));
  const build = await matrixBuildInputs(async path => {
    const file = Bun.file(join(root, path));
    return await file.exists() ? Buffer.from(await file.arrayBuffer()) : null;
  });
  for (const [path] of build) paths.add(path);
  for (const path of await matrixFixtureInputs(root, reader)) paths.add(path);
  const known = new Set<string>();
  for (const binding of reader.bindings) {
    known.add(binding.id);
    known.add(componentName(binding.id));
    known.add(binding.fixture);
    known.add(entries.get(binding.fixture) ?? binding.fixture);
  }
  const sourceCache = new Map<string, string | null>();
  const readSource = async (path: string): Promise<string | null> => {
    if (sourceCache.has(path)) return sourceCache.get(path)!;
    const full = join(root, path);
    if (!existsSync(full)) { sourceCache.set(path, null); return null; }
    const text = (await readFile(full)).toString("utf8");
    sourceCache.set(path, text);
    return text;
  };
  for (const binding of reader.bindings) {
    const entry = entries.get(binding.fixture) ?? binding.fixture;
    paths.add(`scripts/conformance/${entry}.ts`);
    for (const [path] of await pageModules(root, binding, known, readSource)) paths.add(path);
    const resolver = resolverRulePath(binding.id);
    if (existsSync(join(root, resolver))) paths.add(resolver);
  }
  return paths;
}

/** The build inputs and their local imports, in shared hashing order. */
export async function matrixBuildInputs(read: (path: string) => Promise<Buffer | null>): Promise<[string, Buffer][]> {
  const buildFiles = new Set(buildInputs);
  const files: [string, Buffer][] = [];
  for (const path of buildFiles) {
    const bytes = await read(path);
    if (!bytes) continue;
    files.push([path, bytes]);
    if (!path.endsWith(".ts")) continue;
    for (const [, target] of bytes.toString("utf8").matchAll(imports)) {
      if (!target!.startsWith(".")) continue;
      const dependency = posix.normalize(posix.join(posix.dirname(path), target!));
      if (dependency.startsWith("scripts/")) {
        buildFiles.add(dependency.endsWith(".ts") ? dependency : `${dependency}.ts`);
      }
    }
  }
  return files;
}

/** The fixture support files shared by the component guard and case planner. */
export async function matrixFixtureInputs(root: string, reader: BindingReader): Promise<string[]> {
  const fixtures = new Set(reader.bindings.map(binding => `${entries.get(binding.fixture) ?? binding.fixture}.ts`));
  return (await sourceFiles(root, "scripts/conformance")).filter(path => {
    // Generated bindings already bind each component's table output and pinned values.
    if (path.startsWith("scripts/conformance/token-tables/")) return false;
    // The md3.io exporter reads the records; it is not a measurement input and must not
    // rehash every page when its wording changes.
    if (path.startsWith("scripts/conformance/md3io/")) return false;
    const name = posix.basename(path);
    return !fixtures.has(name) && !reportOnly.has(name) && !name.endsWith("-bindings.ts");
  });
}

type Decl = { name: string; text: string };
type ImportName = { local: string; imported: string };
type ImportEdge = { spec: string; text: string; names: ImportName[] | "whole" };
type ParsedModule = { imports: ImportEdge[]; decls: Decl[] };

const declStart = /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:export\s+)?(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/;
// These callees are shared by the runner, but a page hashes one only when its own
// probes or fixture imports name it. Following them from every caller would put
// an elevation edit back onto every page.
const probeGate = new Set(["elevationRole", "shadowColour", "metricProbe", "measureMetric"]);
const guardId = /(?:componentId|component|name)\s*===\s*["']([a-z0-9-]+)["']/g;

const skipLineComment = (source: string, index: number): number => {
  const end = source.indexOf("\n", index);
  return end === -1 ? source.length : end + 1;
};

const skipBlockComment = (source: string, index: number): number => {
  const end = source.indexOf("*/", index + 2);
  return end === -1 ? source.length : end + 2;
};

const skipQuoted = (source: string, index: number, quote: string): number => {
  let cursor = index + 1;
  while (cursor < source.length) {
    if (source[cursor] === "\\") { cursor += 2; continue; }
    if (source[cursor] === quote) return cursor + 1;
    cursor += 1;
  }
  return cursor;
};

const skipTemplate = (source: string, index: number): number => {
  let cursor = index + 1;
  while (cursor < source.length) {
    const char = source[cursor]!;
    if (char === "\\") { cursor += 2; continue; }
    if (char === "`") return cursor + 1;
    if (char === "$" && source[cursor + 1] === "{") {
      cursor += 2;
      let depth = 1;
      while (cursor < source.length && depth > 0) {
        const nested = source[cursor]!;
        if (nested === "/" && source[cursor + 1] === "/") { cursor = skipLineComment(source, cursor); continue; }
        if (nested === "/" && source[cursor + 1] === "*") { cursor = skipBlockComment(source, cursor); continue; }
        if (nested === "'" || nested === '"') { cursor = skipQuoted(source, cursor, nested); continue; }
        if (nested === "`") { cursor = skipTemplate(source, cursor); continue; }
        if (nested === "{") depth += 1;
        else if (nested === "}") depth -= 1;
        cursor += 1;
      }
      continue;
    }
    cursor += 1;
  }
  return cursor;
};

const statementEnd = (source: string, index: number): number => {
  let cursor = index;
  let depth = 0;
  while (cursor < source.length) {
    const char = source[cursor]!;
    if (char === "/" && source[cursor + 1] === "/") { cursor = skipLineComment(source, cursor); continue; }
    if (char === "/" && source[cursor + 1] === "*") { cursor = skipBlockComment(source, cursor); continue; }
    if (char === "'" || char === '"') { cursor = skipQuoted(source, cursor, char); continue; }
    if (char === "`") { cursor = skipTemplate(source, cursor); continue; }
    if (char === "{" || char === "(" || char === "[") depth += 1;
    else if ((char === "}" || char === ")" || char === "]") && depth > 0) depth -= 1;
    else if (char === ";" && depth === 0) return cursor + 1;
    else if (char === "\n" && depth === 0) return cursor;
    cursor += 1;
  }
  return cursor;
};

function parseModule(source: string): ParsedModule {
  const imports: ImportEdge[] = [];
  const starts: { name: string; start: number }[] = [];
  let index = 0;
  let lineStart = true;
  while (index < source.length) {
    const char = source[index]!;
    if (char === "/" && source[index + 1] === "/") { index = skipLineComment(source, index); lineStart = true; continue; }
    if (char === "/" && source[index + 1] === "*") { index = skipBlockComment(source, index); lineStart = false; continue; }
    if (char === "'" || char === '"') { index = skipQuoted(source, index, char); lineStart = false; continue; }
    if (char === "`") { index = skipTemplate(source, index); lineStart = false; continue; }
    if (lineStart) {
      const head = source.slice(index, index + 80);
      if (/^import\b/.test(head) || /^export\s+(?:type\s+)?(?:\{|\*)/.test(head)) {
        const end = statementEnd(source, index);
        const text = source.slice(index, end);
        const edge = importEdge(text);
        if (edge) imports.push(edge);
      }
      const match = declStart.exec(source.slice(index));
      const name = match?.[1] ?? match?.[2];
      if (name) starts.push({ name, start: index });
    }
    lineStart = char === "\n";
    index += 1;
  }
  const decls = starts.map((decl, declIndex) => ({
    name: decl.name,
    text: source.slice(decl.start, starts[declIndex + 1]?.start ?? source.length),
  }));
  return { imports, decls };
}

function importEdge(text: string): ImportEdge | null {
  const spec = /from\s*["']([^"']+)["']/.exec(text)?.[1] ?? /^import\s*["']([^"']+)["']/.exec(text)?.[1];
  if (!spec) return null;
  if (/^import\s*["']/.test(text) || /import\s*\*/.test(text) || /import\s+[A-Za-z_$][\w$]*\s*(?:,|from)/.test(text)) {
    return { spec, text, names: "whole" };
  }
  if (/^import\s+type\b/.test(text) && !text.includes("{")) return null;
  const brace = /\{([\s\S]*)\}/.exec(text);
  if (!brace) return /^import\s+type\b/.test(text) ? null : { spec, text, names: "whole" };
  const names: ImportName[] = [];
  for (const part of brace[1]!.split(",")) {
    const piece = part.trim().replace(/^type\s+/, "");
    if (!piece || part.trim().startsWith("type ")) continue;
    const alias = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(piece);
    if (alias) names.push({ imported: alias[1]!, local: alias[2]! });
    else if (/^[A-Za-z_$][\w$]*$/.test(piece)) names.push({ imported: piece, local: piece });
    else return { spec, text, names: "whole" };
  }
  return names.length === 0 ? null : { spec, text, names };
}

function identifiers(text: string): Set<string> {
  const found = new Set<string>();
  let index = 0;
  while (index < text.length) {
    const char = text[index]!;
    if (char === "/" && text[index + 1] === "/") { index = skipLineComment(text, index); continue; }
    if (char === "/" && text[index + 1] === "*") { index = skipBlockComment(text, index); continue; }
    if (char === "'" || char === '"') { index = skipQuoted(text, index, char); continue; }
    if (char === "`") { index = skipTemplate(text, index); continue; }
    const match = /^[A-Za-z_$][\w$]*/.exec(text.slice(index));
    if (match) { found.add(match[0]); index += match[0].length; continue; }
    index += 1;
  }
  return found;
}

const resolveScript = (root: string, fromPath: string, spec: string): string | null => {
  if (!spec.startsWith(".")) return null;
  const base = posix.normalize(posix.join(posix.dirname(fromPath), spec));
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, posix.join(base, "index.ts")]) {
    if (candidate.startsWith("scripts/") && existsSync(join(root, candidate))) return candidate;
  }
  return null;
};

const exclusiveOwner = (text: string, known: ReadonlySet<string>): string | null => {
  const ids = new Set<string>();
  for (const match of text.matchAll(guardId)) if (known.has(match[1]!)) ids.add(match[1]!);
  return ids.size === 1 ? [...ids][0]! : null;
};

const sliceText = (parsed: ParsedModule, names: ReadonlySet<string>): string => {
  const byName = new Map(parsed.decls.map(decl => [decl.name, decl]));
  const included = new Set<string>();
  const pending = [...names].filter(name => byName.has(name));
  while (pending.length > 0) {
    const name = pending.pop()!;
    if (included.has(name)) continue;
    included.add(name);
    const decl = byName.get(name);
    if (!decl) continue;
    for (const ident of identifiers(decl.text)) {
      if (!byName.has(ident) || included.has(ident)) continue;
      if (probeGate.has(ident) && !names.has(ident)) continue;
      pending.push(ident);
    }
  }
  const decls = parsed.decls.filter(decl => included.has(decl.name));
  return [...parsed.imports.map(edge => edge.text), ...decls.map(decl => decl.text)].join("\n");
};

const generatorSlice = (source: string, pageIds: ReadonlySet<string>, known: ReadonlySet<string>): string => {
  const parsed = parseModule(source);
  const decls = parsed.decls.filter(decl => {
    const owner = exclusiveOwner(decl.text, known);
    return owner === null || pageIds.has(owner);
  });
  return [...parsed.imports.map(edge => edge.text), ...decls.map(decl => decl.text)].join("\n");
};

const addNames = (specs: Map<string, Set<string> | "whole">, path: string, names: ReadonlySet<string> | "whole") => {
  const previous = specs.get(path);
  if (!previous || names === "whole" || previous === "whole") {
    if (previous !== "whole") specs.set(path, names === "whole" ? "whole" : new Set(names));
    return previous !== "whole";
  }
  let grew = false;
  for (const name of names) if (!previous.has(name)) { previous.add(name); grew = true; }
  return grew;
};

function probeSeeds(binding: FixtureBinding): Map<string, Set<string>> {
  const metrics = new Set<string>();
  const colours = new Set<string>();
  for (const row of binding.rows) {
    const { probe } = row;
    if (row.aspect === "elevation" || ("read" in probe && probe.read === "elevation")) {
      for (const name of ["elevationRole", "shadowColour", "metricProbe", "measureMetric"]) metrics.add(name);
    }
    if ("shadowColour" in probe && probe.shadowColour) metrics.add("shadowColour");
    if (row.aspect === "typography") {
      for (const name of ["typographyScalar", "typographyRoleValue", "identifyTypography", "typeMetrics", "metricProbe", "measureMetric"]) metrics.add(name);
    }
    if (row.aspect === "shape") {
      for (const name of ["metricProbe", "measureMetric", "shapeRoles", "shapeOverrides", "pascal"]) metrics.add(name);
    }
    const style = "style" in probe ? probe.style : undefined;
    const colour = (row.aspect === "colour" || (row.m3Token && row.aspect === "focus")) && style !== undefined &&
      (("shadowColour" in probe && probe.shadowColour) || ("gradientLayer" in probe && probe.gradientLayer) ||
        /(?:^(?:color|fill|stroke|webkitTextFillColor)$|Color$)/.test(style));
    if (colour) {
      for (const name of ["readColourRoles", "readBlendedColourRoles", "solveBlendedOpacity", "parseColour", "colourThemes"]) colours.add(name);
    }
  }
  const seeds = new Map<string, Set<string>>();
  if (metrics.size > 0) seeds.set("scripts/conformance/matrix-metrics.ts", metrics);
  if (colours.size > 0) seeds.set("scripts/conformance/matrix-colours.ts", colours);
  return seeds;
}

const openedProbe = (opened: ReadonlySet<string>, path: string, name: string): boolean =>
  !probeGate.has(name) || opened.has(`${path}\0${name}`);

async function pageModules(
  root: string,
  binding: FixtureBinding,
  known: ReadonlySet<string>,
  readSource: (path: string) => Promise<string | null>,
): Promise<[string, string][]> {
  const specs = new Map<string, Set<string> | "whole">();
  const opened = new Set<string>();
  const queue: string[] = [];
  const enqueue = (path: string, names: ReadonlySet<string> | "whole") => {
    if (names !== "whole") {
      for (const name of names) if (probeGate.has(name)) opened.add(`${path}\0${name}`);
    }
    if (addNames(specs, path, names)) queue.push(path);
  };
  for (const [path, names] of probeSeeds(binding)) enqueue(path, names);

  const entry = entries.get(binding.fixture) ?? binding.fixture;
  const fixturePath = `scripts/conformance/${entry}.ts`;
  const fixture = await readSource(fixturePath);
  if (fixture) {
    for (const edge of parseModule(fixture).imports) {
      const resolved = resolveScript(root, fixturePath, edge.spec);
      if (!resolved) continue;
      enqueue(resolved, edge.names === "whole" ? "whole" : new Set(edge.names.map(name => name.imported)));
    }
  }

  const walked = new Set<string>();
  while (queue.length > 0) {
    const path = queue.shift()!;
    const spec = specs.get(path)!;
    const source = await readSource(path);
    if (source === null) continue;
    const parsed = parseModule(source);
    const follow = (edges: ImportEdge[], used: ReadonlySet<string> | "all") => {
      for (const edge of edges) {
        const resolved = resolveScript(root, path, edge.spec);
        if (!resolved) continue;
        if (edge.names === "whole") { enqueue(resolved, "whole"); continue; }
        const next = new Set<string>();
        for (const name of edge.names) {
          if (used !== "all" && !used.has(name.local)) continue;
          if (!openedProbe(opened, resolved, name.imported)) continue;
          next.add(name.imported);
        }
        if (next.size > 0) enqueue(resolved, next);
      }
    };
    if (spec === "whole") {
      if (walked.has(path)) continue;
      walked.add(path);
      follow(parsed.imports, "all");
      continue;
    }
    const found = [...spec].filter(name => parsed.decls.some(decl => decl.name === name));
    if (spec.size > 0 && found.length === 0) {
      enqueue(path, "whole");
      continue;
    }
    follow(parsed.imports, identifiers(sliceText(parsed, new Set(found))));
  }

  const modules: [string, string][] = [];
  for (const [path, spec] of specs) {
    const source = await readSource(path);
    if (source === null) continue;
    const parsedNow = parseModule(source);
    const found = spec === "whole" ? [] : [...spec].filter(name => parsedNow.decls.some(decl => decl.name === name));
    const hash = spec === "whole" || found.length === 0 ? sha256(source) : sha256(sliceText(parsedNow, new Set(found)));
    modules.push([path, hash]);
  }
  const generatorPath = "scripts/conformance/token-generator.ts";
  const generator = await readSource(generatorPath);
  if (generator !== null && !specs.has(generatorPath)) {
    const pageIds = new Set([binding.id, componentName(binding.id), binding.fixture, entry]);
    modules.push([generatorPath, sha256(generatorSlice(generator, pageIds, known))]);
  }
  const table = `scripts/conformance/token-tables/${componentName(binding.id)}.ts`;
  if (!specs.has(table) && existsSync(join(root, table))) modules.push([table, sha256(await readSource(table) ?? "")]);
  modules.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
  return modules;
}

/** Hash each page by the modules it uses. Build inputs, reference pins and unowned shared source stay common. */
export async function matrixInputs(root: string, reader: BindingReader): Promise<Map<string, string>> {
  const members = new Set(reader.bindings.map(binding => componentName(binding.id)));
  const files = await sourceFiles(root);
  const components = new Set(members);
  const elementModules = new Set<string>();
  const elementSheets = new Set<string>();
  for (const path of files) {
    const dir = /^src\/components\/([^/]+)\//.exec(path)?.[1];
    if (dir) { components.add(componentName(dir)); continue; }
    const element = /^src\/elements\/([^/.]+)\.ts$/.exec(path)?.[1];
    if (element && element !== "index") { elementModules.add(element); continue; }
    const sheet = /^src\/styles\/elements\/_([^/.]+)\.scss$/.exec(path)?.[1];
    if (sheet && sheet !== "index") elementSheets.add(sheet);
  }
  // An element wrapper with its own pre-upgrade stylesheet (such as
  // text-field-group) is a component rather than shared element infrastructure.
  for (const name of elementModules) {
    if (elementSheets.has(name)) components.add(componentName(name));
  }
  const shadowOwners = new Map<string, string>();
  for (const [name, style] of Object.entries(componentStyles)) {
    if (!style.shadowSource?.startsWith("components/")) continue;
    const owner = componentName(name);
    if (components.has(owner)) {
      shadowOwners.set(`src/styles/components/_${style.shadowSource.slice("components/".length)}.scss`, owner);
    }
  }
  const longest = [...components].sort((a, b) => b.length - a.length);
  const owners = new Map<string, string>();
  const dependencies = new Map([...components].map(owner => [owner, new Set<string>()]));
  const shared: [string, string][] = [];
  const owned = new Map<string, [string, string][]>();
  for (const path of files) {
    if (frameworkAdapter.test(path)) continue;
    const shadowOwner = shadowOwners.get(path);
    if (shadowOwner) { owners.set(path, shadowOwner); continue; }
    const raw = /^src\/components\/([^/]+)\//.exec(path)?.[1] ??
      /^src\/(?:styles\/)?elements\/_?([^/.]+)\.(?:scss|ts)$/.exec(path)?.[1] ??
      /^src\/styles\/components\/_([^/.]+)\.scss$/.exec(path)?.[1];
    if (raw && components.has(componentName(raw))) owners.set(path, componentName(raw));
  }

  for (const owner of components) {
    const style = componentStyles[owner];
    for (const dep of [...(style?.dependencies ?? []), ...(style?.embedded ?? [])]) {
      if (components.has(dep) && owner !== dep) dependencies.get(owner)!.add(dep);
    }
  }

  for (const path of files) {
    if (frameworkAdapter.test(path)) continue;
    const bytes = await readFile(join(root, path));
    const input: [string, string] = [path, sha256(bytes)];
    const owner = owners.get(path);
    if (!owner) {
      shared.push(input);
      continue;
    }
    const group = owned.get(owner) ?? [];
    group.push(input);
    owned.set(owner, group);
    const text = bytes.toString("utf8");
    // Literal imports identify components across TS and Sass folders, including
    // element wrappers. Nonliteral imports and barrels are conservative fan-outs.
    const add = (dep: string) => {
      if (components.has(dep) && owner !== dep) dependencies.get(owner)!.add(dep);
    };
    for (const [, target] of text.matchAll(imports)) {
      if (!target!.startsWith(".")) {
        if (path.endsWith(".scss")) {
          const sassName = posix.basename(target!).replace(/^_/, "").replace(/\.scss$/, "");
          add(componentName(sassName));
        }
        continue;
      }
      const pathTo = posix.normalize(posix.join(posix.dirname(path), target!));
      const match = /^src\/components\/([^/.]+)\/|^src\/(?:styles\/)?(?:components|elements)\/_?([^/.]+?)(?:\.(?:scss|ts))?$/.exec(pathTo);
      const dependency = match?.[1] ?? match?.[2];
      if (dependency && dependency !== "index") add(componentName(dependency));
      else if (/^src(?:\/index(?:\.ts)?|\/(?:components|elements)(?:\/index(?:\.ts)?)?)?$/.test(pathTo)) {
        for (const component of components) add(component);
      }
    }
    if (/\b(?:import|require)\(\s*(?!["'\s])/.test(text)) {
      for (const component of components) add(component);
    }
    // A cross-component class in a Sass rule can change either component's
    // paint, even if neither stylesheet imports the other. An opt-in sheet stays
    // out of main.scss, so naming another component's class there cannot affect
    // that component unless that component imports or embeds the opt-in sheet.
    if (path.endsWith(".scss")) {
      const optIn = componentStyles[owner]?.optIn === true;
      for (const [, name] of text.matchAll(words)) {
        const dep = longest.find(component => name === component || name!.startsWith(`${component}-`) || name!.startsWith(`${component}__`));
        if (dep && dep !== owner) {
          if (!componentStyles[dep]?.optIn) add(dep);
          if (!optIn) dependencies.get(dep)!.add(owner);
        }
      }
    }
  }

  const build = await matrixBuildInputs(async path => {
    const file = Bun.file(join(root, path));
    return await file.exists() ? Buffer.from(await file.arrayBuffer()) : null;
  });
  for (const [path, bytes] of build) shared.push([path, sha256(bytes)]);

  const known = new Set<string>();
  for (const binding of reader.bindings) {
    known.add(binding.id);
    known.add(componentName(binding.id));
    known.add(binding.fixture);
    known.add(entries.get(binding.fixture) ?? binding.fixture);
  }
  const sourceCache = new Map<string, string | null>();
  const readSource = async (path: string): Promise<string | null> => {
    if (sourceCache.has(path)) return sourceCache.get(path)!;
    const full = join(root, path);
    if (!existsSync(full)) { sourceCache.set(path, null); return null; }
    const text = (await readFile(full)).toString("utf8");
    sourceCache.set(path, text);
    return text;
  };
  const pageModulesById = new Map(await Promise.all(reader.bindings.map(async binding =>
    [binding.id, await pageModules(root, binding, known, readSource)] as const,
  )));
  // Each page hashes its own resolver rules file; the resolver core and the shared
  // rules stay in the common hash. A page without its own file hashes the core only.
  const resolverFiles = new Set<string>();
  for (const binding of reader.bindings) {
    const path = resolverRulePath(binding.id);
    if (!existsSync(join(root, path))) continue;
    const modules: [string, string][] = [
      ...(pageModulesById.get(binding.id) ?? []),
      [path, sha256(await readFile(join(root, path)))],
    ];
    modules.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
    pageModulesById.set(binding.id, modules);
    resolverFiles.add(path);
  }
  // probeSeeds does not prove every page that reads these modules: size rows
  // still reach measureMetric, and opacity or blendedOver rows still reach the
  // colour readers. An unproven module stays in the shared hash.
  const unprovenReaders = new Set([
    "scripts/conformance/matrix-metrics.ts",
    "scripts/conformance/matrix-colours.ts",
  ]);
  const listedByEveryPage = (path: string) => reader.bindings.every(binding =>
    pageModulesById.get(binding.id)?.some(([candidate]) => candidate === path));
  const attributed = new Set<string>();
  for (const modules of pageModulesById.values()) {
    for (const [path] of modules) {
      if (unprovenReaders.has(path)) continue;
      if (path === "scripts/conformance/token-generator.ts" && listedByEveryPage(path)) attributed.add(path);
      else if (/^scripts\/conformance\/token-tables\/[^/]+\.ts$/.test(path)) attributed.add(path);
      else if (resolverFiles.has(path)) attributed.add(path);
    }
  }
  for (const path of await matrixFixtureInputs(root, reader)) {
    if (attributed.has(path)) continue;
    shared.push([path, sha256(await readFile(join(root, path)))]);
  }

  const read = async (name: string) => Bun.file(join(root, "conformance", name)).json() as Promise<Record<string, unknown>>;
  const [{ materialCommit: _publication, measured: _date, ...reference }, overrides, specs] = await Promise.all([
    read("reference.json"), readAllOverrides(root), read("spec-values.json"),
  ]);
  const manifest = await Bun.file(join(root, "package.json")).json() as Record<string, unknown>;
  const resolution = Object.fromEntries(["exports", "imports", "main", "module", "type", "sideEffects"].map(key => [key, manifest[key]]));
  // Publication metadata belongs to the matrix header. Shared reference pins
  // and the row citations below still bind the measurements to their inputs.
  const common = sha256(canonicalJson({ schema: 2, files: shared, reference, resolution }));

  return new Map(await Promise.all(reader.bindings.map(async binding => {
    const owner = componentName(binding.id);
    const entry = entries.get(binding.fixture) ?? binding.fixture;
    const fixture = await readFile(join(root, "scripts/conformance", `${entry}.ts`));
    const closure = new Set([owner]);
    for (const candidate of closure) for (const dep of dependencies.get(candidate) ?? []) closure.add(dep);
    const selected = [...closure].sort().map(key => [key, owned.get(key) ?? []]);
    const citations = binding.rows.map(row => {
      const id = reader.matrixRowId(binding.id, row.key);
      return [id, overrides[id] ?? null, specs[id] ?? null];
    });
    const modules = pageModulesById.get(binding.id) ?? [];
    const confirmations = [...await readComponentDriftConfirmations(root, binding.id)]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, issue]) => [id, issue ?? null]);
    return [binding.id, sha256(canonicalJson({
      schema: 3, common, modules, selected, fixture: sha256(fixture), binding, citations, confirmations,
    }))] as const;
  })));
}
