import { isDeepStrictEqual } from "node:util";
import ts from "typescript";
import { browserSpecs } from "../browser-check-command";

const equal = isDeepStrictEqual;
const checkKey = /:(?:check(?::[\w-]+)?|floor)$/;

type JsonObject = Record<string, unknown>;
type Group = { group: string; browsers: string; checks: string[]; args?: string };
type Edit = { start: number; end: number; text: string };

export function jsonObject(text: string, label: string): JsonObject {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label}: expected a JSON object`);
  return value as JsonObject;
}

/** Apply only the source delta. A second independent definition needs review. */
function choice<T>(base: T, target: T, source: T, label: string): T {
  if (equal(base, source)) return target;
  if (equal(base, target) || equal(target, source)) return source;
  throw new Error(`${label}: conflicting definitions`);
}

function choices<T>(base: Map<string, T>, target: Map<string, T>, source: Map<string, T>, label: string): Map<string, T> {
  const merged = new Map(target);
  for (const key of new Set([...base.keys(), ...source.keys()])) {
    const value = choice(base.get(key), target.get(key), source.get(key), `${label} ${key}`);
    if (value === undefined) merged.delete(key);
    else merged.set(key, value);
  }
  return merged;
}

/** Keep the receiving order. Changes to membership are independent by key. */
function membership(base: string[], target: string[], source: string[]): string[] {
  return [...target.filter(key => !base.includes(key) || source.includes(key)),
    ...source.filter(key => !base.includes(key) && !target.includes(key))];
}

function literalStrings(value: unknown[], label: string): string[] {
  if (value.some(item => typeof item !== "string") || new Set(value).size !== value.length) {
    throw new Error(`${label}: expected distinct string literals`);
  }
  return value as string[];
}

function stringArray(node: ts.Node | undefined, label: string): string[] {
  if (!node || !ts.isArrayLiteralExpression(node)) throw new Error(`${label}: expected an array literal`);
  return literalStrings(node.elements.map(item => ts.isStringLiteral(item) ? item.text : undefined), label);
}

function declaredInitializer(file: ts.SourceFile, key: string): ts.Expression | undefined {
  const matches = file.statements.filter(ts.isVariableStatement)
    .flatMap(statement => [...statement.declarationList.declarations])
    .filter(decl => ts.isIdentifier(decl.name) && decl.name.text === key);
  if (matches.length > 1) throw new Error(`${key}: ambiguous declaration`);
  return matches[0]?.initializer;
}

function objectFields(node: ts.Node, label: string): Map<string, ts.Expression> {
  if (!ts.isObjectLiteralExpression(node)) throw new Error(`${label}: expected an object literal`);
  const fields = new Map<string, ts.Expression>();
  for (const property of node.properties) {
    if (!ts.isPropertyAssignment(property) || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) {
      throw new Error(`${label}: computed properties and spreads require review`);
    }
    const key = property.name.text;
    if (fields.has(key)) throw new Error(`${label}: duplicate ${key}`);
    fields.set(key, property.initializer);
  }
  return fields;
}

function quotedField(fields: Map<string, ts.Expression>, name: string, label: string): string {
  const field = fields.get(name);
  if (!field || !ts.isStringLiteral(field)) throw new Error(`${label}.${name}: expected a string literal`);
  return field.text;
}

function browsersOf(fields: Map<string, ts.Expression>, group: string): string {
  const browsers = quotedField(fields, "browsers", group);
  if (browsers && !/^(?:chromium|firefox|webkit)(?: (?:chromium|firefox|webkit))*$/.test(browsers)) {
    throw new Error(`GROUPS ${group}: invalid browser declaration`);
  }
  return browsers;
}

function readCi(source: string) {
  const file = ts.createSourceFile("ci-checks.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const groups = declaredInitializer(file, "GROUPS");
  if (!groups || !ts.isArrayLiteralExpression(groups)) throw new Error("GROUPS: expected an array literal");
  const groupsByName = new Map<string, { value: Group; node: ts.Expression; list: ts.Expression }>();
  for (const node of groups.elements) {
    const fields = objectFields(node, "GROUPS");
    const group = quotedField(fields, "group", "GROUPS");
    for (const key of fields.keys()) {
      if (!["group", "browsers", "checks", "args"].includes(key)) throw new Error(`${group}: unsupported field ${key}`);
    }
    if (groupsByName.has(group)) throw new Error(`GROUPS: duplicate ${group}`);
    const value: Group = {
      group, browsers: browsersOf(fields, group), checks: stringArray(fields.get("checks"), group),
      ...(fields.has("args") ? { args: quotedField(fields, "args", group) } : {}),
    };
    groupsByName.set(group, { value, node, list: fields.get("checks")! });
  }
  const shards = declaredInitializer(file, "SHARDS");
  const shardFields = shards ? objectFields(shards, "SHARDS") : new Map<string, ts.Expression>();
  const shardsByName = new Map([...shardFields].map(([key, value]) => [key, stringArray(value, `SHARDS ${key}`)]));
  return { file, groups, groupsByName, shards, shardFields, shardsByName };
}

export function ciRegistrationsChanged(baseText: string, sourceText: string): boolean {
  const base = readCi(baseText);
  const source = readCi(sourceText);
  return !equal([...base.groupsByName.values()].map(({ value }) => value),
    [...source.groupsByName.values()].map(({ value }) => value))
    || !equal(base.shardsByName, source.shardsByName);
}

export function ciMemberships(text: string): Map<string, string[]> {
  return new Map([...readCi(text).groupsByName].map(([group, { value }]) => [group, value.checks]));
}

function applyEdits(source: string, edits: Edit[]): string {
  let result = source;
  for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) {
    result = result.slice(0, start) + text + result.slice(end);
  }
  return result;
}

const listLiteral = (values: string[]) => `[${values.map(value => JSON.stringify(value)).join(", ")}]`;

function checkMoves<T>(base: Map<string, T>, target: Map<string, T>, source: Map<string, T>, members: (value: T) => string[], label: string) {
  const owners = (records: Map<string, T>) => {
    const byMember = new Map<string, string>();
    for (const [owner, value] of records) {
      for (const member of members(value)) {
        if (byMember.has(member)) throw new Error(`${label} ${member}: multiple registrations`);
        byMember.set(member, owner);
      }
    }
    return byMember;
  };
  choices(owners(base), owners(target), owners(source), label);
}

function groupLiteral(group: Group): string {
  return `{ group: ${JSON.stringify(group.group)}, browsers: ${JSON.stringify(group.browsers)}, checks: ${listLiteral(group.checks)}${group.args === undefined ? "" : `, args: ${JSON.stringify(group.args)}`} }`;
}

function mergeGroups(base: ReturnType<typeof readCi>, target: ReturnType<typeof readCi>, source: ReturnType<typeof readCi>): Group[] {
  const asValues = (parsed: ReturnType<typeof readCi>) => new Map([...parsed.groupsByName].map(([key, entry]) => [key, entry.value]));
  const before = asValues(base);
  const receiving = asValues(target);
  const incoming = asValues(source);
  checkMoves(before, receiving, incoming, group => group.checks, "GROUPS check");
  for (const key of new Set([...before.keys(), ...incoming.keys()])) {
    const a = before.get(key);
    const b = receiving.get(key);
    const c = incoming.get(key);
    const combined = a && b && c ? {
      group: key,
      browsers: choice(a.browsers, b.browsers, c.browsers, `GROUPS ${key}.browsers`),
      checks: membership(a.checks, b.checks, c.checks),
      args: choice(a.args, b.args, c.args, `GROUPS ${key}.args`),
    } : choice(a, b, c, `GROUPS ${key}`);
    if (combined) receiving.set(key, combined);
    else receiving.delete(key);
  }
  return [...receiving.values()];
}

export function mergeCiRegistrations(baseText: string, targetText: string, sourceText: string): string {
  const base = readCi(baseText);
  const target = readCi(targetText);
  const source = readCi(sourceText);
  const mask = (text: string, parsed: ReturnType<typeof readCi>) => applyEdits(text, [
    { start: parsed.groups.getStart(parsed.file), end: parsed.groups.end, text: "[]" },
    ...(parsed.shards ? [{ start: parsed.shards.getStart(parsed.file), end: parsed.shards.end, text: "{}" }] : []),
  ]);
  if (mask(baseText, base) !== mask(sourceText, source)) throw new Error("scripts/ci-checks.ts: source changes executable code outside the registration literals");

  const groups = mergeGroups(base, target, source);
  const groupText = groups.map(group => {
    const previous = target.groupsByName.get(group.group);
    if (!previous) return `\n  ${groupLiteral(group)}`;
    const { value, node, list } = previous;
    const prefix = targetText.slice(node.getFullStart(), node.getStart(target.file));
    if (value.browsers !== group.browsers || value.args !== group.args) return prefix + groupLiteral(group);
    return equal(value.checks, group.checks) ? node.getFullText(target.file) :
      targetText.slice(node.getFullStart(), list.getStart(target.file)) + listLiteral(group.checks) + targetText.slice(list.end, node.end);
  });
  const edits: Edit[] = [{ start: target.groups.getStart(target.file), end: target.groups.end,
    text: `[${groupText.join(",")}${groupText.length ? ",\n" : ""}]` }];
  if (target.shards) {
    checkMoves(base.shardsByName, target.shardsByName, source.shardsByName, list => list, "SHARDS group");
    const shards = new Map(target.shardsByName);
    for (const key of new Set([...base.shardsByName.keys(), ...source.shardsByName.keys()])) {
      const a = base.shardsByName.get(key);
      const b = target.shardsByName.get(key);
      const c = source.shardsByName.get(key);
      const value = a && b && c ? membership(a, b, c) : choice(a, b, c, `SHARDS ${key}`);
      if (value) shards.set(key, value);
      else shards.delete(key);
    }
    const shardGroups = new Set([...shards.values()].flat());
    for (const group of groups) {
      if (!target.groupsByName.has(group.group) && !shardGroups.has(group.group)) {
        throw new Error(`SHARDS ${group.group}: new group has no shard`);
      }
    }
    if (!equal(shards, target.shardsByName)) {
      const lines = [...shards].map(([key, items]) => {
        const node = target.shardFields.get(key);
        if (!node) return `\n  ${JSON.stringify(key)}: ${listLiteral(items)}`;
        const property = node.parent;
        if (equal(items, target.shardsByName.get(key))) return property.getFullText(target.file);
        return targetText.slice(property.getFullStart(), node.getStart(target.file)) + listLiteral(items);
      });
      edits.push({ start: target.shards.getStart(target.file), end: target.shards.end, text: `{${lines.join(",")},\n}` });
    }
  }
  return applyEdits(targetText, edits);
}

function scriptsOf(manifest: JsonObject): Map<string, string> {
  const scripts = manifest.scripts ?? {};
  if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) throw new Error("package.json scripts: expected an object");
  const entries = Object.entries(scripts);
  if (entries.some(([, script]) => typeof script !== "string")) throw new Error("package.json scripts: expected string definitions");
  return new Map(entries as [string, string][]);
}

export function packageCheckScripts(text: string): Map<string, string> {
  return new Map([...scriptsOf(jsonObject(text, "package.json"))].filter(([key]) => checkKey.test(key)));
}

/** A registration delta cannot also replace code the regeneration process executes. */
export function requireReceivingBuildCommands(baseText: string, sourceText: string): void {
  const base = jsonObject(baseText, "package.json");
  const source = jsonObject(sourceText, "package.json");
  for (const key of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "peerDependenciesMeta",
    "overrides", "resolutions", "trustedDependencies", "packageManager", "workspaces"]) {
    if (!equal(base[key], source[key])) throw new Error(`package.json ${key}: dependency changes require a reviewed port`);
  }
  const before = scriptsOf(base);
  const after = scriptsOf(source);
  const generatorChecks = new Set(["pins:check", "combined-stylesheet-pins:check", "styles-package:check", "matrix:check"]);
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(key) === after.get(key)) continue;
    const hook = /^(?:pre|post)(.+)$/.exec(key)?.[1];
    if (!checkKey.test(key) || generatorChecks.has(key) || (hook && (before.has(hook) || after.has(hook)))) {
      throw new Error(`package.json ${key}: non-registration script changes require a reviewed port`);
    }
  }
}

export function packageWithoutCheckScripts(text: string): string {
  const manifest = jsonObject(text, "package.json");
  if (manifest.scripts) manifest.scripts = Object.fromEntries([...scriptsOf(manifest)].filter(([key]) => !checkKey.test(key)));
  return JSON.stringify(manifest, null, 2) + "\n";
}

export function mergePackageRegistrations(base: string, target: string, source: string, mergedPackage: string): string {
  const manifest = jsonObject(mergedPackage, "package.json");
  const unowned = scriptsOf(manifest);
  const registrations = choices(packageCheckScripts(base), packageCheckScripts(target), packageCheckScripts(source), "package.json script");
  const order = new Set([...scriptsOf(jsonObject(target, "package.json")).keys(), ...unowned.keys(), ...registrations.keys()]);
  const values = new Map([...unowned, ...registrations]);
  if (values.size || manifest.scripts) manifest.scripts = Object.fromEntries([...order].flatMap(key => values.has(key) ? [[key, values.get(key)]] : []));
  return JSON.stringify(manifest, null, 2) + "\n";
}

export function mergeComponentChecks(baseText: string, targetText: string, sourceText: string): string {
  const read = (text: string) => {
    const value = jsonObject(text, "component checks");
    return { ...value, checks: componentCheckNames(text) };
  };
  const base = read(baseText);
  const target = read(targetText);
  const source = read(sourceText);
  const extras = ({ checks: _, ...other }: ReturnType<typeof read>) => other;
  const merged = choice(extras(base), extras(target), extras(source), "component check metadata");
  return JSON.stringify({ checks: membership(base.checks, target.checks, source.checks), ...merged }, null, 2) + "\n";
}

export function componentCheckNames(text: string): string[] {
  const { checks } = jsonObject(text, "component checks");
  if (!Array.isArray(checks)) throw new Error("component checks: expected checks array");
  return literalStrings(checks, "component checks");
}

export function registrationRunners(check: string, script: string): string[] {
  const specs = browserSpecs(check, `bun run ${check}`, script);
  if (specs) return specs.map(spec => spec.file);
  return script.split(" && ").map(step => {
    const run = /^bun (?:run )?(scripts\/(?:[\w-]+\/)*[\w-]+\.ts)(?: [\w./:=@,+-]+)*$/.exec(step);
    if (!run) throw new Error(`${check}: unsupported check command ${step}`);
    return run[1]!;
  });
}
